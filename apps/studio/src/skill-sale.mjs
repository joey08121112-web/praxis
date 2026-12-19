// 核验票据只在当前登录会话有效。客户只能确认服务端展示过的一组样例与公开条款。
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { toInboxDraft } from '../../../packages/interview/index.mjs'
import { digest } from '../../../packages/skill-production/compile.mjs'
import { nonce } from '../../../packages/exchange/commitments.mjs'
import { text, hash } from './exchange/catalog.mjs'
import { inspectBuild, buildCommitment } from './exchange/skill-runtime.mjs'
import { ensureAttestor } from './exchange/attestor.mjs'
import { verifierFor } from './exchange/settlement.mjs'
import { must, parse } from './errors.mjs'

const previewInput = z.strictObject({
  versionId: z.uuid(), price: z.int().min(1).max(1000),
  publication: z.strictObject({ title: text(1, 100), problem: text(4, 400), limits: text(2, 300) })
})
const approve = z.strictObject({
  reviewId: z.uuid(), versionId: z.uuid(), build: hash, verified: z.literal(true),
  authorizeSale: z.literal(true), confirmed: z.literal(true)
})
const stale = '核验已过期，或能力、授权、校准、Skill 版本已变化，请重新核对'

export function skillSale({ skills, clock, db, did, grantVersion, settings, submit }) {
  const tickets = new Map()
  function inspect(id, input) {
    must(settings().memory.agentDrafts, 'Agent 草稿已关闭', 403)
    const { cap, check, grant, build, criteria, serial } = skills.forSale(id, input.versionId)
    const verifier = verifierFor(db)
    ensureAttestor(db, verifier)
    const revision = cap.versions.at(-1).v
    const review = inspectBuild(build)
    const view = { ...input, serial, revision, contentRevision: cap.contentRevision, review,
      build: buildCommitment(grant.versionId, serial, build), checks: cap.validations.length,
      matched: check.matched, draft: toInboxDraft({ name: cap.name, ...criteria }), verifier }
    const evidence = digest(JSON.stringify(cap.validations))
    const binding = digest(JSON.stringify([view, grant, build.digest, evidence, grantVersion(), did]))
    return { view, binding, evidence, grant, build, cap }
  }
  function preview(id, body) {
    const input = parse(previewInput, body, '请核对当前版本、公开说明、适用限制和价格')
    const { view, binding } = inspect(id, input)
    const reviewId = randomUUID(), expires = Date.parse(clock()) + 600_000
    if (tickets.size >= 64) tickets.delete(tickets.keys().next().value)
    tickets.set(id, { input, reviewId, binding, expires })
    return { ...view, reviewId, expires }
  }
  async function publish(id, body) {
    const data = parse(approve, body, '请逐项核对样例，确认摘要并单独授权此版本按次出售')
    const ticket = tickets.get(id)
    must(ticket?.reviewId === data.reviewId && data.versionId === ticket.input.versionId, stale)
    const { price, publication, versionId } = ticket.input
    const load = () => {
      must(tickets.get(id) === ticket && ticket.expires > Date.parse(clock()), stale)
      const current = inspect(id, ticket.input)
      must(current.binding === ticket.binding && current.view.build === data.build, stale)
      return current
    }
    const { view } = load()
    const result = await submit(id, { price, publication, revision: view.revision, confirmed: true }, now => {
      const { grant, build, evidence, cap } = load()
      if (!now) return view.draft
      const consent = { purpose: 'single_use', item: 'cap-' + id, author: did, versionId, at: now,
        revision: view.contentRevision, build: view.build, grant: grant.binding, review: view.review, evidence, checks: view.checks,
        matched: view.matched, checked: data.verified, authorized: data.authorizeSale, approval: ticket.binding,
        sources: Object.values(grant.origins).includes('source') ? cap.sources.map(({ type, ref }) => ({ type, ref })) : [] }
      return { mode: 'skill', serial: view.serial, versionId, salt: nonce(), build, consent }
    })
    if (tickets.get(id) === ticket) tickets.delete(id)
    return result
  }
  return { preview, publish, clear: () => tickets.clear() }
}
