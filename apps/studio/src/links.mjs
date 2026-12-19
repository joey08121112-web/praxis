// 与现有系统的连接。只使用它们已有的公开接口：
// 每个请求只持有当前登录账号的临时授权，不能使用进程管理密钥访问业务接口。
// 交易台（Field）：GET /v1/offers 公开只读。
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

export function connect({ inboxUrl, inboxData, fieldUrl }, accounts, actor) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(inboxUrl)) throw Error('草稿箱地址必须是本机回环地址')
  const timeout = ms => AbortSignal.timeout(ms)
  async function ready() {
    const file = join(inboxData, 'control.key')
    try {
      if (!existsSync(file)) return false
      const path = '/health/' + randomBytes(16).toString('hex')
      const res = await fetch(inboxUrl + path, { redirect: 'error', signal: timeout(1500) })
      return res.ok && (await res.json()).proof === createHmac('sha256', readFileSync(file, 'utf8')).update(path).digest('hex')
    } catch { return false }
  }

  async function inboxList() {
    if (!await ready()) return { online: false, reason: '未连接到本机草稿箱' }
    const author = accounts.delegate(actor, 'review')
    try {
      const res = await fetch(inboxUrl + '/api/list', {
        method: 'POST', redirect: 'error', signal: timeout(2500),
        headers: { Authorization: 'Bearer ' + author, 'Content-Type': 'application/json' }, body: '{}'
      })
      if (!res.ok) return { online: false, reason: '草稿箱拒绝了请求' }
      const { drafts } = await res.json()
      return { online: true, drafts }
    } catch { return { online: false, reason: '草稿箱未运行' } }
    finally { accounts.logout(author) }
  }

  // 与 Personal Agent 完全相同的提交路径：MCP praxis_create_draft / praxis_add_evidence。
  async function submitDraft(draft, evidence, requestIds, checkGrant) {
    if (!await ready()) throw Error('草稿箱尚未初始化，请先运行 npm run dev')
    checkGrant()
    const agent = accounts.delegate(actor, 'submit')
    const client = new Client({ name: 'praxis-studio', version: '0.1.0' })
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', inboxUrl), { requestInit: { redirect: 'error', headers: { Authorization: 'Bearer ' + agent } } }))
      const call = async (name, args) => {
        checkGrant()
        const write = ['create_draft', 'add_evidence'].includes(name)
        const r = await client.callTool({ name: 'praxis_' + name, arguments: write ? { ...args, permission: 'draft_only' } : args })
        if (r.isError) throw Error('草稿箱拒绝：' + r.content?.[0]?.text)
        return r.structuredContent
      }
      const created = await call('create_draft', { requestId: requestIds.draft, ...draft })
      for (const [i, item] of evidence.entries()) await call('add_evidence', { draftId: created.draftId, requestId: requestIds.evidence[i], ...item })
      const check = await call('validate_skill', { draftId: created.draftId })
      return { draftId: created.draftId, duplicate: created.duplicate, check }
    } finally { accounts.logout(agent); await client.close().catch(() => {}) }
  }

  async function offers() {
    if (!fieldUrl) return { online: false }
    try {
      const res = await fetch(fieldUrl + '/v1/offers', { redirect: 'error', signal: timeout(2500) })
      if (!res.ok) return { online: false }
      return { online: true, offers: (await res.json()).offers || [] }
    } catch { return { online: false } }
  }

  async function fieldOnline() {
    if (!fieldUrl) return false
    try { return (await fetch(fieldUrl + '/v1/offers', { redirect: 'error', signal: timeout(1500) })).ok } catch { return false }
  }

  return {
    inboxList, submitDraft, offers, fieldOnline,
    inboxLink: async () => await ready() ? inboxUrl + '/#' + accounts.delegate(actor, 'ticket') : null,
    fieldLink: () => fieldUrl + '/',
    mcpConfig: () => ({ inboxUrl: inboxUrl + '/mcp', permission: 'draft_only' })
  }
}
