// 内容修订、授权序号、活动版本分别变化。调用者持有账号库事务，旧记录在下次写入时自然升级。
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { packOf, predict, scenarioKey } from '../../../packages/interview/index.mjs'
import { policyFor, trial } from '../../../packages/skill-production/adapters.mjs'
import { must, parse } from './errors.mjs'

function archive(cap) {
  if (cap.validations.length) {
    cap.validationHistory ??= []
    cap.validationHistory.push({ version: cap.versions.at(-1).v, revision: cap.contentRevision ?? null, validations: cap.validations })
  }
  cap.validations = []
}

export function versioned(cap) {
  if (!cap) return null
  cap.grantEpoch ??= 0
  cap.validations ??= []
  if (!cap.contentRevision) {
    archive(cap)
    cap.contentRevision = 1
    if (cap.status === 'verified') cap.status = 'calibrating'
  }
  return cap
}

export function revise(cap) {
  archive(cap)
  cap.contentRevision++
  if (cap.status !== 'candidate') cap.status = 'calibrating'
}

const text = z.string().trim().min(1).max(400).refine(s => s.isWellFormed() && !!scenarioKey(s))
const previewInput = z.strictObject({ scenario: text, contentRevision: z.number().int().positive() })
const resultInput = z.strictObject({
  scenario: text, ticket: z.uuid().optional(), verdict: z.enum(['match', 'differ']),
  own: z.string().trim().max(400).optional().default('')
})
const fingerprint = s => createHash('sha256').update(s).digest('hex')
const has = (cap, scenario) => cap.validations.some(v => scenarioKey(v.scenario) === scenarioKey(scenario))

// 对能明确执行的条件，题目直接携带固定事实，不再用与该领域无关的通用示例。
// 这些仍是给本人的示例推演，不能作为未见案例或外部验证。
function examples(cap) {
  const policy = policyFor(cap.logic)
  if (policy.id === 'guide') {
    const texts = packOf(cap.pack).scenarios.concat(packOf('generic').scenarios)
    return texts.map(scenario => ({ scenario }))
  }
  const prefix = '在适用范围内，已排除例外。'
  const sample = (description, facts) => ({ scenario: prefix + description,
    prediction: trial(cap, policy, { applies: true, exception: 'none', ...facts }).title })
  if (policy.id === 'choice') return [
    sample('已确认「' + policy.condition + '」成立。', { condition: true }),
    sample('已确认「' + policy.condition + '」不成立。', { condition: false }),
    sample('暂时无法确认「' + policy.condition + '」是否成立。', { condition: null })
  ]
  const [yes, no, unknown] = policy.id === 'qa' ? ['图像清晰', '图像模糊', '图像清晰度未知'] : ['凭证齐全', '凭证不全', '凭证状态未知']
  const at = value => policy.field + value + policy.unit + '。'
  return [
    sample(yes + '，' + at(policy.limit), { gate: true, value: policy.limit }),
    sample(yes + '，' + at(policy.limit + 1), { gate: true, value: policy.limit + 1 }),
    sample(no + '。', { gate: false, value: null }),
    sample(unknown + '，' + at(0), { gate: null, value: 0 })
  ]
}

// 一个登录会话每项能力至多保留一道未提交的题。只缓存摘要，不留手写场景原文。
export function calibration(clock) {
  const pending = new Map()
  function issue(cap, input) {
    must(cap.status !== 'candidate', '请先确认 AI 的理解是否准确，再做校准')
    const custom = input !== undefined && parse(previewInput, input, '请核对版本，场景限 400 字')
    if (custom) must(custom.contentRevision === cap.contentRevision, '内容已变化，请刷新后重新校准')
    const item = custom || examples(cap).find(x => !has(cap, x.scenario))
    const scenario = item?.scenario
    pending.delete(cap.id)
    if (!scenario) return { scenario: null, prediction: null, sample: false, ticket: null }
    must(!has(cap, scenario), '这个场景已校准，请换一个新场景')
    const sample = !custom
    const ticket = randomUUID(), prediction = item.prediction ?? predict(cap, scenario).text
    if (pending.size >= 64) pending.delete(pending.keys().next().value)
    pending.set(cap.id, { ticket, sample, revision: cap.contentRevision, epoch: cap.grantEpoch,
      fingerprint: fingerprint(JSON.stringify([scenario, prediction])), expires: Date.parse(clock()) + 15 * 60_000 })
    return { scenario, prediction, sample, ticket, contentRevision: cap.contentRevision }
  }
  function record(cap, body) {
    must(cap.status !== 'candidate', '请先确认 AI 的理解是否准确，再做校准')
    const { scenario, verdict, own, ticket } = parse(resultInput, body, '请核对校准场景和判断')
    must(verdict === 'match' || own, '请写下你本人会怎么判断', 400)
    must(!has(cap, scenario), '这个场景已校准，请换一个新场景')
    const q = pending.get(cap.id), now = clock()
    const item = q?.sample && examples(cap).find(x => x.scenario === scenario)
    const prediction = item?.prediction ?? predict(cap, scenario).text
    // 兼容旧版先 GET 再原样 POST 的客户端，也必须在本会话出过相同题目。
    must(q && (!q.sample || item) && (ticket === q.ticket || (!ticket && q.sample)) && q.revision === cap.contentRevision &&
      q.epoch === cap.grantEpoch && q.expires > Date.parse(now) &&
      q.fingerprint === fingerprint(JSON.stringify([scenario, prediction])), '场景或版本已变化，请重新推演后再校准')
    pending.delete(cap.id)
    cap.validations.push({ id: q.ticket, revision: q.revision, eventId: fingerprint(scenarioKey(scenario)),
      evidence: q.sample ? 'sample' : 'feedback', engine: item?.prediction ? 'rule' : 'scripted', at: now, scenario, prediction,
      verdict, match: verdict === 'match', own, resolved: false })
  }
  return { issue, record, forget: id => pending.delete(id), clear: () => pending.clear() }
}
