// 在线体验版的示例技能：首次启动上架、重启不重复、带示例标记、可以托管购买并下载，本机开发模式不上架。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { sandbox } from '../scripts/sandbox.mjs'
import { randomUUID } from 'node:crypto'
import { sampleSkills, seedSampleSkills } from '../src/sample-skills.mjs'
import { openGateway } from '../src/exchange/db.mjs'
import { sampleCatalog } from '../src/samples.mjs'
import { verifyLocalReceipt } from '../../../packages/exchange/messages.mjs'

// 体验版只接受同源请求，测试按浏览器的方式带上 Origin。
async function register(origin) {
  let token
  const call = async (path, body, status = 200) => {
    const r = await fetch(origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Connection: 'close', Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const data = await r.json()
    assert.equal(r.status, status, path + ' → ' + r.status + ' ' + (data.error || ''))
    return data
  }
  token = (await call('auth/register', { username: 'test-' + randomUUID().slice(0, 9), password: randomUUID() })).token
  return call
}

async function demo(t, opts) {
  const reserved = createServer().listen(0, '127.0.0.1')
  await once(reserved, 'listening')
  const { port } = reserved.address()
  reserved.close(); await once(reserved, 'close')
  const origin = 'http://127.0.0.1:' + port
  const env = await sandbox({ demoOrigin: origin, quiet: true, fixture: false, seed: false, ...opts })
  t.after(() => env.close())
  env.demo.listen(port, '127.0.0.1')
  await once(env.demo, 'listening')
  return { env, origin }
}

test('示例技能：每份都能通过上架校验，官方示例经编译器生成技能包', () => {
  const items = sampleSkills()
  assert.equal(items.filter(x => x.build).length, sampleCatalog.length)
  for (const x of items) {
    assert.match(x.seller, /·示例$/, '卖家名带示例后缀，注册规则不允许真实账号使用')
    assert(x.title.length >= 2 && x.title.length <= 60 && x.summary.length >= 4 && x.summary.length <= 500)
    assert(x.price >= 1 && x.price <= 1000)
    if (x.build) assert.match(x.file.name, /^praxis-guide-[0-9a-f]{12}\.zip$/)
    else assert(x.text.length >= 10)
  }
  assert.deepEqual(sampleSkills().map(x => x.build?.digest), items.map(x => x.build?.digest), '编译结果确定')
})

test('在线体验版首次启动上架示例技能，再次启动不重复；买家可以托管购买、下载并核验回执', { timeout: 30000 }, async t => {
  const { env, origin } = await demo(t, { sampleSkills: true })
  const b = await register(origin)
  const { items } = await b('skills')
  const total = sampleSkills().length
  assert.equal(items.length, total)
  assert(items.every(x => x.sample && !x.mine && x.author.endsWith('·示例')))
  assert.equal(new Set(items.map(x => x.category)).size >= 6, true, '覆盖多个分类')
  assert(!JSON.stringify(items).includes('sample:'), '不暴露内部卖家编号')

  // 自己上架的技能不带示例标记。
  const own = await b('skills', { title: '我的笔记', summary: '真实用户上架的内容。', price: 10, text: '# 笔记\n\n这是一段足够长的内容。' })
  assert.equal(own.sample, false)

  const pkg = items.find(x => x.build)
  const o = await b('skills/' + pkg.id + '/buy', { confirmed: true, price: pkg.price })
  assert.equal(o.status, 'delivered')
  assert.equal(o.counterparty, pkg.author)
  const file = await b('skills/' + pkg.id + '/file')
  assert.equal(file.name, pkg.file.name)
  assert.equal(Buffer.from(file.data, 'base64').subarray(0, 2).toString(), 'PK')
  assert.equal(verifyLocalReceipt(await b('skill-orders/' + o.id + '/receipt')), true)
  const refunded = await b('skill-orders/' + o.id + '/refund', { reason: '只是体验退款' })
  assert.equal(refunded.status, 'refunded')

  // 重启时再次执行上架：交易库里已有示例，不会重复。
  const db = openGateway(env.studioData)
  try { assert.equal(seedSampleSkills(db, () => new Date().toISOString()), 0) } finally { db.close() }
  const after = (await b('skills')).items
  assert.equal(after.filter(x => x.sample).length, total, '重启后不重复上架')
})

test('本机开发和未开启的体验版不上架示例技能', { timeout: 20000 }, async t => {
  const { origin } = await demo(t, {})
  const a = await register(origin)
  assert.equal((await a('skills')).items.length, 0)
})
