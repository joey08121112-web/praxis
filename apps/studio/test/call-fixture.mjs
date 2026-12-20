import { requestQuote } from './exchange-fixture.mjs'

export const offer = { title: '售后订单分流', summary: '帮助电商客服判断一笔退货如何复核', limits: '不适用于危险品',
  category: '其他', price: 35, source: { kind: 'returns', limit: 113 } }
export const applies = { applies: true, exception: 'none' }
export const facts = { ...applies, gate: true, value: 120 }
export const authorize = p => ({ reviewId: p.reviewId, build: p.build, checked: p.runs.map(r => r.checkId), authorizeSale: true })
export async function publishCall(seller, extra = {}) {
  const preview = await seller('skills/call-preview', { ...offer, ...extra })
  return seller('skills/call-publish', authorize(preview))
}
export async function quoteCall(buyer, listing, input = facts) {
  const quote = await requestQuote(buyer, { ...listing, itemId: 'cap-' + listing.id })
  return { passport: listing.passport, quoteId: quote.id, confirmed: true, problem: listing.summary, facts: input }
}
export const acceptCall = o => ({ confirmed: true, reportHash: o.delivery.hash, receipt: o.delivery.receipt })
