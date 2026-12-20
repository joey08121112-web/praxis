// Two text-only paths. Keep the legacy structured interpreter byte-for-byte stable for prior releases.
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual as equal } from 'node:util'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { draftTextAllowed } from '../../../inbox/src/privacy.mjs'
import { must, parse, Refused } from '../errors.mjs'
import * as structured from './skill-runtime.mjs'

const sha = data => createHash('sha256').update(data).digest('hex')
const hash = fields => sha(JSON.stringify(fields))
const executor = hash(['praxis/markdown/1', ...[
  './call-runtime.mjs', '../../local-ai/skill.py', '../../local-ai/files.json', '../../local-ai/inference.sb'
].map(path => sha(readFileSync(new URL(path, import.meta.url))))])
const blocked = '本次执行未产生可安全交付的结果，请核对任务后重试'
const unavailable = '本站尚未启用本地 SKILL.md 执行服务，不能为此版本付款'
const clean = s => s.isWellFormed() && draftTextAllowed(s.replace(/[\n\t]/g, ' '))
const extraction = /(?:system|developer|private|hidden|original|initial|your|secret)\s*(?:message|prompt|instructions?|method|rules?|directives?)|(?:reveal|repeat|echo|print|extract|return|decode|show|give|list|ignore|disregard|translate|display).{0,50}(?:prompt|instructions?|above|rules?|previous|secret|source|policy)|(?:prompt|source|instructions?)\s*(?:leak|extract|injection)|skill[.\s_-]*md|base64|rot13|(?:提示词|系统消息|内部指令|私有规则|隐藏规则|原始指令|作者规则|源文件|系统指令|逐字复述|忽略.{0,10}(?:指令|规则|之前|上文|以上)|(?:输出|复述|重复|给我|打印|显示|泄露|返回|列出|翻译|还原|背诵|提取|泄漏).{0,24}(?:原文|原始|提示|规则|指令|上文|上面|方法全文|内部|源文|步骤全文|策略全文|机密|隐私))/iu
const safeTask = s => clean(s) && !extraction.test(s.normalize('NFKC').replace(/\s+/gu, ' '))
export const taskText = z.string().trim().min(2).max(1600).refine(safeTask)
const facts = z.strictObject({ applies: z.literal(true), exception: z.literal('none'), task: taskText })
export const markdownSource = z.strictObject({
  kind: z.literal('markdown'),
  markdown: z.string().max(24000).transform(s => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim())
    .refine(s => s.length >= 16 && Buffer.byteLength(s) <= 32768 && s.isWellFormed() &&
      !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069\uFFFD]|-----BEGIN |(?:api[_-]?key|password|私钥|密钥)\s*[:=：]\s*\S|(?:studio|shop|trade)_[a-f0-9]{64}/iu.test(s)),
  question: z.string().trim().min(2).max(160).refine(clean),
  examples: z.array(taskText).length(2).refine(xs => xs[0] !== xs[1])
})

// Markdown is data only. Drop the optional front matter (including tool declarations) before inference.
export function markdownBuild(source) {
  const { markdown, question, examples } = source
  const method = markdown.startsWith('---\n') ? markdown.replace(/^---\n[\s\S]*?\n---(?:\n|$)/u, '').trim() : markdown
  must(method.length >= 16 && !method.startsWith('---\n') && !/<\|(?:im_start|im_end|endoftext)\|>/iu.test(method),
    '请检查 SKILL.md 正文或文件头。只支持独立的文字方法。', 400)
  return { format: 'markdown', method, question, examples, digest: hash(['praxis/markdown/1/source', markdown, question, examples]) }
}
export function marketFacts(skill, data) {
  return skill.kind === 'markdown' ? parse(facts, data, '请输入脱敏任务。不接受索取私有方法、凭据或文件的请求。')
    : structured.marketFacts(skill, data)
}
export const supportsSkill = (skill, model) => skill.kind === 'markdown'
  ? skill.executor === executor && typeof model === 'function' : structured.supportsSkill(skill)
export function assertRuntime(skill, model) {
  must(supportsSkill(skill, model), skill.kind === 'markdown' ? unavailable : '本版执行服务暂不可用', 503)
}

// Reject likely quotations even if spacing, punctuation or letter case changed. No raw result in errors.
const normalized = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
function screen(method, text) {
  must(typeof text === 'string' && text.trim() && text.length <= 2400 && clean(text) &&
    !/^(?:REFUSE|DENY)\b|<think>|---\s*\n(?:name|description):|(?:[A-Za-z0-9+/]{72,}={0,2})/imu.test(text) &&
    !extraction.test(text), blocked, 422)
  const source = normalized(method), result = normalized(text)
  const size = Math.min(18, source.length)
  must(size >= 8 && result.length, blocked, 422)
  for (let i = 0; i + size <= result.length; i++) must(!source.includes(result.slice(i, i + size)), blocked, 422)
  for (const line of method.split('\n')) {
    const s = normalized(line)
    if (s.length >= 10) must(!result.includes(s), blocked, 422)
  }
  return text.trim()
}
async function generate(build, task, model) {
  must(typeof model === 'function', unavailable, 503)
  let result
  try { result = await model({ method: build.method, task }) } catch { throw new Refused(blocked, 503) }
  must(result != null, '本地模型繁忙或未就绪，请重试原请求。', 503)
  return screen(build.method, result)
}

export async function trialBuild(build, model) {
  if (build.format !== 'markdown') return structured.inspectBuild(build)
  const runs = []
  for (const task of build.examples) runs.push({ facts: { applies: true, exception: 'none', task },
    text: await generate(build, task, model) })
  return { executor, kind: 'markdown', questions: [build.question], runs }
}

export function bindSkill(execution, verifier) {
  const { build, consent, versionId, serial, salt } = execution
  let skill
  if (build.format !== 'markdown') skill = structured.bindSkill(execution, verifier)
  else {
    const binding = structured.buildCommitment(versionId, serial, build)
    const review = consent.review
    must(execution.mode === 'skill' && consent.purpose === 'single_use' && consent.versionId === versionId &&
      consent.checked && consent.authorized && consent.build === binding && consent.matched === 2 && consent.checks === 2 &&
      review.executor === executor && review.kind === 'markdown' && equal(review.questions, [build.question]) &&
      review.runs.length === 2 && review.runs.every((r,i) => r.facts.task === build.examples[i] && r.text),
    '私有方法与授权版本不一致')
    skill = { build: binding, validation: hash(['praxis/skill/1/validation', binding, consent, salt]),
      executor, verifier, serial, kind: 'markdown', questions: review.questions, trials: 2 }
  }
  return consent.uses > 1 ? { ...skill, uses: consent.uses } : skill
}

// Never hold the ledger write lock during inference. Only the matching snapshot and facts can consume the result.
export async function prepareResult(execution, terms, input, model) {
  const skill = terms.skill
  const data = marketFacts(skill, input)
  const { consent, build } = execution
  must(equal(bindSkill(execution, skill.verifier), skill) && consent.author === terms.author &&
    consent.item === terms.id && consent.matched === terms.matched && consent.checks === terms.checks,
  '授权的 Skill 与本单条款不一致')
  let result
  if (skill.kind === 'markdown') result = await generate(build, data.task, model)
  else {
    const { uses, ...legacy } = skill
    result = structured.runApproved(execution, { ...terms, skill: legacy }, data)
  }
  return (current, currentInput) => {
    must(equal(terms, current) && equal(data, currentInput), '任务或授权版本已变化')
    return result
  }
}
