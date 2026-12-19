// 调用者已用登录身份选定独立数据库。每类数据一张逻辑表，正文是 JSON。
import { DatabaseSync } from 'node:sqlite'

import { packRelease, unseal } from './exchange/vault.mjs'
import { attachExchange } from './exchange/db.mjs'

export function openStore(path, venue) {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 4000; PRAGMA secure_delete = ON;' +
    'CREATE TABLE IF NOT EXISTS docs (kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, updated TEXT NOT NULL, PRIMARY KEY (kind, id));')
  if (venue) attachExchange(db, venue)
  const get = db.prepare('SELECT body FROM docs WHERE kind=? AND id=?')
  const has = db.prepare('SELECT 1 FROM docs WHERE kind=? AND id=?')
  const all = db.prepare('SELECT body FROM docs WHERE kind=? ORDER BY updated DESC')
  const put = db.prepare('INSERT OR REPLACE INTO docs VALUES (?,?,?,?)')
  const del = db.prepare('DELETE FROM docs WHERE kind=? AND id=?')
  return {
    exchange: venue ? db : null,
    has: (kind, id) => !!has.get(kind, id),
    get(kind, id) {
      const r = get.get(kind, id)
      if (!r) return null
      return kind === 'release' ? unseal(db, kind, r.body) : JSON.parse(r.body)
    },
    // 已丢失旧密钥时仍可用公开信息紧急撤销并退款。
    releaseHeader(id) {
      const row = get.get('release', id)
      if (!row) return null
      const { id: item, passport, terms } = JSON.parse(row.body)
      return { id:item, passport, terms }
    },
    list: (kind) => all.all(kind).map(r => JSON.parse(r.body)),
    put: (kind, id, value) => { put.run(kind, id, kind === 'release' ? packRelease(db, value) : JSON.stringify(value), value.updatedAt || new Date().toISOString()); return value },
    remove: (kind, id) => del.run(kind, id),
    // Studio 和 Codex 可能同时申请同一个提醒，只在读写提醒元数据时持锁。
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const value = fn()
        db.exec('COMMIT')
        return value
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    wipe: () => db.exec('DELETE FROM docs'),
    close: () => db.close()
  }
}
