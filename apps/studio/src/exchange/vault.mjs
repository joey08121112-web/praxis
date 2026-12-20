// 只保护链下交易正文与版本快照。各卖家与共享订单分开使用 AES-256-GCM。
// 密钥由应用首次写入时在受保护的相应目录生成。抵御仅有数据库副本的读取，不抵御同系统用户。
import { createCipheriv, createDecipheriv, createSecretKey, randomBytes } from 'node:crypto'
import { closeSync, constants, fstatSync, fsyncSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { must, Refused } from '../errors.mjs'

const caches = { order: new WeakMap(), release: new WeakMap() }
const { O_CREAT, O_EXCL, O_WRONLY, O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = constants

function material(db, kind, create) {
  const cache = caches[kind]
  if (cache.has(db)) return cache.get(db)
  const order = kind === 'order'
  const dbfile = db.location(order ? 'venue' : 'main')
  let bytes
  if (dbfile) {
    const path = join(dirname(dbfile), order ? 'orders.key' : 'releases.key')
    const existing = order ? 'SELECT 1 FROM venue.orders LIMIT 1' : "SELECT 1 FROM docs WHERE kind='release' LIMIT 1"
    const protectedOrders = order && ['me_call_orders','shop_requests'].some(table =>
      db.prepare("SELECT 1 FROM venue.sqlite_master WHERE type='table' AND name=?").get(table) &&
      db.prepare('SELECT 1 FROM venue.' + table + ' LIMIT 1').get())
    if (create && !protectedOrders && !db.prepare(existing).get()) {
      let fd, fresh
      try {
        fd = openSync(path, O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW, 0o600)
        fresh = randomBytes(32)
        writeFileSync(fd, fresh)
        fsyncSync(fd)
      } catch (e) {
        if (e.code !== 'EEXIST') throw e
      } finally {
        fresh?.fill(0)
        if (fd !== undefined) closeSync(fd)
      }
    }
    const fd = openSync(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    try {
      const stat = fstatSync(fd)
      must(stat.isFile() && stat.uid === process.getuid() && stat.nlink === 1 && !(stat.mode & 0o077) &&
        stat.size === 32, '请检查链下存储权限')
      bytes = readFileSync(fd)
    } finally { closeSync(fd) }
  } else {
    // 内存数据库唯一密钥随连接释放。磁盘库缺失原密钥时严禁回退到临时密钥。
    if (!create) throw Error('missing session key')
    bytes = randomBytes(32)
  }
  try {
    const key = createSecretKey(bytes)
    cache.set(db, key)
    return key
  } finally { bytes.fill(0) }
}
const aad = (kind, metadata) => Buffer.from(JSON.stringify(['praxis/v1/at-rest', kind, metadata]))

export function seal(db, kind, metadata, body) {
  try {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', material(db,kind,true), iv, { authTagLength:16 })
    cipher.setAAD(aad(kind, metadata))
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body),'utf8'),cipher.final()])
    const sealed = { format:'aes-gcm-v1', iv:iv.toString('base64'), tag:cipher.getAuthTag().toString('base64'), body:ciphertext.toString('base64') }
    return JSON.stringify({ ...metadata, sealed })
  } catch { throw new Refused('无法保护链下内容，请检查密钥备份与文件权限', 500) }
}

export function unseal(db, kind, serialized) {
  try {
    const { sealed, ...metadata } = JSON.parse(serialized)
    if (sealed.format !== 'aes-gcm-v1') throw Error('unsupported format')
    const iv = Buffer.from(sealed.iv,'base64')
    if (iv.length !== 12) throw Error('invalid nonce')
    const cipher = createDecipheriv('aes-256-gcm', material(db,kind,false), iv, { authTagLength:16 })
    cipher.setAAD(aad(kind,metadata))
    cipher.setAuthTag(Buffer.from(sealed.tag,'base64'))
    const body = Buffer.concat([cipher.update(Buffer.from(sealed.body,'base64')),cipher.final()])
    return JSON.parse(body.toString('utf8'))
  } catch { throw new Refused('链下内容校验失败，请核对密钥和数据库备份', 500) }
}

export function packOrder(db,o) {
  return seal(db, 'order', { id:o.id, item:{ passport:o.item.passport }, execution:o.execution,
    dispatched:o.dispatched, claimedBy:o.claimedBy }, o)
}

export function packRelease(db,release) {
  const { id, passport, terms } = release
  return seal(db, 'release', { id, passport, terms }, release)
}
