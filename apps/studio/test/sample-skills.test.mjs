// 在线体验版的示例技能：首次启动上架、重启不重复、带示例标记、可以托管购买并下载，本机开发模式不上架。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { sandbox } from '../scripts/sandbox.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { sampleSkills, seedSampleSkills } from '../src/sample-skills.mjs'
import { openGateway } from '../src/exchange/db.mjs'
import { sampleCatalog } from '../src/samples.mjs'
import { verifyLocalReceipt } from '../../../packages/exchange/messages.mjs'
import { sampleView, sampleAuthor, sampleEnglish } from '../web/samples.js'
import { switchLanguage } from '../web/i18n.js'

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
  const env = await sandbox({ demoOrigin: origin, quiet: true, fixture: false, seed: false, fileSales: true, ...opts })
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
    const contents = Buffer.from(x.file.data, 'base64').toString()
    assert.match(contents, /\p{Script=Han}/u)
    if (x.build) {
      assert.match(x.file.name, /^praxis-guide-[0-9a-f]{12}\.zip$/)
      assert.match(contents, /\ndescription: [A-Za-z]/)
      assert.match(contents, /"scenario": "[A-Za-z]/)
    } else {
      assert.match(x.file.name, /^[a-z0-9-]+\.md$/)
      assert.ok(contents.startsWith('# ' + sampleView({ ...x, author: x.seller }).title + '\n'))
      assert.ok(contents.includes('\n# ' + x.title + '\n'))
    }
  }
  assert.deepEqual(sampleSkills().map(x => x.build?.digest), items.map(x => x.build?.digest), '编译结果确定')
})

test('英文示例只替换公开文案；订单与商品一致，不改动同名用户内容及原始数据', () => {
  const items = sampleSkills().map(({ seller, title, summary, file }) =>
    Object.freeze({ sample: true, author: seller, title, summary, file }))
  assert.equal(sampleAuthor('constructor'), 'constructor')
  for (const item of items) {
    const view = sampleView(item)
    assert.doesNotMatch(view.title + view.summary + view.author, /\p{Script=Han}/u)
    assert.match(view.author, / · Sample$/)
    assert.equal(view.author, sampleAuthor(item.author))
    assert.equal(view.file, item.file)
    const order = { author: item.author, title: item.title }
    assert.deepEqual(sampleView(order), { author: view.author, title: view.title })
    const user = { ...item, author: 'chenmo', sample: false }
    assert.equal(sampleView(user), user)
    const userOrder = { author: 'chenmo', title: item.title }
    assert.equal(sampleView(userOrder), userOrder)
  }
  switchLanguage()
  try {
    for (const item of items) {
      assert.equal(sampleView(item), item)
      assert.equal(sampleAuthor(item.author), item.author)
      assert.doesNotMatch(sampleEnglish(item).title, /\p{Script=Han}/u)
    }
  } finally { switchLanguage() }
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
  assert.equal(createHash('sha256').update(Buffer.from(file.data, 'base64')).digest('hex'), pkg.file.sha256)
  assert.equal(verifyLocalReceipt(await b('skill-orders/' + o.id + '/receipt')), true)
  const refunded = await b('skill-orders/' + o.id + '/refund', { reason: '只是体验退款' })
  assert.equal(refunded.status, 'refunded')

  const guide = items.find(x => !x.build)
  const purchase = await b('skills/' + guide.id + '/buy', { confirmed: true, price: guide.price })
  const download = await b('skills/' + guide.id + '/file')
  const bytes = Buffer.from(download.data, 'base64')
  assert.equal(download.name, guide.file.name)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), purchase.item.file.sha256)
  assert.ok(bytes.toString().includes(sampleView(guide).title) && bytes.toString().includes(guide.title))
  assert.equal(verifyLocalReceipt(await b('skill-orders/' + purchase.id + '/receipt')), true)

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
