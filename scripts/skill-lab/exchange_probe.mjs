// 与正在开发的共享交易模块做离线契约检查。两个数据库均在内存，不连接网关、钱包或实际订单。
import assert from 'node:assert/strict'
import { publish, publicFields } from '../../apps/studio/src/exchange/catalog.mjs'
import { exchangeOrders, partyOrder } from '../../apps/studio/src/exchange/orders.mjs'
import { selectAnswer } from '../../apps/studio/src/exchange/seller.mjs'
import { privateVersion } from '../../packages/exchange/commitments.mjs'
import { fixture, interview, memoryVenue } from './fixture.mjs'
import { localTrial, spec, execute } from './lifecycle.mjs'

const { store, cap, agent, id } = await interview()
const db = memoryVenue()
try {
  const now = () => '2026-12-19T00:00:00.000Z'
  const buyer = exchangeOrders({ exchange: db }, 'demo-buyer', 'did:demo:buyer', now, () => false)
  const trial = localTrial(store, agent, id)
  const old = trial.begin(fixture, { review: trial.preview(fixture).review, confirmed: true })
  const item = 'cap-' + id
  function project(build, v) {
    // 直接调用底层序列化函数，跳过实际发布入口。额外绑定只存卖方内存库。
    const copy = { ...cap, logic: spec.logic(build.rule.limit).split('。').filter(Boolean),
      updatedAt: now(), versions: [{ v }], listing: { at: now(), price: 2 } }
    const info = publicFields(copy, { title: '退货审核演习', problem: '选择退货审核通道',
      limits: '只提供演习建议', execution: { mode: 'manual' } })
    publish(db, store, 'demo-seller', 'did:demo:seller', copy, info)
    store.put('lab-binding', copy.listing.passport, { artifact: build.artifact })
    return copy.listing.passport
  }
  const passport = project(old, 1)
  const ask = () => buyer.quote(item, { passport, maxPrice: 2 })
  const first = ask(), unused = ask()
  assert.doesNotMatch(JSON.stringify(first), /ZEBRA|凭证不全|100元/)
  const buy = q => buyer.buy(item, { quoteId: q.id, passport, confirmed: true, problem: '演习退货复核分流' }, () => 2)
  const order = buy(first)
  assert.equal(partyOrder(db, 'demo-outsider', order.id), null)
  const candidate = trial.adopt({ review: trial.evaluate().review, confirmed: true })
  const latest = project(candidate, 2)
  assert.notEqual(latest, passport)
  assert.equal(buyer.quoteView(unused.id).invalid, true)
  assert.throws(() => buy(unused))
  const bound = buyer.order(order.id).item.passport
  assert.equal(bound, passport)
  const release = store.get('release', bound)
  const terms = buyer.receipt(order.id).terms
  assert.equal(terms.commitment, privateVersion(item, release.version, release.snapshot, release.salt))
  const pinned = trial.pinned(store.get('lab-binding', bound).artifact)
  const problem = { domain: 'returns', gate: true, value: 110 }
  assert.equal(execute(pinned, problem), '主管复核')
  assert.equal(execute(trial.current(), problem), '进入快速复核')
  console.log('内存演习通过。未用报价失效，旧订单绑定首版，第三方不可见，卖方私有映射能取回旧构建。')
  const rules = [{ contains: '凭证齐全', answer: '按演习规则继续复核金额。' }]
  const yes = selectAnswer(rules, '退货，凭证齐全，金额66元。')
  const unknown = selectAnswer(rules, '退货，尚未确认凭证齐全，金额66元。')
  console.log('文字匹配将肯定与未确认情形分到同一答复', !!yes && yes === unknown)
} finally {
  db.close()
  store.close()
}
