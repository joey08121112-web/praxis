import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

export class Refused extends Error {}
const requireTrue = (condition, message) => { if (!condition) throw new Refused(message) }

// Reject some obvious identifiers before writing. This is not reliable anonymization.
const sensitive = /[\p{Cc}\p{Cf}\uFFFD<>@]|(?:https?:|www\.|[a-z]:\\|\/Users\/|\/home\/|-----BEGIN|sk[-_]|Bearer\s+|(?:密码|私钥|身份证|电话|姓名|密钥|password|api[_-]?key)\s*[:=：])|(?:\d[\s-]*){10}/iu
const short = (max) => z.string().trim().min(1).max(max)
  .refine(value => !sensitive.test(value.normalize('NFKC')), '请移除疑似隐私、密钥、网址或控制字符')
const permission = z.literal('draft_only').describe('仅在作者允许将脱敏摘要保存在本地草稿箱时传入')
export const ref = z.strictObject({ draftId: z.uuid() })
export const draftInput = z.strictObject({
  requestId: z.uuid().describe('重试时沿用同一个 UUID'),
  permission,
  source: short(48).describe('来源工具名，不含账号，自述信息'),
  title: short(80),
  kind: z.enum(['general', 'write-timeout-1']).describe('日常经验用 general。仅报名写入超时使用 write-timeout-1'),
  situation: short(360).describe('何时适用'),
  steps: z.array(short(220)).min(1).max(8).describe('按原意分条整理。不得为了通过检查改写经验'),
  limits: short(360).describe('何时不适用或必须停止')
})
export const evidenceInput = ref.extend({
  requestId: z.uuid(),
  permission,
  example: short(420).describe('另经授权的脱敏案例，禁止原始对话、身份信息与第三方资料'),
  outcome: short(320).describe('已观察到的结果，不推测')
})

export const feedback = {
  clarify: '请补充适用条件与停止条件',
  example: '请补充一个已授权的脱敏案例和实际结果',
  checked: '作者已核对草稿，未授权出售'
}

// Only these four complete sentences may cross into Field's narrow text extractor.
// Never manufacture a rule from keywords, defaults or the evidence.
function fieldCap(draft) {
  if (draft.kind !== 'write-timeout-1' || draft.steps.length !== 4) return null
  const [check, retry, escalate, stop] = draft.steps.map(s => s.replace(/。$/, ''))
  if (check !== '不能可靠去重时先查原报名状态' || escalate !== '回查超时停止并转人工' ||
      stop !== '买家禁止补试就停止') return null
  const match = /^能可靠去重时最多补试([12])次$/.exec(retry)
  return match ? Number(match[1]) : null
}
export function validate(draft) {
  const cap = fieldCap(draft)
  const reasons = []
  if (!draft.examples.length) reasons.push('缺少经授权的脱敏案例与结果。')
  if (draft.kind === 'general') reasons.push('通用经验仅存为草稿，比赛版暂不支持这类试跑。')
  else if (cap === null) reasons.push('四项判断与比赛模板不完全一致。请人工核对原意，禁止自动补写。')
  return { status: 'private_draft', evidenceCount: draft.examples.length, cap, reasons,
    canRequestExport: reasons.length === 0, publicationAllowed: false }
}
export function exportText(draft) {
  requireTrue(validate(draft).canRequestExport, '当前草稿无法导出至 Field')
  return draft.steps.map(s => s.replace(/。$/, '') + '。').join('\n') + '\n'
}

export function openInbox(path) {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 4000; PRAGMA foreign_keys = ON;')
  db.exec('CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, channel TEXT NOT NULL, request TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL, note TEXT, UNIQUE(channel, request));' +
    'CREATE TABLE IF NOT EXISTS examples (draft TEXT NOT NULL REFERENCES drafts(id) ON DELETE CASCADE, request TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(draft, request));')
  // One writer at a time across stdio processes and the local reviewer.
  function write(fn) {
    db.exec('BEGIN IMMEDIATE')
    try { const value = fn(); db.exec('COMMIT'); return value }
    catch (error) { db.exec('ROLLBACK'); throw error }
  }
  function read(id, channel) {
    const row = db.prepare('SELECT * FROM drafts WHERE id=?').get(id)
    requireTrue(row && (channel === undefined || channel === row.channel), '草稿不存在或不在本通道')
    const examples = db.prepare('SELECT body FROM examples WHERE draft=? ORDER BY rowid').all(id).map(e => JSON.parse(e.body))
    return { draftId: id, channel: row.channel, created: row.created, ...JSON.parse(row.body),
      examples, revision: 1 + examples.length, shared: row.note }
  }
  function current(id, revision) {
    const draft = read(id)
    requireTrue(draft.revision === revision, '草稿已变化，请刷新并重新核对')
    return draft
  }
  return {
    create(channel, input) {
      const { requestId, permission, ...summary } = draftInput.parse(input)
      const body = JSON.stringify(summary)
      return write(() => {
        const row = db.prepare('SELECT id,body FROM drafts WHERE channel=? AND request=?').get(channel, requestId)
        requireTrue(!row || row.body === body, '重试内容不一致，请检查请求编号')
        const draftId = row?.id ?? randomUUID()
        if (!row) db.prepare('INSERT INTO drafts VALUES (?,?,?,?,?,NULL)').run(draftId, channel, requestId, body, new Date().toISOString())
        return { draftId, duplicate: !!row, status: 'private_draft' }
      })
    },
    add(channel, input) {
      const { draftId, requestId, permission, ...example } = evidenceInput.parse(input)
      const body = JSON.stringify(example)
      return write(() => {
        const draft = read(draftId, channel)
        const row = db.prepare('SELECT body FROM examples WHERE draft=? AND request=?').get(draftId, requestId)
        requireTrue(!row || row.body === body, '案例重试内容不一致')
        if (!row) {
          requireTrue(draft.examples.length < 5, '每份草稿最多五个案例')
          db.prepare('INSERT INTO examples VALUES (?,?,?)').run(draftId, requestId, body)
          db.prepare('UPDATE drafts SET note=NULL WHERE id=?').run(draftId)
        }
        return { draftId, duplicate: !!row, evidenceCount: draft.examples.length + Number(!row) }
      })
    },
    inspect(channel, id) {
      requireTrue(!!channel, '缺少通道')
      return read(id, channel)
    },
    list() {
      return db.prepare('SELECT id FROM drafts ORDER BY rowid DESC').all().map(({id}) => {
        const draft = read(id)
        const check = validate(draft)
        return { ...draft, check, preview: check.canRequestExport ? exportText(draft) : null }
      })
    },
    share(id, revision, note) {
      return write(() => {
        current(id, revision)
        requireTrue(Object.hasOwn(feedback, note), '只允许固定反馈')
        db.prepare('UPDATE drafts SET note=? WHERE id=?').run(note, id)
        return { shared: note }
      })
    },
    export(id, revision, confirmed) {
      requireTrue(confirmed === true, '需要作者确认')
      return write(() => ({ markdown: exportText(current(id, revision)) }))
    },
    remove(id, revision) {
      return write(() => {
        current(id, revision)
        db.prepare('DELETE FROM drafts WHERE id=?').run(id)
        return { removed: true }
      })
    },
    close: () => db.close()
  }
}
