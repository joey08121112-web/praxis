// 本机试点使用独立的 Ed25519 服务身份，不加载钱包。只有发布核验和受限执行路径能签声明。
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { constants, openSync, closeSync, fstatSync, readFileSync, writeFileSync, fsyncSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { must, Refused } from '../errors.mjs'
import { publicationStatement, executionStatement } from '../../../../packages/exchange/commitments.mjs'

const processKeys = new WeakMap()
const pathFor = db => db.location('venue') && join(dirname(db.location('venue')), 'skill-attestor.key')
const { O_CREAT, O_EXCL, O_NOFOLLOW, O_NONBLOCK, O_WRONLY, O_RDONLY } = constants

function readKey(db, initialize) {
  const file = pathFor(db)
  if (!file) {
    if (initialize && !processKeys.has(db)) processKeys.set(db, generateKeyPairSync('ed25519').privateKey)
    return processKeys.get(db)
  }
  if (initialize) {
    let fd, data
    try {
      fd = openSync(file, O_CREAT | O_EXCL | O_NOFOLLOW | O_WRONLY, 0o600)
      data = generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' })
      writeFileSync(fd, data)
      fsyncSync(fd)
    } catch (e) { if (e.code !== 'EEXIST') throw e }
    finally {
      data?.fill(0)
      if (fd !== undefined) closeSync(fd)
    }
  }
  const fd = openSync(file, O_NOFOLLOW | O_NONBLOCK | O_RDONLY)
  let data
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 ||
        (stat.mode & 0o777) !== 0o600 || stat.size !== 48) throw Error('invalid attestor')
    data = readFileSync(fd)
    return createPrivateKey({ key: data, format: 'der', type: 'pkcs8' })
  } finally {
    data?.fill(0)
    closeSync(fd)
  }
}

function attestor(db, initialize = false) {
  try {
    const key = readKey(db, initialize)
    if (key?.asymmetricKeyType !== 'ed25519') throw Error('unavailable')
    const pub = createPublicKey(key).export({ format: 'jwk' })
    return { key, verifier: Buffer.from(pub.x, 'base64url').toString('base64') }
  } catch { throw new Refused('本机 Skill 签名服务不可用，请核对权限和备份。原订单仍可退款。', 503) }
}
export const initializeVerifier = db => attestor(db, true).verifier
export function ensureAttestor(db, verifier) {
  must(attestor(db).verifier === verifier, '执行服务身份已变化，已停止 Skill 交易', 503)
}

function attest(db, terms, bytes) {
  const { key, verifier } = attestor(db)
  must(!terms.chainId && !terms.contract && terms.skill.verifier === verifier, '仅允许本机执行凭证')
  return sign(null, bytes, key).toString('base64')
}
export const certifyRelease = (db, terms) => attest(db, terms, publicationStatement(terms))
export const certifyExecution = (db, order) => attest(db, order.terms, executionStatement(order, order.terms))
