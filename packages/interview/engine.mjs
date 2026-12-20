// 采访引擎：纯函数状态机，输入输出都可序列化。
// 问题的「措辞」由 adapter 生成（默认是本机规则 adapter；可替换为大模型 adapter），
// 但「问什么、问几层、记录成什么出处」由引擎决定，并对 adapter 输出做防诱导校验。
import { SLOTS, slotOf, assess, checkQuestion, echoOf, noneOption } from './strategy.mjs'
import { packOf, englishLabels } from './packs.mjs'
import { clip } from './schema.mjs'

export const OPEN_QUESTION = '最近一次让你觉得「这件事我有把握」的判断，是什么事？'
export const openingQuestion = language => language === 'en' ? packOf('generic', language).question('case', 1) : OPEN_QUESTION
const MAX_USER_TURNS = 40
const ACKS = ['明白了。', '记下了。', '好的。', '嗯，我听明白了。']
// 回应刚才的回答：复述原话，并说明记在哪个环节，让对话像交谈而不是填表。只复述、不评价、不补充。
function reflect(slot, text, en) {
  const echo = en ? excerpt(text) : echoOf(text || ''), label = en ? englishLabels[slot] : slotOf(slot)?.label
  if (en) return echo ? 'I’ve added “' + echo + '” to ' + label + '. ' : 'I’ve added that to ' + label + '. '
  if (!label) return ''
  return echo ? '你提到「' + echo + '」，我记在「' + label + '」里。' : '好，我记在「' + label + '」里。'
}

// 英语复述取完整单词，避免在单词中间截断。
function excerpt(text) {
  const first = text.split(/[.?!。！？\n]/, 1)[0].trim().replace(/\s+/g, ' ')
  if (first.length <= 54) return first
  return clip(first, 53).replace(/\s+\S*…$/, '…')
}

// 默认 adapter：模板 + 复述用户原话。不调用任何模型，不发送任何数据。
export const scriptedAdapter = {
  id: 'scripted',
  question({ slot, layer, pack, topic, echo, state }) {
    let text = pack.question(slot, layer) || ''
    const mention = state?.language === 'en' ? 'You mentioned “' + echo + '”. ' : '你提到「' + echo + '」。'
    text = text.replace('{topic}', () => clip(topic.title, 24)).replace('{echo}', () => echo ? mention : '')
    const q = { text }
    if (layer === 5) { q.options = pack.options(slot); q.multi = pack.multi(slot) }
    return q
  }
}

export function startInterview({ id, topic, language, origin = { type: 'open' }, known = {}, opening, intro, now = new Date().toISOString(), adapter = scriptedAdapter }) {
  const en = language === 'en'
  const pack = packOf(topic.pack, language)
  const state = {
    id, origin, ...(en ? { language } : {}), status: 'active', createdAt: now, updatedAt: now, adapter: adapter.id,
    topic: { title: topic.title || pack.title || (en ? 'A decision you felt confident about' : '一次让你有把握的判断'), name: topic.name ?? pack.name ?? null, pack: pack.id },
    context: topic.context || pack.context,
    turns: [], slots: {}, cursor: null
  }
  for (const [key, text] of Object.entries(known)) {
    if (slotOf(key) && String(text || '').trim()) state.slots[key] = { text: String(text).trim(), provenance: 'source', status: 'filled' }
  }
  const learned = Object.keys(state.slots).map(k => slotOf(k).label)
  if (intro) state.turns.push({ role: 'ai', kind: 'note', text: intro, at: now })
  if (learned.length) state.turns.push({ role: 'ai', kind: 'note', text: '你授权的资料里已经写到了' + learned.join('、') + '，这些我先整理在右侧，不再重复问你，最后请你一起确认。', at: now })
  if (opening !== undefined) {
    // 首页对话：开场问题已经问过，用户的第一句话就是这次的真实案例。
    state.turns.push({ role: 'ai', kind: 'question', slot: 'case', layer: 1, text: openingQuestion(language), at: now })
    state.cursor = { slot: 'case', layer: 1, tries: 0 }
    const next = respond(state, { type: 'text', text: opening }, { now, adapter })
    if (!topic.title && next.slots.case?.text) next.topic.title = (en ? excerpt : echoOf)(next.slots.case.text) || next.topic.title
    return next
  }
  return ask(state, null, now, adapter)
}

// 对话外补进了内容（例如本人上传的资料）之后：接着问第一个还没聊到的环节，环节都齐了就进入整理。
export function advance(prev, { now = new Date().toISOString(), adapter = scriptedAdapter } = {}) {
  const state = structuredClone(prev)
  if (state.status !== 'active') return state
  return ask(state, null, now, adapter, undefined, true)
}

function nextSlot(state) {
  return SLOTS.find(s => !state.slots[s.key] || state.slots[s.key].status === 'partial')?.key
}

function ask(state, prefix, now, adapter, forced, echoed = false) {
  const slot = forced?.slot || nextSlot(state)
  if (!slot) return toReview(state, now)
  const layer = forced?.layer || slotOf(slot).layers[0]
  const pack = packOf(state.topic.pack, state.language)
  const last = [...state.turns].reverse().find(t => t.role === 'user' && t.kind === 'text')
  const echo = forced || echoed ? '' : (state.language === 'en' ? excerpt : echoOf)(last?.text || '')
  let q = safeQuestion(adapter, { slot, layer, pack, topic: state.topic, echo, state })
  if (forced?.text) q = { text: forced.text }
  const text = (prefix || '') + q.text
  state.turns.push({ role: 'ai', kind: 'question', slot, layer, text, options: q.options, multi: q.multi, at: now })
  state.cursor = { slot, layer, tries: forced?.tries || 0, freeform: !!forced?.freeform }
  state.updatedAt = now
  return state
}

// adapter 的输出必须通过防诱导校验，否则退回规则模板。
function safeQuestion(adapter, args) {
  try {
    const q = adapter.question(args)
    if (q?.text && !checkQuestion({ ...q, layer: args.layer }, args.state.language).length) return q
  } catch {}
  return scriptedAdapter.question(args)
}

function record(state, slot, text, provenance, status) {
  const prev = state.slots[slot]
  const merged = prev?.status === 'partial' && prev.text ? prev.text + '\n' + text : text
  const turn = state.turns.length - 1
  const mixed = prev?.status === 'partial' && [prev.provenance, provenance].includes('guided')
  state.slots[slot] = { text: merged, provenance: mixed ? 'guided' : provenance, status, turns: [...(prev?.turns || []), turn] }
}

function escalate(state, now, adapter, reason) {
  const en = state.language === 'en'
  const { slot, layer, tries } = state.cursor
  const layers = slotOf(slot).layers
  let next = layers[layers.indexOf(layer) + 1]
  if (reason === 'stuck' && layers.includes(5) && layer < 5) next = 5
  if (!next) {
    if (!state.slots[slot]) state.slots[slot] = { status: 'open', text: '' }
    else state.slots[slot].status = 'filled'
    return ask(state, en ? 'Let’s leave that for now. You can come back to it later. ' : '这个问题我们先放一放，之后随时可以补充。', now, adapter)
  }
  const prefix = en
    ? ({ stuck: 'Let’s try another way. ', rephrase: 'Let me rephrase that. ', brief: 'Let’s get more specific. ', vague: 'Take your time. ' })[reason]
    : reason === 'stuck' ? '没关系，换个方式。' : reason === 'rephrase' ? '换个问法。' : reason === 'brief' ? '再具体一点：' : '没关系，我们慢慢来。'
  return ask(state, prefix, now, adapter, { slot, layer: next, tries: tries + 1 })
}

export function respond(prev, input, { now = new Date().toISOString(), adapter = scriptedAdapter } = {}) {
  const state = structuredClone(prev)
  if (state.status !== 'active') throw Error('采访不在进行中')
  if (!state.cursor) return ask(state, null, now, adapter)
  const { slot, layer } = state.cursor
  const userTurns = state.turns.filter(t => t.role === 'user').length
  const en = state.language === 'en'
  const ack = en ? 'Got it. ' : ACKS[userTurns % ACKS.length]
  if (userTurns >= MAX_USER_TURNS) return toReview(state, now)

  if (input.type === 'skip') {
    state.turns.push({ role: 'user', kind: 'skip', slot, text: en ? 'Skip this question' : '跳过这个问题', at: now })
    if (!state.slots[slot]?.text) state.slots[slot] = { status: 'skipped', text: '' }
    else state.slots[slot].status = 'filled'
    return ask(state, en ? 'Let’s skip that one. ' : '好，我们跳过这个。', now, adapter)
  }
  if (input.type === 'stuck' || input.type === 'rephrase') {
    state.turns.push({ role: 'user', kind: input.type, slot, text: input.type === 'stuck' ? (en ? 'I’m not sure' : '我说不清') : (en ? 'Rephrase' : '换个问法'), at: now })
    return escalate(state, now, adapter, input.type)
  }
  if (input.type === 'choice') {
    const choices = (input.choices || []).map(String).filter(Boolean)
    if (!choices.length) throw Error('请至少选择一项')
    const other = String(input.other || '').trim()
    const none = noneOption(state.language), separator = en ? '; ' : '；'
    const own = choices.filter(c => c !== none)
    state.turns.push({ role: 'user', kind: 'choice', slot, text: [...own, ...(other ? [other] : choices.includes(none) ? [none] : [])].join(separator), at: now })
    if (own.length) record(state, slot, own.join(separator), 'guided', 'filled')
    if (other) record(state, slot, other, 'self', 'filled')
    if (!own.length && !other) {
      return ask(state, en ? 'Tell me in your own words. ' : '好的，那就用你自己的话说。', now, adapter, { slot, layer: 1, tries: 9, freeform: true, text: en ? 'What else did you have in mind?' : '你自己的考虑是什么？' })
    }
    return ask(state, reflect(slot, '', en) || ack, now, adapter)
  }
  const text = String(input.text || '').trim()
  if (!text) throw Error('回答不能为空')
  if ([...text].length > 2000) throw Error('回答太长了，请分几次说')
  const quality = assess(text, state.language)
  state.turns.push({ role: 'user', kind: 'text', slot, text, quality, at: now })
  if (state.cursor.freeform || quality === 'rich' || (quality === 'brief' && state.slots[slot]?.status === 'partial')) {
    record(state, slot, text, 'self', 'filled')
    return ask(state, reflect(slot, text, en) || ack, now, adapter, undefined, true)
  }
  if (quality === 'brief') {
    record(state, slot, text, 'self', 'partial')
    const layers = slotOf(slot).layers
    if (layers.indexOf(layer) + 1 >= layers.length || state.cursor.tries >= 1) {
      state.slots[slot].status = 'filled'
      return ask(state, reflect(slot, text, en) || ack, now, adapter, undefined, true)
    }
    // 回答偏短：保留原话，再追问一层具体情境。
    return escalate(state, now, adapter, 'brief')
  }
  return escalate(state, now, adapter, 'vague')
}

// 修改之前的一条回答：只改该条原话以及由它记录的环节内容。
export function editAnswer(prev, turnIndex, text, now = new Date().toISOString()) {
  const state = structuredClone(prev)
  const turn = state.turns[turnIndex]
  if (!turn || turn.role !== 'user' || turn.kind !== 'text') throw Error('只能修改自己输入的回答')
  const next = String(text || '').trim()
  if (!next) throw Error('回答不能为空')
  if ([...next].length > 2000) throw Error('回答太长了，请分几次说')
  const old = turn.text
  const s = state.slots[turn.slot]
  // 一次回答可以包含多行，两次回答也可以相同。按记录过的轮次重建，避免误改其他回答。
  if (s?.turns?.includes(turnIndex)) {
    const texts = s.turns.map(i => state.turns[i]?.text)
    if (texts.join('\n') === s.text) {
      texts[s.turns.indexOf(turnIndex)] = next
      s.text = texts.join('\n')
    } else if (s.text === old) s.text = next
    else throw Error('无法定位原回答，请在整理页修改对应内容')
  }
  turn.text = next; turn.edited = now
  state.updatedAt = now
  return state
}

export function pause(prev, now = new Date().toISOString()) {
  const state = structuredClone(prev)
  if (state.status === 'active') state.status = 'paused'
  state.updatedAt = now
  return state
}
export function resume(prev, now = new Date().toISOString()) {
  const state = structuredClone(prev)
  if (state.status === 'paused') {
    state.status = 'active'
    const q = [...state.turns].reverse().find(t => t.role === 'ai' && t.kind === 'question')
    state.turns.push({ role: 'ai', kind: 'note', text: state.language === 'en' ? 'Welcome back. Let’s pick up where we left off.' : '欢迎回来。我们接着上次的问题聊。', at: now })
    if (q) state.turns.push({ ...q, at: now })
  }
  state.updatedAt = now
  return state
}

function toReview(state, now) {
  state.status = 'review'
  state.cursor = null
  state.turns.push({ role: 'ai', kind: 'summary', text: state.language === 'en' ? 'Thanks. I’ve put together a draft for you to review.' : '谢谢你。我把刚才聊的内容整理成了一份能力草稿，请看看哪里理解得不对。', at: now })
  if (!state.topic.name) state.topic.name = inferName(state)
  state.updatedAt = now
  return state
}

// 「继续完善」：重新打开已进入总结的采访，只追问跳过或没聊清的环节。
export function reopen(prev, { now = new Date().toISOString(), adapter = scriptedAdapter } = {}) {
  const state = structuredClone(prev)
  if (state.status !== 'review') throw Error('采访不在总结阶段')
  for (const k of Object.keys(state.slots)) if (['skipped', 'open'].includes(state.slots[k].status)) delete state.slots[k]
  state.status = 'active'
  state.turns.push({ role: 'ai', kind: 'note', text: state.language === 'en' ? 'Let’s fill in the gaps.' : '好的，我们把还没说清的部分补上。', at: now })
  return ask(state, null, now, adapter)
}

// 用户主动提前结束：用已有内容生成草稿，缺失环节在草稿里标出。
export function finishEarly(prev, now = new Date().toISOString()) {
  const state = structuredClone(prev)
  if (!['active', 'paused'].includes(state.status)) return state
  state.turns.push({ role: 'user', kind: 'finish', text: state.language === 'en' ? 'Finish & review' : '先到这里', at: now })
  return toReview(state, now)
}

// 名称是 AI 推断（界面会标注并请本人确认）：先按领域关键词归类，归不了类再复述用户原话。
const NAMES = [
  [/退货.{0,8}复核|凭证齐全且金额不超过/, '退货申请的复核分流'],
  [/外观.{0,8}质检|图像清晰且瑕疵不超过/, '外观质检的复核分流'],
  [/重构|技术债|代码|架构/, '代码重构时机判断'],
  [/招聘|候选人|面试/, '候选人判断'],
  [/投资|估值|融资|项目风险/, '项目风险判断'],
  [/销售|成交|客户.{0,6}(跟进|推销|签约)|推销/, '客户推进节奏判断'],
  [/设计|页面|交互|体验/, '页面问题诊断'],
  [/需求|功能|开发|上线|迭代|用户/, '需求是否值得投入的判断'],
  [/方案/, '方案取舍判断'],
  [/复盘|项目/, '项目中的关键判断']
]
export function inferName(state) {
  // 适用场景说明了要解决的问题，开场案例可能只提到某个部门或角色。
  const scene = state.slots.scenario?.text || ''
  const text = ['logic', 'signals', 'case'].map(k => state.slots[k]?.text || '').join(' ')
  if (state.language === 'en') return excerpt(scene || state.slots.logic?.text || '') || 'My decision guide'
  const hit = NAMES.find(([re]) => re.test(scene)) || NAMES.find(([re]) => re.test(text))
  if (hit) return hit[1]
  const first = state.slots.case?.text || state.slots.logic?.text || ''
  return first ? '「' + echoOf(first).replace(/…$/, '') + '」背后的判断方法' : null
}

export function progress(state) {
  return SLOTS.map(s => {
    const v = state.slots[s.key]
    const current = state.cursor?.slot === s.key && state.status === 'active'
    return {
      key: s.key, label: state.language === 'en' ? englishLabels[s.key] : s.label, hint: s.hint, current,
      status: v?.status || 'pending', provenance: v?.provenance || null, preview: v?.text ? clip(v.text.replace(/\n/g, ' '), 46) : ''
    }
  })
}

// 校准：按能力内容生成「示例推演」，再由本人判断是否一致。规则模板，界面标注为示例。
export function predict(cap, scenario) {
  const signal = cap.signals?.[0], logic = cap.logic?.[0], step = cap.steps?.[0]
  const parts = []
  if (signal) parts.push('先关注「' + clip(signal, 24) + '」')
  if (logic) parts.push('按「' + clip(logic, 30) + '」来判断')
  if (step) parts.push('第一步会「' + clip(step, 24) + '」')
  const pairs = e => [...e].slice(0, -1).map((ch, i) => ch + [...e][i + 1]).filter(p => /^[\u4e00-\u9fa5]{2}$/.test(p))
  const hit = (cap.exceptions || []).find(e => pairs(e).some(p => scenario.includes(p)))
  return { text: (parts.join('，') || '信息不足，无法推演') + '。' + (hit ? '这个情况可能触发例外：「' + clip(hit, 24) + '」。' : ''), basis: 'scripted' }
}
