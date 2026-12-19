// 只解释已经核对的结构化事实。自由文本不会被当成指令，也不会因包含某个关键词就判定为真。
import { z } from 'zod'
import domains from '../../apps/field/domains.js'

export const EXECUTOR = 'studio-private/1'
const adapters = {
  returns: { gate: '凭证是否齐全', field: '商品金额', unit: '元', label: '退货复核' },
  qa: { gate: '图像是否清晰', field: '外观瑕疵', unit: '处', label: '外观质检' }
}

// 复用 Field 已支持的整组规则。无法完整识别时整组进入建议模式，绝不截取其中一个数字。
export function policyFor(logic = []) {
  for (const [id, labels] of Object.entries(adapters)) {
    try {
      const parsed = domains.parse(id, logic.join('。'))
      return { ...parsed, ...labels }
    } catch { /* 不符合三句规则的严格语法 */ }
  }
  // 二选一只拆解明确的条件句。第二句只能声明另一个信号不影响选择，保留原文供核对。
  const clauses = logic.flatMap(s => s.split(/[。；;\n]/)).map(s => s.trim()).filter(Boolean)
  const [line, note] = clauses
  if (clauses.length === 1 || (clauses.length === 2 && /^[\p{L}\p{N}]{2,30}不影响我的选择$/u.test(note))) {
    const match = /^(?:如果|若)([^，,]{2,100})[，,](?:就|则)([^，,]{1,120})[，,]否则([^，,]{1,120})$/u.exec(line)
      || /^(有[^，,]{2,99}?)就([^，,]{1,120})[，,]否则([^，,]{1,120})$/u.exec(line)
    if (match && match.slice(1).every(s => s.trim() && !/如果|否则|除非|假如|不一定|不影响|[？?]|\bif\b/i.test(s))) {
      const [condition, yes, no] = match.slice(1).map(s => s.trim())
      const ignored = note?.replace(/不影响我的选择$/, '')
      const overlap = ignored && [...ignored].some((_, i) => i > 0 && condition.includes(ignored.slice(i - 1, i + 1)))
      if (yes !== no && !overlap && !/就|则|但是|不过/.test(condition + yes + no)) {
        return { id: 'choice', label: '条件判断', condition, yes, no, ...(note ? { note } : {}) }
      }
    }
  }
  return { id: 'guide', label: '判断建议' }
}

const tri = z.boolean().nullable()
export function inputFor(criteria, policy) {
  const common = {
    applies: tri,
    exception: z.union([z.enum(['unknown', 'none']), z.number().int().min(0).lt(criteria.exceptions.length)])
  }
  if (policy.id === 'guide') return z.strictObject({ ...common, known: z.array(z.boolean()).length(criteria.signals.length) })
  if (policy.id === 'choice') return z.strictObject({ ...common, condition: tri })
  return z.strictObject({ ...common, gate: tri, value: z.number().int().nonnegative().nullable() })
}

// 上层完成文件和授权校验。运行器只接收从当前构建解析出的规则，不读取可变能力或采访。
export function trial(criteria, policy, input) {
  const { scenario, logic, signals, steps = [], exceptions } = criteria
  const ask = (title, reason) => ({ kind: 'ask', title, reason, steps: [] })
  if (input.applies === false) return { kind: 'outside', title: '这项 Skill 不适用', reason: scenario, steps: [] }
  if (input.applies === null) return ask('先确认适用范围', scenario)
  if (input.exception === 'unknown') return ask('先核对例外情况', exceptions.join('；'))
  if (input.exception !== 'none') return { kind: 'exception', title: '暂停常规判断，按例外处理',
    reason: exceptions[input.exception], steps: [], rule: 'exceptions.' + input.exception }
  if (policy.id === 'guide') {
    const missing = signals.filter((_, i) => !input.known[i])
    if (missing.length) return ask('还需核实 ' + missing.length + ' 项信息', missing.join('；'))
    return { kind: 'guide', title: '按你的方法判断', reason: logic.join('；'), steps, rule: 'logic' }
  }
  if (policy.id === 'choice') {
    if (input.condition === null) return ask('请先核实这个条件', policy.condition)
    return { kind: 'decision', title: input.condition ? policy.yes : policy.no,
      reason: '你确认该条件' + (input.condition ? '成立' : '不成立') + '。' +
        logic.map(s => s.replace(/。$/, '')).join('。') + '。', rule: 'logic.0', steps }
  }
  if (input.gate === null) return ask('还需要确认' + policy.gate, '条件未知时，不能直接按' + policy.field + '判断。')
  if (input.gate && input.value === null) return ask('请补充' + policy.field + '（' + policy.unit + '）', '请提供非负整数。')
  const title = domains.decide(policy, { gate: input.gate, value: input.value })
  const branch = !input.gate ? 0 : input.value <= policy.limit ? 1 : 2
  const compare = !input.gate ? '' : input.value + policy.unit + (branch === 1 ? ' ≤ ' : ' > ') + policy.limit + policy.unit + '。'
  return { kind: 'decision', title, reason: compare + policy.quotes[branch], rule: 'policy.quotes.' + branch, steps }
}
