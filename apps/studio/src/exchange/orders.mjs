import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as equal } from 'node:util'
import { z } from 'zod'
import { amount, inputDigest, nonce, reportDigest, termsDigest, verifyInput, verifyReceipt, verifyExecution, verifyPublication, verifyMarketItem } from '../../../../packages/exchange/commitments.mjs'
import { QUOTE_MS, verifyLocalReceipt } from '../../../../packages/exchange/messages.mjs'
import { CHAIN } from '../ledger.mjs'
import { settle, orderProof, registerVersion, verifierFor } from './settlement.mjs'
import { certifyExecution, ensureAttestor } from './attestor.mjs'
import { marketFacts, supportsSkill } from './call-runtime.mjs'
import { lookup, present, hash, text, withdraw } from './catalog.mjs'
import { must, parse } from '../errors.mjs'
import { packOrder, unseal } from './vault.mjs'
import { atomic } from './db.mjs'
import { WASM_SHA256 } from '../../../../packages/exchange/local-vm.mjs'

export { QUOTE_MS }
export const quoteInput = z.strictObject({ passport: hash, maxPrice: z.number().int().min(1).max(1000) })
const purchaseInput = z.strictObject({
  quoteId: z.uuid(), passport: hash, confirmed: z.literal(true), problem: text(4, 400),
  shareWithAgent: z.boolean().optional(), facts: z.record(z.string(), z.unknown()).optional()
})
const deliveryInput = z.strictObject({ text: text(10, 2000) })
const acceptInput = z.strictObject({ reportHash: hash, confirmed: z.literal(true), receipt: z.string().length(88).optional() })
const refundInput = z.strictObject({ reason: text(2, 300) })
const revokeInput = z.strictObject({ passport: hash, confirmed: z.literal(true) })
const expiryInput = z.strictObject({ confirmed: z.literal(true) })
const expired = (o, at) => Date.parse(at) >= Date.parse(o.escrow.deadline)
// 1.2 合约在验收期限后把托管结算给作者。1.0 / 1.1 下的订单按原规则逾期退回买家。
export const releasesOnTimeout = o => (o.escrow.wasmSha256 ?? WASM_SHA256) === WASM_SHA256

// 共用交易的写路径只在同步事务中运行。先查调用者，再解析订单，不暴露其他租户编号是否存在。
export function quote(db, actor, id, body, at, skillEnabled = true, skillModel) {
  const { passport, maxPrice } = parse(quoteInput, body, '请提供当前凭证和本次预算')
  const row = lookup(db, id)
  must(row, '没有找到这项能力', 404)
  must(row.seller !== actor.id, '不能购买自己的能力')
  const item = present(row, actor.id, verifierFor(db))
  if (item.terms.skill) {
    must(skillEnabled && supportsSkill(item.terms.skill, skillModel), '本版执行服务暂不可用', 503)
    ensureAttestor(db, item.terms.skill.verifier)
  }
  must(passport === row.passport && item.price <= maxPrice, '价格或版本已变化，或超出预算，请重新询价')
  const now = Date.parse(at)
  // 清理没有关联资金的旧咨询，保留七天供重试。端上重复投递不能创建付款。
  db.prepare(`DELETE FROM venue.tasks WHERE expires<? AND NOT EXISTS
    (SELECT 1 FROM venue.orders WHERE task=tasks.id)`).run(now - 7 * 86400_000)
  must(db.prepare(`SELECT count(*) AS n FROM venue.tasks t WHERE buyer=? AND expires>? AND canceled=0
    AND NOT EXISTS (SELECT 1 FROM venue.orders WHERE task=t.id)`).get(actor.id, now).n < 60, '有效报价过多，请稍后再试', 429)
  const q = {
    id: randomUUID(), contextId: randomUUID(), item, price: item.price, umec: amount(item.price),
    clientName: actor.name, agent: actor.client !== 'studio', createdAt: at, expires: now + QUOTE_MS,
    license: 'single_use', calls: item.terms.skill?.uses ?? 1, settlement: 'local', requiresConfirmation: true
  }
  db.prepare('INSERT INTO venue.tasks(id,context,buyer,client,seller,item,passport,expires,quote) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(q.id, q.contextId, actor.id, actor.client, row.seller, id, passport, q.expires, JSON.stringify(q))
  return q
}
export function readTask(db, taskId, buyer, client) {
  const row = db.prepare('SELECT * FROM venue.tasks WHERE id=? AND buyer=?').get(taskId, buyer)
  must(row && (client === undefined || row.client === client), '任务不存在', 404)
  return row
}
export function taskOrder(db, taskId) {
  const row = db.prepare('SELECT * FROM venue.orders WHERE task=?').get(taskId)
  return row ? unpack(db, row) : null
}
export function readQuote(db, t) {
  const q = JSON.parse(t.quote)
  must(q.id === t.id && q.contextId === t.context && q.agent === (t.client !== 'studio') && q.expires === t.expires &&
    q.item.id === t.item && q.item.passport.hash === t.passport && q.price === q.item.price && q.umec === amount(q.price) &&
    q.license === 'single_use' && q.calls === (q.item.terms.skill?.uses ?? 1) && verifyMarketItem(q.item, verifierFor(db)), '报价与原发布条款不符')
  return q
}
export function quoteView(db, userId, taskId, at) {
  const t = readTask(db, taskId, userId)
  const o = taskOrder(db, t.id)
  const expired = t.expires <= Date.parse(at) || lookup(db, t.item)?.passport !== t.passport
  return { ...readQuote(db, t), orderId: o?.id, invalid: !o && (!!t.canceled || expired) }
}
export function record(o, text, at, credit) {
  o.updatedAt = at
  o.events.push({ at, text, ...(credit ? { credit } : {}) })
}
function unpack(db, row) {
  const o = unseal(db, 'order', row.body)
  if (o.terms.skill) must(verifyPublication(o.terms, verifierFor(db)), '订单执行方与本机合约不一致')
  must(o.parties.buyer === row.buyer && o.parties.seller === row.seller &&
    o.id === row.id && o.taskId === row.task && o.status === row.status && o.item.id === row.item &&
    verifyInput(receipt(o)) && Boolean(o.delivery) === (['delivered', 'completed'].includes(o.status) || (o.status === 'refunded' && !!o.delivery)),
    '订单校验未通过')
  if (o.delivery) must(verifyReceipt(receipt(o)), '交付校验未通过')
  return o
}
export function receipt(o) {
  const { inputSalt, reportSalt, terms, parties, claimedBy, clientName, ...order } = o
  return { terms, order, inputSalt, reportSalt }
}
export function asParty(o, side) {
  const { inputSalt, reportSalt, terms, events, parties, claimedBy, clientName, ...view } = o
  if (side === 'sell' && (!o.dispatched || (o.execution === 'skill' && !o.escrow.claimedAt))) {
    delete view.problem
    delete view.facts
  }
  // 已退款的市场按次单仍能核验资金流向，旧订单入口也不再返回结果。
  if (o.status === 'refunded' && o.item.skillId) delete view.delivery
  const direction = side === 'buy' ? 'buyer' : 'seller'
  return { ...view, side, ...(view.shared ? { releasesOnTimeout: releasesOnTimeout(o) } : {}), ...(side === 'buy' ? { clientName } : {}), counterparty: side === 'buy' ? o.item.author : o.buyerDid,
    events: events.map(({ credit, ...e }) => credit?.[direction] ? { ...e, amount: credit[direction] } : e) }
}
export function partyOrder(db, user, id) {
  const row = db.prepare('SELECT * FROM venue.orders WHERE id=? AND (buyer=? OR seller=?)').get(id, user, user)
  if (!row) return null
  return { side: row.buyer === user ? 'buy' : 'sell', o: unpack(db, row) }
}
export function saveOrder(db, o, previous) {
  const result = db.prepare('UPDATE venue.orders SET status=?,updated=?,body=? WHERE id=? AND status=?')
    .run(o.status, o.updatedAt, packOrder(db, o), o.id, previous)
  must(result.changes === 1, '订单已发生变化，请刷新')
}
export function claim(db, o, at) {
  must(o.status === 'escrow' && o.dispatched, '等待买家交接任务')
  must(Date.parse(at) < Date.parse(o.escrow.deadline), '任务已过期，请办理退款')
  if (!o.escrow.claimedAt) settle(db, o, 'claim', at)
}
export function deliver(db, o, data, at, via) {
  must(o.execution !== 'skill' && via !== 'skill', '此订单只能由已授权的 Skill 执行')
  const { text: value } = parse(deliveryInput, data, '请提供 10–2000 字的脱敏交付内容')
  must(o.status === 'escrow', '订单已交付或已关闭')
  claim(db, o, at)
  finishDelivery(db, o, value, at, via)
}

// 无外部文本参数。领取、按封存包解释已付款的事实、签名、交付及订单写入在同一事务内完成。
export function executeSkill(db, o, release, at, result) {
  must(db.isTransaction && o.status === 'escrow' && o.execution === 'skill' && !o.escrow.claimedAt &&
    release.passport === o.item.passport && release.id === o.item.id && release.version === o.item.version &&
    equal(release.terms, o.terms) && verifyPublication(o.terms, verifierFor(db)), 'Skill 与已购买版本不符')
  claim(db, o, at)
  const value = result(o.terms, o.facts)
  finishDelivery(db, o, value, at, 'skill')
}
function finishDelivery(db, o, value, at, via) {
  o.reportSalt = nonce()
  o.delivery = { text: value, at, via, hash: reportDigest(o, value, o.reportSalt) }
  if (via === 'skill') {
    o.delivery.receipt = certifyExecution(db, o)
    must(verifyExecution(o, o.terms, verifierFor(db)), '本次执行签名不符')
    delete o.assistance
  }
  o.status = 'delivered'
  settle(db, o, 'deliver', at)
  record(o, via === 'skill' ? '已核验本单 Skill 版本和执行回执，等待买家验收' :
    via === 'author' ? '作者已交付，等待买家验收' : '卖方 Agent 已交付，等待买家验收', at)
  saveOrder(db, o, 'escrow')
}

export function exchangeOrders(store, user, did, clock, validGrant, skillEnabled = true, marketCall = () => false, skillModel) {
  const db = store.exchange
  const actor = { id: user, client: 'studio', name: 'Praxis Studio' }
  const all = () => db.prepare('SELECT * FROM venue.orders WHERE buyer=? OR seller=? ORDER BY updated DESC')
    .all(user, user).map(r => asParty(unpack(db, r), r.buyer === user ? 'buy' : 'sell'))
  function get(id) {
    const deal = partyOrder(db, user, id)
    must(deal, '订单不存在', 404)
    return deal
  }
  function buy(id, data, available) {
    return atomic(db, () => {
      const input = parse(purchaseInput, data, '请确认报价和 4–400 字的脱敏问题')
      const t = readTask(db, input.quoteId, user), q = readQuote(db, t)
      must(t.item === id && t.passport === input.passport, '报价与商品不符')
      must(!!input.shareWithAgent === q.agent, '请核对本次 Agent 授权')
      const prior = taskOrder(db, t.id)
      if (prior) {
        must(prior.problem === input.problem && equal(prior.facts, input.facts), '同一报价不能更改已提交的问题或条件')
        return asParty(prior, 'buy')
      }
      const at = clock()
      must(!t.canceled && t.expires > Date.parse(at), '报价已失效，请重新询价')
      must(!q.agent || validGrant(t.client), '此 Agent 授权已失效，请重新询价')
      const current = lookup(db, id)
      must(current && current.seller === t.seller && current.seller !== user && current.passport === t.passport, '商品已下架或条款已变化，请重新询价')
      const x = present(current, user, verifierFor(db))
      must(equal(q.item.terms, x.terms) && x.price === q.price && x.price <= available(), '余额不足或报价已变化')
      if (x.terms.skill) {
        must(skillEnabled && supportsSkill(x.terms.skill, skillModel), '本版执行服务暂不可用', 503)
        // A second tab can have a different quote. Recheck inside the debit transaction after replaying the original quote.
        if (x.terms.skill.uses) must(!db.prepare(`SELECT 1 FROM venue.orders o WHERE buyer=? AND item=?
          AND (status IN ('escrow','delivered') OR (status='completed' AND
            1+(SELECT count(*) FROM venue.call_uses u WHERE u.order_id=o.id) < ?)) LIMIT 1`)
          .get(user, id, x.terms.skill.uses), '已有同版套餐待处理或仍有余次，请先使用原订单')
        must(input.problem === x.terms.problem, 'Skill 只接收公开场景和已确认的结构化条件', 400)
        ensureAttestor(db, x.terms.skill.verifier)
      } else must(!input.facts, '此商品不接收 Skill 条件', 400)
      const orderId = randomUUID()
      const o = {
        id: orderId, taskId: t.id, contextId: t.context, parties: { buyer: user, seller: t.seller, client: t.client }, shared: true, simulated: true, settlement: 'local', buyerDid: did,
        status: 'escrow', price: x.price, problem: input.problem, createdAt: at, updatedAt: at, events: [],
        execution: x.execution, clientName: q.clientName, agent: q.agent, terms: x.terms, inputSalt: nonce(),
        item: { id, capId: id.slice(4), title: x.title, author: x.author, domain: x.domain, version: x.passport.version, passport: t.passport },
        escrow: { id: orderId, chain: CHAIN.id, status: 'local', expires: t.expires, publishedAt: x.listedAt }
      }
      if (x.terms.skill) {
        o.item.skill = x.terms.skill
        if (marketCall(o.item.capId)) o.item.skillId = o.item.capId
        o.facts = marketFacts(x.terms.skill, input.facts)
      }
      o.inputHash = inputDigest(o, o.inputSalt)
      settle(db, o, 'buy', at)
      record(o, '买家确认报价，本机额度进入托管', at, { buyer: -o.price })
      db.prepare('INSERT INTO venue.orders(id,task,buyer,seller,item,status,updated,body) VALUES(?,?,?,?,?,?,?,?)')
        .run(o.id, t.id, user, t.seller, id, o.status, at, packOrder(db, o))
      return asParty(o, 'buy')
    })
  }
  function change(id, role, fn) {
    return atomic(db, () => {
      const { side, o } = get(id)
      must(side === role, '当前账号不能执行此操作', 403)
      fn(o, clock())
      return asParty(o, side)
    })
  }
  function accept(id, data) {
    const { reportHash, receipt } = parse(acceptInput, data, '请确认你核对过的交付摘要')
    return change(id, 'buy', (o, at) => {
      must(o.status === 'delivered' && o.delivery.hash === reportHash, '交付内容已变更或订单已关闭')
      must(receipt === o.delivery.receipt && (!o.terms.skill || verifyExecution(o, o.terms, verifierFor(db))), '请核对本单的执行回执')
      o.status = 'completed'
      must(Date.parse(at) < Date.parse(o.escrow.deadline), '验收期限已过，请办理退款')
      settle(db, o, 'accept', at)
      record(o, '买家已签收，托管额度已结算给作者', at, { seller: o.price })
      saveOrder(db, o, 'delivered')
    })
  }
  function refund(id, data) {
    const { reason } = parse(refundInput, data, '请填写 2–300 字的脱敏退款原因')
    return change(id, 'buy', (o, at) => {
      const previous = o.status
      must(['escrow', 'delivered'].includes(previous), '订单已关闭')
      must(!(previous === 'delivered' && releasesOnTimeout(o) && expired(o, at)), '验收期限已过，托管额度归作者')
      o.status = 'refunded'
      settle(db, o, 'refund', at)
      o.refundReason = reason
      record(o, '本机托管额度已退回买家', at, { buyer: o.price })
      saveOrder(db, o, previous)
    })
  }
  function returnFunds(o, at, revoked = false) {
    const previous = o.status
    must(['escrow', 'delivered'].includes(previous), '订单已关闭')
    if (revoked) o.escrow.revokedAt = at
    else must(expired(o, at) && !(previous === 'delivered' && releasesOnTimeout(o)), '当前阶段尚未到期')
    o.status = 'refunded'
    settle(db, o, 'return_funds', at)
    o.refundReason = revoked ? '提供者撤销本版本授权' : '订单超过交付或验收期限'
    record(o, o.refundReason + '，托管额度已退回买家', at, { buyer: o.price })
    saveOrder(db, o, previous)
  }
  // 1.2 起买家在验收期限内未拒收即视为接受。合约不会自行定时发交易，由任一方触发。
  function releaseFunds(o, at) {
    must(o.status === 'delivered' && releasesOnTimeout(o) && expired(o, at), '验收期限尚未结束')
    o.status = 'completed'
    settle(db, o, 'release', at)
    record(o, '验收期限内买家未拒收，托管额度已结算给作者', at, { seller: o.price })
    saveOrder(db, o, 'delivered')
  }
  // 调用方在卖方的跨库事务中更新当前上架状态。旧版撤销不影响新版本。
  function revoke(id, data) {
    const { passport } = parse(revokeInput, data)
    const release = store.releaseHeader(passport), at = clock()
    must(release?.id === 'cap-' + id && release.passport === passport && release.terms.id === release.id &&
      release.terms.author === did && termsDigest(release.terms) === passport, '找不到这个发布版本', 404)
    registerVersion(db, release.terms, 'revoke', at)
    db.prepare('DELETE FROM venue.offers WHERE seller=? AND passport=?').run(user, passport)
    const open = db.prepare(`SELECT * FROM venue.orders WHERE seller=? AND item=? AND status IN ('escrow','delivered')
      AND json_extract(body,'$.item.passport')=?`).all(user, release.id, passport)
    for (const row of open) returnFunds(unpack(db, row), at, true)
    store.remove('release', passport)
    return { revoked: true, passport, refunded: open.length }
  }
  function exportReceipt(id) {
    const { o, side } = get(id)
    must(side === 'buy' || (o.dispatched && (o.execution !== 'skill' || o.escrow.claimedAt)), '任务尚未交接或领取', 403)
    const doc = { ...receipt(o), contract: orderProof(db, o) }
    must(verifyLocalReceipt(doc, o.terms.skill ? verifierFor(db) : undefined), '凭证与本机合约重放结果不一致')
    return doc
  }
  return {
    all, buy, accept, refund, revoke,
    // 逾期结算：交付前逾期退回买家，交付后逾期结算给作者。双方都可触发，结果由合约规则决定。
    settleExpired(id, data) {
      parse(expiryInput, data)
      return atomic(db, () => {
        const { side, o } = get(id)
        const at = clock()
        if (o.status === 'delivered' && releasesOnTimeout(o)) releaseFunds(o, at)
        else returnFunds(o, at)
        return asParty(o, side)
      })
    },
    has: id => !!partyOrder(db, user, id),
    order(id) { const { o, side } = get(id); return asParty(o, side) },
    receipt(id) {
      const doc = exportReceipt(id)
      must(!doc.order.item.skillId || doc.order.status !== 'refunded', '已退款，请使用合约核验查看结算记录', 403)
      return doc
    },
    verify(id) {
      const { contract, order } = exportReceipt(id)
      return { id, status: order.status, mode: contract.mode, wasmSha256: contract.wasmSha256,
        ...(order.item.skill ? { skill: order.item.skill, releaseVerified: true, executionVerified: !!order.delivery } : {}),
        steps: contract.calls.map(c => Object.keys(c.msg)[0]), state: contract.state,
        recipient: contract.calls.at(-1).transfers[0]?.to_address ?? null }
    },
    quote: (id, data) => atomic(db, () => quote(db, actor, id, data, clock(), skillEnabled, skillModel)),
    quoteView: taskId => quoteView(db, user, taskId, clock()),
    deliver: (id, data) => change(id, 'sell', (o, at) => deliver(db, o, data, at, 'author')),
    clear() {
      must(!db.prepare("SELECT 1 FROM venue.orders WHERE (buyer=? OR seller=?) AND status IN ('escrow','delivered')")
        .get(user, user), '请先处理所有未结束的跨用户订单')
      for (const { id } of db.prepare('SELECT id FROM venue.offers WHERE seller=?').all(user)) withdraw(db, user, id.slice(4), clock())
      db.prepare('DELETE FROM venue.tasks WHERE (seller=? OR buyer=?) AND NOT EXISTS (SELECT 1 FROM venue.orders WHERE task=tasks.id)').run(user, user)
    }
  }
}
