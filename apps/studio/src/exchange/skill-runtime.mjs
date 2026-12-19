// 只能解释 Studio 自己编译的结构化包。没有脚本、插件、网络、模型或自由文本入口。
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual as equal } from 'node:util'
import { z } from 'zod'
import { inputFor, trial } from '../../../../packages/skill-production/adapters.mjs'
import { digest, loadBuild } from '../../../../packages/skill-production/compile.mjs'
import { draftTextAllowed } from '../../../inbox/src/privacy.mjs'
import { must, parse } from '../errors.mjs'

const hash = data => digest(JSON.stringify(data))
const executor = hash(['praxis/skill/1/runtime', ...[
  './skill-runtime.mjs', '../../../../packages/skill-production/adapters.mjs',
  '../../../../packages/skill-production/compile.mjs', '../../../field/domains.js'
].map(path => digest(readFileSync(new URL(path, import.meta.url))))])
export const supportsSkill = skill => skill.executor === executor

const common = { applies: z.literal(true), exception: z.literal('none') }
const ok = { applies: true, exception: 'none' }
function trialFacts(skill, data) {
  const schema = skill.kind === 'guide'
    ? z.strictObject({ ...common, known: z.array(z.boolean()).length(skill.questions.length) })
    : skill.kind === 'choice'
      ? z.strictObject({ ...common, condition: z.boolean() })
      : z.discriminatedUnion('gate', [
        z.strictObject({ ...common, gate: z.literal(false), value: z.null() }),
        z.strictObject({ ...common, gate: z.literal(true), value: z.int().nonnegative() })
      ])
  return parse(schema, data, '请核对适用范围、例外和本版本要求的事实，不接受未知条件')
}
export function marketFacts(skill, data) {
  const input = trialFacts(skill, data)
  must(!input.known || input.known.every(Boolean), '清单仍有缺项，请全部核实后再下单', 400)
  return input
}

function publicShape({ criteria, policy: p }) {
  const kind = p.id
  if (kind === 'guide') must(criteria.steps?.length, '此版本只能提供步骤提示。请先勾选操作步骤，生成并核对新版 Skill')
  const questions = kind === 'choice' ? [p.condition] : kind === 'guide' ? criteria.signals :
    [p.gate, p.field + '（' + p.unit + '）']
  must(questions.every(s => s.length <= 160 && draftTextAllowed(s)), '请先精简或脱敏对买家公开的条件')
  return { kind, questions }
}

function execute(loaded, facts) {
  const { criteria, policy } = loaded
  const input = parse(inputFor(criteria, policy), trialFacts(publicShape(loaded), facts))
  const result = trial(criteria, policy, input)
  // 仅放行作者已逐项核对的结论。提示模式只返回公开问题中的缺项或已同意交付的第一步。
  let text
  if (policy.id === 'guide') {
    text = result.kind === 'guide' ? '第一步建议为「' + result.steps[0] + '」。' : result.title + '。请先补齐清单中的缺项。'
  } else {
    must(result.kind === 'decision', '本次输入无法给出确定建议')
    text = '本次判断建议为「' + result.title + '」。'
  }
  must(text.length <= 1200 && draftTextAllowed(text), '请先精简或脱敏单次交付内容')
  return text
}

export function inspectBuild(build) {
  const loaded = loadBuild(build, JSON.parse(build.files['references/criteria.json']))
  must(loaded, 'Skill 包与已生成版本不一致')
  const shape = publicShape(loaded), { kind, questions } = shape
  const inputs = kind === 'choice' ? [{ condition: true }, { condition: false }] :
    kind === 'guide' ? [{ known: questions.map(() => true) }, { known: questions.map(() => false) }] : [
      { gate: false, value: null }, { gate: true, value: loaded.policy.limit },
      { gate: true, value: loaded.policy.limit + 1 }
    ]
  const runs = inputs.map(s => {
    const facts = { ...ok, ...s }
    return { facts, text: execute(loaded, facts) }
  })
  return { executor, ...shape, runs }
}

// 本人生成时的随机 UUID 隐藏原始包摘要。同一生成版在作者预览、询价、调价与订单中可直接对照。
export const buildCommitment = (versionId, serial, build) =>
  hash(['praxis/skill/1/build', versionId, serial, build.digest])

export function bindSkill(execution, verifier) {
  const { build, versionId, serial, salt, consent } = execution
  const review = inspectBuild(build)
  must(execution.mode === 'skill' && consent.purpose === 'single_use' && consent.versionId === versionId &&
    consent.matched >= 2 && consent.checked === true && consent.authorized === true && equal(consent.review, review),
  '核验记录、包或执行器与授权版本不一致')
  const binding = buildCommitment(versionId, serial, build)
  must(consent.build === binding, '包指纹与本人授权不一致')
  return { build: binding, validation: hash(['praxis/skill/1/validation', binding, consent, salt]),
    executor, verifier, serial, kind: review.kind, questions: review.questions, trials: review.runs.length }
}

export function runApproved(execution, terms, facts) {
  must(equal(bindSkill(execution, terms.skill.verifier), terms.skill) &&
    execution.consent.author === terms.author && execution.consent.item === terms.id &&
    execution.consent.matched === terms.matched && execution.consent.checks === terms.checks,
  '授权的 Skill 与本单条款不一致')
  const build = execution.build
  const loaded = loadBuild(build, JSON.parse(build.files['references/criteria.json']))
  const text = execute(loaded, marketFacts(terms.skill, facts))
  must(execution.consent.review.runs.some(run => run.text === text), '本单结果不在作者已核验的输出内')
  return text
}
