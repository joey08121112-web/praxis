import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { terms } from './shop-fixture.mjs'
import { request } from 'node:http'
import { once } from 'node:events'
import { sandbox } from '../scripts/sandbox.mjs'
import { publishCall, quoteCall, acceptCall } from './call-fixture.mjs'
import { openGlm, GLM } from '../src/glm.mjs'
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

async function instance(t, questionModel) {
  const env = await sandbox({ demoOrigin: origin, questionModel, quiet: true, seed: false, fixture: false })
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

test('本地沙盒原端口重启后，网站可以连接新实例并正常注册', async t => {
  const { call, account, env } = await instance(t)
  const previous = env.demo
  const { port } = previous.address()
  await env.restartStudio()
  assert.notEqual(env.demo, previous)
  env.demo.listen(port, '127.0.0.1')
  await once(env.demo, 'listening')
  assert.equal((await call('/healthz')).status, 200)
  const user = await account()
  assert.ok((await user('auth/me')).user.id)
})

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
    const blocked = await call(path, {})
    assert.equal(blocked.status, 404, path)
    assert.equal(JSON.parse(blocked.text).error, '此功能暂不可用')
    assert.equal((await call(path)).status, 404, path)
  }
  for (let i = 0; i < 20; i++) assert.equal((await call('/api/auth/register', {})).status, 400)
  const limited = await call('/api/auth/register', {})
  assert.equal(limited.status, 429)
  assert.equal(JSON.parse(limited.text).error, '请求过于频繁，请稍后再试')
  assert.equal((await call('/healthz')).status, 200)
})

test('体验版采访、校准、草稿箱、双账号发布与签收，内部 A2A 可自动交付', async t => {
  const { account } = await instance(t)
  const seller = await account(), buyer = await account()
  assert.equal((await seller('settings')).privacy.localOnly, false)
  const blocked = await seller('settings', { memory: { persome: true } }, 403)
  assert.equal(blocked.error, '此功能暂不可用')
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

test('体验站只对登录买家交付一次判断，作者源包不可下载，模拟订单可核验', async t => {
  const { call, account } = await instance(t)
  assert.equal((await call('/api/skills/call-preview', {})).status, 401)
  const seller = await account(), buyer = await account()
  const item = await publishCall(seller)
  assert.equal(item.canExecute, true)
  const listing = 'skills/' + item.id
  assert.doesNotMatch(JSON.stringify(await buyer(listing)), /113元|SKILL\.md|criteria\.json/)
  const order = await buyer(listing + '/buy', await quoteCall(buyer, item))
  const path = 'skill-orders/' + order.id
  assert.equal(order.status, 'delivered')
  assert.match(order.delivery.text, /主管复核/)
  await buyer(listing + '/file', undefined, 403)
  await buyer(path + '/accept', acceptCall(order))
  const proof = await buyer(path + '/verify')
  assert(proof.releaseVerified && proof.executionVerified)
  assert.equal(proof.state.remaining, 0)
})

test('线上采访只允许本人确认并带对话凭证后发送最近对话与本轮目标，网页与导出不携带配置或推理内容', async t => {
  const marker = randomUUID(), reasoning = randomUUID()
  const seen = []
  const ask = openGlm({ ZHIPU_API_KEY: marker }, { request: async (url, options) => {
    seen.push({ url, options })
    return Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant',
      content: '你提到审核一笔退货申请。审核这笔退货申请时，最先引起你注意的是什么？', reasoning_content: reasoning } }] })
  } })
  const { call, account } = await instance(t, ask)
  const alice = await account(), bob = await account()
  const opening = '上周我审核一笔退货申请，顾客希望尽快处理小额商品退货。' + '甲'.repeat(300) + '未发送的结尾'
  const iv = await alice('interviews', { type: 'open', opening })
  const path = 'interviews/' + iv.id + '/question'
  const body = { confirmed: true, turnVersion: iv.turnVersion, cloudConsent: GLM, conversation: iv.conversation }
  assert.match(iv.conversation, /^[\w-]{43}$/)
  assert.equal(iv.thread, undefined, '线程编号不下发')
  assert.deepEqual(iv.cloudAI, { available: true, eligible: true, engine: GLM })
  assert.equal(iv.localAI, undefined)
  await bob(path, body, 404)
  await alice(path, { confirmed: true, turnVersion: iv.turnVersion, conversation: iv.conversation }, 400)
  await alice(path, { ...body, conversation: undefined }, 400)
  const other = await alice('interviews', { type: 'open', opening: '另一次对话：我审核过一笔小额退货。' })
  await alice(path, { ...body, conversation: other.conversation }, 409)
  await alice('interviews/' + iv.id + '/answer', { type: 'text', text: '串到别的对话', turnVersion: iv.turnVersion, conversation: other.conversation }, 409)
  await alice(path, { ...body, confirmed: false }, 400)
  await alice(path, { ...body, model: GLM }, 400)
  await alice(path, { ...body, turnVersion: iv.turnVersion + 1 }, 409)
  assert.equal((await call('/api/' + path, body)).status, 401)
  for (const text of [opening + ' contact@example.invalid', opening + ' 这是秘钥', opening + ' 这是我的电话：13000000000']) {
    const item = await alice('interviews', { type: 'open', opening: text })
    assert.equal(item.cloudAI.eligible, false)
    await alice('interviews/' + item.id + '/question', { ...body, turnVersion: item.turnVersion, conversation: item.conversation }, 409)
  }
  const memo = await alice('memories', { text: '遇到报表需求，我会先看有没有真正使用的人。', confirmed: true })
  const privateIv = await alice('interviews', { type: 'memory', memoryId: memo.id })
  assert.equal(privateIv.cloudAI, undefined)
  await alice('interviews/' + privateIv.id + '/question', { ...body, turnVersion: privateIv.turnVersion, conversation: privateIv.conversation }, 409)
  assert.equal(seen.length, 0)
  const answer = await alice(path, body)
  assert.ok(answer.changed)
  assert.equal(answer.interview.turns.at(-1).engine, GLM)
  assert.equal(answer.interview.turns.at(-1).text, '你提到审核一笔退货申请。审核这笔退货申请时，最先引起你注意的是什么？', '智谱写出整句回应：先接话，再提问')
  assert.deepEqual(answer.interview.slots, iv.slots)
  await alice(path, body, 409)
  assert.equal(seen.length, 1)
  const [{ url, options }] = seen
  assert.equal(url, 'https://open.bigmodel.cn/api/paas/v4/chat/completions')
  assert.equal(options.redirect, 'error')
  assert.ok(options.headers.Authorization === 'Bearer ' + marker)
  const payload = JSON.parse(options.body)
  assert.equal(payload.model, 'glm-5.3-flash')
  assert.equal(payload.messages.length, 2)
  assert.match(payload.messages[0].content, /本轮目标：了解最先注意到的事实或信号/)
  assert.deepEqual(payload.messages[1], { role: 'user', content: opening })
  assert.equal(payload.thinking.type, 'enabled')
  assert.equal(payload.reasoning_effort, 'low')
  assert.equal(payload.max_tokens, 1024)
  assert.ok(!options.body.includes(iv.id) && !options.body.includes(marker))
  for (const response of [iv, answer, await alice('export'), await call('/'), await call('/views/market.js')]) {
    assert.ok(!JSON.stringify(response).includes(marker) && !JSON.stringify(response).includes(reasoning))
  }
})

test('英文开场识别为英文对话，智谱只用英文回复，夹带中文时重写一次仍不合规则保留英文规则问题', async t => {
  const opening = 'I reviewed a refund request when the customer called about a duplicate charge.'
  const reply = 'You mentioned "a duplicate charge". What did you notice first?'
  const sent = []
  const ask = openGlm({ ZHIPU_API_KEY: randomUUID() }, { request: async (_, options) => {
    sent.push(JSON.parse(options.body).messages)
    const content = sent.length === 1 ? reply : '你提到 duplicate charge. What did you notice first?'
    return Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }] })
  } })
  const { account } = await instance(t, ask)
  const alice = await account()
  const chat = { type: 'open', opening, language: 'zh' }
  const turn = async () => {
    const iv = await alice('interviews', chat)
    assert.equal(iv.language, 'en', '按开场这句话识别语言，不按界面语言')
    return alice('interviews/' + iv.id + '/question', { confirmed: true, turnVersion: iv.turnVersion, cloudConsent: GLM, conversation: iv.conversation })
  }
  assert.equal((await turn()).interview.turns.at(-1).text, reply)
  assert.match(sent[0][0].content, /Goal for this turn: Ask what detail or signal they noticed first/)
  assert.match(sent[0][0].content, /Reply in English only/)
  assert.deepEqual(sent[0][1], { role: 'user', content: opening })
  const fallback = await turn()
  assert.equal(sent.length, 3, '夹带中文时重写一次')
  assert.equal(fallback.changed, false)
  assert.match(fallback.interview.turns.at(-1).text, /What did you notice first\?$/)
  assert.equal((await alice('interviews', { ...chat, opening: opening + ' My password is private.' })).cloudAI.eligible, false)
})

test('临时体验站 · 可配对逐单审批，不能创建代签或开放本机授权接口',async t=>{
  const {call,account}=await instance(t)
  const buyer=await account()
  const installer=await call('/praxis-shop.mjs')
  assert.equal(installer.status,200)
  assert(installer.text.includes("const packaged = '"+origin+"'"))
  const headers={host,origin,Authorization:'Bearer shop_'+randomBytes(32).toString('hex'),Accept:'application/json, text/event-stream'}
  const paired=await call('/mcp/shop',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'praxis_connect',arguments:{}}},headers)
  assert.equal(paired.status,200)
  const {code,website}=JSON.parse(paired.text).result.structuredContent
  assert.equal(website,origin+'/#/agents')
  assert.equal((await buyer('shop/dashboard')).settings.automatic,false)
  await buyer('shop/connect',{...terms,code},400)
  const p=await buyer('shop/connect',{...terms,code,files:0,calls:0,perOrder:0,feeCount:0})
  assert.equal(p.delegate,null)
  await buyer('shop/'+p.id+'/prepare',{},404)
  await buyer('shop/'+p.id+'/check',{},404)
})
