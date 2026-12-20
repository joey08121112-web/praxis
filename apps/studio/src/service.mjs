import { randomUUID, createHash } from 'node:crypto'
import { z } from 'zod'
import {
  startInterview, respond, editAnswer, reopen as reopenInterview, pause, resume, finishEarly, progress, predict,
  draftFromInterview, checkCapability, toInboxDraft, toInboxEvidence, packOf, clip,
  FIELDS, STATUS, SCOPES, PROVENANCE, SLOTS, scenarioKey, noneOption
} from '../../../packages/interview/index.mjs'
import { versioned, revise, calibration } from './revisions.mjs'
import { privateSkills } from './private-skills.mjs'
import { skillSale } from './skill-sale.mjs'
import { GLM } from './glm.mjs'
import { followUp, excerpt, cloudEligible } from './local-questions.mjs'
import { ensureThread, conversationToken, verifyConversation, detectLanguage } from './dialog.mjs'
import { sampleDiscoveries, sampleCatalog } from './samples.mjs'
import { createTrade, PRICE_MIN, PRICE_MAX } from './trade.mjs'
import { CHAIN, localIdentity, sampleDid, passport } from './ledger.mjs'

import { must, parse, Refused } from './errors.mjs'
import { catalog, hash, publicFields, publicationFor, publish, publishInput, removeReleases, withdraw } from './exchange/catalog.mjs'
import { exchangeOrders } from './exchange/orders.mjs'
import { fileSkills, CATEGORIES } from './file-skills.mjs'
import { callSkills } from './call-skills.mjs'
import { meCallOrders } from './me-call-orders.mjs'
import { skillDraft, buildPackage, reviseField } from './ai-skill.mjs'
import { readAttachment, extractByRules, startFromDocument, mergeDocument, languageOf } from './attachments.mjs'
export { Refused }

function editedOrigin(cap, field, next) {
  const before = cap[field]
  const prior = cap.provenance[field]
  if (prior && JSON.stringify(before) === JSON.stringify(next)) return prior
  // 原样重存、仅改标点或在引用后追加一句，都不能把仍在使用的授权材料标成「本人表达」。
  if (prior === 'source') {
    const combined = scenarioKey([].concat(next).join(''))
    if ([].concat(before).map(scenarioKey).some(part => part && combined.includes(part))) return 'source'
  }
  return 'self'
}

const DEFAULT_SETTINGS = {
  profile: { name: '', intro: '' },
  interview: { daily: true, frequency: 'weekly', moments: true, review: true, quiet: true, maxCards: 1 },
  memory: { persome: false, files: true, conversations: false, agentDrafts: true },
  privacy: { localOnly: true }
}
const DECISION = /应该|先|再|如果|就|优先|不要|别|必须|判断|一般|通常|总是|宁可|避免|关键|原则|宁愿|只要|除非/

export function createService(store, links, clock = () => new Date().toISOString(), scope) {
  // 首次启动：写入示例发现卡与默认设置。
  function seed() {
    if (store.get('meta', 'seeded')) return
    for (const d of sampleDiscoveries(clock())) store.put('discovery', d.id, d)
    store.put('settings', 'me', { ...DEFAULT_SETTINGS, updatedAt: clock() })
    store.put('meta', 'seeded', { at: clock(), updatedAt: clock() })
  }
  seed()
  const questions = calibration(clock)
  const rawCapability = id => versioned(store.get('capability', id))
  const enabled = scope.privateSkills !== false
  const skills = privateSkills({ store, scope, rawCapability, clock, enabled })
  const grantVersion = () => store.get('meta', 'draft-permission')?.version ?? 0
  function settings() {
    const prefs = { ...DEFAULT_SETTINGS, ...store.get('settings', 'me') }
    if (scope.onlineDemo) prefs.privacy = { localOnly: false }
    const sourceId = scope.bindingId()
    return { ...prefs, persomeBound: !!sourceId, memory: {
      ...prefs.memory, agentDrafts: scope.user().agent.enabled,
      persome: !!sourceId && prefs.memory.persome && store.get('meta', 'persome-consent')?.id === sourceId
    } }
  }
  const log = (text, link) => { const at = clock(); store.put('activity', randomUUID(), { at, text, link, updatedAt: at }) }

  // 本人明确录入的短记忆。接口不接收账号、空间、Agent 或外部文件路径。
  const memoryInput = z.strictObject({ text: z.string().trim().min(1).max(400), confirmed: z.literal(true) })
  function addMemory(body) {
    const result = memoryInput.safeParse(body)
    must(result.success, '请确认保存 1–400 字的记忆', 400)
    const id = randomUUID(), user = scope.user(), at = clock()
    return store.put('memory', id, { id, text: result.data.text, agentId: user.agent.id, spaceId: user.memorySpaceId, createdAt: at, updatedAt: at })
  }
  function memory(id) {
    const item = store.get('memory', id)
    must(item, '记忆不存在', 404)
    return item
  }
  // 来源撤回同时覆盖已下架、已调价的历史发布。发布头不含正文，丢失快照密钥时仍可退款。
  function revokeSkillReleases(capId) {
    for (const header of store.list('release')) {
      if (header.id === 'cap-' + capId && header.terms?.execution === 'skill') {
        shared.revoke(capId, { confirmed: true, passport: header.passport })
      }
    }
  }
  function deleteMemory(id, body) {
    must(z.strictObject({ confirmed: z.literal(true) }).safeParse(body).success, '请确认删除', 400)
    return store.transaction(() => {
      memory(id)
      store.remove('memory', id)
      for (const item of store.list('capability')) {
        if (!item.sources?.some(s => s.type === 'memory' && s.ref === id)) continue
        const cap = versioned(item)
        const now = clock()
        revokeSkillReleases(cap.id)
        revise(cap)
        cap.grantEpoch++
        if (cap.listing?.shared) withdraw(store.exchange, uid, cap.id, now)
        cap.listing = null
        cap.versions.push({ v: cap.versions.at(-1).v + 1, at: now, note: '来源记忆已删除，重新核对引用内容', revision: cap.contentRevision })
        store.put('capability', cap.id, { ...cap, updatedAt: now })
        questions.forget(cap.id)
        skills.invalidate(cap.id)
      }
      return { removed: true }
    })
  }

  // ───────── 发现 ─────────
  function discoveries({ all = false } = {}) {
    const now = clock(), prefs = settings().interview
    return store.list('discovery').filter(d => {
      if (all) return d.status !== 'dismissed'
      if (d.status === 'snoozed' && d.until > now) return false
      if (d.status === 'dismissed' || d.status === 'started') return false
      if (d.mode === 'daily' && !prefs.daily) return false
      if (d.mode === 'moment' && !prefs.moments) return false
      if (d.mode === 'review' && !prefs.review) return false
      return true
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }
  function actDiscovery(id, action) {
    const d = store.get('discovery', id)
    must(d, '这条发现不存在', 404)
    must(['snooze', 'dismiss', 'restore'].includes(action), '未知操作', 400)
    const now = clock()
    if (action === 'snooze') Object.assign(d, { status: 'snoozed', until: new Date(Date.parse(now) + 86400e3).toISOString() })
    if (action === 'dismiss') d.status = 'dismissed'
    if (action === 'restore') { d.status = 'pending'; delete d.until }
    d.updatedAt = now
    return store.put('discovery', id, d)
  }
  async function agentDrafts() {
    if (!settings().memory.agentDrafts) return { online: false, disabled: true, reason: 'Agent 草稿已关闭', drafts: [] }
    const r = await links.inboxList()
    if (!settings().memory.agentDrafts) return { online: false, disabled: true, reason: 'Agent 草稿已关闭', drafts: [] }
    if (!r.online) return { online: false, reason: r.reason, drafts: [] }
    const mine = new Set(store.list('capability').map(c => c.publish?.draftId).filter(Boolean))
    return {
      online: true,
      drafts: r.drafts.filter(d => !mine.has(d.draftId)).map(d => ({
        draftId: d.draftId, title: d.title, source: d.source, created: d.created, kind: d.kind,
        situation: d.situation, steps: d.steps, limits: d.limits, examples: d.examples.length,
        template: d.check?.canRequestExport ? 'write-timeout-1' : null
      }))
    }
  }
  function scan(text) {
    must(settings().memory.files, '资料导入已关闭', 403)
    const body = String(text || '')
    must(body.trim(), '没有可以识别的内容', 400)
    must(body.length <= 32768, '内容超过 32 KB，请分段导入', 413)
    const seen = new Set()
    const candidates = body.split(/[\n。！？!?；;]/).map(s => s.replace(/^[\s\-•·#>*\d.、)]+/, '').trim())
      .filter(s => [...s].length >= 8 && [...s].length <= 120 && DECISION.test(s) && !seen.has(s) && seen.add(s))
      .slice(0, 8)
    return { candidates, total: candidates.length }
  }

  // ───────── 采访 ─────────
  // 技能包只回传清单和摘要，ZIP 留在服务端，上架时原样使用。
  const packageView = p => ({ answers: p.conversation?.length ?? 0, name: p.name, digest: p.digest, compiler: p.compiler, files: p.files, size: p.size, at: p.at, perCall: enabled, markdown: enabled && !!scope.skillModel, fileSales: scope.fileSales === true })
  function view(state) {
    const { package: pkg, ...rest } = state
    const { thread, ...shown } = rest
    // 对话凭证：绑定当前账号、这次对话和它的线程。之后的回答与 AI 追问都要带上。
    const out = { ...shown, conversation: thread ? conversationToken(scope.user().id, state) : undefined, progress: progress(state), turns: state.turns.map((t, i) => ({ ...t, i })) }
    if (pkg && pkg.turnVersion === state.turnVersion) out.package = packageView(pkg)
    if (scope.model && ['open', 'topic', 'discovery', 'document'].includes(state.origin.type)) {
      const cloud = scope.model.engine === GLM
      const ai = { available: true, eligible: cloud ? cloudEligible(state) : !!excerpt(state, false) }
      if (cloud) out.cloudAI = { ...ai, engine: GLM }
      else out.localAI = ai
    }
    if (state.status === 'review') {
      if (['open', 'topic', 'agent', 'document'].includes(state.origin.type)) out.skill = skillDraft(state, clock())
      const draft = draftFromInterview(state, clock())
      out.draft = draft
      out.check = checkCapability(draft)
    }
    return out
  }
  async function startFrom(from) {
    const id = randomUUID(), now = clock()
    let args
    if (from.type === 'open') {
      must(String(from.opening || '').trim(), '先说一句你的经历吧', 400)
      // 识别本人用的语言：能判断时以开场这句话为准，判断不了才用界面语言。
      const opening = String(from.opening).slice(0, 2000)
      args = { topic: {}, language: detectLanguage(opening) ?? from.language, opening }
    } else if (from.type === 'discovery') {
      const d = store.get('discovery', from.id)
      must(d, '这条发现不存在', 404)
      d.status = 'started'; d.interviewId = id; d.updatedAt = now
      store.put('discovery', d.id, d)
      args = { topic: { pack: d.pack }, intro: d.body + d.ask, origin: { type: 'discovery', id: d.id, sample: d.sample, label: d.headline } }
    } else if (from.type === 'agent-draft') {
      must(settings().memory.agentDrafts, 'Agent 草稿已关闭', 403)
      const { drafts, online } = await agentDrafts()
      must(online, '草稿箱未运行，无法读取 Agent 提交的经验', 503)
      const d = drafts.find(x => x.draftId === from.draftId)
      must(d, '草稿不存在或已被删除', 404)
      args = {
        topic: { title: d.title, name: d.title, pack: 'generic' },
        known: { scenario: d.situation, logic: d.steps.join('\n'), exceptions: d.limits },
        intro: '你的 Personal Agent（' + d.source + '）提交了「' + d.title + '」。我想补上资料里没有说到的部分。',
        origin: { type: 'agent-draft', draftId: d.draftId, label: d.source + ' · ' + d.title }
      }
    } else if (from.type === 'memory') {
      must(z.strictObject({ type: z.literal('memory'), memoryId: z.uuid() }).safeParse(from).success, '请选择一条自己的记忆', 400)
      const item = memory(from.memoryId)
      args = {
        topic: { title: clip(item.text, 20), pack: 'generic' },
        known: { logic: item.text },
        intro: '你记下了「' + item.text + '」。我们聊聊你当时是怎样判断的。',
        origin: { type: 'memory', id: item.id, label: '我的记忆' }
      }
    } else if (from.type === 'material') {
      must(settings().memory.files, '资料导入已关闭', 403)
      const excerpt = String(from.excerpt || '').trim()
      must(excerpt && excerpt.length <= 400, '请选择一句要聊的话', 400)
      const name = clip(String(from.name || '导入的资料'), 40)
      args = {
        topic: { title: clip(excerpt, 20), pack: 'generic' },
        known: { logic: excerpt },
        intro: '你在「' + name + '」里写到：「' + excerpt + '」我想了解这句话背后的经历。',
        origin: { type: 'material', label: name, excerpt }
      }
    } else if (from.type === 'topic') {
      const title = String(from.title || '').trim()
      must(title && [...title].length <= 60, '请用一句话描述想聊的经验', 400)
      args = { topic: { title, pack: 'generic' }, origin: { type: 'topic', label: title } }
    } else must(false, '未知的开始方式', 400)
    const state = startInterview({ id, now, origin: { type: from.type }, ...args })
    state.agentId = scope.user().agent.id
    state.turnVersion = 1
    ensureThread(state)
    store.put('interview', id, state)
    log('开始了一次采访：' + state.topic.title, '#/interview/' + id)
    return view(state)
  }
  // 对话里的附件：先读文件、摘出资料写到的字段（本人同意时用智谱，否则按规则），再开始或接着对话。原文不入库。
  async function readDocument(input, language, signal) {
    must(settings().memory.files, '资料导入已关闭，可以在设置里打开', 403)
    const doc = await readAttachment(input)
    const lang = languageOf(doc.text) ?? language ?? 'zh'
    const reader = input.cloudConsent && scope.model?.readDocument
    const ai = reader ? await reader(doc.text, { language: lang, userId: scope.user().id, signal }) : null
    return { doc, language: lang, extracted: ai ?? extractByRules(doc.text, { name: doc.name }), engine: ai ? reader.engine : 'rules' }
  }
  async function startFromAttachment(input, { signal } = {}) {
    const { doc, language, extracted, engine } = await readDocument(input, input.language, signal)
    const id = randomUUID()
    const state = startFromDocument({ id, now: clock(), doc, extracted, language, engine })
    state.agentId = scope.user().agent.id
    state.turnVersion = 1
    store.put('interview', id, state)
    log('从资料开始了一次对话：' + state.topic.title, '#/create/' + id)
    // 经由 interview() 读回：有对话线程的版本会在这里补上线程编号。
    return view(interview(id))
  }
  async function attach(id, input, { signal } = {}) {
    const before = interview(id)
    must(input.turnVersion === undefined || input.turnVersion === before.turnVersion, '另一页面已更改对话，请刷新后再添加')
    const read = await readDocument(input, before.language, signal)
    return store.transaction(() => {
      const current = interview(id)
      must(current.turnVersion === before.turnVersion, '对话在读取资料时有了变化，请重新添加')
      const next = mergeDocument(current, { ...read, now: clock() })
      next.turnVersion = current.turnVersion + 1
      store.put('interview', id, next)
      return view(next)
    })
  }
  function interview(id) {
    const s = store.get('interview', id)
    must(s, '采访不存在', 404)
    s.turnVersion ??= 1
    // 旧对话补一个线程编号，之后凭证固定。
    if (!s.thread) { ensureThread(s); store.put('interview', id, s) }
    return s
  }
  async function localQuestion(id, body, { active, signal }) {
    const changed = await followUp({ id, body, userId: scope.user().id, model: scope.model, store, load: interview, clock, active, signal })
    return { changed, interview: view(interview(id)) }
  }
  function interviews() {
    return store.list('interview').map(s => ({
      id: s.id, status: s.status, title: s.topic.title, updatedAt: s.updatedAt, origin: s.origin,
      answered: s.turns.filter(t => t.role === 'user').length,
      filled: Object.values(s.slots).filter(x => x.status === 'filled').length, total: SLOTS.length,
      capabilityId: s.capabilityId, listedSkill: s.listedSkill
    }))
  }
  function step(id, fn, version) {
    const current = interview(id)
    must(!current.capabilityId, '这次采访已保存，请在能力页修改')
    if (version !== undefined) must(version === current.turnVersion, '另一页面已更改采访，请刷新后再回答')
    const next = fn(current)
    next.turnVersion = current.turnVersion + 1
    next.updatedAt = clock()
    store.put('interview', id, next)
    return view(next)
  }
  const answer = (id, input) => step(id, s => {
    if (input?.conversation !== undefined) must(verifyConversation(scope.user().id, s, input.conversation), '对话凭证不匹配，请刷新后继续', 409)
    const { conversation, ...rest } = input
    input = rest
    must(['text', 'choice', 'skip', 'stuck', 'rephrase'].includes(input?.type), '无效的回答', 400)
    if (input.type === 'choice') {
      const question = s.turns.at(-1)
      const allowed = question?.options ?? []
      const none = noneOption(s.language)
      const choices = input.choices.map(c => Number.isInteger(c) ? allowed[c] : c)
      must(allowed.length && choices.every(c => allowed.includes(c)) && choices.length === new Set(choices).size &&
        (choices.length === 1 || (question.multi && !choices.includes(none))) &&
        (!input.other || choices.includes(none)), '请从当前问题的候选答案中选择', 400)
      input = { ...input, choices }
    }
    try { return respond(s, input, { now: clock() }) } catch (e) { throw new Refused(e.message, 400) }
  }, input?.turnVersion)
  const edit = (id, turn, text, version) => step(id, s => { try { return editAnswer(s, turn, text, clock()) } catch (e) { throw new Refused(e.message, 400) } }, version)
  const doPause = id => step(id, s => pause(s, clock()))
  const doResume = id => step(id, s => resume(s, clock()))
  const finish = id => step(id, s => finishEarly(s, clock()))
  // 「继续完善」：重新打开采访，追问跳过或没聊到的环节。
  const reopen = id => step(id, s => {
    must(!s.capabilityId, '这次采访已经保存为能力，请在能力页继续完善', 409)
    try { return reopenInterview(s, { now: clock() }) } catch (e) { throw new Refused(e.message, 409) }
  })
  // 能力和来源采访一起提交。保存中途失败时，仍可从原来的确认页重试。
  const save = (id, input) => store.transaction(() => saveInterview(id, input))
  function saveInterview(id, { verdict, edits = {}, note, turnVersion } = {}) {
    const s = interview(id)
    if (turnVersion !== undefined) must(s.turnVersion === turnVersion, '采访内容已变化，请刷新后重新核对')
    must(s.status === 'review', '采访尚未结束', 409)
    must(['accurate', 'wrong'].includes(verdict), '请选择确认结果', 400)
    must(!s.capabilityId, '这次采访已经保存过了', 409)
    if (s.origin.type === 'memory') memory(s.origin.id)
    const now = clock()
    const cap = draftFromInterview(s, now)
    for (const [field, value] of Object.entries(edits)) {
      const def = FIELDS.find(f => f.key === field)
      must(def && field !== 'cases', '无法修改字段 ' + field, 400)
      const next = def.list ? [].concat(value).map(String).map(x => x.trim()).filter(Boolean).slice(0, 12) : String(value).trim().slice(0, 600)
      cap.provenance[field] = editedOrigin(cap, field, next)
      cap[field] = next
    }
    const check = checkCapability(cap)
    Object.assign(cap, {
      id: randomUUID(), interviewId: id, agentId: s.agentId, pack: s.topic.pack, createdAt: now, updatedAt: now,
      status: verdict === 'accurate' && check.canConfirm ? 'confirmed' : 'candidate',
      confirmedFields: verdict === 'accurate' ? Object.keys(cap.provenance) : [],
      review: verdict === 'wrong' ? { note: String(note || '').slice(0, 400), at: now } : null,
      sources: [
        { type: 'interview', ref: id, label: 'AI 采访 · ' + s.turns.filter(t => t.role === 'user' && ['text', 'choice'].includes(t.kind)).length + ' 次回答', at: s.createdAt },
        ...(s.origin.type === 'discovery' ? [{ type: 'observation', label: (s.origin.sample ? '示例观察 · ' : '日常观察 · ') + s.origin.label, sample: s.origin.sample }] : []),
        ...(s.origin.type === 'agent-draft' ? [{ type: 'agent-draft', ref: s.origin.draftId, label: 'Personal Agent 草稿 · ' + s.origin.label }] : []),
        ...(s.origin.type === 'memory' ? [{ type: 'memory', ref: s.origin.id, label: '我的记忆' }] : []),
        ...(s.origin.type === 'material' ? [{ type: 'material', label: '导入资料 · ' + s.origin.label }] : [])
      ]
    })
    cap.versions[0].note = cap.status === 'confirmed' ? '由采访生成，本人确认理解准确' : '由采访生成，候选'
    cap.versions[0].revision = cap.contentRevision
    store.put('capability', cap.id, cap)
    s.capabilityId = cap.id; s.status = 'done'; s.updatedAt = now
    store.put('interview', id, s)
    log((cap.status === 'confirmed' ? '确认了能力「' : '保存了候选能力「') + cap.name + '」', '#/capability/' + cap.id)
    return capability(cap.id)
  }
  function abandon(id) {
    const s = interview(id)
    must(!s.capabilityId, '这次采访已保存，不能丢弃能力的来源记录')
    store.remove('interview', id)
    if (s.origin?.type === 'discovery') {
      const d = [...store.list('discovery')].find(x => x.interviewId === id)
      if (d) { d.status = 'pending'; delete d.interviewId; d.updatedAt = clock(); store.put('discovery', d.id, d) }
    }
    return { removed: true }
  }

  // ───────── 能力 ─────────
  function capability(id) {
    const cap = rawCapability(id)
    must(cap, '能力不存在', 404)
    const live = cap.status === 'published' && cap.listing
    return { ...cap, skill: skills.summary(cap), check: checkCapability(cap), passport: live ? findItem('cap-' + id)?.passport : null }
  }
  const capabilities = () => store.list('capability').map(versioned).map(c => ({ ...c, skill: skills.summary(c), check: checkCapability(c) }))
  // 本机按次交易。手工交付需逐单确认，自动执行仅使用作者按版授权的答案。
  const me = localIdentity(store, clock)
  const uid = scope.user().id
  const shared = exchangeOrders(store, uid, me.did, clock, scope.validGrant, enabled, id => calls?.has(id), scope.skillModel)
  const sale = skillSale({ skills, clock, db: store.exchange, did: me.did, grantVersion, settings, submit })
  const files = fileSkills(store.exchange, scope.user(), me.did, clock, scope.meNetwork)
  const live = store.exchange && meCallOrders(store, uid, clock, scope)
  const calls = store.exchange && callSkills({ store, user: scope.user(), clock, did: me.did, shared, enabled, live, scope })
  // 文件一经下载即可转发，按次计费无法约束。默认停用文件上架与购买，只保留按次出售。
  const fileSales = scope.fileSales === true
  const fileSalesOpen = () => must(fileSales, '本站只提供按次使用：卖家规则留在服务端，可购买单次或次数套餐。请使用「按次出售」。', 410)
  const trade = createTrade(store, clock, {
    shared, files,
    Refused, findItem: id => findItem(id), capability: id => capability(id),
    demoProblem(cap, used) {
      const pool = packOf(cap.pack).scenarios.concat(packOf('generic').scenarios)
      return pool.find(x => !used.has(x)) || pool[0]
    },
    sellerDelivery(cap, problem) {
      const lines = ['针对你的情况：「' + clip(problem, 60) + '」', '按我的判断方式：' + predict(cap, problem).text]
      if (cap.steps?.length) lines.push('建议这样做：' + cap.steps.slice(0, 4).map((x, i) => (i + 1) + '. ' + x).join(' '))
      if (cap.exceptions?.length) lines.push('如果遇到这些情况，请先停下来：' + cap.exceptions.slice(0, 3).join('；'))
      return lines.join('\n')
    }
  })
  function mutate(id, fn, note, operation = 'revise') {
    return store.transaction(() => {
      const cap = rawCapability(id)
      must(cap, '能力不存在', 404)
      const now = clock()
      const wasShared = !!cap.listing?.shared
      const before = [cap.contentRevision, cap.grantEpoch]
      const result = fn(cap, now)
      if (result?.duplicate) return capability(id)
      if (cap.contentRevision !== before[0] || cap.grantEpoch !== before[1]) {
        questions.forget(id)
        skills.invalidate(id)
      }
      if (note) cap.versions.push({ v: cap.versions.at(-1).v + 1, revision: cap.contentRevision, at: now, note, ...(result?.change ? { change: result.change } : {}) })
      cap.updatedAt = now
      if (operation === 'publish' || (operation === 'price' && wasShared)) {
        const policy = operation === 'price' ? publicationFor(store, cap.listing) : cap.listing.publication
        publish(store.exchange, store, uid, me.did, cap, policy)
      } else if (wasShared || cap.listing) {
        // 编辑、重新校准与下架立即停止接新单，保留原单使用的快照。
        if (wasShared) withdraw(store.exchange, uid, id, now)
        cap.listing = null
        if (cap.status === 'published') cap.status = checkCapability(cap).verified ? 'verified' : 'calibrating'
      }
      store.put('capability', id, cap)
      return capability(id)
    })
  }
  const editField = (id, field, value, revision) => mutate(id, (cap) => {
    if (revision !== undefined) must(revision === cap.contentRevision, '其他页面已修改这项能力，请刷新后再保存')
    const def = FIELDS.find(f => f.key === field)
    must(def && field !== 'cases', '无法修改这个字段', 400)
    const next = def.list ? [].concat(value).map(String).map(x => x.trim()).filter(Boolean).slice(0, 12) : String(value ?? '').trim().slice(0, 600)
    const before = cap[field]
    if (JSON.stringify(before) === JSON.stringify(next) && cap.confirmedFields.includes(field)) {
      return { duplicate: true }
    }
    cap.provenance[field] = editedOrigin(cap, field, next)
    cap[field] = next
    if (!cap.confirmedFields.includes(field)) cap.confirmedFields.push(field)
    revise(cap)
    return { change: { field, before, after: next } }
  }, '修改了「' + (FIELDS.find(f => f.key === field)?.label || field) + '」')
  const addCase = (id, text, result, revision) => mutate(id, (cap) => {
    if (revision !== undefined) must(revision === cap.contentRevision, '内容已变化，请刷新后再添加案例')
    must(String(text || '').trim(), '请描述这次经历', 400)
    cap.cases ??= []
    cap.cases.push({ text: String(text).trim().slice(0, 600), result: String(result || '').trim().slice(0, 400) })
    cap.provenance.cases = cap.provenance.cases || 'self'
    if (!cap.confirmedFields.includes('cases')) cap.confirmedFields.push('cases')
    revise(cap)
  }, '补充了一个真实案例')
  const confirm = (id, revision) => mutate(id, (cap) => {
    must(cap.status === 'candidate', '这项能力已经确认')
    if (revision !== undefined) must(revision === cap.contentRevision, '内容已变化，请重新确认')
    const check = checkCapability(cap)
    must(check.canConfirm, check.reasons[0] || '还不能确认', 409)
    cap.status = 'confirmed'
    cap.confirmedFields = Object.keys(cap.provenance)
  }, '本人确认 AI 的理解准确')
  const nextScenario = (id, input) => questions.issue(capability(id), input)
  const calibrate = (id, body) => mutate(id, (cap) => {
    questions.record(cap, body)
    if (body.verdict === 'differ') cap.grantEpoch++
    const check = checkCapability(cap)
    if (cap.status !== 'published') cap.status = check.verified ? 'verified' : 'calibrating'
  }, body?.verdict === 'match' ? '新场景校准：与本人判断一致' : '新场景校准：与本人判断不一致')
  const resolve = (id, index, asException, validationId) => mutate(id, (cap) => {
    const v = Number.isSafeInteger(index) && cap.validations[index]
    must(v && !v.match && !v.resolved, '没有需要处理的不一致', 400)
    if (validationId !== undefined) must(validationId === v.id, '校准结果已变化，请刷新后重试')
    v.resolved = true
    if (asException) {
      cap.exceptions = [...(cap.exceptions || []), clip(v.scenario.replace(/[。.！!\s]+$/, ''), 60) + '：' + v.own]
      cap.provenance.exceptions = cap.provenance.exceptions === 'self' || !cap.provenance.exceptions ? 'self' : 'guided'
      if (!cap.confirmedFields.includes('exceptions')) cap.confirmedFields.push('exceptions')
      revise(cap)
    }
    const check = checkCapability(cap)
    if (cap.status !== 'published') cap.status = check.verified ? 'verified' : 'calibrating'
  }, asException ? '把校准中的差异补充为例外情况' : '处理了一次校准差异')
  const setScope = (id, scope, revision, epoch) => mutate(id, (cap) => {
    if (revision !== undefined) must(revision === cap.contentRevision, '内容已变化，请刷新后再授权')
    if (epoch !== undefined) must(epoch === cap.grantEpoch, '授权已变化，请刷新后再操作')
    must(Object.hasOwn(SCOPES, scope), '未知的授权范围', 400)
    must(scope === 'private' || cap.status !== 'candidate', '请先确认这项能力，再分享或开放', 409)
    must(cap.status !== 'published', '已进入出售流程，请先在草稿箱或交易台处理', 409)
    if (scope === 'sale') { const c = checkCapability(cap); must(c.canSell, c.reasons.join('；'), 409) }
    if (cap.scope === scope) return { duplicate: true }
    cap.grantEpoch++
    cap.scope = scope
  }, '授权范围改为「' + (SCOPES[scope]?.label || scope) + '」')
  async function submit(id, body, approvedSkill) {
    const { cases, confirmed, price, revision, publication } = parse(publishInput, body, '请确认脱敏、价格、版本和公开范围')
    must(settings().memory.agentDrafts, 'Agent 草稿已关闭', 403)
    const grant = grantVersion(), cap = rawCapability(id)
    must(cap, '能力不存在', 404)
    must(confirmed === true, '需要你本人确认提交内容', 400)
    const requiredScope = approvedSkill ? 'private' : 'sale'
    must(cap.scope === requiredScope, '请先把授权范围设为「授权出售」', 409)
    must(cap.listing?.execution !== 'skill', '请先下架正在出售的 Skill')
    must(Number.isInteger(price) && price >= PRICE_MIN && price <= PRICE_MAX, '价格需要在 0.01–10.00 测试 MEC 之间', 400)
    const check = checkCapability(cap)
    must(check.canSell, check.reasons.join('；'), 409)
    const info = publicFields(cap, publication)
    if (revision !== undefined) must(revision === cap.versions.at(-1).v, '版本已更新，请重新确认')
    const indexes = [...new Set(cases.map(Number))].filter(i => Number.isInteger(i) && cap.cases[i]).slice(0, 5)
    const draft = approvedSkill ? approvedSkill() : toInboxDraft(cap)
    const evidence = toInboxEvidence(cap, indexes)
    // 请求编号由「能力 + 提交内容」决定：内容不变时重试不会产生第二份草稿，内容改了才会生成新草稿。
    const draftRequest = requestId(id, draft)
    const requestIds = { draft: draftRequest, evidence: evidence.map(item => requestId(draftRequest, item)) }
    const checkGrant = () => {
      scope.validate()
      const current = rawCapability(id)
      must(current?.scope === requiredScope && current.grantEpoch === cap.grantEpoch &&
        current.contentRevision === cap.contentRevision && current.versions.at(-1).v === cap.versions.at(-1).v &&
        settings().memory.agentDrafts && grantVersion() === grant,
      '提交期间版本或授权已变化，已停止后续操作。请在草稿箱检查已送达的内容')
      approvedSkill?.()
    }
    let result
    try { result = await links.submitDraft(draft, evidence, requestIds, checkGrant) }
    catch (e) {
      if (e instanceof Refused) throw e
      throw new Refused(e.message.startsWith('草稿箱') ? e.message : '提交失败，请检查草稿箱是否已收到部分内容', 502)
    }
    scope.validate()
    return mutate(id, (c, now) => {
      must(c.grantEpoch === cap.grantEpoch && c.contentRevision === cap.contentRevision && c.scope === requiredScope &&
        settings().memory.agentDrafts && grantVersion() === grant,
      '授权或内容已变化，未继续发布。摘要已送达草稿箱，请在那里核对')
      if (c.status === 'published' && c.listing?.shared && c.listing.price === price &&
        JSON.stringify(publicationFor(store, c.listing)) === JSON.stringify(info) && c.publish?.draftId === result.draftId &&
        c.publish?.cases === indexes.length) return { duplicate: true }
      must(c.versions.at(-1).v === cap.versions.at(-1).v && c.scope === requiredScope && checkCapability(c).canSell,
        '提交期间版本或授权已变化，摘要已送达草稿箱，请重新确认')
      if (approvedSkill) {
        info.execution = approvedSkill(now)
        c.grantEpoch++
        c.scope = 'sale'
      }
      c.publish = { version: c.versions.at(-1).v, draftId: result.draftId, duplicate: !!result.duplicate, at: now, stage: 'inbox', cases: indexes.length, check: result.check }
      c.listing = { price, at: c.listing?.at || now, publication: info }
      c.status = 'published'
    }, '发布到能力市场（每次 ' + (price / 100).toFixed(2) + ' 测试 MEC），摘要已提交到草稿箱留档', 'publish')
  }
  const setPrice = (id, price, expected) => mutate(id, (cap) => {
    must(cap.status === 'published' && cap.listing, '发布后才能修改价格', 409)
    if (cap.listing.execution === 'skill') must(enabled && expected === cap.listing.passport, '请确认正在出售的 Skill 版本')
    must(expected === undefined || expected === cap.listing.passport, '发布版本已变化，请刷新后再调价')
    must(checkCapability(cap).canSell, '请先按当前修订重新校准，再重新发布')
    must(Number.isInteger(price) && price >= PRICE_MIN && price <= PRICE_MAX, '价格需要在 0.01–10.00 测试 MEC 之间', 400)
    if (cap.listing.price === price) return { duplicate: true }
    cap.listing.price = price
  }, '价格改为每次 ' + (Number(price) / 100).toFixed(2) + ' 测试 MEC（已下的订单不受影响）', 'price')
  const unlist = (id, expected) => mutate(id, (cap) => {
    must(cap.status === 'published' && cap.listing, '这项能力不在市场中', 409)
    must(expected === undefined || expected === cap.listing.passport, '发布版本已变化，请刷新后再下架')
    cap.listing = null
    cap.status = checkCapability(cap).verified ? 'verified' : 'calibrating'
  }, '从能力市场下架（进行中的订单照常完成）')
  function archive(id, body) {
    const data = parse(z.strictObject({ confirmed: z.literal(true), revision: z.int().positive(),
      passport: z.string().regex(/^[0-9a-f]{64}$/).nullable() }), body)
    const cap = rawCapability(id)
    must(cap, '能力不存在', 404)
    must(data.revision === cap.versions.at(-1).v && (cap.listing?.passport ?? null) === data.passport,
      '能力或发布版本已经变化，请刷新后再导出')
    if (data.passport) publicationFor(store, cap.listing)
    return { format: 'praxis-experience-v1', exportedAt: clock(), capability: cap,
      release: data.passport ? store.get('release', data.passport) : null }
  }
  function revokeRelease(id, body) {
    const { passport, confirmed, build } = parse(z.strictObject({ passport: hash, confirmed: z.literal(true), build: hash.optional() }), body)
    return store.transaction(() => {
      const cap = rawCapability(id)
      must(cap, '能力不存在', 404)
      // 普通发布按报价撤销。明确给出生成版指纹时，连同该包调价前的授权一并收回。
      if (build) must(store.releaseHeader(passport)?.terms.skill?.build === build, 'Skill 授权版本已变化')
      const result = shared.revoke(id, { passport, confirmed })
      if (build) {
        for (const row of store.list('release')) {
          if (row.id === 'cap-' + id && row.terms.skill?.build === build) {
            result.refunded += shared.revoke(id, { passport: row.passport, confirmed }).refunded
          }
        }
      }
      if (cap.listing?.passport === passport || (build && cap.listing?.skill?.build === build)) {
        cap.listing = null
        cap.status = checkCapability(cap).verified ? 'verified' : 'calibrating'
        cap.updatedAt = clock()
        cap.versions.push({ v: cap.versions.at(-1).v + 1, at: cap.updatedAt, revision: cap.contentRevision,
          note: '撤销本版使用许可，退回未结算托管额度' })
        store.put('capability', id, cap)
      }
      return result
    })
  }
  function requestId(scope, value) {
    const hex = createHash('sha256').update(scope + '\n' + JSON.stringify(value)).digest('hex')
    return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16), (8 | parseInt(hex[16], 16) & 3).toString(16) + hex.slice(17, 20), hex.slice(20, 32)].join('-')
  }
  function removeCapability(id, confirmed, revision) {
    must(confirmed === true, '请确认删除', 400)
    return store.transaction(() => {
      const cap = rawCapability(id)
      must(cap, '能力不存在', 404)
      must(revision === undefined || revision === cap.versions.at(-1).v, '能力已变化，请刷新后再删除')
      if (store.exchange) removeReleases(store.exchange, store, uid, id)
      for (const o of store.list('order')) if (o.demo && o.item.capId === id) store.remove('demo-release', o.id)
      questions.forget(id)
      skills.remove(id)
      store.remove('capability', id)
      return { removed: true }
    })
  }

  // ───────── 汇总页面 ─────────
  async function home() {
    const caps = capabilities(), ivs = interviews(), found = discoveries()
    const agent = settings().memory.agentDrafts ? await agentDrafts() : { online: false, drafts: [] }
    const count = s => caps.filter(c => c.status === s).length
    return {
      isNew: !caps.length && !ivs.length,
      name: settings().profile.name,
      personal: { name: scope.user().agent.name, enabled: settings().memory.persome, daily: settings().interview.daily, drafts: settings().memory.agentDrafts },
      discovery: settings().memory.persome ? [] : found.slice(0, settings().interview.maxCards),
      discoveryCount: settings().memory.persome ? 0 : found.length,
      ongoing: ivs.filter(i => ['active', 'paused', 'review'].includes(i.status)).slice(0, 3),
      toConfirm: caps.filter(c => c.status === 'candidate').slice(0, 3),
      recent: caps.slice(0, 4),
      growth: { total: caps.length, confirmed: count('confirmed') + count('calibrating'), verified: count('verified'), published: count('published'), candidate: count('candidate'),
        validations: caps.reduce((n, c) => n + c.validations.length, 0), cases: caps.reduce((n, c) => n + (c.cases?.length || 0), 0) },
      agent: { online: agent.online, count: agent.drafts.length },
      earnings: trade.earnings(),
      wallet: { balance: trade.wallet().balance },
      orders: { pending: trade.pendingActions(), toDeliver: trade.orders('sell').filter(o => o.status === 'escrow').length },
      recommend: listedItems().filter(x => !x.mine).slice(0, 3),
      network: network(),
      activity: store.list('activity').slice(0, 6)
    }
  }
  function listedItems() {
    const sold = trade.orders('sell')
    const mine = store.list('capability').filter(c => c.status === 'published' && c.listing && !c.listing.shared).map(c => {
      const k = checkCapability(c)
      const pp = passport({ title: c.name, scenario: c.scenario || '', signals: c.signals || [], method: c.logic || [], exceptions: c.exceptions || [],
        price: c.listing.price, version: c.versions.at(-1).v, author: me.did })
      return {
        passport: pp, matched: k.matched, checks: c.validations.length,
        id: 'cap-' + c.id, capId: c.id, mine: true, buyable: false, domain: '我发布的', title: c.name,
        problem: c.scenario || c.description, author: '你', signals: c.signals || [], method: (c.logic || []).join('；'),
        limits: (c.exceptions || []).join('；') || '作者暂未写明', validated: '在 ' + c.validations.length + ' 个新场景中与本人判断一致 ' + k.matched + ' 次',
        calls: sold.filter(o => o.item.capId === c.id).length, rating: null, price: c.listing.price, invocation: ['对话中使用'], listedAt: c.listing.at
      }
    })
    const samples = sampleCatalog.map(s => {
      const [checks, matched] = (s.validated.match(/\d+/g) || [0, 0]).map(Number)
      const pp = passport({ title: s.title, scenario: s.problem, signals: s.signals, method: [s.method], exceptions: [s.limits], price: s.price, version: 1, author: sampleDid(s.author) })
      return { ...s, buyable: true, checks, matched, passport: { ...pp, status: 'sample' } }
    })
    return [...catalog(store.exchange, uid), ...mine, ...samples]
  }
  const findItem = id => listedItems().find(x => x.id === id)
  // 网络概况：示例能力的成交数据（示例）+ 本机真实订单。界面上标为「示例 + 本机」。
  function network() {
    const items = listedItems(), all = trade.orders(), now = Date.parse(clock())
    const local = all.flatMap(o => o.events.slice(-1).map(e => ({ at: e.at, text: (o.side === 'buy' ? '你 · ' : o.shared ? '买家 · ' : '演示买家 · ') + e.text.split('，')[0], title: o.item.title, amount: o.price, tx: e.tx || o.id, local: true })))
    const samples = items.filter(x => x.sample).map((x, i) => ({ at: new Date(now - (i * 17 + 4) * 60e3).toISOString(), text: '新的一笔成交进入托管', title: x.title, amount: x.price, tx: x.passport.hash, sample: true }))
    return {
      chain: CHAIN, identity: me.did,
      listed: items.length,
      authors: new Set(items.map(x => x.passport.author)).size,
      trades: items.filter(x => x.sample).reduce((n, x) => n + (x.calls || 0), 0) + all.filter(o => o.status === 'completed').length,
      checks: items.reduce((n, x) => n + (x.checks || 0), 0),
      pending: items.filter(x => x.mine).length,
      feed: [...local, ...samples].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6)
    }
  }
  async function market() {
    const live = await links.offers()
    return {
      fieldOnline: live.online,
      live: (live.offers || []).map(o => ({
        id: o.version, title: o.terms.title, price: o.terms.price, denom: o.terms.denom || 'umec',
        author: o.terms.author, expiresNs: o.expiresNs, reviewed: !!o.evidenceHash, version: o.version
      })),
      items: listedItems(),
      balance: trade.wallet().balance, available: trade.wallet().available,
      chain: CHAIN, identity: me.did,
      review: { open: false, reason: '独立评审需要评审资格认证，认证暂未开放' }
    }
  }
  async function integrations() {
    const [inbox, field] = await Promise.all([settings().memory.agentDrafts ? links.inboxList() : { online: false, reason: 'Agent 草稿已关闭' }, links.fieldOnline()])
    return { inbox: { online: inbox.online, reason: inbox.reason }, field: { online: field }, mcp: links.mcpConfig() }
  }
  function updateSettings(patch) {
    const cur = settings()
    const next = structuredClone(cur)
    delete next.persomeBound
    must(Object.keys(patch).every(k => Object.hasOwn(DEFAULT_SETTINGS, k)), '未知设置', 400)
    for (const group of ['profile', 'interview', 'memory', 'privacy']) {
      if (!Object.hasOwn(patch, group)) continue
      must(patch[group] && typeof patch[group] === 'object' && !Array.isArray(patch[group]), '设置格式不正确', 400)
      for (const [k, v] of Object.entries(patch[group])) {
        must(Object.hasOwn(DEFAULT_SETTINGS[group], k), '未知设置 ' + k, 400)
        must(typeof v === typeof DEFAULT_SETTINGS[group][k], '设置格式不正确', 400)
        next[group][k] = typeof v === 'string' ? v.slice(0, 200) : v
      }
    }
    must(['daily', 'weekly'].includes(next.interview.frequency) && [1, 2, 3].includes(next.interview.maxCards), '设置格式不正确', 400)
    if (patch.memory?.persome !== undefined) {
      const id = scope.bindingId()
      must(!patch.memory.persome || id, '此账号尚未绑定独立的 Persome 记忆目录', 403)
      if (patch.memory.persome) store.put('meta', 'persome-consent', { id, version: randomUUID() })
      else store.remove('meta', 'persome-consent')
    }
    if (patch.memory?.agentDrafts !== undefined) {
      if (cur.memory.agentDrafts !== next.memory.agentDrafts) store.put('meta', 'draft-permission', { version: randomUUID() })
      scope.setEnabled(next.memory.agentDrafts)
    }
    next.updatedAt = clock()
    store.transaction(() => {
      store.put('settings', 'me', next)
      const disabled = new Set()
      if (cur.memory.files && !next.memory.files) disabled.add('material')
      if (cur.memory.agentDrafts && !next.memory.agentDrafts) disabled.add('agent-draft')
      if (disabled.size) for (const c of store.list('capability')) {
        if (!c.sources?.some(s => disabled.has(s.type))) continue
        revokeSkillReleases(c.id)
        if (!Object.values(c.provenance).includes('source') && c.listing?.execution !== 'skill') continue
        const cap = versioned(c)
        cap.grantEpoch++
        if (cap.listing?.shared) {
          withdraw(store.exchange, uid, cap.id, next.updatedAt)
          cap.listing = null
          cap.status = checkCapability(cap).verified ? 'verified' : 'calibrating'
          cap.updatedAt = next.updatedAt
          cap.versions.push({ v: cap.versions.at(-1).v + 1, at: cap.updatedAt, revision: cap.contentRevision,
            note: '来源授权已关闭，暂停市场新订单' })
        }
        skills.invalidate(cap.id)
        questions.forget(cap.id)
        store.put('capability', cap.id, cap)
      }
    })
    return settings()
  }
  function exportAll() {
    return { exportedAt: clock(), agent: scope.user().agent, memories: store.list('memory'), capabilities: store.list('capability'), interviews: store.list('interview'), orders: trade.orders(), settings: settings() }
  }
  function wipe(confirmed) {
    must(confirmed === true, '请确认删除', 400)
    store.transaction(() => {
      calls?.beforeWipe()
      shared.clear()
      store.wipe()
      questions.clear()
      skills.clear()
      sale.clear()
      seed()
    })
    return { wiped: true }
  }

  return {
    meta: { FIELDS, STATUS, SCOPES, PROVENANCE, SLOTS, privateSkills: enabled },
    calls,
    files: {
      me: {
        lookup: files.me.lookup,
        refreshListing: id => (calls.has(id) ? live : files.me).refreshListing(id),
        prepare: (id, b, listing) => ((listing ? calls.has(id) : live.has(id)) ? live : files.me).prepare(id, b, listing),
        async reconcile(b) {
          parse(z.strictObject({}), b)
          const [a, c] = await Promise.all([files.me.reconcile(b), live.reconcile()])
          return { updated: a.updated + c.updated, failed: a.failed + c.failed }
        }
      },
      copyToMe: (id, b) => { fileSalesOpen(); return files.copyToMe(id, b) },
      // 默认只展示按次商品。已买到的文件仍可在订单和「我的技能」里查看与下载。
      market: () => {
        files.sweep()
        const items = [...(fileSales ? files.list() : []), ...calls.list()].sort((a,b) => b.listedAt.localeCompare(a.listedAt))
        return { items, balance: trade.wallet().available, categories: CATEGORIES, perCall: enabled, markdown: enabled && !!scope.skillModel, fileSales }
      },
      one: id => {
        files.sweep()
        return { item: calls.has(id) ? calls.one(id) : files.one(id), balance: trade.wallet().available }
      },
      mine: () => {
        files.sweep()
        const a = files.mine(), c = calls.mine()
        return { selling: [...a.selling, ...c.selling].sort((a,b) => b.listedAt.localeCompare(a.listedAt)),
          bought: [...a.bought, ...c.bought].sort((a,b) => b.createdAt.localeCompare(a.createdAt)), wallet: trade.wallet(), perCall: enabled, markdown: enabled && !!scope.skillModel, fileSales }
      },
      // 从 AI 对话上架时，服务端原样使用编译好的技能包，不接受浏览器另传的文件或正文。
      // 编译摘要随文件指纹一起承诺进版本号；上架后对话记下技能编号，草稿列表不再提示上架。
      upload: body => {
        fileSalesOpen()
        const { interview: from, ...rest } = body ?? {}
        if (from === undefined) return files.upload(rest)
        const source = z.uuid().safeParse(from).success ? store.get('interview', from) : null
        must(source?.status === 'review' && !source.listedSkill, '这次对话不存在、尚未整理好或已经上架', 400)
        const pkg = source.package
        must(pkg && pkg.turnVersion === source.turnVersion, '请先确认字段并编译技能包', 409)
        must(rest.file === undefined && rest.text === undefined, '从 AI 对话上架时只能使用编译好的技能包', 400)
        const listed = files.upload({ ...rest, file: { name: pkg.name + '.zip', data: pkg.zip } },
          { build: { name: pkg.name, digest: pkg.digest, compiler: pkg.compiler } })
        store.put('interview', source.id, { ...source, listedSkill: listed.id, updatedAt: clock() })
        return listed
      },
      unlist: (id, b) => calls.has(id) ? calls.unlist(id, b) : files.unlist(id),
      download: files.download,
      buy: (id, body) => {
        if (!calls.has(id)) { fileSalesOpen(); return files.buy(id, body, () => trade.wallet().available, me.did) }
        if (calls.isLive(id)) return live.buy(id, body)
        return shared.buy('cap-' + id, body, () => trade.wallet().available)
      },
      orders: () => { files.sweep(); return [...files.trades(), ...calls.orders()].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)) },
      order: id => {
        files.sweep()
        return live.has(id) ? live.one(id) : calls.hasLocalOrder(id) ? calls.order(id) : files.trade(id)
      },
      accept: (id, b) => calls.hasLocalOrder(id) ? calls.accept(id, b) : files.accept(id, b),
      refund: (id, b) => calls.hasLocalOrder(id) ? calls.refund(id, b) : files.refund(id, b),
      receipt: id => live.has(id) ? live.receipt(id) : calls.hasLocalOrder(id) ? shared.receipt(id) : files.receipt(id),
      verify: id => live.has(id) ? live.sync(id) : calls.hasLocalOrder(id) ? shared.verify(id) : files.verify(id)
    },
    skills, sale, localQuestion,
    home, discoveries, actDiscovery, agentDrafts, scan, memories: () => store.list('memory'), memory, addMemory, deleteMemory,
    // 本人在网页核对并领取 Agent 提交的经验：存成一次已整理好的 AI 对话，之后同样在对话里修改、生成技能包、上架。
    // 字段来源记为「授权资料」，本人改过的条目改记为本人表达。
    importAgentSkill: ({ source, language, title, fields }) => {
      const id = randomUUID(), now = clock(), en = language === 'en'
      const agent = { 'claude-code': 'Claude Code', codex: 'Codex' }[source] ?? (en ? 'your agent' : '你的 Agent')
      const known = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, Array.isArray(v) ? v.join('\n') : v]).filter(([, v]) => v))
      const state = startInterview({ id, now, language, known, topic: { title, name: title, pack: 'generic' },
        origin: { type: 'agent', source, label: agent + ' · ' + title } })
      state.turns = [{ role: 'ai', kind: 'note', at: now, text: en
        ? `${agent} summarized “${title}” from experience you confirmed with it. Check each item below. Tell me anything to add or change, or build the skill package if it looks right.`
        : `${agent} 根据你和它确认过的经验，整理了「${title}」。请逐项核对下面的理解，要补充或修改直接告诉我；没问题就生成技能包。` }]
      Object.assign(state, { status: 'review', cursor: null, revisedFields: structuredClone(fields), agentId: scope.user().agent.id, turnVersion: 1, updatedAt: now })
      store.put('interview', id, state)
      log((en ? 'Saved a draft from ' : '收下了 ' + agent + ' 整理的经验：') + (en ? agent + ': ' : '') + title, '#/create/' + id)
      return { interviewId: id }
    },
    skillDraft: id => {
      const s = interview(id)
      must(s.status === 'review', '请先结束这次对话', 409)
      return skillDraft(s, clock())
    },
    // 对话里补充、修改或删掉一项。改动后旧技能包作废（turnVersion 变化）。
    reviseSkill: (id, body) => step(id, s => {
      must(s.status === 'review', '请先结束这次对话', 409)
      must(!s.listedSkill, '这次对话已经上架', 409)
      return reviseField(s, body, clock())
    }, body?.turnVersion),
    // 对话里可用的云端模型：开始对话前用来显示是否可以开启智谱。
    interviewAI: () => ({ cloudAI: scope.model?.engine === GLM ? { engine: GLM } : null }),
    // 本人确认字段后编译。不通过时返回需要修改的字段；通过后把技能包存进这次对话，等待上架。
    compileSkill: (id, body) => {
      const s = interview(id)
      must(s.status === 'review' && !s.capabilityId, '请先结束这次对话', 409)
      must(!s.listedSkill, '这次对话已经上架', 409)
      const result = buildPackage(s, body, clock())
      if (result.issues) return { issues: result.issues }
      const { build, zip, conversation } = result
      const pkg = { name: build.name, digest: build.digest, compiler: build.compiler, files: build.files, conversation,
        zip: zip.toString('base64'), size: zip.length, turnVersion: s.turnVersion, at: clock() }
      store.put('interview', id, { ...s, package: pkg, updatedAt: pkg.at })
      return { issues: [], package: packageView(pkg) }
    },
    startFrom, startFromAttachment, attach, interview: id => view(interview(id)), interviews, answer, edit, pause: doPause, resume: doResume, finish, reopen, save, abandon,
    capabilities, capability, editField, addCase, confirm, nextScenario, calibrate, resolve, setScope, submit, setPrice, unlist, removeCapability,
    market, integrations, settings, updateSettings, exportAll, wipe, revokeRelease, archive,
    shared, canServe: passport => catalog(store.exchange, uid).some(x => x.mine && x.passport.hash === passport && x.execution === 'external'),
    orders: side => trade.orders(side), order: trade.order, wallet: () => ({ ...trade.wallet(), identity: me.did, chain: CHAIN }), earnings: trade.earnings,
    buy: trade.buy, accept: trade.accept, refund: trade.refund, demoOrder: trade.demoOrder, draftDelivery: trade.draft, deliver: trade.deliver, demoAccept: trade.demoAccept
  }
}
