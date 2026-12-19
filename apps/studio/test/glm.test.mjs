import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { openGlm } from '../src/glm.mjs'

const env = { ZHIPU_API_KEY: randomUUID() }
const data = { 目标: '了解最先注意到的事实或信号', 回答摘录: '我审核了一份退货申请。' }
const prompt = '审核退货申请时，最先注意到什么？'
const event = (userId = 'alice') => ({ userId, id: randomUUID(), turnVersion: 1 })
const signal = new AbortController().signal
const response = (content = prompt, finish_reason = 'stop', extra = {}) => Response.json({
  choices: [{ finish_reason, message: { role: 'assistant', content, ...extra } }]
})

test('未配置不启用，智谱异常、超限响应、工具、截断、密钥回显都不采用，不自动重试', async () => {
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
    () => { throw Error('上游超时') }
  ]
  for (const reply of invalid) {
    let n = 0
    const ask = openGlm(env, { request: () => { n++; return reply() } })
    const item = event()
    assert.equal(await ask(data, signal, item), null)
    assert.equal(await ask(data, signal, item), null)
    assert.equal(n, 1)
  }
})

test('单次请求去重，单账号串行，全站最多两个并发，取消后不接收结果', async () => {
  const pending = []
  const ask = openGlm(env, { request: (_, opts) => new Promise(resolve => pending.push({ resolve, signal: opts.signal })) })
  const controller = new AbortController()
  const a = ask(data, controller.signal, event())
  assert.equal(await ask(data, signal, event()), null)
  const b = ask(data, signal, event('bob'))
  assert.equal(await ask(data, signal, event('carol')), null)
  assert.equal(pending.length, 2)
  controller.abort()
  assert.equal(pending[0].signal.aborted, true)
  for (const req of pending) req.resolve(response())
  assert.equal(await a, null)
  assert.equal(await b, prompt)
})

test('每账号滚动一小时 12 次，每实例滚动 24 小时 100 次，失败也计数', async () => {
  let at = 0, n = 0
  const ask = openGlm(env, { now: () => at, request: () => { n++; return new Response(null, { status: 503 }) } })
  for (let i = 0; i < 13; i++) await ask(data, signal, event())
  assert.equal(n, 12)
  at = 3600_000
  await ask(data, signal, event())
  assert.equal(n, 13)
  for (let i = 0; i < 90; i++) await ask(data, signal, event('visitor-' + i))
  assert.equal(n, 100)
  at = 24 * 3600_000
  await ask(data, signal, event())
  assert.equal(n, 101)
})
