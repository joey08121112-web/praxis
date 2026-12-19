// 把一次 AI 对话（采访）整理成可上架的 SKILL.md。只搬运本人回答，名称与简介由规则起草，上架前由本人核对。
import { draftFromInterview, clip } from '../../../packages/interview/schema.mjs'
import { REQUIRED_SLOTS } from '../../../packages/interview/strategy.mjs'

const PLACEHOLDER = '一项待命名的判断方法'
const MISSING = { case: '真实案例', signals: '关键信号', logic: '决策逻辑', basis: '判断依据' }
const tidy = s => String(s || '').replace(/\s+/g, ' ').trim()
const list = (items, ordered) => items.map((x, i) => (ordered ? i + 1 + '. ' : '- ') + tidy(x)).join('\n')

export function skillDoc(interview, now) {
  const d = draftFromInterview(interview, now)
  const named = d.name && d.name !== PLACEHOLDER ? d.name : interview.topic.title || PLACEHOLDER
  const title = clip(tidy(named), 60).padEnd(2, '。')
  const summary = clip(tidy(d.description), 500)
  const sections = [
    ['适合什么时候用', d.scenario && tidy(d.scenario)],
    ['先看哪些信号', d.signals?.length && list(d.signals)],
    ['怎么判断', d.logic?.length && list(d.logic)],
    ['为什么这样判断', d.basis && tidy(d.basis)],
    ['具体怎么做', d.steps?.length && list(d.steps, true)],
    ['例外情况', d.exceptions?.length && list(d.exceptions)],
    ['真实案例', d.cases?.length && d.cases.map(c => tidy(c.text) + (c.result ? '\n\n结果：' + tidy(c.result) : '')).join('\n\n')],
    ['实际结果', !d.cases?.length && d.results && tidy(d.results)]
  ].filter(([, body]) => body)
  // 前置信息使用 JSON 字符串，也是合法的 YAML 双引号字符串。
  const markdown = ['---', 'name: ' + JSON.stringify(title), 'description: ' + JSON.stringify(summary), '---', '',
    '# ' + title, '', summary, '',
    ...sections.flatMap(([h, body]) => ['## ' + h, '', body, '']),
    '---', '', '由 Praxis AI 对话整理，内容来自作者本人的回答；名称和简介由 AI 起草，作者上架前已核对。'].join('\n')
  const missing = REQUIRED_SLOTS.filter(k => !interview.slots[k]?.text).map(k => MISSING[k])
  return { title, summary, markdown, missing }
}
