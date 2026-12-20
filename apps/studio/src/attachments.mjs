// 对话里的附件：本人上传 PDF、Word、Markdown 或纯文本 → 读出正文 → 按技能字段摘出资料里已经写到的内容 →
// 开始一次对话，或补进正在进行的对话。资料里写到的条目记为「授权资料」出处，AI 只追问资料没覆盖的环节。
// 原文不入库，只保留文件名、类型、页数和字数；摘出的条目和本人回答一样，最后由本人在对话里确认。
import { z } from 'zod'
import { startInterview, advance } from '../../../packages/interview/engine.mjs'
import { slotOf, splitItems } from '../../../packages/interview/strategy.mjs'
import { englishLabels } from '../../../packages/interview/packs.mjs'
import { clip } from '../../../packages/interview/schema.mjs'
import { draftTextAllowed } from '../../inbox/src/privacy.mjs'
import { GLM } from './glm.mjs'
import { must, parse, Refused } from './errors.mjs'
import { readDocx } from './docx.mjs'

// 资料的语言：汉字占多数为中文，几乎全是英文单词为英文，判断不了返回 null。
export function languageOf(text) {
  const s = String(text || '').slice(0, 4000)
  const han = (s.match(/\p{Script=Han}/gu) || []).length, words = (s.match(/[A-Za-z]{2,}/g) || []).length
  if (han >= 4 && han * 2 >= words) return 'zh'
  if (words >= 3 && han * 4 < words) return 'en'
  return null
}

export const ATTACH_MAX = 5 * 1024 * 1024
export const ATTACH_BODY_MAX = Math.ceil(ATTACH_MAX / 3) * 4 + 16 * 1024
export const ATTACH_URL = /^\/api\/interviews\/(?:[\w-]{36}\/)?attach$/
const TEXT_MAX = 60000
const PAGES_MAX = 80
export const FIELDS = ['scenario', 'signals', 'logic', 'exceptions', 'steps', 'basis']
const LIST = new Set(['signals', 'logic', 'exceptions', 'steps'])
const ITEMS_MAX = 8
const LABELS = { scenario: '适用场景', signals: '关键信号', logic: '决策逻辑', exceptions: '例外情况', steps: '执行步骤', basis: '判断依据' }
const credential = /[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{12,}|密钥|秘钥|令牌|密码|私钥|api[ _-]?key|access[ _-]?token|password|passphrase|private[ _-]?key|secret[ _-]?key|seed[ _-]?phrase/iu

const body = z.strictObject({
  name: z.string().trim().min(1).max(200).refine(s => s.isWellFormed()),
  data: z.string().min(4).max(ATTACH_BODY_MAX).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  cloudConsent: z.literal(GLM).optional(),
  language: z.enum(['en', 'zh']).optional(),
  turnVersion: z.int().positive().optional()
})
export const attachInput = b => parse(body, b, '请重新选择文件：支持 PDF、Word（.docx）、Markdown 和 TXT，小于 5 MB')

// ───────── 读文件 ─────────
const KINDS = { pdf: 'PDF', docx: 'Word', md: 'Markdown', markdown: 'Markdown', txt: 'TXT' }
export function kindOf(name) {
  return KINDS[String(name).toLowerCase().match(/\.([a-z]+)$/)?.[1]] ?? null
}

// 只按扩展名和文件头判断类型，不信任浏览器给的 MIME。PDF 交给 pdf.js（关闭 eval），Word 只解压正文 XML，其余必须是合法 UTF-8。
export async function readAttachment({ name, data }, { timeout = 20000 } = {}) {
  const kind = kindOf(name)
  must(kind, '只支持 PDF、Word（.docx）、Markdown（.md）和纯文本（.txt）文件', 415)
  const buf = Buffer.from(data, 'base64')
  must(buf.length, '文件是空的', 400)
  must(buf.length <= ATTACH_MAX, '文件需要小于 5 MB', 413)
  let text, pages
  if (kind === 'PDF') {
    must(buf.subarray(0, 1024).includes('%PDF-'), '这个文件不是有效的 PDF', 415)
    ;({ text, pages } = await readPdf(buf, timeout))
  } else if (kind === 'Word') {
    must(buf.length >= 30 && buf.readUInt32LE(0) === 0x04034b50, '这个文件不是有效的 Word 文档（.docx）。旧版 .doc 请先另存为 .docx', 415)
    text = readDocx(buf)
  } else {
    must(!buf.includes(0), '这个文件不是纯文本，请上传 .md 或 .txt', 415)
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { throw new Refused('请把文件存成 UTF-8 编码后再上传', 415) }
  }
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
  must(text.replace(/\s/g, '').length >= 10, kind === 'PDF' ? '没有从这个 PDF 里读到文字，可能是扫描件。请上传能复制文字的 PDF，或者存成 Markdown 再试' : '文件里没有可以读的文字', 422)
  const truncated = text.length > TEXT_MAX
  return { name: clip(name.trim(), 80), kind, pages, chars: text.replace(/\s/g, '').length, truncated, text: truncated ? text.slice(0, TEXT_MAX) : text }
}

async function readPdf(buf, timeout) {
  const { getDocumentProxy, extractText } = await import('unpdf')
  let pdf, timer
  try {
    const work = (async () => {
      pdf = await getDocumentProxy(new Uint8Array(buf), { isEvalSupported: false, stopAtErrors: false, verbosity: 0 })
      const pages = Math.min(pdf.numPages, PAGES_MAX)
      const { totalPages, text } = await extractText(pdf, { mergePages: false, pages: Array.from({ length: pages }, (_, i) => i + 1) })
      return { pages: totalPages, text: text.join('\n\n') }
    })()
    return await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Refused('PDF 太复杂，读取超时，请拆小一点再试', 422)), timeout) })])
  } catch (e) {
    if (e instanceof Refused) throw e
    throw new Refused(/password/i.test(e?.name + e?.message) ? '这个 PDF 设置了密码，请先解除密码再上传' : '这个 PDF 读不了，可能已损坏', 422)
  } finally {
    clearTimeout(timer)
    pdf?.destroy?.().catch?.(() => {})
  }
}

// ───────── 按规则摘出字段 ─────────
// 小节标题 → 字段。顺序有意义：「判断误区」归例外，「操作方法」归步骤。
const HEADS = [
  ['exceptions', /例外|注意|风险|不适用|坑|陷阱|误区|禁忌|边界|限制|特殊情况|exception|caveat|pitfall|warning|risk|limitation|gotcha|avoid|don'?t/i],
  ['steps', /步骤|流程|操作|怎么做|执行|清单|动作|step|process|procedure|how[ -]?to|workflow|checklist/i],
  ['signals', /信号|指标|看什么|关注|观察|输入|线索|特征|症状|迹象|signal|indicator|metric|look for|inputs?\b|symptom/i],
  ['basis', /依据|原因|为什么|理由|原理|why|rationale|reason|evidence|because/i],
  ['scenario', /适用|场景|适合|背景|对象|使用时机|什么时候用|概述|简介|when to use|scope|audience|context|overview|use case/i],
  ['logic', /判断|决策|逻辑|原则|方法|规则|标准|思路|心法|框架|要点|核心|经验|decision|logic|principle|rule|criteria|heuristic|framework|approach/i]
]
// 没有小节标题时，按句子里的提示词归类。
const CUES = [
  ['exceptions', /例外|除非|不适用|但如果|要注意|千万别|特殊情况|不能用|\bunless\b|\bexcept\b|\bavoid\b|\bdon'?t\b|\bnever\b/i],
  ['steps', /^(?:第[一二三四五六七八九十\d]+步|首先|然后|接着|最后|下一步)|^step \d|^(?:first|then|next|finally),? /i],
  ['signals', /关注|留意|指标|信号|迹象|先看|看一下|观察|\blook at\b|\bwatch\b|\bsignal|\bindicator/i],
  ['scenario', /适用于|适合|用于|当你|\bwhen you\b|\buse this when\b/i],
  ['logic', /应该|优先|宁可|宁愿|判断|原则|一般|通常|关键|只要|如果.{1,40}就|必须|\bif\b.{3,80}\bthen\b|\bshould\b|\bprefer\b|\balways\b/i]
]
const BULLET = /^\s*(?:[-*+•·▪●○◦]|\d{1,2}[.、)）]|[（(]\d{1,2}[)）]|[一二三四五六七八九十]+[、.．]|[a-z][.)])\s+|^\s*(?:\d{1,2}[.、)）]|[一二三四五六七八九十]+[、.．])/
const NUMBERED_HEAD = /^\s*(?:第[一二三四五六七八九十百\d]+[章节部分篇]|[一二三四五六七八九十]+[、.．]|\d{1,2}(?:\.\d{1,2})*[、.．\s]|[（(][一二三四五六七八九十\d]+[)）])\s*/
const tidy = s => String(s || '').replace(/[*_`>#]+/g, '').replace(/\s+/g, ' ').trim()
const ok = s => draftTextAllowed(s) && !credential.test(s.normalize('NFKC'))

function headingOf(line) {
  const md = line.match(/^\s*#{1,6}\s+(.+?)\s*#*\s*$/)
  if (md) return { text: tidy(md[1]), strong: true, level: line.match(/#+/)[0].length }
  const bold = line.match(/^\s*(?:\*\*|__)(.{1,40}?)(?:\*\*|__)\s*[:：]?\s*$/)
  if (bold) return { text: tidy(bold[1]), strong: true }
  // 编号或冒号结尾的短行：只有命中字段关键词才算标题，否则当作列表条目。
  const s = tidy(line.replace(NUMBERED_HEAD, ''))
  const short = [...s].length <= 16 && !/[。！？.!?；;，,]$/.test(s)
  if (short && (NUMBERED_HEAD.test(line) || /[:：]$/.test(line.trim())) && HEADS.some(([, re]) => re.test(s))) return { text: s.replace(/[:：]$/, ''), strong: false }
  if (short && [...s].length <= 10 && HEADS.some(([, re]) => re.test(s)) && !/[，,。]/.test(s)) return { text: s, strong: false }
  return null
}
const fieldOf = heading => HEADS.find(([, re]) => re.test(heading))?.[0] ?? null

// 一个小节里的条目：列表行各算一条；段落先把被 PDF 断开的行接回去，再按句切开。
function itemsOf(lines) {
  const out = []
  let para = []
  const flush = () => {
    if (!para.length) return
    const joined = para.reduce((a, b) => a + (/[\p{Script=Han}，、]$/u.test(a) && /^\p{Script=Han}/u.test(b) ? '' : ' ') + b)
    out.push(...joined.split(/(?<=[。！？!?；;])\s*|(?<=\.)\s+(?=[A-Z])/u))
    para = []
  }
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) { flush(); continue }
    if (BULLET.test(line)) { flush(); out.push(line.replace(BULLET, '')); continue }
    para.push(line)
  }
  flush()
  // 超过 240 字的多半是 PDF 断行后粘成一片的正文，不当作一条方法。
  return out.map(tidy).map(s => s.replace(/^[:：]\s*/, '')).filter(s => [...s].length >= 4 && [...s].length <= 240)
}

export function extractByRules(text, { name = '' } = {}) {
  const lines = String(text).split('\n')
  let title = ''
  // 只有一个一级标题时它是文档名；有多个时（Word 常把每个小节设成标题 1）都当作小节。
  const titled = lines.filter(l => /^\s*#\s+\S/.test(l)).length === 1
  const sections = []
  let cur = { field: null, lines: [] }
  for (const line of lines) {
    const head = headingOf(line)
    if (head) {
      if (titled && !title && head.level === 1) { title = head.text; continue }
      sections.push(cur)
      // 不认识的大标题结束上一节；不认识的小标题沿用上一节。
      cur = { field: fieldOf(head.text) ?? (head.strong ? null : cur.field), lines: [] }
    } else cur.lines.push(line)
  }
  sections.push(cur)
  const found = Object.fromEntries(FIELDS.map(k => [k, []]))
  const loose = []
  for (const s of sections) {
    const items = itemsOf(s.lines)
    if (s.field) found[s.field].push(...items)
    else loose.push(...items)
  }
  // 没写成小节的字段，从剩下的句子里按提示词补。
  const used = new Set()
  for (const [field, re] of CUES) {
    if (found[field].length) continue
    for (const s of loose) {
      if (used.has(s) || [...s].length > 200 || [...s].length < 8 || !re.test(s)) continue
      found[field].push(s); used.add(s)
      if (found[field].length >= (LIST.has(field) ? 5 : 1)) break
    }
  }
  return finish(found, title || name.replace(/\.[a-z]+$/i, ''))
}

// 去重、过滤疑似个人或敏感信息、限制条数与长度。单值字段合并成一段。
export function finish(found, title) {
  let dropped = 0
  const fields = {}
  for (const k of FIELDS) {
    const seen = new Set()
    const items = (found[k] ?? []).map(tidy).filter(s => {
      if (!s || seen.has(s)) return false
      seen.add(s)
      if (ok(s)) return true
      dropped++
      return false
    })
    fields[k] = LIST.has(k) ? items.slice(0, ITEMS_MAX).map(s => clip(s, 300)) : clip(items.slice(0, 3).reduce((a, b) => a + (/[。！？；]$/.test(a) ? '' : ' ') + b, '').trim(), 500)
  }
  return { title: clip(tidy(title) || '', 30), fields, dropped }
}

const filled = fields => FIELDS.filter(k => LIST.has(k) ? fields[k]?.length : fields[k])

// ───────── 接进对话 ─────────
const label = (k, en) => en ? englishLabels[k] : (slotOf(k)?.label ?? LABELS[k])
function attachTurn(doc, now) {
  return { role: 'user', kind: 'attach', text: doc.name, file: { name: doc.name, kind: doc.kind, pages: doc.pages, chars: doc.chars, truncated: doc.truncated || undefined }, at: now }
}
function readNote(doc, added, { en, engine, dropped, skipped = [] }) {
  const where = doc.kind + (doc.pages ? (en ? ` · ${doc.pages} pages` : ` · ${doc.pages} 页`) : '')
  const parts = []
  if (en) {
    parts.push(added.length ? `I read “${doc.name}” (${where}) and noted what it already covers:` : `I read “${doc.name}” (${where}), but couldn’t find a method I could use directly. Let’s work it out together.`)
    if (doc.truncated) parts.push('It’s long, so I only read the first part.')
    if (skipped.length) parts.push(`You already covered ${skipped.map(k => label(k, en)).join(', ')}, so I kept your words there.`)
    if (dropped) parts.push(`I left out ${dropped} line${dropped > 1 ? 's' : ''} that looked personal or sensitive.`)
  } else {
    parts.push(added.length ? `我读完了「${doc.name}」（${where}），资料里已经写到的先记下：` : `我读完了「${doc.name}」（${where}），没找到能直接用的判断方法，我们从你的经历聊起。`)
    if (doc.truncated) parts.push('资料比较长，我只读了前面一部分。')
    if (skipped.length) parts.push('「' + skipped.map(k => label(k, en)).join('、') + '」你已经说过了，保留你的说法。')
    if (dropped) parts.push(`有 ${dropped} 句疑似含个人或敏感信息，没有记。`)
  }
  return { role: 'ai', kind: 'note', text: parts.join(en ? ' ' : ''), found: added, source: doc.name, engine: engine === GLM ? GLM : undefined }
}
const foundOf = (fields, keys) => keys.map(k => ({ field: k, items: LIST.has(k) ? fields[k] : [fields[k]] }))

// 从一份资料开始新对话：资料写到的字段预填为「授权资料」，引擎从第一个没写到的环节开始问（通常是一次真实经历）。
export function startFromDocument({ id, now, doc, extracted, language, engine }) {
  const en = language === 'en'
  const keys = filled(extracted.fields)
  const known = Object.fromEntries(keys.map(k => [k, LIST.has(k) ? extracted.fields[k].join('\n') : extracted.fields[k]]))
  const topic = { title: extracted.title || undefined, pack: 'generic' }
  const base = startInterview({ id, now, language, topic, known, origin: { type: 'document', label: doc.name } })
  // 引擎自带的「资料里已经写到……」提示换成带条目的读后说明，问题排在后面。
  const rest = base.turns.filter(t => !(t.kind === 'note' && t.text.startsWith('你授权的资料里')))
  base.turns = [attachTurn(doc, now), readNote(doc, foundOf(extracted.fields, keys), { en, engine, dropped: extracted.dropped }), ...rest]
  const q = base.turns.at(-1)
  if (q?.kind === 'question' && q.slot === 'case' && q.layer === 1) {
    q.text = en ? 'When did you last use this method yourself, and what happened?' : '这份资料里的方法，你最近一次亲自用上是在什么事情上？'
  }
  base.attachments = [meta(doc, engine, now)]
  return base
}
const meta = (doc, engine, now) => ({ name: doc.name, kind: doc.kind, pages: doc.pages, chars: doc.chars, engine: engine === GLM ? GLM : 'rules', at: now })

// 对话中途追加资料：只补还空着的环节；本人已经说过的列表字段追加资料里的新条目。整理阶段直接更新整理稿。
export function mergeDocument(prev, { doc, extracted, engine, now }) {
  const state = structuredClone(prev)
  const en = state.language === 'en'
  must(['active', 'paused', 'review'].includes(state.status), '这次对话已经结束，不能再添加资料', 409)
  must(!state.capabilityId && !state.listedSkill, '这份技能已经保存或上架，不能再添加资料', 409)
  const added = [], skipped = []
  for (const k of FIELDS) {
    const value = extracted.fields[k]
    const items = LIST.has(k) ? value : value ? [value] : []
    if (!items.length) continue
    if (state.status === 'review' && state.revisedFields && k in state.revisedFields) {
      const cur = state.revisedFields[k]
      if (LIST.has(k)) {
        const fresh = items.filter(s => !cur.includes(s)).slice(0, Math.max(0, 16 - cur.length))
        if (fresh.length) { state.revisedFields[k] = [...cur, ...fresh]; added.push({ field: k, items: fresh }) }
      } else if (!cur) { state.revisedFields[k] = items[0]; added.push({ field: k, items }) }
      else skipped.push(k)
      continue
    }
    const slot = state.slots[k]
    if (!slot?.text || ['skipped', 'open'].includes(slot.status)) {
      state.slots[k] = { text: items.join('\n'), provenance: 'source', status: 'filled' }
      added.push({ field: k, items })
    } else if (LIST.has(k)) {
      const have = splitItems(slot.text)
      const fresh = items.filter(s => !have.includes(s)).slice(0, Math.max(0, 16 - have.length))
      if (!fresh.length) continue
      // 本人的话和资料混在一起时，出处与引擎的规则一致记为「引导后确认」，最后由本人核对。
      state.slots[k] = { ...slot, text: slot.text + '\n' + fresh.join('\n'), provenance: slot.provenance === 'source' ? 'source' : 'guided', status: 'filled' }
      added.push({ field: k, items: fresh })
    } else skipped.push(k)
  }
  state.turns.push(attachTurn(doc, now), readNote(doc, added, { en, engine, dropped: extracted.dropped, skipped }))
  state.attachments = [...(state.attachments ?? []), meta(doc, engine, now)].slice(-20)
  if (state.status === 'active') return advance(state, { now })
  if (state.status === 'review' && added.length) {
    state.turns.push({ role: 'ai', kind: 'note', text: en ? 'I’ve updated the draft below.' : '我已经把这些更新到下面的整理里。', at: now })
  }
  state.updatedAt = now
  return state
}
