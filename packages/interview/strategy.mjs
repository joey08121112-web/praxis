// Praxis 采访策略：平台内采访与 Personal Agent 采访 Skill 共用的唯一来源。
// 修改本文件后同步更新 skills/praxis-interview/SKILL.md（test/strategy.test.mjs 会核对两者一致）。

// 沿着一次真实经历中的决策过程推进（参考 Critical Decision Method）。
// layers：该环节允许使用的引导层级；第 1 层永远是开放式提问。
export const SLOTS = [
  { key: 'case', label: '真实案例', hint: '一次具体发生过的经历', layers: [1, 2, 3], list: false },
  { key: 'signals', label: '关键信号', hint: '你通常最先关注什么信息', layers: [1, 2, 3, 5], list: true },
  { key: 'logic', label: '决策逻辑', hint: '如何一步步形成判断', layers: [1, 2, 3, 4, 5], list: true },
  { key: 'basis', label: '判断依据', hint: '为什么相信这样做是对的', layers: [1, 2, 3, 4, 5], list: false },
  { key: 'steps', label: '执行步骤', hint: '别人照着做时的具体操作', layers: [1, 2, 5], list: true },
  { key: 'exceptions', label: '例外情况', hint: '哪些情况下需要改变做法', layers: [1, 2, 4, 5], list: true },
  { key: 'result', label: '实际结果', hint: '用这种方法后发生了什么', layers: [1, 2], list: false },
  { key: 'scenario', label: '适用场景', hint: '什么时候、对谁最有用', layers: [1, 5], list: false }
]
export const SLOT_KEYS = SLOTS.map(s => s.key)
export const slotOf = key => SLOTS.find(s => s.key === key)

// 生成一份可确认的草稿所需的最少环节。
export const REQUIRED_SLOTS = ['case', 'signals', 'logic', 'basis']
// 授权出售前还必须具备的环节。
export const SALE_SLOTS = ['case', 'signals', 'logic', 'basis', 'exceptions', 'scenario']

export const LAYERS = [
  { n: 1, key: 'open', label: '开放式提问' },
  { n: 2, key: 'recall', label: '具体情境回忆' },
  { n: 3, key: 'contrast', label: '对比式引导' },
  { n: 4, key: 'counterfactual', label: '反事实提问' },
  { n: 5, key: 'options', label: '候选答案辅助' },
  { n: 6, key: 'confirm', label: '总结与本人确认' }
]

// 每个字段都必须带出处。AI 推断不能冒充本人经验。
export const PROVENANCE = {
  self: { label: '本人表达', mark: '●' },
  guided: { label: '引导后确认', mark: '◐' },
  source: { label: '授权资料', mark: '▣' },
  inferred: { label: 'AI 推断', mark: '○' }
}

export const NONE_OPTION = '以上都不符合，我有其他考虑'
export const noneOption = language => language === 'en' ? 'None of these. I had something else in mind.' : NONE_OPTION

// 回答质量判断：决定是否需要加深一层引导。
const HEDGES = /不知道|说不清|讲不清|说不上|不太清楚|不清楚|凭感觉|凭直觉|直觉吧|没想过|不好说|看情况|忘了|记不清|随便|都行|不确定|^嗯+$|^哦+$|^额+$|^呃+$/
const EN_HEDGES = /^(?:i (?:don['’]?t know|can['’]?t remember|am not sure)|i['’]?m not sure|not sure|(?:it )?depends|no idea|hard to say|just a feeling)[.!?]*$/i
export function assess(text, language) {
  const t = String(text || '').normalize('NFKC').replace(/\s+/g, ' ').trim()
  const size = [...t.replace(/[\s\p{P}]/gu, '')].length
  if (!size) return 'empty'
  if (size < 5 || (HEDGES.test(t) && size < 12) || (language === 'en' && EN_HEDGES.test(t))) return 'vague'
  if (size < 14) return 'brief'
  return 'rich'
}

// 引擎强制的防诱导约束：任何 adapter（规则或大模型）生成的问题都要通过。
export function checkQuestion(q, language) {
  const problems = []
  const marks = (q.text.match(/[？?]/g) || []).length
  if (marks !== 1) problems.push('每轮必须且只能有一个问题')
  if (q.options?.length) {
    if (q.layer !== 5) problems.push('只有第 5 层可以提供候选答案')
    if (q.options.at(-1) !== noneOption(language)) problems.push('候选答案必须包含「' + noneOption(language) + '」')
  }
  if (q.layer < 5 && /是不是|难道|对吧|对不对|是否因为|你一定|显然|\b(?:surely|obviously|wouldn['’]?t you agree|you must have)\b/i.test(q.text)) problems.push('第 1 到 4 层不得使用诱导性措辞')
  return problems
}

// 把回答拆成条目时只做格式切分，不改写原意。
export function splitItems(text) {
  return String(text).split(/\n|[；;。]/).map(s => s.replace(/^\s*(?:\d+[.、)]|[-•·])\s*/, '').trim()).filter(s => [...s].length > 1)
}

// 从回答中选一句话复述，让用户感到被倾听。
export function echoOf(text) {
  const parts = String(text).split(/[，。；！？,.;!?：:\n]/).map(s => s.trim()).filter(s => [...s].length >= 4)
  if (!parts.length) return ''
  const fit = parts.filter(s => [...s].length <= 22).sort((a, b) => b.length - a.length)[0]
  return fit || [...parts[0]].slice(0, 18).join('') + '…'
}
