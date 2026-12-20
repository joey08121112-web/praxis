// 一次判断只交付一条结果。发布前逐项核对服务端试算，不接受客户端提供的包、程序或签名。
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as equal } from 'node:util'
import { z } from 'zod'
import { compile, digest, selection } from '../../../packages/skill-production/compile.mjs'
import { nonce, privateVersion, termsDigest, verifyPublication } from '../../../packages/exchange/commitments.mjs'
import { text, hash, withdraw } from './exchange/catalog.mjs'
import { buildCommitment } from './exchange/skill-runtime.mjs'
import { bindSkill, markdownBuild, markdownSource, trialBuild, supportsSkill } from './exchange/call-runtime.mjs'
import { certifyRelease, ensureAttestor } from './exchange/attestor.mjs'
import { registerVersion, verifierFor } from './exchange/settlement.mjs'
import { callPacks, packInfo } from './call-packs.mjs'
import { meListing } from './me-file-orders.mjs'
import { CATEGORIES } from './file-skills.mjs'
import { must, parse } from './errors.mjs'

// 真实账号名不能含「·」，以「·示例」结尾的只可能是内置示例卖家。
const SAMPLE_MARK = /·示例$/

const source = z.discriminatedUnion('kind', [
  markdownSource,
  z.strictObject({ kind: z.literal('interview'), id: z.uuid(), digest: hash }),
  z.strictObject({ kind: z.literal('returns'), limit: z.int().min(1).max(9999) }),
  z.strictObject({ kind: z.literal('qa'), limit: z.int().min(0).max(99) }),
  z.strictObject({ kind: z.literal('choice'), condition: text(2, 100), yes: text(1, 120), no: text(1, 120) })
])
const previewInput = z.strictObject({
  source, title: text(2, 60), summary: text(4, 400), limits: text(2, 300),
  uses: z.int().min(1).max(100).default(1), category: z.enum(CATEGORIES), price: z.int().min(1).max(1000), me: meListing.optional()
})
const approval = z.strictObject({
  reviewId: z.uuid(), build: hash, checked: z.array(z.uuid()).min(2).max(3), authorizeSale: z.literal(true)
})
const expired = '核对已过期或内容已变化，请重新试算'
const recent = (a, b) => b.updatedAt.localeCompare(a.updatedAt)

function buildFor(store, input) {
  const { source: s, summary, limits } = input
  if (s.kind === 'markdown') return markdownBuild(s)
  if (s.kind === 'interview') {
    const draft = store.get('interview', s.id)
    const pkg = draft?.package
    must(draft?.status === 'review' && ['open', 'topic', 'agent'].includes(draft.origin.type) && !draft.listedSkill &&
      !draft.capabilityId && pkg && pkg.turnVersion === draft.turnVersion && pkg.digest === s.digest, expired)
    // 只读取本人已确认的编译字段。市场 ZIP 不能直接作为可执行的私有版本。
    const criteria = JSON.parse(pkg.files['references/criteria.json'])
    const original = compile(criteria, { market: true, language: draft.language, conversation: pkg.conversation })
    must(original.digest === s.digest && equal(pkg.files, original.files), expired)
    const build = compile(criteria)
    must(build.files['references/policy.json'] || criteria.steps?.length,
      '这份方法需要补充执行步骤，请返回修改并重新生成技能包。按次交付时只展示第一步。', 400)
    return build
  }
  const rules = {
    returns: ['凭证不全时补齐凭证', '凭证齐全且金额不超过' + s.limit + '元时进入快速复核', '超过上限则主管复核'],
    qa: ['图像模糊时重新拍摄', '图像清晰且瑕疵不超过' + s.limit + '处时常规复核', '超过上限则加严复检'],
    choice: ['如果' + s.condition + '，就' + s.yes + '，否则' + s.no]
  }
  const signals = { returns: ['凭证是否齐全', '商品金额'], qa: ['图像是否清晰', '外观瑕疵'], choice: [s.condition] }
  const fields = { scenario: summary, exceptions: [limits], signals: signals[s.kind], logic: rules[s.kind] }
  const checked = selection({ ...fields, confirmedFields: Object.keys(fields),
    provenance: Object.fromEntries(Object.keys(fields).map(k => [k, 'self'])) }, {})
  must(!checked.issues.length, '请精简规则并移除敏感内容', 400)
  const build = compile(checked.criteria)
  const policy = JSON.parse(build.files['references/policy.json'] || '{}')
  must(policy.id === s.kind && (s.kind !== 'choice' ||
    (policy.condition === s.condition && policy.yes === s.yes && policy.no === s.no)),
  '请用简短、不同的两种结果，条件和结果中不要加分句', 400)
  return build
}

export function callSkills({ store, user, clock, did, shared, enabled, live, scope = {} }) {
  const db = store.exchange, uid = user.id
  const tickets = new Map()
  db.exec(`CREATE TABLE IF NOT EXISTS venue.call_skills (
    id TEXT PRIMARY KEY, seller TEXT NOT NULL, author TEXT NOT NULL, category TEXT NOT NULL,
    passport TEXT UNIQUE NOT NULL, terms TEXT NOT NULL, listed TEXT NOT NULL, removed TEXT,
    me_status TEXT CHECK (me_status IN ('pending','listed','retired','revoked','closed')), snapshot TEXT, height INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS venue.call_seller ON call_skills(seller);`)
  const row = id => db.prepare('SELECT * FROM venue.call_skills WHERE id=?').get(id)
  const available = () => must(enabled, '本版执行服务暂不可用', 503)

  async function preview(body) {
    available()
    const input = parse(previewInput, body, '请核对公开说明、适用限制、价格和判断条件')
    const build = buildFor(store, input)
    const review = await trialBuild(build, scope.skillModel)
    scope.validate?.()
    const verifier = input.me ? await live.ready() : verifierFor(db)
    if (!input.me) ensureAttestor(db, verifier)
    const versionId = randomUUID(), reviewId = randomUUID()
    const binding = buildCommitment(versionId, 1, build)
    const checks = review.runs.map(() => randomUUID())
    const expires = Date.parse(clock()) + 600_000
    if (tickets.size >= 16) tickets.delete(tickets.keys().next().value)
    const revision = input.source.kind === 'interview' ? store.get('interview', input.source.id).turnVersion : undefined
    tickets.set(reviewId, { input, binding, checks, verifier, versionId, expires, revision, review })
    const { source, ...listing } = input
    return { ...listing, reviewId, expires, build: binding, kind: review.kind, questions: review.questions,
      runs: review.runs.map((r, i) => ({ ...r, checkId: checks[i] })) }
  }

  async function publish(body) {
    available()
    const x = parse(approval, body, '请逐项核对试算并授权本版按次出售')
    const ticket = tickets.get(x.reviewId)
    must(ticket && ticket.binding === x.build && ticket.expires > Date.parse(clock()), expired)
    const { input, verifier, versionId, checks, review } = ticket
    must(equal(checks, x.checked), '请逐项核对试算并授权本版按次出售', 400)
    const { source, title, summary, limits, price, category, me } = input
    if (me) must(await live.ready() === verifier, expired)
    return store.transaction(() => {
      const at = clock(), id = randomUUID(), item = 'cap-' + id
      must(tickets.get(x.reviewId) === ticket && ticket.expires > Date.parse(at), expired)
      if (source.kind === 'interview') must(store.get('interview', source.id)?.turnVersion === ticket.revision, expired)
      const build = buildFor(store, input)
      must(buildCommitment(versionId, 1, build) === x.build && checks.length === review.runs.length, expired)
      const author = me?.address ?? did
      // 对比的是作者逐项核准的分支样例。不能视为第三方评审或成效保证。
      const consent = { purpose: 'single_use', item, author, versionId, at, build: x.build, review,
        ...(input.uses > 1 ? { uses: input.uses } : {}), checks: checks.length,
        matched: checks.length, checked: true, authorized: true, approval: digest(JSON.stringify([input, x])) }
      const execution = { mode: 'skill', serial: 1, versionId, salt: nonce(), build, consent }
      const snapshot = { execution }, salt = nonce()
      const terms = { id: item, author, version: 1, price, commitment: privateVersion(item, 1, snapshot, salt),
        title, problem: summary, limits, execution: 'skill', checks: consent.checks, matched: consent.matched,
        skill: bindSkill(execution, verifier) }
      if (me) live.certify(terms)
      else terms.certificate = certifyRelease(db, terms)
      must(verifyPublication(terms, verifier), '无法核验 Skill 发布凭证')
      const passport = termsDigest(terms)
      if (!me) {
        registerVersion(db, terms, 'publish', at)
        db.prepare('INSERT INTO venue.offers(id,seller,passport,terms,listed) VALUES(?,?,?,?,?)')
          .run(item, uid, passport, JSON.stringify(terms), at)
      }
      db.prepare('INSERT INTO venue.call_skills(id,seller,author,category,passport,terms,listed,me_status) VALUES(?,?,?,?,?,?,?,?)')
        .run(id, uid, user.username, category, passport, JSON.stringify(terms), at, me ? 'pending' : null)
      store.put('release', passport, { snapshot, salt, version: 1, id: item, passport, terms })
      if (source.kind === 'interview') {
        const draft = store.get('interview', source.id)
        if (!me) delete draft.package
        store.put('interview', source.id, { ...draft, listedSkill: id, updatedAt: at })
      }
      const result = view(row(id))
      tickets.delete(x.reviewId)
      return result
    })
  }

  // 文件页与按次页共用列表。这里只返回公开条款，不返回存档、示例输出、原始字段、执行程序或文件。
  function view(r) {
    const t = JSON.parse(r.terms)
    must(t.id === 'cap-' + r.id && t.execution === 'skill' && termsDigest(t) === r.passport &&
      verifyPublication(t, r.me_status ? t.skill.verifier : verifierFor(db)), 'Skill 发布凭证与版本不符')
    const sales = r.me_status ? live.sales(r.id) :
      db.prepare("SELECT count(*) AS n FROM venue.orders WHERE item=? AND status='completed'").get(t.id).n
    return { id: r.id, title: t.title, author: r.author, category: r.category, summary: t.problem, limits: t.limits,
      price: t.price, listedAt: r.listed, removed: !!r.removed, mine: r.seller === uid, sample: SAMPLE_MARK.test(r.author), sales,
      passport: r.passport, call: t.skill, canExecute: enabled && supportsSkill(t.skill, scope.skillModel), ...(r.me_status ? { me: live.listingView(r, t) } : {}) }
  }
  const list = () => db.prepare(`SELECT * FROM venue.call_skills WHERE removed IS NULL
    AND (me_status IS NULL OR me_status='listed') ORDER BY listed DESC`).all().map(view)
  const localOrder = o => {
    const r = row(o.item.capId)
    must(r && !r.me_status && o.execution === 'skill' && o.item.passport === r.passport, '订单不存在', 404)
    const item = { ...o.item, skillId: r.id, authorName: r.author }
    const data = { ...o, item, call: o.item.skill }
    if (o.status === 'refunded') delete data.delivery
    if (data.call.uses) data.pack = packInfo(db, data)
    return data
  }
  const packs = callPacks({ store, uid, clock, scope, live, shared, localOrder, enabled })
  const local = id => db.prepare(`SELECT 1 FROM venue.orders o JOIN venue.call_skills c ON o.item='cap-'||c.id
    WHERE o.id=? AND (o.buyer=? OR o.seller=?)`).get(id, uid, uid)
  const orders = () => shared.all().filter(o => o.execution === 'skill' && row(o.item.capId)).map(localOrder).concat(live.all()).sort(recent)
  function mine() {
    return { selling: db.prepare("SELECT * FROM venue.call_skills WHERE seller=? AND me_status IS NOT 'closed' ORDER BY listed DESC").all(uid).map(view),
      bought: orders().filter(o => o.side === 'buy' && ['completed', 'delivered'].includes(o.status)) }
  }
  function one(id) {
    const r = row(id)
    must(r && r.me_status !== 'closed', '技能不存在', 404)
    const item = view(r)
    const order = !item.mine && orders().find(o => o.item.skillId === id && o.side === 'buy' && o.status !== 'refunded')
    must(item.mine || order || (!r.removed && r.me_status !== 'pending'), '技能不存在', 404)
    return { ...item, order: order || null }
  }
  function unlist(id, body) {
    const { passport } = parse(z.strictObject({ passport: hash }), body)
    return store.transaction(() => {
      const r = row(id)
      must(r?.seller === uid && !r.me_status && !r.removed && passport === r.passport, '版本已变更或已下架')
      const at = clock()
      withdraw(db, uid, id, at)
      db.prepare('UPDATE venue.call_skills SET removed=? WHERE id=?').run(at, id)
      return { removed: true }
    })
  }
  function beforeWipe() {
    live.beforeWipe()
    packs.beforeWipe()
    db.prepare('UPDATE venue.call_skills SET removed=? WHERE seller=? AND removed IS NULL AND me_status IS NULL').run(clock(), uid)
    tickets.clear()
  }
  return { preview, publish, packs, has: id => !!row(id), isLive: id => !!row(id)?.me_status, hasLocalOrder: local, live, list, one, mine, orders, unlist, beforeWipe,
    clear: () => tickets.clear(), order: id => localOrder(shared.order(id)),
    accept: (id, b) => localOrder(shared.accept(id, b)), refund: (id, b) => localOrder(shared.refund(id, b)) }
}
