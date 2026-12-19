// The conversation lives in the tab. The server only sees a digest until the
// owner submits the exact preview. No intermediate state in the Studio store.
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { draftInput } from '../../inbox/src/drafts.mjs'
import { invitations } from '../../../packages/personal-agent/invitations.mjs'
import { Refused } from './service.mjs'

const MAX_AGE = 30 * 60_000
const ticket = z.uuid()
const preview = z.strictObject({ ticket, digest: z.string().regex(/^[a-f0-9]{64}$/) })
const fields = draftInput.pick({ title: true, situation: true, steps: true, limits: true })
const confirmation = z.strictObject({ ticket, review: z.uuid(), confirmed: z.literal(true), summary: fields })
const parse = (schema, input, message = '请核对提交内容') => {
  const r = schema.safeParse(input)
  if (!r.success) throw new Refused(message, 400)
  return r.data
}

export function personalAgent({ store, settings, links, source, time = Date.now }) {
  const reminders = invitations({ store, settings, source, time })
  const pending = new Map()
  function reset() {
    reminders.invalidate()
    pending.clear()
  }
  function valid(key) {
    const item = pending.get(key)
    if (!item || item.expires <= time() || (!item.saved && !reminders.allowed(item.topic))) {
      pending.delete(key)
      throw new Refused('邀请已失效，请重新查看记忆授权和邀请', 409)
    }
    if (item.busy) throw new Refused('正在保存，请稍候')
    return item
  }
  async function discover(body) {
    const { manual } = parse(z.strictObject({ manual: z.boolean().optional() }), body)
    const result = await reminders.propose({ manual })
    if (result.status !== 'invite') return result
    if (!reminders.allowed(result.card.id)) return { status: 'disabled' }
    for (const [key, item] of pending) {
      if (item.expires <= time() && !item.busy) pending.delete(key)
      else if (!item.saved && item.topic === result.card.id) return { ...result, ticket: key }
    }
    const key = randomUUID()
    pending.set(key, { topic: result.card.id, expires: time() + MAX_AGE })
    return { ...result, ticket: key }
  }
  function decline(body) {
    const { ticket: key, action } = parse(z.strictObject({ ticket, action: z.enum(['later', 'dismiss']) }), body)
    const item = valid(key)
    if (item.saved) throw new Refused('这条邀请已完成')
    reminders.dismiss(item.topic, action)
    pending.delete(key)
    return { dismissed: true }
  }
  function review(body) {
    const { ticket: key, digest } = parse(preview, body)
    const item = valid(key)
    if (item.saved) throw new Refused('这条邀请已完成')
    if (!settings().memory.agentDrafts) throw new Refused('Agent 草稿已关闭，请先在「我的记忆」中启用', 403)
    if (item.digest !== digest) {
      item.digest = digest
      item.review = randomUUID()
    }
    return { review: item.review }
  }
  async function save(body) {
    const { ticket: key, review, summary } = parse(confirmation, body,
      '请明确确认，并移除敏感信息、网址或多余字段。每条做法最多 220 字。')
    const item = valid(key)
    if (!settings().memory.agentDrafts || !settings().memory.persome) throw new Refused('授权已关闭', 403)
    const digest = createHash('sha256').update(JSON.stringify(summary)).digest('hex')
    if (review !== item.review || digest !== item.digest) throw new Refused('摘要有变动，请重新核对')
    if (item.saved) return { ...item.saved, duplicate: true }
    item.busy = true
    try {
      const draft = { source: 'Praxis 个人 Agent', kind: 'general', ...summary }
      // The same approved payload retries with the same UUID, including when
      // the MCP server committed but the reply did not arrive.
      const checkGrant = () => {
        if (pending.get(key) !== item || item.expires <= time() || !settings().memory.agentDrafts || !settings().memory.persome) {
          throw new Refused('邀请或授权已失效', 403)
        }
      }
      const sent = await links.submitDraft(draft, [], { draft: review, evidence: [] }, checkGrant)
      checkGrant()
      item.saved = { draftId: sent.draftId, duplicate: sent.duplicate, status: 'private_draft' }
      reminders.dismiss(item.topic, 'done')
      return item.saved
    } catch {
      throw new Refused('暂时无法确认草稿箱已收到。请检查连接，保持本页内容不变后重试。', 502)
    } finally { item.busy = false }
  }
  return { discover, decline, review, save, reset }
}
