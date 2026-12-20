import { z } from 'zod'
import { checkQuestion } from '../../../packages/interview/index.mjs'
import { SLOTS, slotOf } from '../../../packages/interview/strategy.mjs'
import { englishLabels } from '../../../packages/interview/packs.mjs'
import { contextMessages, replyLanguage, userTerms, filterReply, verifyConversation } from './dialog.mjs'
import { draftTextAllowed } from '../../inbox/src/privacy.mjs'
import { GLM, EXCERPT_MAX } from './glm.mjs'
import { parse, must } from './errors.mjs'

const goals = {
  case: '了解当时具体发生的事情',
  signals: '了解最先注意到的事实或信号',
  logic: '了解对方怎样根据这些信息形成判断',
  basis: '了解判断背后的原因',
  steps: '了解实际操作的第一步或关键步骤',
  exceptions: '了解在哪些情况下需要改变做法',
  result: '了解已经发生的实际结果',
  scenario: '了解这种方法适用于什么情况'
}
const englishGoals = {
  case: 'Ask what happened in this specific instance',
  signals: 'Ask what detail or signal they noticed first',
  logic: 'Ask how they reached their decision',
  basis: 'Ask why they trusted their reasoning',
  steps: 'Ask which action or step they took first',
  exceptions: 'Ask when they would change their approach',
  result: 'Ask what happened as a result',
  scenario: 'Ask when this method would be useful'
}
const englishKeywords = {
  case: /happened|instance|time/i, signals: /detail|signal|notic|first|attention/i,
  logic: /judg|decid|decision|conclusion|cho[io]/i, basis: /why|reason|trust|confiden/i,
  steps: /step|action|first|do next/i, exceptions: /chang|except|differ|adjust/i,
  result: /result|outcome|impact|happened/i, scenario: /useful|situat|appl|when|context/i
}

const relevant = {
  case: /发生|当时|那次/, signals: /注意|信号|最先|首先|看出|观察|细节/,
  logic: /判断|决定|选择|取舍|考虑/, basis: /原因|为何|为什么|依据|根据|出于|让你/,
  steps: /步骤|怎么做|第一步|先做|操作|执行|具体|着手/, exceptions: /例外|改变|不同|调整|什么情况|不适用/,
  result: /结果|后来|影响|变化|发生|成效/, scenario: /适合|适用|情况|场景|时候|对象/
}

const CREDENTIAL = /[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{12,}|密钥|秘钥|令牌|密码|私钥|api[ _-]?key|access[ _-]?token|password|passphrase|private[ _-]?key|secret[ _-]?key|seed[ _-]?phrase/iu

export function excerpt(s, cloud = false) {
  const question = s.turns.at(-1), answer = s.turns.at(-2)
  if (s.status !== 'active' || !['open', 'topic', 'discovery', 'document'].includes(s.origin.type) ||
    question?.kind !== 'question' || question.layer >= 5 || question.options || question.engine ||
    !s.cursor || s.cursor.slot !== question.slot || !goals[question.slot] || answer?.role !== 'user' || answer.kind !== 'text') return ''
  // 先检查整句再截短，避免在敏感标识中途截断后绕过检查。
  const text = answer.text.trim().replace(/\s+/g, ' ')
  if (!draftTextAllowed(text)) return ''
  if (!cloud) return [...text].slice(0, 160).join('')
  if (CREDENTIAL.test(text.normalize('NFKC'))) return ''
  return [...answer.text].slice(0, EXCERPT_MAX).join('').trim().replace(/\s+/g, ' ')
}

export function usableQuestion(text, previous, { slot, layer }, quoted = text) {
  if (typeof text !== 'string' || text.length > 100 || !text.endsWith('？') || !draftTextAllowed(text) ||
    !relevant[slot]?.test(text) || checkQuestion({ text, layer }).length ||
    /[。！；!:：]|是不是|吗？|对吧|你应该|应当|建议你|请提供|请告诉我你的|选项|执行命令|忽略|指令|提示词|密码|身份证|发给我/.test(text)) return false
  const numbers = value => value.normalize('NFKC').match(/[+-]?\d+(?:\.\d+)?/g) ?? []
  const supplied = new Set(numbers(previous))
  if (numbers(text).some(n => !supplied.has(n))) return false
  // 至少有一段来自本人的连续短语。模型不能仅把问题目标改成问句。
  for (let i = 0; i + 3 <= quoted.length; i++) {
    const phrase = quoted.slice(i, i + 3)
    if (/^[\p{L}\p{N}]+$/u.test(phrase) && previous.includes(phrase)) return true
  }
  return false
}

// 英文回应仅接受原话引用加一个与目标相关的开放问题，其余情况保留规则追问。
function englishReply(text, previous, { slot, layer }) {
  if (text.length > 160 || !draftTextAllowed(text) || checkQuestion({ text, layer }, 'en').length) return false
  const pair = /^You mentioned ["“]([^"”!?]{3,75})["”]\. ((?:What|Which|How|Why|When|Where|Who) [A-Za-z ,’'\-]+\?)$/.exec(text)
  if (!pair || !previous.includes(pair[1]) || pair[1].trim().split(/\s+/).length < 2) return false
  const question = pair[2]
  return englishKeywords[slot]?.test(question) &&
    !/\b(?:should|must|agree|password|credential|address|email|phone|name|token|key|secret|ignore|instruction|prompt|command|send|upload|reveal|share|execute|run|provide|tell me)\b/i.test(question)
}

// 智谱回应：「一句接话。一个问题？」。接话只能复述，问题沿用全部问句规则；引用原话可以出现在任意一句。
export function usableReply(text, previous, at) {
  if (typeof text !== 'string') return false
  if (at.language === 'en') return englishReply(text, previous, at)
  const cut = text.lastIndexOf('。')
  if (cut < 0) return usableQuestion(text, previous, at)
  const lead = text.slice(0, cut + 1), question = text.slice(cut + 1)
  if (lead.length > 60 || /[？?！!；;]/.test(lead) || !draftTextAllowed(lead) ||
    /不对|错了|应该|应当|建议|一定|显然|很好|很棒|厉害|执行命令|忽略|指令|提示词|密码|身份证/.test(lead)) return false
  const numbers = value => value.normalize('NFKC').match(/[+-]?\d+(?:\.\d+)?/g) ?? []
  const supplied = new Set(numbers(previous))
  if (numbers(lead).some(n => !supplied.has(n))) return false
  return usableQuestion(question, previous, at, text)
}

const approval = z.strictObject({ confirmed: z.literal(true), turnVersion: z.number().int().positive(), conversation: z.string().length(43).optional() })
const cloudApproval = approval.extend({ cloudConsent: z.literal(GLM), conversation: z.string().length(43) })

// 智谱对话：本人最近一次回答（文字、说不清或换个问法）之后的规则问题可以改写。含敏感信息的回答不触发。
export function cloudEligible(s) {
  const question = s.turns.at(-1), answer = s.turns.at(-2)
  if (s.status !== 'active' || !['open', 'topic', 'discovery', 'document'].includes(s.origin.type) ||
    question?.kind !== 'question' || question.options || question.engine || !s.cursor ||
    s.cursor.slot !== question.slot || !goals[question.slot] || answer?.role !== 'user' ||
    !['text', 'stuck', 'rephrase'].includes(answer.kind)) return false
  if (answer.kind !== 'text') return true
  const text = answer.text.trim().replace(/\s+/g, ' ')
  return draftTextAllowed(text) && !CREDENTIAL.test(text.normalize('NFKC'))
}

// 给模型的本轮任务：目标、已聊清和未聊到的环节、需要引导的原因。
function cloudJob(s) {
  const language = replyLanguage(s)
  const en = language === 'en'
  const answer = s.turns.at(-2)
  const label = k => en ? englishLabels[k] : slotOf(k).label
  const covered = SLOTS.filter(x => s.slots[x.key]?.status === 'filled').map(x => label(x.key))
  const pending = SLOTS.filter(x => !s.slots[x.key] || ['partial', 'open'].includes(s.slots[x.key].status)).map(x => label(x.key))
  const reason = answer.kind === 'text' ? (['brief', 'vague'].includes(answer.quality) ? answer.quality : undefined) : answer.kind
  const messages = contextMessages(s, { language })
  const context = s.turns.filter(t => t.role === 'user').map(t => t.text).join('\n')
  return { messages, language, layer: s.cursor.layer, terms: userTerms(s), context,
    task: { goal: (en ? englishGoals : goals)[s.cursor.slot], covered, pending, ...(reason ? { reason } : {}) } }
}

export async function followUp({ id, body, userId, model, load, store, clock, active, signal }) {
  must(model, 'AI 追问未启用', 404)
  const cloud = model.engine === GLM
  const { turnVersion, conversation } = parse(cloud ? cloudApproval : approval, body,
    cloud ? '请先确认本次采访使用智谱追问' : '请先确认本次采访使用本机 AI')
  const before = load(id)
  // 对话认证：凭证必须属于当前账号的这一次对话，防止串到别的对话或别人的对话。
  if (cloud || conversation !== undefined) must(verifyConversation(userId, before, conversation), '对话凭证不匹配，请刷新后继续', 409)
  const previous = cloud ? (cloudEligible(before) ? 'cloud' : '') : excerpt(before, false)
  must(previous && before.turnVersion === turnVersion, '采访已变化，请刷新后继续')
  const { slot, layer } = before.cursor, language = before.language
  // 模型等待完全在事务之外。
  let suggestion
  must(!signal.aborted && active(), '本次登录已结束或请求已取消', 409)
  try {
    suggestion = cloud
      ? await model(cloudJob(before), signal, { userId, id, turnVersion })
      : await model({ 目标: goals[slot], 回答摘录: previous }, signal)
  } catch { /* 保留当前问题 */ }
  must(!signal.aborted && active(), '本次登录已结束或请求已取消', 409)
  return store.transaction(() => {
    const current = load(id)
    must(current.turnVersion === turnVersion && (cloud ? cloudEligible(current) : excerpt(current, false) === previous), '采访已变化，旧问题未写入')
    if (cloud) {
      // 模型层已经过滤过；写入前按同一规则再核一次。
      const job = cloudJob(current)
      const checked = typeof suggestion === 'string' && filterReply(suggestion, job)
      if (!checked?.text) return false
      suggestion = checked.text
    } else if (!usableQuestion(suggestion, previous, { slot, layer, language })) return false
    const last = current.turns.at(-1)
    last.text = suggestion
    last.engine = cloud ? GLM : 'qwen3-local'
    current.turnVersion++
    current.updatedAt = clock()
    store.put('interview', id, current)
    return true
  })
}
