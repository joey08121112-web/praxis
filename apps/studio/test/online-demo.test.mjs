import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { once } from 'node:events'
import { sandbox } from '../scripts/sandbox.mjs'
import { demoConfig } from '../../../scripts/render-demo.mjs'
import { publishExample, requestQuote, buyPath, purchase, rules } from './exchange-fixture.mjs'

const host = 'praxis-test.onrender.com'
const origin = 'https://' + host

test('Render 依赖平台提供的 HTTPS 域名，普通电脑只监听回环', () => {
  assert.deepEqual(demoConfig({}), { host: '127.0.0.1', port: 10000, origin: 'http://127.0.0.1:10000' })
  assert.deepEqual(demoConfig({ RENDER: 'true', PORT: '19000', RENDER_EXTERNAL_URL: origin }),
    { host: '0.0.0.0', port: 19000, origin })
  for (const value of [undefined, 'http://' + host, origin + '/foo', 'https://foo.example']) {
    assert.throws(() => demoConfig({ RENDER: 'true', RENDER_EXTERNAL_URL: value }))
  }
})

async function instance(t) {
  const env = await sandbox({ demoOrigin: origin, quiet: true, seed: false, fixture: false })
  t.after(env.close)
  env.demo.listen(0, '127.0.0.1')
  await once(env.demo, 'listening')
  const port = env.demo.address().port
  async function call(path, data, headers = { host, origin }) {
    const response = await new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, method: data === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', ...headers } }, resolve)
      req.on('error', reject)
      req.end(JSON.stringify(data))
    })
    let text = ''
    for await (const part of response.setEncoding('utf8')) text += part
    return { status: response.statusCode, text }
  }
  async function account() {
    const result = await call('/api/auth/register', { username: 'test-' + randomUUID().slice(0, 8), password: randomUUID() })
    assert.equal(result.status, 200)
    const authorization = 'Bearer ' + JSON.parse(result.text).token
    return async (path, data, status = 200) => {
      const result = await call('/api/' + path, data, { host, origin, authorization })
      assert.equal(result.status, status, path)
      return JSON.parse(result.text)
    }
  }
  return { call, account, env }
}

test('公网入口限定站点和接口，内部入口继续拒绝外部来源', async t => {
  const { call, env } = await instance(t)
  assert.equal((await call('/healthz', undefined, {})).status, 200)
  for (const path of ['/', '/index.html', '/?utm_source=demo']) assert.match((await call(path, undefined, { host })).text, /data-online-demo="true"/)
  assert.equal((await call('/interview/engine.mjs')).status, 200)
  assert.equal((await call('/', undefined, { host: 'other.example' })).status, 403)
  assert.equal((await call('/api/auth/register', {}, { host })).status, 403)
  assert.equal((await call('/api/auth/login', {}, { host, origin: 'https://other.example' })).status, 403)
  assert.equal((await fetch(env.url, { headers: { origin } })).status, 403)
  for (const path of ['/api/stop', '/api/mcp/grants', '/api/links/inbox', '/api/links/field',
    '/api/trade/grants', '/api/personal/codex', '/api/integrations', '/agent/search', '/mcp/buyer',
    '/a2a/v1', '/.well-known/agent-card.json', '/api/market?x=1', '/api/interviews/any/question']) {
    assert.equal((await call(path, {})).status, 404, path)
    assert.equal((await call(path)).status, 404, path)
  }
  for (let i = 0; i < 20; i++) assert.equal((await call('/api/auth/register', {})).status, 400)
  assert.equal((await call('/api/auth/register', {})).status, 429)
  assert.equal((await call('/healthz')).status, 200)
})

test('体验版采访、校准、草稿箱、双账号发布与签收，内部 A2A 可自动交付', async t => {
  const { account } = await instance(t)
  const seller = await account(), buyer = await account()
  assert.equal((await seller('settings')).privacy.localOnly, false)
  await seller('settings', { memory: { persome: true } }, 403)
  await seller('settings', { profile: { name: '演示者' }, interview: { maxCards: 2 } })
  assert.equal((await seller('export')).settings.privacy.localOnly, false)
  await seller('capabilities/' + randomUUID() + '/submit', { publication: { execution: { mode: 'external' } } }, 403)
  const item = await publishExample(seller, rules)
  assert.ok((await seller(item.path)).publish.draftId)
  assert.equal((await seller('agent-drafts')).online, true)
  await buyer(item.path, undefined, 404)
  assert.equal((await buyer('agent-drafts')).drafts.length, 0)
  assert.equal((await buyer('market')).fieldOnline, false)
  const quote = await requestQuote(buyer, item)
  const order = await buyer(buyPath(item), purchase(quote))
  assert.equal(order.status, 'delivered')
  assert.equal(order.delivery.text, rules.rules[1].answer)
  await buyer('orders/' + order.id + '/accept', { confirmed: true, reportHash: order.delivery.hash })
  assert.equal((await seller('earnings')).total, item.price)
})
