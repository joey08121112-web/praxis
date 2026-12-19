// 和 AI 对话生成技能：对话整理出字段 → 本人逐项确认 → 与私有 Skill 同一套字段校验和编译器 → 技能包 ZIP。
// 只搬运本人的回答。名称和简介由规则起草，上架前由本人核对。
import { z } from 'zod'
import { draftFromInterview, clip } from '../../../packages/interview/schema.mjs'
import { selection, compile } from '../../../packages/skill-production/compile.mjs'
import { archive } from '../../../packages/skill-production/archive.mjs'
import { parse } from './errors.mjs'

const PLACEHOLDER = '一项待命名的判断方法'
const LIST = ['signals', 'logic', 'exceptions', 'steps']
export const FIELD_KEYS = ['scenario', 'signals', 'logic', 'exceptions', 'steps', 'basis']
const REQUIRED = ['scenario', 'signals', 'logic', 'exceptions']
const tidy = s => String(s || '').replace(/\s+/g, ' ').trim()
const valueOf = (d, k) => LIST.includes(k) ? (d[k] ?? []).map(tidy).filter(Boolean) : tidy(d[k])
const empty = v => Array.isArray(v) ? !v.length : !v

export function skillDraft(interview, now) {
  const d = draftFromInterview(interview, now)
  const named = d.name && d.name !== PLACEHOLDER ? d.name : interview.topic.title || PLACEHOLDER
  const fields = Object.fromEntries(FIELD_KEYS.map(k => [k, valueOf(d, k)]))
  return {
    title: clip(tidy(named), 60).padEnd(2, '。'),
    summary: clip(tidy(d.description), 500),
    fields,
    provenance: Object.fromEntries(FIELD_KEYS.filter(k => d.provenance?.[k]).map(k => [k, d.provenance[k]])),
    missing: REQUIRED.filter(k => empty(fields[k]))
  }
}

const text = z.string().max(2000)
const list = z.array(text).max(16)
const input = z.strictObject({
  fields: z.strictObject({ scenario: text, signals: list, logic: list, exceptions: list, steps: list.default([]), basis: text.default('') })
})

// 本人在确认页提交的字段。未改动的沿用采访出处，改写过的记为本人表达；AI 推断的内容经本人确认后记为引导后确认。
export function buildPackage(interview, body, now) {
  const { fields } = parse(input, body, '请核对字段：每项最多 16 条，每条不超过 2000 字')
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
  const build = compile(criteria, { market: true })
  return { build, zip: archive(build) }
}
