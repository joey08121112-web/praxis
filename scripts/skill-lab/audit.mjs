// 只报告观察结果。修复后下面的“风险出现”应变为 false，不能把缺陷锁成应有行为。
import { interview } from './fixture.mjs'
import { spec } from './lifecycle.mjs'
import { validate } from '../../apps/inbox/src/drafts.mjs'
import { toInboxDraft } from '../../packages/interview/index.mjs'
import { exchangeOrders } from '../../apps/studio/src/exchange/orders.mjs'
import { handleRpc } from '../../apps/studio/src/exchange/a2a.mjs'

const observed = {}
async function exercise(fn, links) {
  const ctx = await interview({ links })
  try { await fn(ctx.svc, ctx.id, ctx.store) } finally { ctx.store.close() }
}
function match(svc, id) {
  for (let i = 0; i < 2; i++) {
    const { scenario, ticket } = svc.nextScenario(id)
    svc.calibrate(id, { scenario, ticket, verdict: 'match' })
  }
}
function custom(svc, id, scenario, verdict, own) {
  const { ticket } = svc.nextScenario(id, { scenario, contentRevision: svc.capability(id).contentRevision })
  svc.calibrate(id, { scenario, ticket, verdict, own })
}
const change = (svc, id) => svc.editField(id, 'logic', spec.logic(120).split('。').filter(Boolean))
await exercise((svc, id) => {
  const repeat = () => custom(svc, id, '凭证齐全，商品金额60元', 'match')
  repeat()
  try { repeat() } catch (e) { if (e.code !== 409) throw e }
  observed.duplicateCounts = svc.capability(id).check.canSell
})
await exercise((svc, id) => {
  match(svc, id)
  const edited = change(svc, id)
  observed.afterEdit = { status: edited.status, matches: edited.check.matched, canSell: edited.check.canSell }
})
await exercise((svc, id) => {
  match(svc, id)
  custom(svc, id, '凭证齐全，商品金额105元，有促销标识', 'differ', '本次先核对促销条款')
  const updated = svc.resolve(id, 2, true)
  observed.afterException = { matches: updated.check.matched, canSell: updated.check.canSell }
})
const sent = { draftId: 'synthetic', check: { publicationAllowed: false } }
let finish
await exercise(async (svc, id) => {
  match(svc, id)
  svc.setScope(id, 'sale')
  const pending = svc.submit(id, { confirmed: true })
  try { svc.setScope(id, 'private') } finally { finish?.(sent) }
  try { await pending } catch (error) { if (error.code !== 409 && error.code !== 403) throw error }
  const result = svc.capability(id)
  observed.publishedAfterRevocation = result.scope === 'private' && result.status === 'published' && !!result.listing
}, { submitDraft: () => new Promise(resolve => { finish = resolve }) })
await exercise(async (svc, id, store) => {
  match(svc, id)
  svc.setScope(id, 'sale')
  const item = await svc.submit(id, { confirmed: true })
  const buyer = exchangeOrders(store, 'demo-buyer', 'did:demo:buyer', () => new Date().toISOString(), () => false)
  const passport = item.listing.passport
  const quote = buyer.quote('cap-' + id, { passport, maxPrice: 2 })
  const shared = buyer.buy('cap-' + id, { quoteId: quote.id, passport, problem: '演练退货问题', confirmed: true }, () => 2)
  const dispatch = await handleRpc(store.exchange, { id: 'demo-buyer', client: 'studio', permission: 'buyer_agent' }, {
    jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { messageId: 'lab-dispatch',
      role: 'ROLE_USER', taskId: quote.id, contextId: quote.contextId, parts: [{ data: { action: 'dispatch', orderId: shared.id } }] } }
  }, '1.0', () => new Date().toISOString(), async () => {})
  if (dispatch.error) throw Error(dispatch.error.message)
  const sharedBefore = svc.draftDelivery(shared.id).text
  const order = svc.demoOrder(id)
  const before = svc.draftDelivery(order.id).text
  // 模板的第一条逻辑会进入示例推演。调换次序使原版与新版交付显式不同。
  svc.editField(id, 'logic', ['模拟审批规则已变更，先交由专人复核'])
  observed.orderDraftDrift = before !== svc.draftDelivery(order.id).text
  observed.sharedOrderDraftDrift = sharedBefore !== svc.draftDelivery(shared.id).text
  observed.inboxAllowsFieldExport = validate({ ...toInboxDraft(item), examples: [{}] }).canRequestExport
}, { submitDraft: async () => sent })
console.log(JSON.stringify(observed, null, 2))
