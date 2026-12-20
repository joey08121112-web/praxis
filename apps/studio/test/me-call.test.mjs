// 离线沙盒实跑固定 Wasm 与一次性服务身份，交易签名为不可上链的测试占位。
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chmodSync, statSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { environment } from './exchange-fixture.mjs'
import { facts, publishCall, offer } from './call-fixture.mjs'
import { fixture, callFixture, me, buyerAddress, sellerAddress, otherAddress, publicKey } from './me-file-fixture.mjs'
import { PLAIN, skillDeployment, skillExample, testnet } from '../../../packages/exchange/testnet.mjs'
import { meExecution } from '../src/exchange/attestor.mjs'
import { setup } from '../../../scripts/me-skill-service.mjs'
import { verifyCall } from '../web/views/me-proof.js'

test('ME 按次 · 服务初始化与只读预检在临时目录中执行，重复操作保留身份，配置不符时拒绝', async t => {
  const { dir, meCalls } = callFixture(t)
  await assert.rejects(setup(dir, [], {}))
  const init = await setup(dir, ['--init'], {})
  assert.deepEqual(await setup(dir, ['--init'], {}), init)
  assert.equal(init.broadcast, false)
  assert.equal(init.admin, null)
  assert.equal(statSync(join(dir, 'studio', 'me-skill-service.key')).mode & 0o777, 0o600)
  const env = { PRAXIS_ME_SKILL_CONTRACT: meCalls.target.contract, PRAXIS_ME_SKILL_VERIFIER: init.init.verifier }
  const linked = join(dir, 'alias')
  symlinkSync(dir, linked)
  await assert.rejects(setup(linked + '/', ['--init'], {}), /目录/)
  await assert.rejects(setup(linked + '/', ['--check'], env), /目录/)
  const chain = fixture(skillDeployment(meCalls.target.contract, init.init.verifier))
  await assert.rejects(setup(dir, ['--init'], env))
  await assert.rejects(setup(dir, ['--check'], { ...env, PRAXIS_ME_SKILL_VERIFIER: skillExample.verifier }, chain))
  const result = await setup(dir, ['--check'], env, { read: chain.read, now: chain.now })
  assert(result.verified && !result.broadcast)
  assert.equal(result.verifier, init.init.verifier)
  assert.equal(chain.rows.length, 0)
})

const yes = { confirmed: true }
const prepare = (user, path, action, extra = {}, status = 200) => user(path + '/me-prepare', { ...yes, action, publicKey, ...extra }, status)
const privateData = /主管复核|快速复核|113元|120元|criteria\.json|SKILL\.md|条件明文|"facts"|"inputSalt"|"reportSalt"/
async function shop(t) {
  const chain = callFixture(t)
  const env = await environment(t, { meCalls: chain.meCalls })
  const { seller, buyer } = env
  const x = await publishCall(seller, { me })
  const listing = 'skills/' + x.id
  const request = { ...yes, price: x.price, buyer: buyerAddress, passport: x.passport, requestId: randomUUID(), facts }
  const buy = (fields = {}, status) => buyer(listing + '/buy', { ...request, ...fields }, status)
  const execute = async (user, path, action, extra) => {
    const r = await prepare(user, path, action, extra)
    assert.equal(r.contract, x.me.contract)
    assert.equal(r.sender, user === buyer ? buyerAddress : sellerAddress)
    assert.doesNotMatch(JSON.stringify(r), privateData)
    assert.equal(r.command.includes('--amount'), action === 'buy')
    chain.execute(r)
    return r
  }
  const publish = async () => {
    const r = await execute(seller, listing, 'publish')
    assert.equal(r.msg.publish.certificate, x.me.certificate)
    assert.equal((await seller(listing + '/me-sync')).status, 'listed')
  }
  const paid = async () => {
    const o = await buy(), path = 'skill-orders/' + o.id
    await execute(buyer, path, 'buy')
    assert.equal((await buyer(path + '/verify')).status, 'escrow')
    return path
  }
  const run = async path => {
    await execute(seller, path, 'claim')
    const o = await seller(path + '/execute', yes)
    assert.equal(o.status, 'running')
    assert.equal(o.escrow.remaining, 0)
    assert(o.delivery.receipt)
    assert.equal(o.delivery.text, undefined)
    return o
  }
  return { ...env, chain, x, listing, buy, execute, publish, paid, run }
}

test('ME 按次 · 草稿只允许本人关闭，未过期的签名请求和实际付款都不能被关闭', async t => {
  const { seller, buyer, third, x, listing, publish, chain, buy, execute } = await shop(t)
  const other = await publishCall(seller, { me })
  const closeOther = 'skills/' + other.id + '/call-close'
  await third(closeOther, { ...yes, commitment: other.passport }, 409)
  await seller(closeOther, { ...yes, commitment: other.passport })
  await seller('skills/' + other.id, undefined, 404)
  assert.equal((await seller('skills/mine')).selling.length, 1)
  await prepare(seller, listing, 'publish')
  await seller(listing + '/call-close', { ...yes, commitment: x.passport }, 409)
  await publish()
  await seller(listing + '/call-close', { ...yes, commitment: x.passport }, 409)

  const draft = await buy(), path = 'skill-orders/' + draft.id
  const close = { ...yes, commitment: draft.me.task }
  await third(path + '/call-close', close, 404)
  await buyer(path + '/call-close', { ...close, commitment: 'f'.repeat(64) }, 409)
  await prepare(buyer, path, 'buy')
  await buyer(path + '/call-close', close, 409)
  chain.advance(280_000)
  chain.flags.mutate = (p, d) => {
    if (p === '/status') d.result.sync_info.latest_block_height = String(Number(d.result.sync_info.latest_block_height) + 1)
  }
  await buyer(path + '/call-close', close, 409)
  chain.flags.mutate = null
  await buyer(path + '/call-close', close)
  await buyer(path, undefined, 404)
  await prepare(buyer, path, 'buy', {}, 404)
  await buy({}, 409)
  assert.equal((await buyer('skill-orders')).length, 0)
  const next = await buy({ requestId: randomUUID(), facts: { ...facts, value: 260 } })
  const nextPath = 'skill-orders/' + next.id
  assert.notEqual(next.id, draft.id)
  await execute(buyer, nextPath, 'buy')
  chain.advance(280_000)
  await buyer(nextPath + '/call-close', { ...yes, commitment: next.me.task }, 409)
  assert.equal((await buyer(nextPath)).status, 'escrow')
})

test('ME 按次 · 钱包登记前不公开，托管领取后才执行，核实交付才展示，凭回执验收', async t => {
  const { seller, buyer, third, x, listing, publish, buy, execute, chain, run, restartStudio } = await shop(t)
  const balance = (await buyer('skills')).balance
  assert.equal(x.me.status, 'pending')
  assert.notEqual(x.me.contract, PLAIN)
  assert.notEqual(x.me.contract, skillExample.contract)
  assert.equal((await buyer('skills')).items.length, 0)
  await buyer(listing, undefined, 404)
  await buy({}, 404)
  await publish()
  assert.equal((await buyer(listing)).item.me.status, 'listed')
  await prepare(buyer, listing, 'retire', {}, 403)
  await buy({ buyer: sellerAddress }, 409)
  await buy({ price: 1 }, 409)
  await buy({ facts: { ...facts, value: null } }, 400)
  await buy({ facts: { ...facts, extra: true } }, 400)
  const first = await buy(), path = 'skill-orders/' + first.id
  assert.equal(first.status, 'unpaid')
  assert.equal((await buy()).id, first.id)
  await buy({ buyer: otherAddress }, 409)
  await buy({ facts: { ...facts, value: 30 } }, 409)
  await seller(path, undefined, 404)
  await seller(path + '/execute', yes, 404)
  await buyer(path + '/execute', yes, 403)
  assert.equal((await seller('skill-orders/me-sync', {})).updated, 0)
  assert.equal((await seller('skill-orders')).length, 0)
  const payment = await execute(buyer, path, 'buy')
  assert.equal(payment.msg.buy.skill.build, x.call.build)
  assert.equal(payment.funds[0].amount, '35000000')
  // 买家关闭网页也能由卖家找回已付款订单。
  assert.equal((await seller('skill-orders/me-sync', {})).updated, 1)
  assert.equal((await seller(path)).status, 'escrow')
  await prepare(buyer, path, 'claim', {}, 403)
  await seller(path + '/execute', yes, 409)
  await third(path + '/verify', undefined, 404)
  const executed = await run(path)
  assert.equal((await buyer(path + '/verify')).delivery, null)
  await restartStudio()
  assert.deepEqual((await seller(path + '/execute', yes)).delivery, executed.delivery)
  const delivery = await execute(seller, path, 'deliver')
  assert.equal(delivery.msg.deliver.receipt, executed.delivery.receipt)
  assert.equal((await buyer(path)).delivery, null)
  chain.flags.lag = true
  await buyer(path + '/verify', undefined, 503)
  chain.flags.lag = false
  const result = await buyer(path + '/verify')
  assert.equal(result.status, 'delivered')
  assert.match(result.delivery.text, /主管复核/)
  assert.equal(result.me.state.report, result.delivery.hash)
  assert.equal(result.me.state.receipt, result.delivery.receipt)
  assert(await verifyCall(result, chain.meCalls.target))
  for (const change of [
    o => { o.facts.value = 3 }, o => { o.call.questions[0] = '不同的条件' },
    o => { o.delivery.text = '不同的结果' }, o => { o.inputProof.salt = '0'.repeat(64) },
    o => { o.me.certificate = 'x'.repeat(88) }, o => { o.me.state.receipt = o.delivery.receipt = 'A'.repeat(86) + '==' },
    o => { o.me.state.remaining = 1 }, o => { o.me.contract = PLAIN }
  ]) {
    const bad = structuredClone(result)
    change(bad)
    assert(!await verifyCall(bad, chain.meCalls.target))
  }
  assert.equal((await seller(path + '/verify')).delivery.text, undefined)
  assert.equal((await buyer(path)).delivery.text, undefined)
  await buyer(listing + '/file', undefined, 403)
  await seller(path + '/execute', yes, 409)
  await prepare(buyer, path, 'accept', { report: '0'.repeat(64) }, 409)
  await execute(buyer, path, 'accept', { report: result.delivery.hash })
  const accepted = await buyer(path + '/verify')
  assert.equal(accepted.status, 'completed')
  assert.deepEqual(accepted.me.history.map(h => h.action), ['publish','buy','claim','deliver','accept'])
  assert.equal(accepted.me.history.at(-1).recipient, sellerAddress)
  const receipt = await buyer(path + '/receipt')
  assert.equal(receipt.format, 'praxis-me-skill-v1')
  assert.doesNotMatch(JSON.stringify(receipt), privateData)
  assert.equal(receipt.certificate, x.me.certificate)
  const pub = await third('skill-orders/call-lookup', { buyer: buyerAddress, orderId: receipt.orderId })
  assert(pub.releaseVerified && pub.executionVerified)
  assert.deepEqual(pub.state, receipt.state)
  assert.equal((await buyer('skills')).balance, balance)
  assert.equal((await buyer(listing)).item.sales, 1)
  assert.equal((await buy()).id, first.id)
  const next = await buy({ requestId: randomUUID() })
  assert.notEqual(next.id, first.id)
  assert.equal(next.status, 'unpaid')
  assert.doesNotMatch(JSON.stringify(chain.rows), privateData)
})

test('ME 按次 · 缺少执行服务、节点异常、篡改交付数据时停止，原单可退款且不再展示', async t => {
  const { seller, buyer, chain, publish, paid, execute } = await shop(t)
  await publish()
  const path = await paid()
  await execute(seller, path, 'claim')
  await prepare(seller, path, 'deliver', {}, 409)
  const key = join(chain.dir, 'me-skill-service.key')
  chmodSync(key, 0o644)
  await seller(path + '/execute', yes, 503)
  chmodSync(key, 0o600)
  await seller(path + '/execute', yes)
  await execute(seller, path, 'deliver')
  chain.flags.offline = true
  await buyer(path + '/verify', undefined, 503)
  chain.flags.offline = false
  chain.flags.mutate = (p, d) => { if (d.data?.receipt) d.data.receipt = 'x'.repeat(88) }
  await buyer(path + '/verify', undefined, 503)
  assert.equal((await buyer(path)).delivery, null)
  chain.flags.mutate = null
  const delivered = await buyer(path + '/verify')
  assert(delivered.delivery.text)
  chmodSync(key, 0o644)
  await execute(buyer, path, 'refund')
  const result = await buyer(path + '/verify')
  assert.equal(result.status, 'refunded')
  assert.equal(result.delivery, null)
  assert.equal(result.me.history.at(-1).recipient, buyerAddress)
  assert.equal((await buyer('skills/mine')).bought.length, 0)
  await seller(path + '/execute', yes, 409)
  await prepare(buyer, path, 'accept', { report: delivered.delivery.hash }, 409)
})

test('ME 按次 · 下架后须先对账再清空，保护已付款但尚未同步的版本，空单不阻碍清空', async t => {
  for (const paid of [true, false]) {
    const { seller, buyer, listing, publish, buy, execute } = await shop(t)
    await publish()
    const draft = await buy(), path = 'skill-orders/' + draft.id
    if (paid) await execute(buyer, path, 'buy')
    assert.equal((await seller('skill-orders')).length, 0)
    await execute(seller, listing, 'retire')
    await seller(listing + '/me-sync')
    await seller('wipe', yes, 409)
    const synced = await seller('skill-orders/me-sync', {})
    assert.equal(synced.updated, paid ? 1 : 0)
    if (paid) {
      await seller('wipe', yes, 409)
      await execute(buyer, path, 'refund')
      assert.equal((await buyer(path + '/verify')).status, 'refunded')
    }
    assert((await seller('wipe', yes)).wiped)
  }
})

test('ME 按次 · 下架后已付款订单继续履约，验收逾期可放款，交付逾期可退款', async t => {
  for (const deliver of [true, false]) {
    const { seller, buyer, listing, chain, publish, paid, run, execute } = await shop(t)
    await publish()
    const path = await paid()
    await execute(seller, listing, 'retire')
    assert.equal((await seller(listing + '/me-sync')).status, 'retired')
    if (deliver) { await run(path); await execute(seller, path, 'deliver') }
    chain.advance(86_401_000)
    await execute(seller, path, deliver ? 'release' : 'return_funds')
    const last = await buyer(path + '/verify')
    assert.equal(last.status, deliver ? 'completed' : 'refunded')
    assert.equal(last.me.history.at(-1).recipient, deliver ? sellerAddress : buyerAddress)
  }
})

test('ME 按次 · 不信任浏览器指定的合约、签名服务、输入或错误的实例配置', async t => {
  const chain = callFixture(t), target = chain.meCalls.target
  const { seller } = await environment(t, { meCalls: chain.meCalls })
  const path = 'skills/call-preview'
  await seller(path, { ...offer, me: { ...me, contract: target.contract } }, 400)
  await seller(path, { ...offer, me: { ...me, verifier: target.verifier } }, 400)
  await seller(path, { ...offer, me, certificate: 'x' }, 400)
  chain.flags.mutate = (p, d) => { if (d.data?.verifier) d.data.verifier = skillExample.verifier }
  await seller(path, { ...offer, me }, 503)
  chain.flags.mutate = null
  assert.throws(() => meExecution(chain.dir, target.contract, skillExample.verifier).check())
  await assert.rejects(testnet({ target: { ...target, verifier: skillExample.verifier }, read: chain.read, now: chain.now }).head())
  assert.equal(chain.rows.length, 0)
})
