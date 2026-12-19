// Local entry for the Codex skill. There is no user/tenant selector in its API.
// A valid device grant identifies the owner. Access to Persome independently
// requires that owner's active consent and the same administrator-bound source.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { z } from 'zod'
import { openAccounts, accountDatabase } from '../../apps/inbox/src/accounts.mjs'
import { draftInput } from '../../apps/inbox/src/drafts.mjs'
import { openStore } from '../../apps/studio/src/store.mjs'
import { TOPICS } from './patterns.mjs'
import { readPatterns } from './persome.mjs'
import { deviceAccess, deviceFile } from './device.mjs'
import { invitations } from './invitations.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const summary = draftInput.pick({ title: true, situation: true, steps: true, limits: true })
const approved = z.strictObject({
  summary, confirmed: z.literal(true), review: z.string().regex(/^[a-f0-9]{64}$/)
})
const hash = obj => createHash('sha256').update(JSON.stringify(obj)).digest('hex')
const invalid = { status: 'invalid' }
const disabled = { status: 'disabled' }

async function submit(inboxData, access, draft, current) {
  // Pin this run to the exact granted account even if another session rotates
  // the device file. The server also checks the grant at each tool invocation.
  const client = new Client({ name: 'codex-praxis-interview', version: '0.1.0' })
  try {
    const transport = new StdioClientTransport({
      command: process.execPath, args: [join(root, 'apps/inbox/src/server.mjs')], stderr: 'ignore',
      env: { PRAXIS_DATA: inboxData, PRAXIS_MCP_TOKEN: access.token }
    })
    await client.connect(transport, { timeout: 5000 })
    if (!current()) return disabled
    const r = await client.callTool({ name: 'praxis_create_draft', arguments: draft }, undefined, { timeout: 6000 })
    const data = r.structuredContent
    if (r.isError || data?.status !== 'private_draft' || !z.uuid().safeParse(data.draftId).success)
      return { status: 'unconfirmed' }
    return { status: 'private_draft', draftId: data.draftId, duplicate: !!data.duplicate }
  } catch { return { status: 'unconfirmed' } }
  finally { await client.close().catch(() => {}) }
}

export async function codexAction(args, input, {
  inboxData = join(root, '.run/inbox'), studioData = join(root, '.run/studio'), source = readPatterns, time = Date.now
} = {}) {
  const [action, topic, reference] = args
  const observe = ['moments', 'review'].includes(action)
  if (action === 'status' ? args.length !== 1 :
    !TOPICS.includes(topic) || (observe ? args.length !== 2 :
      !['later', 'dismiss', 'preview', 'save'].includes(action) || args.length !== 3 || !z.uuid().safeParse(reference).success)) return invalid
  if (!existsSync(deviceFile(inboxData)) || !existsSync(join(inboxData, 'accounts.sqlite'))) return { status: 'unpaired' }
  let accounts, store
  try {
    accounts = openAccounts(inboxData, time)
    const access = deviceAccess(accounts, inboxData)
    if (!access) return { status: 'unpaired' }
    const binding = accounts.binding(access.id)
    if (binding?.server !== 'persome') return disabled
    const db = accountDatabase(studioData, access.id, 'studio.sqlite')
    if (!existsSync(db)) return disabled
    store = openStore(db)
    const consent = () => store.get('meta', 'persome-consent')
    const version = consent()?.version
    const scope = hash([access.channel, binding.id, version])
    function settings() {
      const prefs = store.get('settings', 'me')
      const auth = consent()
      if (auth?.id !== binding.id || auth.version !== version || !prefs?.memory?.persome ||
          accounts.binding(access.id)?.id !== binding.id ||
          deviceAccess(accounts, inboxData)?.channel !== access.channel) return null
      return prefs
    }
    if (!settings()) return disabled
    if (action === 'status') return { status: 'ready' }
    const inv = invitations({ store, time, settings, source: options => {
      if (!settings()) throw Error('授权失效')
      return source({ ...options, binding })
    } })
    if (observe) return await inv.propose({ trigger: action, topic, scope })
    const current = () => inv.current(topic, reference, scope)
    if (!current()) return { status: 'expired' }
    if (action === 'later' || action === 'dismiss')
      return { status: inv.dismiss(topic, action) ? 'quiet' : 'expired' }

    // Store only a random revision in the reminder. Neither a prepared
    // summary nor its digest is written to Praxis.
    const data = (action === 'preview' ? z.strictObject({ summary }) : approved).safeParse(input)
    if (!data.success) return invalid
    const value = data.data.summary
    const revision = inv.previewVersion(topic, reference, scope, action === 'preview')
    if (!revision) return { status: 'expired' }
    const review = hash([reference, scope, revision, value])
    if (action === 'preview') return { status: 'preview', review, summary: value }
    if (review !== data.data.review) return { status: 'changed' }
    const result = await submit(inboxData, access, {
      requestId: reference, permission: 'draft_only', kind: 'general', source: 'Codex', ...value
    }, () => revision === inv.previewVersion(topic, reference, scope))
    if (result.status === 'private_draft') inv.dismiss(topic, 'done')
    return result
  } catch { return { status: 'offline' } }
  finally { store?.close(); accounts?.close() }
}
