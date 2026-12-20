// 本机试点使用独立的 Ed25519 服务身份，不加载钱包。只有发布核验和受限执行路径能签声明。
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { constants, openSync, closeSync, fstatSync, readFileSync, writeFileSync, fsyncSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { must, Refused } from '../errors.mjs'
import { skillDeployment, testnet } from '../../../../packages/exchange/testnet.mjs'
import { publicationStatement, executionStatement, useStatement } from '../../../../packages/exchange/commitments.mjs'

const processKeys = new WeakMap()
const pathFor = db => db.location('venue') && join(dirname(db.location('venue')), 'skill-attestor.key')
const { O_CREAT, O_EXCL, O_NOFOLLOW, O_NONBLOCK, O_WRONLY, O_RDONLY } = constants

function readKey(db, initialize) {
  const file = pathFor(db)
  if (!file) {
    if (initialize && !processKeys.has(db)) processKeys.set(db, generateKeyPairSync('ed25519').privateKey)
    return processKeys.get(db)
  }
  return diskKey(file, initialize)
}

function diskKey(file, initialize) {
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
export const certifyUse = (db, terms, use) => attest(db, terms, useStatement(use))
export const certifyRelease = (db, terms) => attest(db, terms, publicationStatement(terms))
export const certifyExecution = (db, order) => attest(db, order.terms, executionStatement(order, order.terms))

// 测试网单独一把执行服务密钥。只有显式运行初始化脚本才会创建。它不能代替任何钱包。
function meKey(dir, initialize = false) {
  try {
    const key = diskKey(join(dir, 'me-skill-service.key'), initialize)
    if (key.asymmetricKeyType !== 'ed25519') throw Error()
    const verifier = Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x, 'base64url').toString('base64')
    return { key, verifier }
  } catch { throw new Refused('ME 按次执行服务不可用，请核对服务身份', 503) }
}
export const initializeMeVerifier = dir => meKey(dir, true).verifier

export function meExecution(dir, contract, verifier, options) {
  const target = skillDeployment(contract, verifier)
  const network = testnet({ ...options, target })
  function checkedKey() {
    const service = meKey(dir)
    must(service.verifier === verifier, 'ME 按次执行服务不可用，请核对服务身份', 503)
    return service.key
  }
  function check(t) {
    must(t.contract === contract && t.chainId === target.chainId && t.execution === 'skill' &&
      t.skill?.verifier === verifier, 'Skill 发布凭证与版本不符')
    return checkedKey()
  }
  // 只接受内部构造、已复核的发布或运行数据。没有通用的消息签名接口。
  return {
    target, network, check: () => { checkedKey() },
    publish: terms => sign(null, publicationStatement(terms), check(terms)).toString('base64'),
    use: (terms, use) => sign(null, useStatement(use), check(terms)).toString('base64'),
    deliver: order => sign(null, executionStatement(order, order.terms), check(order.terms)).toString('base64')
  }
}
