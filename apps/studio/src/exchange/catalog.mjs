import { z } from 'zod'
import { draftTextAllowed } from '../../../inbox/src/privacy.mjs'
import { checkCapability } from '../../../../packages/interview/index.mjs'
import { nonce, privateVersion, termsDigest, verifyPublication } from '../../../../packages/exchange/commitments.mjs'
import { registerVersion, verifierFor } from './settlement.mjs'
import { certifyRelease } from './attestor.mjs'
import { bindSkill } from './skill-runtime.mjs'
import { atomic } from './db.mjs'
import { CHAIN } from '../ledger.mjs'
import { must, parse } from '../errors.mjs'

export const text = (min, max) => z.string().trim().min(min).max(max)
  .refine(t => t.isWellFormed() && draftTextAllowed(t.replaceAll('\n', ' ')))
export const itemId = z.string().regex(/^cap-[a-f0-9-]{36}$/)
export const hash = z.string().regex(/^[0-9a-f]{64}$/)
const rule = z.strictObject({ contains: text(1, 60), answer: text(10, 1200) })
const execution = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('manual') }),
  z.strictObject({ mode: z.literal('rules'), confirmed: z.literal(true), rules: z.array(rule).min(1).max(8) }),
  z.strictObject({ mode: z.literal('external'), confirmed: z.literal(true) })
])
const publication = z.strictObject({
  title: text(1, 100), problem: text(4, 400), limits: text(2, 300),
  execution: execution.default({ mode: 'manual' })
})
export const publishInput = z.strictObject({
  confirmed: z.literal(true), price: z.number().int().min(1).max(1000).default(2),
  cases: z.array(z.number().int().nonnegative()).max(5).default([]),
  revision: z.number().int().positive().optional(), publication: publication.optional()
})

export function publicFields(cap, supplied) {
  // 旧版仅本人可见的上架记录不能靠调价或刷新变为公开。新客户端可逐字改写公开说明。
  must(!cap.listing || cap.listing.shared || supplied, '请先核对共享范围并重新发布')
  return parse(publication, supplied ?? {
    title: cap.name, problem: cap.scenario, limits: '仅供本次任务参考，具体适用条件请向作者确认。'
  }, '请核对公开名称、场景和交付内容，并去除敏感信息')
}
export function publicationFor(store, listing) {
  const release = store.get('release', listing.passport)
  must(release && release.passport === listing.passport &&
    termsDigest(release.terms) === listing.passport && release.terms.commitment ===
    privateVersion(release.id, release.version, release.snapshot, release.salt), '原发布版本校验失败')
  const { title, problem, limits } = release.terms
  if (release.terms.execution === 'skill') {
    must(verifyPublication(release.terms, verifierFor(store.exchange)) &&
      release.terms.skill.build === listing.skill?.build, '原 Skill 发布凭证核验失败')
  }
  return { title, problem, limits, execution: release.snapshot.execution }
}
export function publish(db, store, seller, did, cap, info) {
  if (!db.isTransaction) return atomic(db, () => publish(db, store, seller, did, cap, info))
  const { title, problem, limits, execution } = info
  const { price } = cap.listing
  const at = cap.updatedAt || cap.listing.at
  const version = cap.versions.at(-1).v
  // 仅保存本版本起草交付所需的字段，不复制访谈、案例或记忆。自动交付另行白名单授权。
  const snapshot = execution.mode === 'skill' ? { execution } :
    { signals: cap.signals, logic: cap.logic, steps: cap.steps, exceptions: cap.exceptions, execution }
  const salt = nonce()
  const id = 'cap-' + cap.id
  const commitment = privateVersion(id, version, snapshot, salt)
  const terms = { id, author: did, version, price, commitment, title, problem, limits, execution: execution.mode,
    checks: cap.validations.length, matched: checkCapability(cap).matched }
  if (execution.mode === 'skill') {
    const { consent } = execution
    must(consent.item === id && consent.author === did && consent.revision === cap.contentRevision &&
      consent.matched === terms.matched && consent.checks === terms.checks, 'Skill 出售授权与当前能力不符')
    terms.skill = bindSkill(execution, verifierFor(db))
    terms.certificate = certifyRelease(db, terms)
    must(verifyPublication(terms, verifierFor(db)), '无法核验 Skill 发布凭证')
    Object.assign(cap.listing, { execution: 'skill', skill: terms.skill })
  }
  const passport = termsDigest(terms)
  withdraw(db, seller, cap.id, at)
  registerVersion(db, terms, 'publish', at)
  const changed = db.prepare(`INSERT INTO venue.offers(id,seller,passport,terms,listed) VALUES(?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET passport=excluded.passport, terms=excluded.terms, listed=excluded.listed
    WHERE offers.seller=excluded.seller`).run(id, seller, passport, JSON.stringify(terms), at)
  must(changed.changes, '发布失败，请刷新')
  store.put('release', passport, { snapshot, salt, version, id, passport, terms })
  // 已批准的自动回答仅保存于加密快照，不能随普通能力信息或公开摘要返回。
  delete cap.listing.publication
  Object.assign(cap.listing, { shared: true, passport })
}

export function withdraw(db, seller, capId, at = new Date().toISOString()) {
  const row = lookup(db, 'cap-' + capId)
  if (!row || row.seller !== seller) return
  registerVersion(db, present(row, seller).terms, 'retire', at)
  db.prepare('DELETE FROM venue.offers WHERE seller=? AND id=?').run(seller, 'cap-' + capId)
}
export function removeReleases(db, store, seller, capId) {
  const id = 'cap-' + capId
  must(!db.prepare("SELECT 1 FROM venue.orders WHERE seller=? AND item=? AND status IN ('escrow','delivered')").get(seller, id),
    '还有未结束的订单，请先下架并完成交易或退款')
  withdraw(db, seller, capId)
  for (const row of store.list('release')) if (row.id === id) {
    store.remove('release', row.passport)
  }
}

export function present(row, viewer, verifier) {
  const x = JSON.parse(row.terms)
  must(x.id === row.id && termsDigest(x) === row.passport, '能力凭证与条款不一致')
  if (x.execution === 'skill') must(verifyPublication(x, verifier), 'Skill 发布凭证与版本不符')
  const mine = row.seller === viewer
  const hash = row.passport
  return {
    id: x.id, ...(mine ? { capId: x.id.slice(4) } : {}), shared: true, mine, buyable: !mine,
    title: x.title, author: x.author, price: x.price, problem: x.problem, limits: x.limits,
    terms: x, execution: x.execution, listedAt: row.listed,
    domain: mine ? '我发布的' : '用户发布', method: '按次交付本单建议，作者保留具体判断规则。', signals: [],
    checks: x.checks, matched: x.matched, calls: row.calls ?? 0,
    validated: x.skill ? '作者核对本版 ' + x.skill.trials + ' 个试算结果，当前修订校准一致 ' + x.matched + ' 次' :
      '作者校准 ' + x.checks + ' 次，其中 ' + x.matched + ' 次一致',
    invocation: [x.skill ? 'Skill 第 ' + x.skill.serial + ' 版 · 按次执行' :
      x.execution === 'rules' ? '卖方 Agent · 条件匹配' : x.execution === 'external' ? '独立卖方 Agent' : '作者确认交付'],
    passport: { hash, short: hash.slice(0, 8) + '…' + hash.slice(-6), version: x.version, author: x.author, price: x.price,
      chain: CHAIN.id, chainName: CHAIN.name, status: 'pending' }
  }
}
const select = `SELECT f.*, (SELECT count(*) FROM venue.orders o WHERE f.id=o.item AND o.status='completed') AS calls FROM venue.offers f`
export function catalog(db, viewer) {
  const rows = db.prepare(select + ' ORDER BY listed DESC, id').all()
  if (!rows.length) return []
  const verifier = verifierFor(db)
  return rows.map(r => present(r, viewer, verifier))
}
export function lookup(db, id) {
  return db.prepare(select + ' WHERE f.id=?').get(id)
}

export const searchInput = z.strictObject({
  query: text(0, 100).default(''), maxPrice: z.number().int().min(1).max(1000).default(1000),
  limit: z.number().int().min(1).max(25).default(10), offset: z.number().int().min(0).max(10000).default(0)
})
export function search(db, buyer, input) {
  const { query, maxPrice, limit, offset } = parse(searchInput, input)
  const words = query.toLowerCase().split(/\s+/)
  const hits = catalog(db, buyer).filter(t => !t.mine && t.price <= maxPrice &&
    words.every(w => (t.title + ' ' + t.problem + ' ' + t.limits).toLowerCase().includes(w)))
    .sort((a, b) => a.price - b.price || b.matched - a.matched || a.id.localeCompare(b.id))
  return { items: hits.slice(offset, offset + limit), total: hits.length, next: offset + limit < hits.length ? offset + limit : null, unit: '0.01 test MEC' }
}
