// Studio 与 Inbox 共用本机身份库。凭证只存摘要，私有文档和草稿仍在各自的数据库。
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { marketAccess } from './market-access.mjs'

const kdf = promisify(scrypt)
const derive = (value, salt) => kdf(value, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
const digest = value => createHash('sha256').update(value).digest('hex')
const token = prefix => prefix + '_' + randomBytes(32).toString('hex')
const DAY = 86400_000
const password = z.string().min(12).max(128).refine(s => s.trim().length >= 12)
const credentials = z.strictObject({
  username: z.string().max(100).transform(s => s.normalize('NFKC').trim().toLowerCase())
    .pipe(z.string().regex(/^[a-z0-9\p{Script=Han}][a-z0-9_\p{Script=Han}-]{2,31}$/u)),
  password
})
const label = z.string().trim().min(1).max(48).regex(/^[\p{L}\p{N} _.-]+$/u)
const grantSchema = z.strictObject({
  name: label, days: z.literal([1, 7, 30, 90]), permission: z.literal('draft_only'), confirmed: z.literal(true)
})
export class AccountError extends Error {
  constructor(message, code = 400) { super(message); this.code = code }
}
const check = (ok, text, code) => { if (!ok) throw new AccountError(text, code) }
function parse(schema, body, text) {
  const result = schema.safeParse(body)
  check(result.success, text)
  return result.data
}

export function privateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const st = lstatSync(dir)
  check(st.isDirectory() && (st.mode & 0o077) === 0 && st.uid === process.getuid(), '数据目录须由当前用户独占，权限为 0700', 500)
  return dir
}
function dbPath(dir, name) {
  const path = join(dir, name)
  const st = lstatSync(path, { throwIfNoEntry: false })
  if (st) {
    check(st.isFile() && st.nlink === 1 && st.uid === process.getuid() && !(st.mode & 0o077), '数据库文件权限异常', 500)
  }
  return path
}
// 调用点只传入服务端认证得到的 UUID。旧版无属主文件绝不自动分配给新账号。
export function accountDatabase(root, userId, file) {
  check(z.uuid().safeParse(userId).success && ['studio.sqlite', 'inbox.sqlite'].includes(file), '账号范围无效', 403)
  const users = privateDir(join(privateDir(root), 'users'))
  return dbPath(privateDir(join(users, userId)), file)
}

export function openAccounts(dir, now = Date.now) {
  process.umask(0o077)
  const file = dbPath(privateDir(dir), 'accounts.sqlite')
  const db = new DatabaseSync(file)
  const opened = lstatSync(file)
  db.exec('PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;')
  db.exec([
    'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, verifier BLOB NOT NULL, agentId TEXT NOT NULL UNIQUE, agentName TEXT NOT NULL, spaceId TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1)',
    'CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, parent TEXT REFERENCES sessions(hash) ON DELETE CASCADE, expires INTEGER NOT NULL)',
    'CREATE INDEX IF NOT EXISTS user_sessions ON sessions(userId, expires)',
    'CREATE TABLE IF NOT EXISTS grants (id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), hash TEXT UNIQUE NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, revoked INTEGER)',
    'CREATE INDEX IF NOT EXISTS user_grants ON grants(userId, expires)',
    'CREATE TABLE IF NOT EXISTS memory_sources (id TEXT PRIMARY KEY, userId TEXT NOT NULL UNIQUE REFERENCES users(id), server TEXT NOT NULL UNIQUE, rootKey TEXT NOT NULL UNIQUE, connectionKey TEXT UNIQUE, fingerprint TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS device_pairs (grantId TEXT PRIMARY KEY REFERENCES grants(id) ON DELETE CASCADE, bindingId TEXT NOT NULL REFERENCES memory_sources(id) ON DELETE CASCADE)'
  ].join(';'))
  const userColumns = 'u.id, u.username, u.agentId, u.agentName, u.spaceId, u.enabled'
  const publicUser = row => ({
    id: row.id, username: row.username, agent: { id: row.agentId, name: row.agentName, enabled: !!row.enabled }, memorySpaceId: row.spaceId
  })
  const byName = db.prepare('SELECT * FROM users WHERE username=?')
  const resolveSession = db.prepare('SELECT ' + userColumns + ', s.expires, s.parent FROM sessions s JOIN users u ON s.userId=u.id WHERE s.hash=? AND s.kind=? AND s.expires>?')
  const market = marketAccess(db, now, live, check, resolveSession, transaction)
  const resolveGrant = db.prepare('SELECT u.id, u.agentId, g.id AS grantId FROM grants g JOIN users u ON g.userId=u.id WHERE g.hash=? AND g.revoked IS NULL AND g.expires>? AND u.enabled=1')
  const attempts = new Map()
  const dummySalt = randomBytes(16), dummyVerifier = randomBytes(32)
  let active = 0

  // 如果外部重建了目录，旧进程不能再使用旧库里的授权。
  function live() {
    const cur = lstatSync(file, { throwIfNoEntry: false })
    check(cur && cur.ino === opened.ino && cur.dev === opened.dev, '身份库已更换，请重新启动本机服务', 503)
  }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try { const result = fn(); db.exec('COMMIT'); return result }
    catch (e) { db.exec('ROLLBACK'); throw e }
  }
  async function limited(name, work) {
    const at = now()
    for (const [k, v] of attempts) if (v.until <= at) attempts.delete(k)
    for (const [k, limit] of [['*', 60], [name, 12]]) {
      const item = attempts.get(k) || { until: at + 60_000, n: 0 }
      check(++item.n <= limit && active < 4, '尝试过于频繁，请稍后再试', 429)
      attempts.set(k, item)
    }
    active++
    try { return await work() } finally { active-- }
  }
  function issue(userId, kind, ttl, parent = null) {
    const value = token(kind), expires = Math.min(now() + ttl, parent?.expires ?? Infinity)
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now())
    db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?)').run(digest(value), userId, kind, parent?.hash ?? null, expires)
    return { token: value, expires }
  }
  async function authenticate(action, body) {
    live()
    check(action === 'login' || action === 'register', '未知操作')
    const { username, password: secret } = parse(credentials, body, '账号需 3–32 位，密码需 12–128 位')
    return limited(username, async () => {
      const register = action === 'register'
      const old = byName.get(username)
      const salt = register ? randomBytes(16) : old?.salt ?? dummySalt
      const key = await derive(secret, salt)
      live()
      return transaction(() => {
        if (register) {
          const added = db.prepare('INSERT INTO users (id,username,salt,verifier,agentId,agentName,spaceId) VALUES (?,?,?,?,?,?,?) ON CONFLICT(username) DO NOTHING')
            .run(randomUUID(), username, salt, key, randomUUID(), '我的个人 Agent', randomUUID())
          check(added.changes, '账号已被使用', 409)
        } else {
          const valid = timingSafeEqual(key, old?.verifier ?? dummyVerifier)
          check(valid && old && timingSafeEqual(key, byName.get(username).verifier), '账号或密码错误', 401)
        }
        const row = byName.get(username)
        return { ...issue(row.id, 'studio', 8 * 3600_000), user: publicUser(row) }
      })
    })
  }
  function session(value, kind = 'studio') {
    live()
    if (typeof value !== 'string' || !value.startsWith(kind + '_') || value.length !== kind.length + 65) return null
    const hash = digest(value), row = resolveSession.get(hash, kind, now())
    if (!row || (!row.enabled && kind !== 'studio')) return null
    return { hash, user: publicUser(row), expires: row.expires, parent: row.parent }
  }
  const logout = value => db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(value))
  async function changePassword(actor, body) {
    const input = parse(z.strictObject({ password, next: password }), body, '请提供当前密码和 12–128 位的新密码')
    check(input.password !== input.next, '新密码需要与当前密码不同')
    const { id, username } = actor.user
    return limited(username, async () => {
      const old = byName.get(username)
      const current = await derive(input.password, old.salt)
      check(timingSafeEqual(current, old.verifier), '当前密码错误', 403)
      const salt = randomBytes(16), key = await derive(input.next, salt)
      live()
      return transaction(() => {
        check(resolveSession.get(actor.hash, 'studio', now())?.id === id, '请重新登录', 401)
        db.prepare('UPDATE users SET salt=?,verifier=? WHERE id=?').run(salt, key, id)
        db.prepare('DELETE FROM sessions WHERE userId=?').run(id)
        revokeAll(id)
        market.revokeAll(id)
        return { signedOut: true }
      })
    })
  }
  // 仅在 Studio 服务端签发。短期票据、审核会话和内部提交凭证都随父会话注销。
  function delegate(actor, kind) {
    live()
    const ttl = { ticket: 45_000, review: 60_000, submit: 120_000 }[kind]
    const row = resolveSession.get(actor.hash, 'studio', now())
    check(ttl && row?.id === actor.user.id, '请重新登录', 401)
    check(row.enabled, 'Agent 草稿已关闭', 403)
    return issue(row.id, kind, ttl, actor).token
  }
  function redeem(value) {
    return transaction(() => {
      const ticket = session(value, 'ticket')
      check(ticket, '草稿箱入口已失效，请从当前账号重新打开', 401)
      const parent = resolveSession.get(ticket.parent, 'studio', now())
      check(parent?.id === ticket.user.id, '请重新登录', 401)
      logout(value)
      return issue(parent.id, 'review', 30 * 60_000, { hash: ticket.parent, expires: parent.expires })
    })
  }
  function createGrant(actor, body) {
    const input = parse(grantSchema, body, '请确认客户端名称、授权时间和仅草稿权限')
    const id = randomUUID(), value = token('mcp'), created = now(), expires = created + input.days * DAY
    const uid = actor.user.id
    const current = resolveSession.get(actor.hash, 'studio', now())
    check(current?.id === uid, '请重新登录', 401)
    check(current.enabled, '请先启用 Agent 草稿', 403)
    const n = db.prepare('SELECT COUNT(*) AS n FROM grants WHERE userId=? AND revoked IS NULL AND expires>?').get(uid, created).n
    check(n < 20, '当前账号最多可保留 20 个有效授权', 409)
    db.prepare('INSERT INTO grants VALUES (?,?,?,?,?,?,NULL)').run(id, uid, digest(value), input.name, created, expires)
    return { id, name: input.name, token: value, created, expires, permission: 'draft_only' }
  }
  function grants(actor) {
    return db.prepare('SELECT id,name,created,expires,revoked FROM grants WHERE userId=? ORDER BY created DESC').all(actor.user.id)
      .map(g => ({ ...g, permission: 'draft_only', active: g.revoked === null && g.expires > now() }))
  }
  function revoke(actor, id) {
    const changed = db.prepare('UPDATE grants SET revoked=COALESCE(revoked,?) WHERE userId=? AND id=?').run(now(), actor.user.id, id)
    check(changed.changes, '授权不存在', 404)
    return { revoked: true }
  }
  function revokeAll(id) {
    db.prepare('UPDATE grants SET revoked=? WHERE userId=? AND revoked IS NULL').run(now(), id)
    db.prepare("DELETE FROM sessions WHERE userId=? AND kind IN ('review','ticket','submit')").run(id)
  }
  function setEnabled(actor, enabled) {
    check(typeof enabled === 'boolean', '记忆来源设置无效')
    transaction(() => {
      db.prepare('UPDATE users SET enabled=? WHERE id=?').run(Number(enabled), actor.user.id)
      if (!enabled) revokeAll(actor.user.id)
    })
    actor.user.agent.enabled = enabled
  }
  function rename(actor, body) {
    const { name } = parse(z.strictObject({ name: label }), body, '名称限 1–48 位文字、数字、空格或 . _ -')
    db.prepare('UPDATE users SET agentName=? WHERE id=?').run(name, actor.user.id)
    actor.user.agent.name = name
    return { ...actor.user.agent }
  }
  // 只有可信本机管理命令可写绑定。注册顺序、昵称和网页设置都不产生数据源所有权。
  // 仅供可信本机绑定命令按本人输入的账号名查找。不要向网页或 MCP 暴露此查询。
  function bindingAccount(value) {
    live()
    const name = parse(credentials.shape.username, value, '请输入 Praxis 账号名')
    const user = db.prepare('SELECT id,username FROM users WHERE username=?').get(name)
    check(user, '找不到该账号。请先在本机 Praxis 注册并登录。', 404)
    return { ...user }
  }
  function binding(userId) {
    live()
    return db.prepare('SELECT id,server,fingerprint FROM memory_sources WHERE userId=?').get(userId)
  }
  function bindSource(userId, source) {
    const hash = z.string().regex(/^[0-9a-f]{64}$/)
    const { server, rootKey, connectionKey, fingerprint } = parse(z.strictObject({
      server: z.string().regex(/^persome(?:-[a-z0-9_-]{1,48})?$/), rootKey: hash, connectionKey: hash.nullable(), fingerprint: hash
    }), source, '记忆来源无效')
    return transaction(() => {
      check(db.prepare('SELECT id FROM users WHERE id=?').get(userId), '账号不存在', 404)
      const id = randomUUID()
      const result = db.prepare('INSERT INTO memory_sources VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING')
        .run(id, userId, server, rootKey, connectionKey, fingerprint)
      check(result.changes, '此账号、注册名、连接或记忆目录已有绑定，请先核对归属', 409)
      return { id }
    })
  }
  function unbindSource(userId) {
    live()
    return transaction(() => {
      const source = binding(userId)
      check(source, '未找到该账号的记忆绑定', 404)
      db.prepare('UPDATE grants SET revoked=? WHERE userId=? AND revoked IS NULL AND id IN (SELECT grantId FROM device_pairs WHERE bindingId=?)')
        .run(now(), userId, source.id)
      db.prepare('DELETE FROM memory_sources WHERE id=?').run(source.id)
    })
  }
  // 普通草稿令牌即使碰巧与设备同名，也不能作为 Codex 的记忆配对凭证。
  // 调用方在 withStudio 锁内完成配对和设备文件落盘。
  function createDeviceGrant(actor, body) {
    const source = binding(actor.user.id)
    check(source?.server === 'persome', '本机 Codex 需要绑定主记忆来源', 403)
    const grant = createGrant(actor, body)
    db.prepare('INSERT INTO device_pairs VALUES (?,?)').run(grant.id, source.id)
    return grant
  }
  function device(value) {
    const access = mcp(value)
    if (!access?.channel.startsWith('mcp/')) return null
    const pair = db.prepare('SELECT 1 FROM device_pairs p JOIN memory_sources s ON s.id=p.bindingId WHERE p.grantId=? AND s.userId=?')
      .get(access.channel.slice(4), access.id)
    return pair ? access : null
  }
  function mcp(value) {
    live()
    if (typeof value !== 'string') return null
    if (value.startsWith('submit_')) {
      const auth = session(value, 'submit')
      return auth ? { id: auth.user.id, channel: 'studio' } : null
    }
    if (!/^mcp_[0-9a-f]{64}$/.test(value)) return null
    const row = resolveGrant.get(digest(value), now())
    return row ? { id: row.id, channel: 'mcp/' + row.grantId } : null
  }
  // 在一次同步操作期间持有身份库写锁。撤销确认返回后，其他进程不能再用该授权写草稿。
  const withGrant = (value, fn) => transaction(() => fn(mcp(value)))
  // 作者操作和退出登录/改密也在身份库上串行，避免另一进程用已注销的审核会话写入。
  const withReview = (value, fn) => transaction(() => {
    const actor = session(value, 'review')
    check(actor, '请重新授权', 401)
    return fn(actor.user.id)
  })
  // 设备配对需要活跃的 Studio 登录，检查、发放授权和占用设备在同一写锁内完成。
  function withStudio(actor, fn) {
    live()
    return transaction(() => {
      const user = resolveSession.get(actor.hash, 'studio', now())
      check(user?.id === actor.user.id, '请重新登录', 401)
      check(user.enabled, 'Agent 草稿已关闭', 403)
      return fn()
    })
  }
  return { market, authenticate, session, logout, changePassword, delegate, redeem, createGrant, grants, revoke, setEnabled, rename,
    bindingAccount, binding, bindSource, unbindSource, createDeviceGrant, device, mcp, withGrant, withReview, withStudio, close: () => db.close() }
}
