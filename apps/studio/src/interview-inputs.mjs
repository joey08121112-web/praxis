// HTTP 入口只接收本人可填写的内容。来源、状态、版本递增和确认范围始终由服务端计算。
import { z } from 'zod'
import { FIELDS, SCOPES } from '../../../packages/interview/schema.mjs'
import { parse } from './errors.mjs'

const line = max => z.string().trim().max(max).refine(s => s.isWellFormed())
const required = max => line(max).refine(Boolean)
const turnVersion = z.int().positive().optional()
// 对话凭证（服务端签发，绑定账号、对话与线程），回答时一并提交。
const conversation = z.string().length(43).optional()
const contentRevision = z.int().positive().optional()
const fieldTypes = Object.fromEntries(FIELDS.filter(f => f.key !== 'cases').map(f =>
  [f.key, f.list ? z.union([line(2000), z.array(line(2000)).max(12)]) : line(600)]))
const start = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('open'), opening: required(2000), language: z.enum(['en', 'zh']).optional() }),
  z.strictObject({ type: z.literal('discovery'), id: required(160) }),
  z.strictObject({ type: z.literal('agent-draft'), draftId: required(160) }),
  z.strictObject({ type: z.literal('memory'), memoryId: z.uuid() }),
  z.strictObject({ type: z.literal('material'), excerpt: required(400), name: line(512).optional() }),
  z.strictObject({ type: z.literal('topic'), title: required(60) })
])
const response = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('text'), text: required(2000), turnVersion, conversation }),
  z.strictObject({ type: z.literal('choice'), turnVersion, conversation, other: line(600).optional(),
    choices: z.array(z.union([required(600), z.int().nonnegative()])).min(1).max(12) }),
  z.strictObject({ type: z.enum(['skip', 'stuck', 'rephrase']), turnVersion, conversation })
])
const save = z.strictObject({ verdict: z.enum(['accurate', 'wrong']), turnVersion, note: line(400).optional(),
  edits: z.strictObject(fieldTypes).partial().optional() })
const update = z.discriminatedUnion('field', Object.entries(fieldTypes).map(([key, value]) =>
  z.strictObject({ field: z.literal(key), value, contentRevision })))

export const interviewInput = {
  start: body => parse(start, body, '请核对采访来源与字数'),
  answer: body => parse(response, body, '请核对本次回答，文字限 2000 字'),
  save: body => parse(save, body, '请核对确认内容，每个列表最多 12 条，文字字段限 600 字，备注限 400 字'),
  edit: body => parse(z.strictObject({ turn: z.int().nonnegative(), text: required(2000), turnVersion }), body),
  update: body => parse(update, body, '请核对字段，每个列表最多 12 条，文字字段限 600 字'),
  addCase: body => parse(z.strictObject({ text: required(600), result: line(400).optional(), contentRevision }), body, '经历限 600 字，结果限 400 字'),
  confirm: body => parse(z.strictObject({ contentRevision }), body),
  resolve: body => parse(z.strictObject({ index: z.int().nonnegative(), asException: z.boolean(), validationId: z.uuid().optional() }), body),
  scope: body => parse(z.strictObject({ scope: z.enum(Object.keys(SCOPES)), contentRevision, grantEpoch: z.int().nonnegative().optional() }), body)
}
