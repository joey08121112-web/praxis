// 个人能力的数据结构（对应需求第六节的 14 项信息）。每个内容字段单独记录出处。
import { SLOTS, REQUIRED_SLOTS, SALE_SLOTS, splitItems } from './strategy.mjs'

export const FIELDS = [
  { key: 'name', label: '能力名称', hint: '你拥有什么能力' },
  { key: 'description', label: '能力描述', hint: '可以帮助别人解决什么问题' },
  { key: 'scenario', label: '适用场景', hint: '在什么情况下使用' },
  { key: 'signals', label: '关键信号', hint: '你通常关注什么信息', list: true },
  { key: 'basis', label: '判断依据', hint: '为什么这样做' },
  { key: 'logic', label: '决策逻辑', hint: '如何形成最终判断', list: true },
  { key: 'steps', label: '执行步骤', hint: '具体如何操作', list: true },
  { key: 'exceptions', label: '例外情况', hint: '哪些情况下需要改变做法', list: true },
  { key: 'cases', label: '真实案例', hint: '过去发生过的具体经历', list: true },
  { key: 'results', label: '实际结果', hint: '使用这种方法产生了什么结果' }
]
// 另外四项由系统维护：sources（经验来源）、validations（验证记录）、versions（版本记录）、scope（授权范围）。

export const STATUS = {
  candidate: { label: '候选', note: '来自一次采访，等待你确认 AI 的理解是否准确' },
  confirmed: { label: '已确认', note: '你确认了 AI 的理解，尚未通过新场景校准' },
  calibrating: { label: '校准中', note: '正在用新场景检验，还有不一致需要处理' },
  verified: { label: '已验证', note: '至少两个新场景中与你本人的判断一致' },
  published: { label: '已发布', note: '已按授权范围分享、开放调用或进入出售流程' }
}

export const SCOPES = {
  private: { label: '仅自己使用', note: '只有你能看到和使用。默认选项。' },
  shared: { label: '分享给指定的人', note: '对方可以阅读这项能力，不能转售。' },
  callable: { label: '允许 Agent 调用', note: '你授权的 Agent 可以按次调用，调用记录可查。' },
  sale: { label: '授权出售', note: '其他人可以按次购买使用，你获得收益。需要先通过校准。' }
}

const slotField = { case: 'cases', result: 'results' }
export const fieldOfSlot = key => slotField[key] || key

// 由采访状态生成能力草稿。只搬运用户的话，名称与描述标为 AI 推断。
export function draftFromInterview(interview, now = new Date().toISOString()) {
  const { slots, topic } = interview
  const value = {}, provenance = {}
  for (const slot of SLOTS) {
    const s = slots[slot.key]
    if (!s || !s.text) continue
    const field = fieldOfSlot(slot.key)
    if (field === 'cases') value.cases = [{ text: s.text, result: slots.result?.text || '' }]
    else value[field] = slot.list ? splitItems(s.text) : s.text
    provenance[field] = s.provenance
  }
  value.name = topic.name || '一项待命名的判断方法'
  provenance.name = 'inferred'
  const lead = value.logic?.[0] || value.basis || ''
  const where = value.scenario ? clip(value.scenario.replace(/[。\s]+$/, ''), 36) : ''
  value.description = lead
    ? (where ? where + '。' : '') + clip(lead.replace(/[。\s]+$/, ''), 40) + '。'
    : '把你在「' + clip(topic.title, 24) + '」上的经验整理成可复用的判断方法。'
  provenance.description = 'inferred'
  return {
    ...value, provenance,
    status: 'candidate', scope: 'private',
    sources: [], validations: [], contentRevision: 1, grantEpoch: 0,
    versions: [{ v: 1, at: now, note: '由采访生成的候选能力' }]
  }
}

export function clip(text, n) {
  const chars = [...String(text || '')]
  return chars.length > n ? chars.slice(0, n).join('') + '…' : chars.join('')
}

const filled = (cap, field) => Array.isArray(cap[field]) ? cap[field].length > 0 : !!String(cap[field] || '').trim()

// 同一描述重复提交只能计一次。文字去重不能证明两个经历在事实上独立。
export const scenarioKey = value => String(value || '').normalize('NFKC').toLowerCase()
  .replace(/[\s\p{Cf}]/gu, '').replace(/[\p{P}]/gu, (symbol, i, text) =>
    (symbol === '-' && /\d/.test(text[i + 1])) ||
    (symbol === '.' && /\d/.test(text[i - 1]) && /\d/.test(text[i + 1])) ? symbol : '')

// 只认服务端签发并保存在当前内容修订下的题目。手写场景可记录分歧，不能用改写反复累积一致数。
function currentMatches(cap) {
  const events = new Set(), texts = new Set()
  for (const v of cap.validations || []) {
    const key = scenarioKey(v.scenario)
    if (!cap.contentRevision || v.revision !== cap.contentRevision || !v.match || !v.eventId ||
      v.evidence !== 'sample' || !key || events.has(v.eventId) || texts.has(key)) continue
    events.add(v.eventId)
    texts.add(key)
  }
  return events.size
}

// 质量标准：两个入口共用。
export function checkCapability(cap) {
  const missing = REQUIRED_SLOTS.map(fieldOfSlot).filter(f => !filled(cap, f))
  const saleMissing = SALE_SLOTS.map(fieldOfSlot).filter(f => !filled(cap, f))
  const unconfirmed = Object.entries(cap.provenance || {}).filter(([f, p]) => p === 'inferred' && !cap.confirmedFields?.includes(f)).map(([f]) => f)
  const matched = currentMatches(cap)
  const open = (cap.validations || []).filter(v => !v.match && !v.resolved).length
  const reasons = []
  if (missing.length) reasons.push('还缺少：' + missing.map(label).join('、'))
  if (cap.status === 'candidate') reasons.push('需要你先确认 AI 的理解是否准确')
  if (matched < 2) reasons.push('还需要 ' + (2 - matched) + ' 个新场景校准一致')
  if (open) reasons.push('有 ' + open + ' 个校准不一致尚未处理')
  if (saleMissing.length) reasons.push('出售前请补充：' + saleMissing.map(label).join('、'))
  return {
    missing, saleMissing, unconfirmed, matched, open,
    canConfirm: missing.length === 0,
    verified: cap.status !== 'candidate' && !missing.length && !unconfirmed.length && matched >= 2 && open === 0,
    canSell: cap.status !== 'candidate' && !missing.length && !unconfirmed.length && matched >= 2 && open === 0 && saleMissing.length === 0,
    reasons
  }
}
export const label = f => FIELDS.find(x => x.key === f)?.label || f

// 映射到现有 MCP 草稿箱工具（praxis_create_draft / praxis_add_evidence），不扩展接口。
export function toInboxDraft(cap) {
  const lim = (s, n) => clip(String(s).replace(/\s+/g, ' ').trim(), n - 1)
  const steps = [...(cap.logic || []), ...(cap.steps || [])].slice(0, 8).map(s => lim(s, 220))
  return {
    source: 'Praxis 采访',
    title: lim(cap.name, 80),
    kind: 'general',
    situation: lim(cap.scenario || '', 360),
    steps,
    limits: lim((cap.exceptions || []).join('；'), 360)
  }
}
export function toInboxEvidence(cap, indexes) {
  return indexes.map(i => cap.cases[i]).filter(Boolean).map(c => ({
    example: clip(c.text, 419), outcome: clip(c.result || cap.results || '本人未说明结果', 319)
  }))
}
