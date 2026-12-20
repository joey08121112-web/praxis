// 和 AI 对话生成技能：对话整理出字段 → AI 在对话里复述总结，本人在对话里补充、修改或删掉条目 → 与私有 Skill 同一套字段校验和编译器 → 技能包 ZIP。
// 只搬运本人的回答。名称和简介由规则起草，上架前由本人核对。对话里的修改记在 revisedFields，继续聊之后仍然生效。
import { z } from 'zod'
import { draftFromInterview, clip } from '../../../packages/interview/schema.mjs'
import { englishLabels } from '../../../packages/interview/packs.mjs'
import { splitItems } from '../../../packages/interview/strategy.mjs'
import { selection, compile } from '../../../packages/skill-production/compile.mjs'
import { archive } from '../../../packages/skill-production/archive.mjs'
import { parse, Refused } from './errors.mjs'

const PLACEHOLDER = '一项待命名的判断方法'
const LIST = ['signals', 'logic', 'exceptions', 'steps']
export const FIELD_KEYS = ['scenario', 'signals', 'logic', 'exceptions', 'steps', 'basis']
const REQUIRED = ['scenario', 'signals', 'logic', 'exceptions']
const tidy = s => String(s || '').replace(/\s+/g, ' ').trim()
const valueOf = (d, k) => LIST.includes(k) ? (d[k] ?? []).map(tidy).filter(Boolean) : tidy(d[k])
const empty = v => Array.isArray(v) ? !v.length : !v

export const LABELS = { scenario: '适用场景', signals: '关键信号', logic: '决策逻辑', exceptions: '例外情况', steps: '执行步骤', basis: '判断依据' }

// 本人在这次对话中的每一次回答（连同当时的问题），按顺序收进技能包的完整对话。
export function transcript(interview) {
  const rows = []
  let question = ''
  for (const t of interview.turns) {
    if (t.role === 'ai' && t.kind === 'question') question = t.text
    else if (t.role === 'user' && ['text', 'choice', 'revise'].includes(t.kind) && String(t.text || '').trim()) {
      rows.push({ question, answer: t.text })
      question = ''
    }
  }
  return rows
}

export function skillDraft(interview, now) {
  const d = draftFromInterview(interview, now)
  const named = d.name && d.name !== PLACEHOLDER ? d.name : interview.topic.title || PLACEHOLDER
  const revised = interview.revisedFields || {}
  const fields = Object.fromEntries(FIELD_KEYS.map(k => [k, k in revised ? revised[k] : valueOf(d, k)]))
  const en = interview.language === 'en'
  // 英文上架表单只摘录当前字段，避免带入开场案例或已经删除的内容。
  const subject = fields.scenario || fields.logic[0] || 'My decision guide'
  const summary = [fields.scenario, fields.logic[0]].filter(Boolean).join(' ')
  return {
    title: en ? clip(tidy(subject).replace(/\.$/, ''), 59).padEnd(2, '.') : clip(tidy(named), 60).padEnd(2, '。'),
    summary: en ? clip(tidy(summary), 499) : clip(tidy(d.description), 500),
    fields,
    provenance: Object.fromEntries(FIELD_KEYS.filter(k => d.provenance?.[k]).map(k => [k, d.provenance[k]])),
    missing: REQUIRED.filter(k => empty(fields[k])),
    answers: transcript(interview).length
  }
}

const revision = z.strictObject({
  field: z.enum(FIELD_KEYS), mode: z.enum(['add', 'replace', 'remove']),
  text: z.string().trim().min(1).max(2000).optional(), index: z.int().min(0).max(15).optional(),
  turnVersion: z.int().positive().optional()
}).refine(x => x.mode === 'remove' ? x.index !== undefined || !LIST.includes(x.field) : !!x.text)
const DONE = { add: '好，我把这条加进「{f}」。', replace: '好，「{f}」改成了你说的。', remove: '好，这条从「{f}」里删掉了。' }

// 对话里的一次修改：本人的话原样记入字段（多条按行或分号切分，不改写），并把这一来一回记进对话。
export function reviseField(interview, body, now) {
  const x = parse(revision, body, '请说明要补充或修改哪一项')
  const state = structuredClone(interview)
  const en = state.language === 'en'
  const label = (en ? englishLabels : LABELS)[x.field]
  const current = skillDraft(state, now).fields[x.field]
  let next, said
  if (LIST.includes(x.field)) {
    if (x.mode === 'remove') {
      if (x.index >= current.length) throw new Refused('这一条已经不存在，请刷新', 409)
      said = (en ? 'Remove — ' : '删掉：') + current[x.index]
      next = current.filter((_, i) => i !== x.index)
    } else {
      const items = splitItems(x.text).map(tidy).filter(Boolean)
      if (!items.length) throw new Refused('没有识别到可以记下的内容', 400)
      next = x.mode === 'add' ? [...current, ...items] : items
      said = x.text
    }
    if (next.length > 16) throw new Refused('「' + LABELS[x.field] + '」最多 16 条，请先删掉一些', 400)
  } else {
    next = x.mode === 'remove' ? '' : tidy(x.text)
    said = x.mode === 'remove' ? (en ? 'Remove “' + label + '”' : '删掉「' + label + '」') : x.text
  }
  state.revisedFields = { ...state.revisedFields, [x.field]: next }
  const mode = x.mode === 'add' && !LIST.includes(x.field) ? 'replace' : x.mode
  const note = en ? { add: `I’ve added that to “${label}”.`, replace: `I’ve updated “${label}”.`, remove: `I’ve removed that from “${label}”.` }[mode]
    : DONE[mode].replace('{f}', label)
  state.turns.push({ role: 'user', kind: 'revise', field: x.field, text: said, at: now },
    { role: 'ai', kind: 'note', text: note, at: now })
  return state
}

const text = z.string().max(2000)
const list = z.array(text).max(16)
const input = z.strictObject({
  fields: z.strictObject({ scenario: text, signals: list, logic: list, exceptions: list, steps: list.default([]), basis: text.default('') })
})

// 本人在确认页提交的字段。未改动的沿用采访出处，改写过的记为本人表达；AI 推断的内容经本人确认后记为引导后确认。
export function buildPackage(interview, body, now) {
  // 不带字段时，编译对话里已经确认的内容。
  const { fields } = body?.fields ? parse(input, body, '请核对字段：每项最多 16 条，每条不超过 2000 字') : { fields: skillDraft(interview, now).fields }
  const d = draftFromInterview(interview, now)
  const cap = { cases: d.cases, results: d.results, provenance: {}, confirmedFields: [...FIELD_KEYS] }
  for (const k of FIELD_KEYS) {
    const value = LIST.includes(k) ? fields[k].map(tidy).filter(Boolean) : tidy(fields[k])
    const origin = JSON.stringify(value) === JSON.stringify(valueOf(d, k)) ? d.provenance?.[k] : 'self'
    cap[k] = value
    cap.provenance[k] = !origin || origin === 'inferred' ? (origin ? 'guided' : 'self') : origin
  }
  const { criteria, issues } = selection(cap, { includeSteps: cap.steps.length > 0, includeBasis: !!cap.basis })
  if (issues.length) return { issues }
  const conversation = transcript(interview)
  const build = compile(criteria, { market: true, language: interview.language, conversation })
  return { build, zip: archive(build), conversation }
}
