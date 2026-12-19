import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  SLOTS, LAYERS, NONE_OPTION, PACKS, packOf, assess, checkQuestion,
  startInterview, respond, editAnswer, pause, resume, finishEarly, progress,
  draftFromInterview, checkCapability, toInboxDraft, scriptedAdapter, OPEN_QUESTION
} from '../index.mjs'

const lastAi = s => s.turns.filter(t => t.role === 'ai' && t.kind === 'question').at(-1)
const rich = '上个月用户说想要一个数据看板，销售也一直在催，我们差点就排进迭代了。'

test('每一个规则问题都只有一个问号，选项只在第 5 层且包含「以上都不符合」', () => {
  for (const id of Object.keys(PACKS)) {
    const pack = packOf(id)
    for (const slot of SLOTS) for (const layer of slot.layers) {
      const q = scriptedAdapter.question({ slot: slot.key, layer, pack, topic: { title: '测试话题' }, echo: '一句复述' })
      assert.deepEqual(checkQuestion({ ...q, layer }), [], id + '/' + slot.key + '/L' + layer + '：' + q.text)
    }
  }
})

test('充分回答直接进入下一个环节，不机械地走完所有层级', () => {
  let s = startInterview({ id: 'a', topic: { pack: 'product-demand' } })
  assert.equal(lastAi(s).slot, 'case')
  s = respond(s, { type: 'text', text: rich })
  assert.equal(lastAi(s).slot, 'signals')
  assert.equal(lastAi(s).layer, 1)
  assert.match(lastAi(s).text, /你提到「/)
  assert.equal(s.slots.case.provenance, 'self')
})

test('模糊回答逐层加深；「我说不清」直接给候选答案；选中项标为引导后确认', () => {
  let s = startInterview({ id: 'b', topic: { pack: 'product-demand' }, opening: rich })
  s = respond(s, { type: 'text', text: '说不清' })
  assert.equal(lastAi(s).layer, 2)
  assert.equal(s.slots.signals, undefined, '模糊回答不写入能力')
  s = respond(s, { type: 'stuck' })
  const q = lastAi(s)
  assert.equal(q.layer, 5)
  assert.equal(q.options.at(-1), NONE_OPTION)
  s = respond(s, { type: 'choice', choices: [q.options[1]] })
  assert.equal(s.slots.signals.provenance, 'guided')
  assert.equal(lastAi(s).slot, 'logic')
})

test('选择「以上都不符合」后请用户用自己的话说，并记为本人表达', () => {
  let s = startInterview({ id: 'c', topic: { pack: 'generic', title: '何时重构' }, opening: rich })
  s = respond(s, { type: 'stuck' })
  s = respond(s, { type: 'choice', choices: [NONE_OPTION] })
  assert.equal(lastAi(s).slot, 'signals')
  s = respond(s, { type: 'text', text: '看日志' })
  assert.equal(s.slots.signals.provenance, 'self')
  assert.equal(lastAi(s).slot, 'logic')
})

test('授权资料已有的环节不再提问，并标为授权资料', () => {
  const s = startInterview({ id: 'd', topic: { pack: 'generic', title: '报名超时' }, known: { case: '一次报名超时', signals: '写入结果未知', logic: '先查原状态' } })
  assert.equal(lastAi(s).slot, 'basis')
  assert.equal(s.slots.logic.provenance, 'source')
  assert.ok(s.turns.some(t => t.kind === 'note' && t.text.includes('不再重复问你')))
})

test('跳过、暂停、恢复、修改、提前结束', () => {
  let s = startInterview({ id: 'e', topic: { pack: 'product-demand' }, opening: rich })
  s = respond(s, { type: 'skip' })
  assert.equal(s.slots.signals.status, 'skipped')
  s = pause(s)
  assert.equal(s.status, 'paused')
  assert.throws(() => respond(s, { type: 'text', text: 'x' }))
  s = resume(s)
  assert.equal(s.status, 'active')
  const idx = s.turns.findIndex(t => t.role === 'user' && t.kind === 'text')
  s = editAnswer(s, idx, '改过之后的案例：两个月前客户要导出功能')
  assert.equal(s.slots.case.text, '改过之后的案例：两个月前客户要导出功能')
  s = finishEarly(s)
  assert.equal(s.status, 'review')
  const cap = draftFromInterview(s)
  assert.equal(checkCapability(cap).canConfirm, false, '缺少关键环节时不能直接确认')
})

test('完整采访生成的草稿：字段带出处、名称为 AI 推断、只是候选、可映射到现有 MCP 草稿', () => {
  let s = startInterview({ id: 'f', topic: { pack: 'product-demand' }, opening: rich })
  const answers = ['我最先注意到提需求的是销售，不是每天用产品的人。', '我会先看用户现在怎么解决这个问题，如果他们已经用表格凑合得很好，说明需求没那么强。',
    '以前做过一个导出功能，客户强烈要求，上线后三个月只用了两次。', '先访谈三位用户；再给他们一个表格版本试一周；最后看谁在重复使用。',
    '涉及安全、合规或者线上故障时，不做验证直接修。', '只有一位客户每周打开表格，我们没做看板，省下两周。', '团队不清楚用户真实问题、但有人强烈要求某个功能的时候。']
  for (const text of answers) s = respond(s, { type: 'text', text })
  assert.equal(s.status, 'review')
  assert.ok(progress(s).every(p => p.status === 'filled'))
  const cap = draftFromInterview(s)
  assert.equal(cap.status, 'candidate')
  assert.equal(cap.provenance.name, 'inferred')
  assert.equal(cap.provenance.logic, 'self')
  assert.equal(cap.steps.length, 3)
  const check = checkCapability(cap)
  assert.equal(check.canConfirm, true)
  assert.equal(check.canSell, false)
  const draft = toInboxDraft(cap)
  assert.equal(draft.kind, 'general')
  assert.ok(draft.steps.length >= 1 && draft.steps.length <= 8)
  assert.ok(draft.limits.length > 0)
})

test('首页开场：用户的第一句话就是真实案例', () => {
  const s = startInterview({ id: 'g', topic: {}, opening: rich })
  assert.equal(s.turns[0].text, OPEN_QUESTION)
  assert.equal(s.slots.case.provenance, 'self')
})

test('不合规的 adapter 输出会被拦截并退回规则模板', () => {
  const leading = { id: 'bad', question: () => ({ text: '你是不是因为担心浪费？还有别的原因吗？' }) }
  const s = startInterview({ id: 'h', topic: { pack: 'generic', title: 't' }, adapter: leading })
  assert.equal((lastAi(s).text.match(/？/g) || []).length, 1)
  assert.doesNotMatch(lastAi(s).text, /是不是/)
})

test('回答质量判断', () => {
  assert.equal(assess(''), 'empty')
  assert.equal(assess('不知道'), 'vague')
  assert.equal(assess('凭感觉吧，说不清'), 'vague')
  assert.equal(assess('行为比嘴巴诚实'), 'brief')
  assert.equal(assess(rich), 'rich')
})

test('Personal Agent Skill 与共享策略一致（环节、层级、兜底选项）', () => {
  const skill = readFileSync(new URL('../../../skills/praxis-interview/SKILL.md', import.meta.url), 'utf8')
  for (const slot of SLOTS) assert.ok(skill.includes('| ' + slot.label + ' | ' + slot.hint + ' | ' + slot.layers.join(', ') + ' |'), slot.label)
  for (const layer of LAYERS) assert.ok(skill.includes(layer.label), layer.label)
  assert.ok(skill.includes(NONE_OPTION))
})

test('Studio 英文提问覆盖每个层级，沿用相同的选项和防诱导限制', () => {
  const language = 'en'
  const pack = packOf('generic', language)
  for (const slot of SLOTS) for (const layer of slot.layers) {
    const q = scriptedAdapter.question({ slot: slot.key, layer, pack, topic: { title: 'Example' }, echo: 'A detail', state: { language } })
    assert.deepEqual(checkQuestion({ ...q, layer }, language), [])
    assert.doesNotMatch(JSON.stringify(q), /\p{Script=Han}/u)
    if (layer === 5) assert.match(q.options.at(-1), /^None of these/)
  }
  assert.ok(checkQuestion({ text: 'Surely this was right?', layer: 1 }, language).length)
})
