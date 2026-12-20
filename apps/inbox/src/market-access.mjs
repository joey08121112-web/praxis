// 与草稿授权分表、分令牌前缀。卖方授权只能处理明确选择外部执行的一个版本。
import { z } from 'zod'
import { createHash, randomBytes, randomUUID } from 'node:crypto'

const fields = {
  name: z.string().trim().min(1).max(48).regex(/^[\p{L}\p{N} _.-]+$/u),
  days: z.literal([1, 7, 30]), confirmed: z.literal(true)
}
const grant = z.discriminatedUnion('permission', [
  z.strictObject({ ...fields, permission: z.literal('buyer_agent') }),
  z.strictObject({ ...fields, permission: z.literal('seller_tasks'), passport: z.string().regex(/^[0-9a-f]{64}$/) })
])
const digest = value => createHash('sha256').update(value).digest('hex')

export function marketAccess(db, now, live, check, resolveSession, transaction) {
  db.exec(`CREATE TABLE IF NOT EXISTS market_grants(
    id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), hash TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL, permission TEXT NOT NULL, passport TEXT, created INTEGER NOT NULL, expires INTEGER NOT NULL, revoked INTEGER);
    CREATE INDEX IF NOT EXISTS market_by_user ON market_grants(userId,expires);`)
  const valid = db.prepare('SELECT 1 FROM market_grants WHERE userId=? AND id=? AND permission=? AND revoked IS NULL AND expires>?')
  function create(actor, body, canServe) {
    live()
    const r = grant.safeParse(body)
    check(r.success, '请核对交易客户端、用途、有效期与版本')
    const { name, permission, days, passport } = r.data
    const user = actor.user.id, created = now(), expires = created + days * 86400_000
    check(resolveSession.get(actor.hash, 'studio', created)?.id === user, '请重新登录', 401)
    if (permission === 'seller_tasks') check(canServe(passport), '只能授权本人在售且允许外部交付的版本', 403)
    const count = db.prepare('SELECT count(*) AS n FROM market_grants WHERE userId=? AND expires>? AND revoked IS NULL').get(user, created)
    check(count.n < 20, '最多保留 20 个交易授权', 409)
    const id = randomUUID(), token = 'trade_' + randomBytes(32).toString('hex')
    db.prepare('INSERT INTO market_grants VALUES(?,?,?,?,?,?,?,?,NULL)')
      .run(id, user, digest(token), name, permission, passport ?? null, created, expires)
    return { id, token, name, created, expires, permission, passport }
  }
  function resolve(value) {
    live()
    if (typeof value !== 'string' || !/^trade_[0-9a-f]{64}$/.test(value)) return null
    return db.prepare(`SELECT userId AS id,id AS client,name,permission,passport FROM market_grants
      WHERE hash=? AND expires>? AND revoked IS NULL`).get(digest(value), now()) ?? null
  }
  function list(actor) {
    return db.prepare('SELECT id,name,permission,passport,created,expires,revoked FROM market_grants WHERE userId=? ORDER BY created DESC')
      .all(actor.user.id).map(g => ({ ...g, active: g.revoked === null && g.expires > now() }))
  }
  function revoke(actor, id) {
    check(db.prepare('UPDATE market_grants SET revoked=coalesce(revoked,?) WHERE id=? AND userId=?')
      .run(now(), id, actor.user.id).changes === 1, '授权不存在', 404)
    return { revoked: true }
  }
  const revokeAll = user => db.prepare('UPDATE market_grants SET revoked=? WHERE userId=? AND revoked IS NULL').run(now(), user)
  // 独立命名空间。旧草稿、询价、卖方任务的令牌均不能取得采购或代交付权限。
  // 配对只保存客户端随机凭据的摘要。已失效的凭据不能再绑定新账号或新额度。
  const shopSelect = `SELECT id AS client, userId AS id, name, permission, expires FROM market_grants
    WHERE permission IN ('shop_buyer','shop_seller') AND revoked IS NULL AND expires>?`
  function createShop(actor, { name, days, role, hash }) {
    live()
    return transaction(() => {
      const user = actor.user.id, created = now()
      check(resolveSession.get(actor.hash, 'studio', created)?.id === user, '请重新登录', 401)
      check(fields.name.safeParse(name).success && fields.days.safeParse(days).success &&
        ['buyer','seller'].includes(role) && /^[0-9a-f]{64}$/.test(hash), '请核对连接名称和期限')
      check(!db.prepare('SELECT 1 FROM market_grants WHERE hash=?').get(hash), '请在自己的设备重新配对', 409)
      check(db.prepare(shopSelect + ' AND userId=?').all(created, user).length < 12, '请先撤销不用的连接', 409)
      const id = randomUUID(), expires = Math.floor((created + days * 86400_000) / 1000) * 1000
      db.prepare('INSERT INTO market_grants VALUES(?,?,?,?,?,NULL,?,?,NULL)')
        .run(id, user, hash, name, 'shop_' + role, created, expires)
      return { id, expires }
    })
  }
  function shopToken(value) {
    live()
    if (!/^shop_[a-f0-9]{64}$/.test(value ?? '')) return null
    return db.prepare(shopSelect + " AND permission='shop_buyer' AND hash=?").get(now(), digest(value))
  }
  function shopValid(user, id, role) {
    live()
    return !!db.prepare(shopSelect + ' AND userId=? AND id=? AND permission=?').get(now(), user, id, 'shop_' + role)
  }
  function withShop(user, id, role, work) {
    return transaction(() => {
      check(shopValid(user, id, role), 'Agent 授权已失效', 403)
      const result = work()
      check(!result?.then, '授权锁内只允许同步操作', 500)
      return result
    })
  }
  const shopUsed = hash => !!db.prepare('SELECT 1 FROM market_grants WHERE hash=?').get(hash)
  return { create, list, revoke, revokeAll, resolve, createShop, shopToken, shopValid, withShop, shopUsed, buyerValid: (user, id) => !!valid.get(user, id, 'buyer_agent', now()) }
}
