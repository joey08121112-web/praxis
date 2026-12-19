// The system owner first binds the primary local Persome registration using
// scripts/bind-persome.mjs. Ordinary website accounts cannot claim the device.
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AccountError } from '../../apps/inbox/src/accounts.mjs'

export const deviceFile = dir => join(dir, 'codex-personal.key')

export function deviceAccess(accounts, dir) {
  const path = deviceFile(dir)
  const st = lstatSync(path, { throwIfNoEntry: false })
  if (!st) return null
  if (!st.isFile() || st.nlink !== 1 || (st.mode & 0o077) || st.uid !== process.getuid() || st.size > 256)
    throw new AccountError('本机 Codex 授权文件权限异常', 403)
  const token = readFileSync(path, 'utf8').trim()
  if (!/^mcp_[0-9a-f]{64}$/.test(token)) throw new AccountError('本机 Codex 授权文件无效', 403)
  const owner = accounts.device(token)
  return owner && { ...owner, token }
}

const connect = z.strictObject({
  confirmed: z.literal(true), permission: z.literal('draft_only'), days: z.literal([1, 7, 30, 90])
})

// Never send the token, an account identifier, or the path to the browser.
export function codexDevice({ accounts, actor, dir, settings }) {
  function canConnect() {
    const prefs = settings()
    return prefs.memory.persome && prefs.memory.agentDrafts && accounts.binding(actor.user.id)?.server === 'persome'
  }
  function status() {
    if (!canConnect()) return { status: 'unavailable' }
    const current = deviceAccess(accounts, dir)
    if (!current) return { status: 'available' }
    if (current.id !== actor.user.id) return { status: 'unavailable' }
    const grant = accounts.grants(actor).find(g => g.active && current.channel === 'mcp/' + g.id)
    return grant ? { status: 'connected', expires: grant.expires, grant: grant.id } : { status: 'unavailable' }
  }
  function pair(body) {
    const request = connect.safeParse(body)
    if (!request.success) throw new AccountError('请确认本机 Codex 的草稿权限和有效期')
    // Serialize pairing across Studio processes, including an old token's replacement.
    return accounts.withStudio(actor, () => {
      if (status().status !== 'available') throw new AccountError('请先核对本机记忆绑定及已有 Codex 授权', 403)
      const grant = accounts.createDeviceGrant(actor, { ...request.data, name: 'Codex Personal Agent' })
      const target = deviceFile(dir), tmp = target + '.' + randomUUID()
      try {
        writeFileSync(tmp, grant.token, { flag: 'wx', mode: 0o600 })
        renameSync(tmp, target)
      } finally { rmSync(tmp, { force: true }) }
      return { status: 'connected', expires: grant.expires, grant: grant.id }
    })
  }
  return { status, pair }
}
