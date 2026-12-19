// 全部为虚构样例，只供隔离的本机测试和重放演示。
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { grant, buyPath, purchase } from './exchange-fixture.mjs'
import { openBuyer } from './protocol-client.mjs'

export const rule = limit => ['凭证不全时补齐凭证', '凭证齐全且金额不超过' + limit + '元时进入快速复核', '超过上限则主管复核']
export const publicInfo = { title: '退货复核分流', problem: '对普通商品的退货申请选择复核通道', limits: '危险品和合同争议不适用。仅给建议，不能执行退款。' }
export const facts = { applies: true, exception: 'none', gate: true, value: 110 }
export const problem = publicInfo.problem

export async function example(call, logic = rule(100), from = { type: 'topic', title: '普通商品的退货复核' }) {
  let iv = await call('interviews', from)
  const base = 'interviews/' + iv.id
  const answers = {
    case: '虚构案例 ZEBRA-CASE，商店收到普通商品退货申请。',
    signals: '先确认凭证是否齐全。再核实商品金额。',
    logic: logic.join('。') + '。',
    basis: '虚构依据 ZEBRA-BASIS，我希望先核实凭证以便分流。',
    steps: '先核对订单对应的凭证。再确认商品类型。',
    exceptions: '危险品转负责人。合同争议交法务处理。',
    result: '虚构结果 ZEBRA-RESULT，完成了复核分流。',
    scenario: '适用于电商售后人员决定普通商品退货应该走哪一种复核通道。'
  }
  for (const [slot, text] of Object.entries(answers)) {
    if (iv.slots[slot]?.status === 'filled') continue
    assert.equal(iv.cursor.slot, slot)
    iv = await call(base + '/answer', { type: 'text', text })
  }
  assert.equal(iv.status, 'review', JSON.stringify(iv.cursor))
  const cap = await call(base + '/save', { verdict: 'accurate' })
  const path = 'capabilities/' + cap.id
  if (JSON.stringify(cap.logic) !== JSON.stringify(logic)) await call(path + '/edit', { field: 'logic', value: logic })
  return path
}
export async function calibrate(call, path) {
  for (let i = 0; i < 2; i++) {
    const { scenario, ticket } = await call(path + '/scenario')
    await call(path + '/calibrate', { scenario, ticket, verdict: 'match' })
  }
}
export async function generate(call, path, includeSteps = true) {
  const s = path + '/skill'
  const { contentRevision, grantEpoch, serial } = await call(s)
  const p = await call(s + '/preview', { contentRevision, grantEpoch, serial, options: { includeSteps, includeBasis: true } })
  assert.deepEqual(p.issues, [])
  return call(s + '/generate', { reviewId: p.reviewId, confirmed: true })
}
export const preview = (versionId, price = 35) => ({ price, versionId, publication: publicInfo })
export const approve = ({ reviewId, versionId, build }) => ({ reviewId, versionId, build, confirmed: true, verified: true, authorizeSale: true })
export async function release(seller, path, price = 35) {
  await calibrate(seller, path)
  const d = await generate(seller, path)
  const proof = await seller(path + '/skill/sale-preview', preview(d.versionId, price))
  const cap = await seller(path + '/skill/publish', approve(proof))
  assert.equal(cap.status, 'published')
  return { path, proof, d, cap, itemId: 'cap-' + cap.id, price, passport: cap.passport.hash }
}
export async function agentOrder(t, env, item, via = 'http') {
  const { buyer, origin } = env
  const g = await buyer('trade/grants', grant('本机验证买方'))
  const agent = await openBuyer(t, origin, g.token, via)
  const { itemId, passport, price } = item
  const q = await agent('request_quote', { itemId, passport, maxPrice: price, requestId: randomUUID() })
  assert.equal(q.skillVerification.publication, true)
  const purchaseData = purchase(q.quote, { problem, shareWithAgent: true, facts })
  const o = await buyer(buyPath(item), purchaseData)
  const pending = await agent('get_task', { taskId: q.taskId, passport })
  assert.equal(pending.inputHash, o.inputHash)
  const send = { taskId: q.taskId, contextId: q.contextId, orderId: pending.orderId, requestId: randomUUID(), passport, inputHash: pending.inputHash }
  return { g, agent, q, purchaseData, o, send, order: 'orders/' + o.id }
}
