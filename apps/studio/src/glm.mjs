// 只供 Render 体验版的普通采访使用。浏览器不能指定模型、指令、密钥或目标地址。
// 并发设计：
//   - 全局并发闸门：同时最多 concurrency 个请求，其余进入有上限的排队，排队超时或请求取消即放弃（保留规则问题）。
//   - 每个对话一条线程：同一对话出现更新的轮次时，取消旧轮次仍在进行的请求；同一轮次不重复请求。
//   - 每个账号同时最多 2 个请求，每小时与全局每天各有滚动配额。先扣次数再发请求，超时及中止也可能已计费，不自动重试。
// 所有等待都是异步的，不占用采访数据库事务。
import { z } from 'zod'
import { instructionsFor, taskNote, filterReply, correction, opaqueId } from './dialog.mjs'

export const GLM = 'glm-5.3-flash'
const endpoint = 'https://open.bigmodel.cn/api/paas/v4/chat/completions'
// 旧版只发送上一条回答的前 300 字；保留常量供本机模型的摘录使用。
export const EXCERPT_MAX = 300
const HOUR = 3600_000

const result = z.object({
  choices: z.tuple([z.object({
    finish_reason: z.literal('stop'),
    message: z.object({
      role: z.literal('assistant'), content: z.string().trim().min(1).max(600),
      tool_calls: z.array(z.never()).max(0).nullish()
    })
  })])
})
const message = z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) })
const job = z.object({
  messages: z.array(message).min(1).max(120),
  task: z.object({ goal: z.string().min(1).max(200), covered: z.array(z.string().max(40)).max(8), pending: z.array(z.string().max(40)).max(8), reason: z.string().max(20).optional() }),
  language: z.enum(['zh', 'en']),
  layer: z.int().min(1).max(6),
  terms: z.instanceof(Set),
  context: z.string().max(40000)
})

// 只提取最终回答，不将推理内容、错误正文和供应商请求编号带入采访或日志。
async function reply(response) {
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    return null
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 65536) return null
    chunks.push(chunk)
  }
  try {
    const data = result.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    return data.success ? data.data.choices[0].message.content : null
  } catch { return null }
}

export function openGlm(env, { request = fetch, now = Date.now, concurrency = 3, queueMax = 12, queueWait = 8000,
  hourly = 30, daily = 300, timeout = 18000 } = {}) {
  const key = env.ZHIPU_API_KEY?.trim()
  if (!key || !/^[\x21-\x7e]+$/.test(key)) return null
  const calls = []
  const users = new Map()
  const threads = new Map()
  // 每个对话请求过的最高轮次（含已结束的），同一轮或更早的轮次不再请求。只保留最近的 5000 个对话。
  const latest = new Map()
  const queue = []
  let running = 0

  function release() {
    running--
    queue.shift()?.grant()
  }
  // 拿到并发名额返回释放函数；排队已满、超时或取消时返回 null。
  function acquire(signal) {
    if (signal.aborted) return Promise.resolve(null)
    if (running < concurrency) { running++; return Promise.resolve(once(release)) }
    if (queue.length >= queueMax) return Promise.resolve(null)
    return new Promise(resolve => {
      const entry = {}
      const leave = () => {
        const i = queue.indexOf(entry)
        if (i >= 0) queue.splice(i, 1)
        clearTimeout(timer)
        signal.removeEventListener('abort', leave)
        resolve(null)
      }
      const timer = setTimeout(leave, queueWait)
      entry.grant = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', leave)
        running++
        resolve(once(release))
      }
      signal.addEventListener('abort', leave, { once: true })
      queue.push(entry)
    })
  }

  function quota(at, userId) {
    while (calls.length && calls[0].at <= at - 24 * HOUR) calls.shift()
    return calls.length < daily && calls.filter(c => c.userId === userId && c.at > at - HOUR).length < hourly
  }

  async function send(system, messages, signal, ids) {
    const at = now()
    if (!quota(at, ids.userId)) return null
    calls.push({ at, userId: ids.userId })
    const response = await request(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: GLM, stream: false, thinking: { type: 'enabled' }, reasoning_effort: 'low', max_tokens: 1024,
        user_id: opaqueId('user', ids.userId),
        request_id: opaqueId('turn', ids.userId, ids.id, ids.turnVersion, ids.attempt),
        messages: [{ role: 'system', content: system }, ...messages]
      })
    })
    const text = await reply(response)
    return signal.aborted || text?.includes(key) ? null : text
  }

  async function ask(input, outer, { userId, id, turnVersion }) {
    const checked = job.safeParse(input)
    if (outer.aborted || !userId || !id || !Number.isInteger(turnVersion) || !checked.success ||
        checked.data.messages.at(-1).role !== 'user') return null
    const { messages, task, language, layer, terms, context } = checked.data
    // 线程：同一对话只保留最新一轮的请求。
    const thread = userId + '\n' + id
    const previous = threads.get(thread)
    if ((latest.get(thread) ?? 0) >= turnVersion) return null
    // 被取代的旧请求马上会结束，不占用这个账号的并发数。
    if ((users.get(userId) ?? 0) - (previous ? 1 : 0) >= 2) return null
    previous?.controller.abort()
    latest.delete(thread)
    latest.set(thread, turnVersion)
    if (latest.size > 5000) latest.delete(latest.keys().next().value)
    const controller = new AbortController()
    const mine = { turnVersion, controller }
    threads.set(thread, mine)
    const signal = AbortSignal.any([outer, controller.signal])
    users.set(userId, (users.get(userId) ?? 0) + 1)
    let free = null
    try {
      free = await acquire(signal)
      if (!free) return null
      let system = instructionsFor(language) + '\n\n' + taskNote({ ...task, language })
      // 语言不纯时带着纠正说明重写一次，其余问题直接保留规则问题。
      for (let attempt = 1; attempt <= 2; attempt++) {
        const raw = await send(system, messages, signal, { userId, id, turnVersion, attempt })
        if (raw === null) return null
        const out = filterReply(raw, { language, terms, context, layer })
        if (out.text) return out.text
        if (out.problem !== 'language') return null
        system += '\n\n' + correction(out, language)
      }
      return null
    } catch { return null }
    finally {
      free?.()
      const n = (users.get(userId) ?? 1) - 1
      if (n > 0) users.set(userId, n)
      else users.delete(userId)
      if (threads.get(thread) === mine) threads.delete(thread)
    }
  }
  return Object.assign(ask, { engine: GLM, stats: () => ({ running, queued: queue.length, threads: threads.size }) })
}

function once(fn) {
  let done = false
  return () => { if (!done) { done = true; fn() } }
}
