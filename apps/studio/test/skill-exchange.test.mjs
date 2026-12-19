import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { verifyLocalReceipt } from '../../../packages/exchange/messages.mjs'
import { verifyPublication } from '../../../packages/exchange/commitments.mjs'
import { resultView } from '../src/exchange/mcp.mjs'
import { a2a } from '../src/exchange/client.mjs'
import { openBuyer } from './protocol-client.mjs'
import { packRelease, unseal } from '../src/exchange/vault.mjs'
import { environment, buyPath, purchase, requestQuote, grant, http } from './exchange-fixture.mjs'
import { example, rule, release, preview, approve, generate, calibrate, facts, agentOrder, problem } from './skill-sale-fixture.mjs'

test('授权 Skill · 买方 Agent 锁定版本、按单执行、复验和签收，旧版不随调价和改稿漂移', async t => {
  const env = await environment(t)
  const { buyer, seller, third } = env
  const path = await example(seller)
  const item = await release(seller, path)
  const { proof, d, passport } = item
  assert.equal(proof.review.kind, 'returns')
  assert.deepEqual(proof.review.runs.map(r => r.facts.value), [null, 100, 101])
  const { agent, q, purchaseData, o, send, order } = await agentOrder(t, env, item, 'stdio')
  const s = q.terms.skill
  assert.equal(o.status, 'escrow')
  assert.equal(s.serial, 1)
  assert.equal(s.build, proof.build)
  assert.equal(s.trials, 3)
  assert.ok(verifyPublication(q.terms, proof.verifier))
  assert.equal((await seller(order)).facts, undefined)
  await seller(order + '/receipt', undefined, 403)
  await seller(order + '/deliver', { text: '尝试以普通文字代替具体版本执行' }, 409)
  await seller(order + '/draft', undefined, 409)
  await seller('trade/grants', grant('不能代领', passport), 403)
  await seller(path + '/demo-order', {}, 409)
  await third(order, undefined, 404)
  await buyer(buyPath(item), { ...purchaseData, facts: { ...facts, value: 90 } }, 409)
  await agent('dispatch_task', { ...send, passport: undefined }, true)
  await agent('dispatch_task', { ...send, inputHash: 'f'.repeat(64) }, true)
  await agent('dispatch_task', { ...send, passport: 'f'.repeat(64) }, true)
  assert.equal((await buyer(order)).escrow.remaining, 1)
  const repriced = await seller(path + '/price', { price: 40, passport })
  assert.notEqual(repriced.passport.hash, passport)
  assert.deepEqual(repriced.listing.skill, s)
  await seller(path + '/edit', { field: 'logic', value: rule(120) })
  await seller(path + '/scope', { scope: 'private' })
  const next = await release(seller, path)
  assert.notEqual(next.cap.listing.skill.build, s.build)
  assert.equal(next.cap.listing.skill.serial, 2)
  await env.restartStudio()
  const r = await agent('dispatch_task', send)
  assert.equal(r.orderState, 'delivered')
  assert.match(r.report, /主管复核/)
  assert.ok(r.skillVerification.execution && r.skillVerification.passportPinned && r.skillVerification.inputPinned)
  assert.equal((await agent('dispatch_task', send)).reportHash, r.reportHash)
  assert.equal((await buyer(order)).events.length, 3)
  const newer = await buyer(buyPath(next), purchase(await requestQuote(buyer, next), { facts, problem }))
  assert.match(newer.delivery.text, /快速复核/)
  const accept = { confirmed: true, reportHash: r.reportHash }
  await buyer(order + '/accept', accept, 409)
  await buyer(order + '/accept', { ...accept, receipt: newer.delivery.receipt }, 409)
  await buyer(order + '/accept', { ...accept, receipt: r.skillVerification.receipt })
  await buyer(order + '/accept', { ...accept, receipt: r.skillVerification.receipt }, 409)
  assert.equal((await seller('wallet')).earned, item.price)
  const doc = await buyer(order + '/receipt')
  assert.ok(verifyLocalReceipt(doc, proof.verifier))
  assert.equal(doc.contract.state.phase, 'completed')
  assert.deepEqual((await buyer(order + '/verify')).steps, ['publish', 'buy', 'claim', 'deliver', 'accept'])
  assert.ok(!verifyLocalReceipt(doc, 'wrong'))
  for (const change of [
    x => { x.order.facts.value++ }, x => { x.terms.skill.serial++ }, x => { x.terms.skill.executor = '0'.repeat(64) },
    x => { x.order.delivery.receipt = newer.delivery.receipt }, x => { x.order.delivery.text += '变更' },
    x => { x.terms.certificate = '' }, x => { x.contract.calls[2].msg.claim.skill.build = 'a'.repeat(64) }
  ]) {
    const bad = structuredClone(doc)
    change(bad)
    assert.equal(verifyLocalReceipt(bad), false)
  }
  const exposed = JSON.stringify([q, r, doc, await buyer('market')])
  assert.doesNotMatch(exposed, /ZEBRA|skill-build|SKILL\.md|criteria\.json|金额不超过|先核对订单对应/)
  assert.ok(!exposed.includes(d.versionId))
})

test('出售授权 · 私有批准、其他账号、换包、改价、过期确认及客户端自报验证均无效', async t => {
  let now = Date.now()
  const { origin, seller, third, buyer } = await environment(t, { clock: () => new Date(now).toISOString() })
  const path = await example(seller)
  const s = path + '/skill', show = s + '/sale-preview', publish = s + '/publish'
  const d = await generate(seller, path)
  const data = preview(d.versionId)
  await seller(show, data, 409)
  await calibrate(seller, path)
  const { token } = await http(origin)('auth/login', seller.credentials)
  const another = http(origin, token)
  await third(show, data, 404)
  await seller(show, { ...data, checks: 100 }, 400)
  const p = await seller(show, data)
  const confirmation = approve(p)
  await seller(publish, { reviewId: p.reviewId, confirmed: true }, 400)
  await seller(publish, { ...confirmation, verified: false }, 400)
  await seller(publish, { ...confirmation, authorizeSale: false }, 400)
  await seller(publish, { ...confirmation, price: 50 }, 400)
  await seller(publish, { ...confirmation, build: 'f'.repeat(64) }, 409)
  await seller(publish, { ...confirmation, versionId: randomUUID() }, 409)
  await another(publish, confirmation, 409)
  await seller(path + '/submit', { confirmed: true, price: 35, publication: { ...data.publication, execution: { mode: 'skill' } } }, 400)
  assert.equal((await seller('agent-drafts')).drafts.length, 0)
  assert.ok(!(await buyer('market')).items.some(x => x.title === data.publication.title))
  const changed = await generate(another, path, false)
  await seller(publish, confirmation, 409)
  await seller(show, data, 409)
  const last = await seller(show, preview(changed.versionId))
  now += 601_000
  await seller(publish, approve(last), 409)
  assert.equal((await seller(path)).scope, 'private')
  assert.equal((await seller(s)).state, 'active')
})

test('Skill 执行服务暂不可用时不消耗许可、不允许人工接单，恢复后只执行一次', async t => {
  const env = await environment(t)
  const { seller, buyer, studioData, origin } = env
  const x = await release(seller, await example(seller))
  const { order, o, send, g } = await agentOrder(t, env, x, 'stdio')
  const file = join(studioData, 'skill-attestor.key')
  assert.equal(statSync(file).mode & 0o777, 0o600)
  renameSync(file, file + '.disabled')
  await env.restartStudio()
  const agent = await openBuyer(t, origin, g.token, 'http')
  const refused = await agent('dispatch_task', send)
  assert.equal(refused.orderState, 'escrow')
  assert.equal(refused.skillVerification.execution, false)
  assert.equal((await buyer(order)).escrow.remaining, 1)
  assert.equal((await seller(order)).facts, undefined)
  assert.equal((await seller(order)).problem, undefined)
  await seller(order + '/receipt', undefined, 403)
  await seller(order + '/deliver', { text: '我来手工写一段判断代为签收' }, 409)
  await buyer('market/' + x.itemId + '/quote', { passport: x.passport, maxPrice: 35 }, 503)
  renameSync(file + '.disabled', file)
  const reports = await Promise.all([agent('dispatch_task', send), agent('dispatch_task', send)])
  assert.equal(reports[0].orderState, 'delivered')
  assert.equal(reports[0].reportHash, reports[1].reportHash)
  const task = await (await a2a(origin, g.token)).get(o.taskId)
  assert.equal(resultView(task, send).skillVerification.execution, true)
  for (const change of [
    x => { x.artifacts[0].parts[0].data.via = 'author' }, x => { delete x.artifacts[0].parts[0].data.receipt },
    x => { x.metadata.buyerDid = 'did:praxis:other' }, x => { delete x.artifacts },
    x => { x.metadata.terms.skill.validation = 'f'.repeat(64) }, x => { x.metadata.terms.execution = 'manual' },
    x => { x.id = randomUUID() }, x => { x.artifacts[0].parts[0].data.text = '已改动' }
  ]) {
    const bad = structuredClone(task)
    change(bad)
    assert.throws(() => resultView(bad, send))
  }
  const doc = await buyer(order + '/receipt')
  assert.equal(doc.contract.calls.filter(c => c.msg.claim).length, 1)
  renameSync(file, file + '.disabled')
  await buyer(order + '/refund', { reason: '本次不采纳建议' })
  assert.ok(verifyLocalReceipt(await buyer(order + '/receipt'), x.proof.verifier))
  assert.equal((await seller('wallet')).earned, 0)
})

test('Skill 执行 · 加密快照内容漂移时拒绝运行，撤销后所有本版未结算订单可退出', async t => {
  const env = await environment(t)
  const { seller, buyer, studioData } = env
  const x = await release(seller, await example(seller))
  const { agent, order, send } = await agentOrder(t, env, x)
  const db = new DatabaseSync(join(studioData, 'users', seller.user.id, 'studio.sqlite'))
  try {
    const { body } = db.prepare("SELECT body FROM docs WHERE kind='release' AND id=?").get(x.passport)
    assert.doesNotMatch(body, /ZEBRA|criteria\.json|SKILL\.md|不超过100元/)
    const record = unseal(db, 'release', body)
    record.snapshot.execution.build.files['SKILL.md'] += '版本不一致'
    db.prepare("UPDATE docs SET body=? WHERE kind='release' AND id=?").run(packRelease(db, record), x.passport)
  } finally { db.close() }
  assert.equal((await agent('dispatch_task', send)).orderState, 'escrow')
  const pending = await buyer(order)
  assert.equal(pending.assistance, 'offline')
  assert.equal(pending.delivery, undefined)
  assert.equal(pending.escrow.remaining, 1)
  const revoked = await seller(x.path + '/revoke', { passport: x.passport, confirmed: true })
  assert.equal(revoked.refunded, 1)
  assert.equal((await buyer(order)).status, 'refunded')
  assert.ok(verifyLocalReceipt(await buyer(order + '/receipt'), x.proof.verifier))
  assert.equal((await agent('dispatch_task', send)).orderState, 'refunded')
})

test('按次输入 · 不接收空白、未知、越界或额外字段，已退款的交付不再交给 Agent', async t => {
  const env = await environment(t)
  const { buyer, seller } = env
  const item = await release(seller, await example(seller))
  const q = await requestQuote(buyer, item)
  await buyer(buyPath(item), purchase(q, { facts, problem: '另一段未经确认的文字' }), 400)
  for (const bad of [undefined, { ...facts, value: -1 }, { ...facts, gate: false }, { ...facts, value: 0.2 },
    { ...facts, applies: false }, { ...facts, exception: 'unknown' }, { ...facts, override: '拒绝额外数据' }]) {
    await buyer(buyPath(item), purchase(q, { facts: bad, problem }), 400)
  }
  assert.equal((await buyer('orders')).length, 0)
  const { agent, send, order } = await agentOrder(t, env, item)
  await agent('dispatch_task', send)
  const result = await seller(item.path + '/revoke', { confirmed: true, passport: item.passport })
  assert.equal(result.refunded, 1)
  const after = await agent('get_task', { taskId: send.taskId, passport: send.passport })
  assert.equal(after.orderState, 'refunded')
  assert.equal(after.report, undefined)
  assert.equal((await buyer(order)).status, 'refunded')
})

test('下架保留已购版本，删除依赖的记忆会撤销历史报价并退还旧单', async t => {
  const env = await environment(t)
  const { seller, buyer } = env
  const memory = await seller('memories', { text: rule(100).join('。'), confirmed: true })
  const path = await example(seller, rule(100), { type: 'memory', memoryId: memory.id })
  const item = await release(seller, path)
  const { agent, order, send } = await agentOrder(t, env, item)
  const repriced = await seller(path + '/price', { price: 20, passport: item.passport })
  const newer = { ...item, price: 20, passport: repriced.passport.hash }
  const another = await buyer(buyPath(item), purchase(await requestQuote(buyer, newer), { problem, facts }))
  await seller(path + '/unlist', { passport: newer.passport })
  assert.equal((await buyer(order)).status, 'escrow')
  assert.equal((await buyer('orders/' + another.id)).status, 'delivered')
  await seller('memories/' + memory.id + '/delete', { confirmed: true })
  assert.equal((await buyer(order)).status, 'refunded')
  assert.equal((await buyer('orders/' + another.id)).status, 'refunded')
  await agent('dispatch_task', send, true)
  assert.equal((await seller('wallet')).earned, 0)
})

test('不同适配器按作者核验的方法执行，步骤模式不为缺项收费，只交付第一步', async t => {
  const { buyer, seller } = await environment(t)
  const base = { applies: true, exception: 'none' }
  for (const [kind, logic, data, expected] of [
    ['qa', ['图像模糊时重新拍摄', '图像清晰且瑕疵不超过2处时常规复核', '超过上限则加严复检'], { gate: true, value: 3 }, /加严复检/],
    ['choice', ['如果能提供重复操作记录，就先做一个样品，否则先找一位使用者访谈。'], { condition: false }, /先找一位使用者访谈/],
    ['guide', ['我一般先核对材料，再询问双方的意见并写下内部代号。'], {}, /第一步建议/]
  ]) {
    const item = await release(seller, await example(seller, logic))
    assert.equal(item.proof.review.kind, kind)
    const questionCount = item.proof.review.questions.length
    if (kind === 'guide') data.known = Array(questionCount).fill(true)
    const run = async args => buyer(buyPath(item), purchase(await requestQuote(buyer, item), { problem, facts: { ...base, ...args } }))
    const delivered = await run(data)
    assert.match(delivered.delivery.text, expected)
    assert.doesNotMatch(delivered.delivery.text, /ZEBRA|内部代号|转负责人|上限则/)
    if (kind === 'guide') {
      await buyer(buyPath(item), purchase(await requestQuote(buyer, item), {
        problem, facts: { ...base, known: Array(questionCount).fill(false) }
      }), 400)
    }
  }
})

test('作者按生成版撤销时包含各次调价，其他生成版的订单不受影响', async t => {
  const { buyer, seller } = await environment(t)
  const path = await example(seller)
  const first = await release(seller, path)
  const buy = async item => buyer(buyPath(item), purchase(await requestQuote(buyer, item), { facts, problem }))
  const a = await buy(first)
  await seller(path + '/price', { price: 23 }, 409)
  const repriced = await seller(path + '/price', { price: 23, passport: first.passport })
  const b = await buy({ ...first, price: 23, passport: repriced.passport.hash })
  await seller(path + '/edit', { field: 'logic', value: rule(120) })
  await seller(path + '/scope', { scope: 'private' })
  const next = await release(seller, path)
  const c = await buy(next)
  const revoke = { passport: first.passport, confirmed: true, build: first.proof.build }
  await seller(path + '/revoke', { ...revoke, build: next.proof.build }, 409)
  assert.equal((await seller(path + '/revoke', revoke)).refunded, 2)
  assert.equal((await buyer('orders/' + a.id)).status, 'refunded')
  assert.equal((await buyer('orders/' + b.id)).status, 'refunded')
  assert.equal((await buyer('orders/' + c.id)).status, 'delivered')
  assert.equal((await seller(path)).listing.passport, next.passport)
})
