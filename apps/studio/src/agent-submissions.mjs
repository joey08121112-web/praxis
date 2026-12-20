// 本人的 Agent（Claude Code、Codex 等）把本人确认过的经验整理成字段，提交到这里等本人领取。
// 提交不需要登录，也拿不到任何账号权限：内容只在内存里停留 30 分钟，必须由本人在已登录的网页输入配对码、
// 核对全文后才会存成「我的技能」里的私有草稿。生成技能包、定价、上架和签名仍由本人在网页完成。
import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { selection } from '../../../packages/skill-production/compile.mjs'
import { FIELD_KEYS } from './ai-skill.mjs'
import { hash } from './exchange/catalog.mjs'
import { must, parse, Refused } from './errors.mjs'

const line = z.string().trim().max(2000).refine(s => s.isWellFormed(), '包含无效字符')
const item = line.refine(Boolean, '不能为空')
const list = z.array(item).max(16)
export const SOURCES = ['claude-code', 'codex', 'other']
export const submitInput = z.strictObject({
  challenge: hash,
  source: z.enum(SOURCES),
  language: z.enum(['zh', 'en']).default('zh'),
  title: z.string().trim().min(2).max(60).refine(s => s.isWellFormed() && !/[\u0000-\u001f]/.test(s)),
  fields: z.strictObject({
    scenario: item, signals: list.min(1), logic: list.min(1), exceptions: list.min(1),
    steps: list.default([]), basis: line.default('')
  })
})
const ref = z.strictObject({ id: z.string().regex(/^[0-9a-f]{32}$/) })
const paired = ref.extend({ code: z.string().regex(/^\d{8}$/) })
const acceptInput = paired.extend({ confirmed: z.literal(true) })
const closed = '提交已失效，请让 Agent 重新提交'
const digest = s => createHash('sha256').update(s).digest('hex')
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const TTL = 30 * 60000

// 与 AI 对话生成技能同一套检查：敏感信息、网址、对工具的指令、待查证的效果都会退回给 Agent 修改。
export function checkFields(fields) {
  const cap = { ...fields, cases: [], results: '', confirmedFields: [...FIELD_KEYS],
    provenance: Object.fromEntries(FIELD_KEYS.map(k => [k, 'source'])) }
  return selection(cap, { includeSteps: fields.steps.length > 0, includeBasis: !!fields.basis }).issues
    .map(({ field, code, message }) => ({ ...(field ? { field } : {}), code, message }))
}

export function agentSubmissions(clock) {
  const pending = new Map()
  const now = () => Date.parse(clock())
  function sweep() {
    const at = now()
    for (const [id, r] of pending) if (r.expires <= at) pending.delete(id)
    return at
  }
  const timer = setInterval(sweep, 60000).unref()
  function get(id) {
    const r = pending.get(id)
    must(r && r.expires > now(), closed, 410)
    return r
  }
  // 配对码错 5 次作废。第一个输对配对码的登录会话独占这份提交。
  function pair(actor, body, schema) {
    const x = parse(schema, body, '请输入 Agent 给你的 8 位配对码')
    const r = get(x.id)
    must(r.status === 'pending', '这份提交已经处理过了', 409)
    must(!r.actor || r.actor === actor.hash, closed, 410)
    if (!same(x.code, r.code)) {
      if (++r.attempts >= 5) pending.delete(x.id)
      throw new Refused('配对码不对，请核对 Agent 显示的配对码', 403)
    }
    r.actor = actor.hash
    return r
  }

  function submit(body, origin) {
    const x = parse(submitInput, body, '请按字段格式提交：每项最多 16 条，每条不超过 2000 字')
    const issues = checkFields(x.fields)
    if (issues.length) return { status: 'needs_changes', issues }
    const at = sweep()
    must(pending.size < 256, '提交过于频繁，请稍后再试', 429)
    const id = randomBytes(16).toString('hex'), code = String(randomInt(100000000)).padStart(8, '0')
    pending.set(id, { ...x, code, attempts: 0, status: 'pending', expires: at + TTL })
    return { status: 'pending', id, code, approvalUrl: origin + '/#/agent-skill/' + id, expires: new Date(at + TTL).toISOString() }
  }
  function view({ actor }, body) {
    const r = pair(actor, body, paired)
    return { id: body.id, source: r.source, language: r.language, title: r.title, fields: r.fields, expires: new Date(r.expires).toISOString() }
  }
  function accept({ actor, svc }, body) {
    const r = pair(actor, body, acceptInput)
    const { interviewId } = svc.importAgentSkill({ source: r.source, language: r.language, title: r.title, fields: r.fields })
    // 存进账号后内存里只留状态，供 Agent 查询结果。
    Object.assign(r, { status: 'accepted', fields: null, title: null, expires: now() + 10 * 60000 })
    return { interviewId }
  }
  function decline({ actor }, body) {
    const r = pair(actor, body, paired)
    Object.assign(r, { status: 'declined', fields: null, title: null, expires: now() + 10 * 60000 })
    return { declined: true }
  }
  // Agent 用提交时承诺的一次性凭据查询结果，只能知道本人是否已保存。
  function status(authorization, body) {
    const proof = /^Bearer claim_([a-f0-9]{64})$/.exec(authorization ?? '')?.[1]
    must(proof, '请使用提交时的一次性凭据', 401)
    const { id } = parse(ref, body)
    const r = get(id)
    must(same(r.challenge, digest(proof)), closed, 410)
    return { status: r.status }
  }
  return { submit, view, accept, decline, status, close() { clearInterval(timer); pending.clear() } }
}
