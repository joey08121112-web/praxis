import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { openGlm } from '../src/glm.mjs'

const env = { ZHIPU_API_KEY: randomUUID() }
const said = '我审核了一份退货申请。'
const job = (over = {}) => ({
  messages: [{ role: 'user', content: said }], language: 'zh', layer: 1, terms: new Set(), context: said,
  task: { goal: '了解最先注意到的事实或信号', covered: [], pending: [] }, ...over
})
const prompt = '你审核了退货申请。审核时，你最先注意到什么？'
const event = (userId = 'alice', id = randomUUID(), turnVersion = 1) => ({ userId, id, turnVersion })
const signal = new AbortController().signal
const response = (content = prompt, finish_reason = 'stop', extra = {}) => Response.json({
  choices: [{ finish_reason, message: { role: 'assistant', content, ...extra } }]
})
const tick = () => new Promise(resolve => setImmediate(resolve))

test('未配置不启用，智谱异常、超限响应、工具、截断、密钥回显、不合规回复都不采用，同一轮不重复请求', async () => {
  assert.equal(openGlm({}), null)
  assert.equal(openGlm({ ZHIPU_API_KEY: '  ' }), null)
  const invalid = [
    () => new Response(env.ZHIPU_API_KEY, { status: 401 }),
    () => new Response('稍后再试', { status: 429 }),
    () => new Response('not json'),
    () => new Response(' '.repeat(65536) + '{}'),
    () => response(env.ZHIPU_API_KEY + prompt),
    () => response(prompt, 'length'),
    () => response(prompt, 'stop', { tool_calls: [{}] }),
    () => response('你一定想过这个问题吧，对吧？'),
    () => response('你审核了退货申请。你最先注意到什么？要不要先看第 3 张照片？'),
    () => { throw Error('上游超时') }
  ]
  for (const reply of invalid) {
    let n = 0
    const ask = openGlm(env, { request: () => { n++; return reply() } })
    const item = event()
    assert.equal(await ask(job(), signal, item), null)
    assert.equal(await ask(job(), signal, item), null)
    assert.equal(n, 1)
  }
})

test('请求体带完整上下文与本轮任务，供应商只看到匿名编号', async () => {
  const sent = []
  const ask = openGlm(env, { request: (_, opts) => { sent.push(JSON.parse(opts.body)); return response() } })
  const item = event()
  const messages = [{ role: 'user', content: '第一句' }, { role: 'assistant', content: '第一问？' }, { role: 'user', content: said }]
  assert.equal(await ask(job({ messages }), signal, item), prompt)
  const [body] = sent
  assert.equal(body.messages.length, 4)
  assert.equal(body.messages[0].role, 'system')
  assert.match(body.messages[0].content, /本轮目标：了解最先注意到的事实或信号/)
  assert.match(body.messages[0].content, /只用简体中文/)
  assert.deepEqual(body.messages.slice(1), messages)
  assert.match(body.user_id, /^[a-f0-9]{32}$/)
  assert.match(body.request_id, /^[a-f0-9]{32}$/)
  const raw = JSON.stringify(body)
  assert.ok(!raw.includes(item.id) && !raw.includes('alice') && !raw.includes(env.ZHIPU_API_KEY))
  assert.equal(await ask(job({ messages: [...messages, { role: 'assistant', content: '?' }] }), signal, event()), null, '最后一条必须是本人')
})

test('回复夹带另一种语言时带纠正说明重写一次；中文标点自动统一', async () => {
  const replies = ['好的，你先看了 refund 的 photos。审核时你最先注意到什么?', '你先看了退货照片。审核时你最先注意到什么?']
  const sent = []
  const ask = openGlm(env, { request: (_, opts) => { sent.push(JSON.parse(opts.body)); return response(replies[sent.length - 1]) } })
  assert.equal(await ask(job(), signal, event()), '你先看了退货照片。审核时你最先注意到什么？')
  assert.equal(sent.length, 2)
  assert.match(sent[1].messages[0].content, /夹带了英文「refund、photos」/)
  assert.notEqual(sent[0].request_id, sent[1].request_id)
  const english = openGlm(env, { request: () => response('你提到退货。What did you notice first?') })
  assert.equal(await english(job({ language: 'en', task: { goal: 'Ask what they noticed first', covered: [], pending: [] } }), signal, event()), null)
  const terms = openGlm(env, { request: () => response('你想做情感交互AI。先从哪个模块讲起？') })
  assert.equal(await terms(job({ terms: new Set(['ai']) }), signal, event()), '你想做情感交互AI。先从哪个模块讲起？', '本人用过的英文词可以沿用')
})

test('同一对话只保留最新一轮：新轮次取消旧请求，旧轮次不再发出', async () => {
  const pending = []
  const ask = openGlm(env, { request: (_, opts) => new Promise(resolve => pending.push({ resolve, signal: opts.signal })) })
  const id = randomUUID()
  const first = ask(job(), signal, event('alice', id, 1))
  await tick()
  const second = ask(job(), signal, event('alice', id, 2))
  await tick()
  assert.equal(pending[0].signal.aborted, true)
  assert.equal(await ask(job(), signal, event('alice', id, 1)), null, '旧轮次不能再发')
  for (const req of pending) req.resolve(response())
  assert.equal(await first, null)
  assert.equal(await second, prompt)
  assert.equal(pending.length, 2)
})

test('全局并发闸门：超出名额排队，排队满或超时放弃；每个账号最多 2 个；取消后不接收结果', async () => {
  const pending = []
  const ask = openGlm(env, { concurrency: 2, queueMax: 1, queueWait: 50,
    request: (_, opts) => new Promise(resolve => pending.push({ resolve, signal: opts.signal })) })
  const controller = new AbortController()
  const a = ask(job(), controller.signal, event('alice'))
  const b = ask(job(), signal, event('bob'))
  await tick()
  assert.equal(pending.length, 2)
  assert.equal(ask.stats().running, 2)
  const queued = ask(job(), signal, event('carol'))
  await tick()
  assert.equal(ask.stats().queued, 1)
  assert.equal(await ask(job(), signal, event('dave')), null, '排队已满')
  controller.abort()
  assert.equal(pending[0].signal.aborted, true)
  pending[0].resolve(response())
  assert.equal(await a, null)
  await tick()
  assert.equal(pending.length, 3, '名额释放后排队的请求开始')
  pending[1].resolve(response())
  pending[2].resolve(response())
  assert.deepEqual([await b, await queued], [prompt, prompt])

  const slow = openGlm(env, { concurrency: 1, queueWait: 20, request: () => new Promise(() => {}) })
  slow(job(), signal, event('erin'))
  assert.equal(await slow(job(), signal, event('frank')), null, '排队超时')

  const user = openGlm(env, { request: () => new Promise(() => {}) })
  user(job(), signal, event('gina'))
  user(job(), signal, event('gina'))
  assert.equal(await user(job(), signal, event('gina')), null, '同一账号最多 2 个')
})

test('每账号滚动一小时 30 次，每实例滚动 24 小时 300 次，失败也计数', async () => {
  let at = 0, n = 0
  const ask = openGlm(env, { now: () => at, request: () => { n++; return new Response(null, { status: 503 }) } })
  for (let i = 0; i < 31; i++) await ask(job(), signal, event())
  assert.equal(n, 30)
  at = 3600_000
  await ask(job(), signal, event())
  assert.equal(n, 31)
  for (let i = 0; i < 290; i++) await ask(job(), signal, event('visitor-' + (i % 20)))
  assert.equal(n, 300)
  at = 24 * 3600_000
  await ask(job(), signal, event())
  assert.equal(n, 301)
})
