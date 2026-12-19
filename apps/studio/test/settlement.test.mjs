import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { statSync, renameSync } from 'node:fs'
import { localContract, WASM_SHA256, V1_SHA256, V1_1_SHA256, CHAIN_ID, ContractRejected } from '../../../packages/exchange/local-vm.mjs'
import { atomic } from '../src/exchange/db.mjs'
import { initContract, settle, orderProof, verifierFor } from '../src/exchange/settlement.mjs'
import { replayPlan, verifyPlan } from '../../../packages/exchange/replay.mjs'
import { versionQuery, verifyLocalReceipt, PHASE_MS } from '../../../packages/exchange/messages.mjs'
import { environment, publishExample, requestQuote, purchase, buyPath, rules, problem } from './exchange-fixture.mjs'

async function order(buyer, item) {
  const deal = await buyer(buyPath(item), purchase(await requestQuote(buyer, item)))
  return 'orders/' + deal.id
}
const paid = receipt => ({ confirmed: true, reportHash: receipt.order.delivery.hash })

test('实际 Wasm 托管与签收跨服务重启，逐条重放、篡改检测和交易载荷最小化', async t => {
  const { buyer, seller, restartStudio } = await environment(t)
  const item = await publishExample(seller, rules)
  const path = await order(buyer, item)
  const receipt = await buyer(path + '/receipt')
  assert.equal(receipt.order.status, 'delivered')
  assert.equal(receipt.contract.chainId, CHAIN_ID)
  assert.equal(receipt.contract.wasmSha256, WASM_SHA256)
  assert.equal(receipt.contract.state.price, '35000000')
  assert.equal(receipt.contract.state.remaining, 0)
  assert.equal(receipt.contract.state.phase, 'delivered')
  assert(verifyLocalReceipt(receipt))
  await restartStudio()
  assert.deepEqual(await seller(path + '/receipt'), receipt)
  assert.equal((await buyer('wallet')).held, item.price)
  await buyer(path + '/accept', paid(receipt))
  await restartStudio()
  await buyer(path + '/accept', paid(receipt), 409)
  const final = await buyer(path + '/receipt')
  assert(verifyLocalReceipt(final))
  assert.equal(final.order.escrow.phase, 'completed')
  assert.deepEqual(final.contract.calls.map(c => Object.keys(c.msg)[0]), ['publish', 'buy', 'claim', 'deliver', 'accept'])
  assert.deepEqual(final.contract.calls.at(-1).transfers, [{ to_address: final.terms.author, amount: [{ amount:'35000000', denom:'umec' }] }])
  assert.doesNotMatch(JSON.stringify(final.contract), /[\u3400-\u9fff]|password|token|email|clientName|problem|answer|salt|rules|snapshot|source|cases/i)
  assert(!JSON.stringify(final.contract).includes(final.inputSalt))
  assert(!JSON.stringify(final.contract).includes(final.reportSalt))
  for (const mutate of [
    r => r.terms.price++,
    r => { r.terms.title += '变化' },
    r => { r.order.delivery.text += '修改' },
    r => { r.order.problem += '新问题' },
    r => { r.order.status = 'refunded' },
    r => { r.order.item.author = 'did:praxis:other' },
    r => { r.contract.mode = 'chain' },
    r => { r.contract.state.remaining = 1 },
    r => { r.contract.wasmSha256 = 'a'.repeat(64) },
    r => { r.contract.calls[1].funds[0].amount = '1000000' },
    r => { r.contract.calls[4].transfers[0].to_address = r.order.buyerDid },
    r => { r.contract.calls[1].msg.buy.problem = '不该进入合约' },
    r => { r.contract.calls.splice(2,1) }
  ]) {
    const modified = structuredClone(final)
    mutate(modified)
    assert.equal(verifyLocalReceipt(modified), false)
  }
  const vm = localContract()
  vm.instantiate(final.terms.author, final.order.createdAt)
  const [publish, buy, claim, deliver, accept] = final.contract.calls
  vm.execute(publish)
  assert.equal(vm.query(versionQuery(final.terms)).license, 'single_use')
  const bad = structuredClone(buy)
  bad.msg.buy.problem = '不该进入合约'
  assert.throws(() => vm.execute(bad), ContractRejected)
  vm.execute(buy)
  assert.throws(() => vm.execute(buy), ContractRejected)
  assert.throws(() => vm.execute({ ...claim, sender: final.order.buyerDid }), ContractRejected)
  vm.execute(claim)
  assert.throws(() => vm.execute(claim), ContractRejected)
  vm.execute(deliver)
  // 宿主拒绝非预期转账后不提交 Wasm 写，正确签收仍应成功。
  assert.throws(() => vm.execute({ ...accept, transfers: [] }))
  vm.execute(accept)
  assert.throws(() => vm.execute(accept), ContractRejected)
  assert.equal((await seller('wallet')).earned, item.price)
})

test('紧急撤销仅影响对应版本。未交付和已交付两单原路退回，旧版与新版隔离', async t => {
  const { buyer, seller, third } = await environment(t)
  const item = await publishExample(seller)
  const a = await order(buyer, item), b = await order(third, item)
  const old = await buyer(a + '/receipt')
  assert(verifyLocalReceipt(old))
  assert.equal(old.contract.state.remaining, 1)
  await seller(b + '/deliver', { text: '建议用报表小范围试验核对数据频率。' })
  const next = await seller(item.path + '/price', { price: 65 })
  const updated = { ...item, price: 65, passport: next.passport.hash }
  const c = await order(buyer, updated)
  const revoke = item.path + '/revoke', req = { confirmed: true, passport: item.passport }
  await buyer(revoke, req, 404)
  await seller(revoke, { ...req, confirmed: false }, 400)
  const result = await seller(revoke, req)
  assert.equal(result.refunded, 2)
  await seller(revoke, req, 404)
  await seller(a + '/deliver', { text: '撤销后应当无法再执行本次交付' }, 409)
  for (const [client, path] of [[buyer,a],[third,b]]) {
    const returned = await client(path + '/receipt')
    assert(verifyLocalReceipt(returned))
    assert.equal(returned.contract.state.phase, 'refunded')
    assert.equal(returned.contract.calls.at(-1).transfers[0].to_address, returned.order.buyerDid)
    assert(returned.contract.calls.at(-2).msg.revoke)
  }
  assert.equal((await buyer(c)).status, 'escrow')
  assert.equal((await buyer('wallet')).held, 65)
  assert.equal((await third('wallet')).balance, 1000)
  assert.equal((await seller('wallet')).incoming, 65)
  assert.equal((await requestQuote(third, updated)).price, 65)
  assert.equal((await seller(revoke, { confirmed:true, passport:updated.passport })).refunded, 1)
  assert.equal((await seller(item.path)).listing, null)
  assert(!(await buyer('market')).items.find(x => x.id === item.itemId))
  assert.equal((await buyer('wallet')).balance, 1000)
})

test('一日交付和验收窗口分别计时。未交付逾期退回买家，交付后买家未拒收则结算给作者', async t => {
  let time = Date.now()
  const { buyer, seller, third } = await environment(t, { clock: () => new Date(time).toISOString() })
  const item = await publishExample(seller)
  const a = await order(buyer, item), b = await order(buyer, item)
  const command = { confirmed: true }
  await seller(a + '/settle-expired', command, 409)
  time += 3_600_000
  const msg = { text: '建议先对三名典型客户进行一轮访谈。' }
  await seller(b + '/deliver', msg)
  const receipt = await buyer(b + '/receipt')
  time += PHASE_MS - 3_600_000
  await seller(a + '/deliver', msg, 409)
  await third(a + '/settle-expired', command, 404)
  await buyer(a + '/settle-expired', command)
  await seller(a + '/settle-expired', command, 409)
  await seller(b + '/settle-expired', command, 409)
  time += 3_600_000
  await buyer(b + '/accept', paid(receipt), 409)
  await buyer(b + '/refund', { reason: '验收期后才想拒收' }, 409)
  await third(b + '/settle-expired', command, 404)
  const released = await buyer(b + '/settle-expired', command)
  assert.equal(released.status, 'completed')
  await seller(b + '/settle-expired', command, 409)
  const ra = await buyer(a + '/receipt'), rb = await seller(b + '/receipt')
  assert(verifyLocalReceipt(ra) && verifyLocalReceipt(rb))
  assert.equal(ra.contract.calls.at(-1).transfers[0].to_address, ra.order.buyerDid)
  assert(rb.contract.calls.at(-1).msg.release)
  assert.equal(rb.contract.state.phase, 'completed')
  assert.equal(rb.contract.calls.at(-1).transfers[0].to_address, rb.order.item.author)
  const earned = (await seller('wallet')).earned
  assert(earned > 0)
  assert.equal((await buyer('wallet')).balance, 1000 - earned)
})

test('交付后的验收期限内，买家仍可拒收并全额退款', async t => {
  let time = Date.now()
  const { buyer, seller } = await environment(t, { clock: () => new Date(time).toISOString() })
  const item = await publishExample(seller)
  const a = await order(buyer, item)
  await seller(a + '/deliver', { text: '建议先对三名典型客户进行一轮访谈。' })
  time += PHASE_MS - 1000
  await buyer(a + '/settle-expired', { confirmed: true }, 409)
  await buyer(a + '/refund', { reason: '建议不适用于本次情况' })
  assert.equal((await buyer('wallet')).balance, 1000)
  assert.equal((await seller('wallet')).earned, 0)
})

test('人为触发订单表写失败，合约放款状态和账本随同回滚', async t => {
  const { buyer, seller, studioData } = await environment(t)
  const item = await publishExample(seller, rules)
  const p = await order(buyer, item)
  const before = await buyer(p + '/receipt')
  const db = new DatabaseSync(join(studioData, 'exchange.sqlite'))
  try {
    db.exec("CREATE TRIGGER fail_write BEFORE UPDATE ON orders WHEN new.status='completed' BEGIN SELECT RAISE(ABORT,'failure'); END")
    await buyer(p + '/accept', paid(before), 500)
    assert.deepEqual(await seller(p + '/receipt'), before)
    assert.equal((await buyer('wallet')).held, item.price)
    assert.equal((await seller('wallet')).earned, 0)
    db.exec('DROP TRIGGER fail_write')
  } finally { db.close() }
  await buyer(p + '/accept', paid(before))
  assert.equal((await seller('wallet')).earned, item.price)
})

test('链下正文和自动答复按库加密。篡改路由、认证标签或交易方均不可读取', async t => {
  const { buyer, seller, third, studioData } = await environment(t)
  const item = await publishExample(seller,rules)
  const p = await order(buyer,item), id = p.split('/')[1]
  const doc = await buyer(p+'/receipt')
  assert(!JSON.stringify(doc).includes(seller.user.id))
  assert(!JSON.stringify(doc).includes(buyer.user.id))
  assert(!JSON.stringify(await seller(item.path)).includes(rules.rules[0].answer))
  const dir = join(studioData,'users',seller.user.id)
  for (const path of [join(dir,'releases.key'),join(studioData,'orders.key')]) {
    assert.equal(statSync(path).mode & 0o777, 0o600)
  }
  const db = new DatabaseSync(join(studioData,'exchange.sqlite'))
  const author = new DatabaseSync(join(dir,'studio.sqlite'))
  try {
    const row = db.prepare('SELECT * FROM orders WHERE id=?').get(id)
    assert.equal(JSON.parse(row.body).sealed.format,'aes-gcm-v1')
    const shared = JSON.stringify(['orders','offers','tasks','messages'].map(table=>db.prepare('SELECT * FROM '+table).all()))
    for (const value of [problem, rules.rules[0].answer, rules.rules[1].answer, doc.inputSalt, doc.reportSalt, '鹭鸶']) {
      assert(!shared.includes(value))
    }
    const release = author.prepare("SELECT body FROM docs WHERE kind='release' AND id=?").get(item.passport)
    assert.equal(JSON.parse(release.body).sealed.format,'aes-gcm-v1')
    assert(!release.body.includes('鹭鸶'))
    assert(!JSON.stringify(author.prepare('SELECT body FROM docs').all()).includes(rules.rules[0].answer))
    for (const tamper of [v=>{ v.execution='external' }, v=>{ v.sealed.tag=Buffer.alloc(16).toString('base64') }]) {
      const changed = JSON.parse(row.body)
      tamper(changed)
      db.prepare('UPDATE orders SET body=? WHERE id=?').run(JSON.stringify(changed),id)
      await buyer(p,undefined,500)
      db.prepare('UPDATE orders SET body=? WHERE id=?').run(row.body,id)
    }
    db.prepare('UPDATE orders SET buyer=? WHERE id=?').run(third.user.id,id)
    await third(p,undefined,409)
    db.prepare('UPDATE orders SET buyer=? WHERE id=?').run(row.buyer,id)
    assert.deepEqual(await buyer(p+'/receipt'),doc)
  } finally { author.close(); db.close() }
})

test('卖方快照密钥丢失时不以空密钥继续，买家可退款，卖家能撤销同版未完成订单', async t => {
  const { buyer, seller, studioData, restartStudio } = await environment(t)
  const item = await publishExample(seller,rules)
  const dir = join(studioData,'users',seller.user.id)
  renameSync(join(dir,'releases.key'),join(dir,'unavailable.test'))
  await restartStudio()
  const a = await order(buyer,item)
  assert.equal((await buyer(a)).assistance,'offline')
  assert.equal((await buyer(a)).delivery,undefined)
  await seller(a+'/draft',undefined,500)
  await buyer(a+'/refund',{reason:'交易取消'})
  const b = await order(buyer,item)
  const result = await seller(item.path+'/revoke',{confirmed:true,passport:item.passport})
  assert.equal(result.refunded,1)
  assert.equal((await buyer(b)).status,'refunded')
  assert.equal((await buyer('wallet')).balance,1000)
  assert(verifyLocalReceipt(await buyer(b+'/receipt')))
})

test('本地 1.0 升级 · 用原 Wasm 建立旧单，新服务保留状态，旧单按旧代码退款和离线重放', async t => {
  const { buyer, seller } = await environment(t)
  const item = await publishExample(seller)
  const path = await order(buyer, item)
  const receipt = await buyer(path + '/receipt')
  const storage = new Map()
  const old = localContract(storage, V1_SHA256)
  old.instantiate('did:praxis:studio', receipt.order.createdAt)
  assert.equal(old.query({ config: {} }).version, '1.0.0')
  for (const call of receipt.contract.calls) old.execute(call)
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec("ATTACH DATABASE ':memory:' AS venue; CREATE TABLE venue.wasm (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID")
  const put = db.prepare('INSERT INTO venue.wasm(key, value) VALUES (?,?)')
  put.run('code', Buffer.from(V1_SHA256))
  for (const [key, value] of storage) put.run(key, value)
  atomic(db, () => initContract(db))
  const key = verifierFor(db)
  assert.equal(Buffer.from(key, 'base64').length, 32)
  assert.equal(initContract(db).query({ config: {} }).version, '1.2.0')
  const o = { ...receipt.order, terms: receipt.terms }
  o.escrow.wasmSha256 = V1_SHA256
  receipt.contract = orderProof(db, o)
  assert.ok(verifyLocalReceipt(receipt))
  o.status = 'refunded'
  o.updatedAt = new Date(Date.parse(o.updatedAt) + 1000).toISOString()
  atomic(db, () => settle(db, o, 'refund', o.updatedAt))
  Object.assign(receipt.order, { status: o.status, updatedAt: o.updatedAt })
  receipt.contract = orderProof(db, o)
  assert.equal(receipt.contract.wasmSha256, V1_SHA256)
  assert.ok(verifyLocalReceipt(receipt))
  assert.equal(verifyPlan(replayPlan([receipt]))[0].phase, 'refunded')
  assert.equal(verifierFor(db), key)
})

test('本地 1.1 升级 · 保留验签公钥，1.1 下的旧单仍按原规则逾期退回买家', async t => {
  const { buyer, seller } = await environment(t)
  const item = await publishExample(seller)
  const path = await order(buyer, item)
  const receipt = await buyer(path + '/receipt')
  const storage = new Map()
  const old = localContract(storage, V1_1_SHA256)
  const key = Buffer.alloc(32, 7).toString('base64')
  old.instantiate('did:praxis:studio', receipt.order.createdAt, key)
  assert.equal(old.query({ config: {} }).version, '1.1.0')
  for (const call of receipt.contract.calls) old.execute(call)
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec("ATTACH DATABASE ':memory:' AS venue; CREATE TABLE venue.wasm (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID")
  const put = db.prepare('INSERT INTO venue.wasm(key, value) VALUES (?,?)')
  put.run('code', Buffer.from(V1_1_SHA256))
  for (const [k, value] of storage) put.run(k, value)
  atomic(db, () => initContract(db))
  assert.equal(initContract(db).query({ config: {} }).version, '1.2.0')
  assert.equal(verifierFor(db), key)
  const o = { ...receipt.order, terms: receipt.terms }
  o.escrow.wasmSha256 = V1_1_SHA256
  receipt.contract = orderProof(db, o)
  assert.ok(verifyLocalReceipt(receipt))
  o.status = 'refunded'
  o.updatedAt = new Date(Date.parse(o.updatedAt) + 1000).toISOString()
  atomic(db, () => settle(db, o, 'refund', o.updatedAt))
  Object.assign(receipt.order, { status: o.status, updatedAt: o.updatedAt })
  receipt.contract = orderProof(db, o)
  assert.equal(receipt.contract.wasmSha256, V1_1_SHA256)
  assert.ok(verifyLocalReceipt(receipt))
  assert.equal(verifyPlan(replayPlan([receipt]))[0].phase, 'refunded')
})
