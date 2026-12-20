// 版本和每次调用独立加盐。固定字段顺序、域和单位，钱包适配器和离线复验使用同一份编码。
import { createHash, randomBytes } from 'node:crypto'
import { isDeepStrictEqual as equal } from 'node:util'
import { releaseBytes, deliveryBytes, verifySignature } from './attestation.mjs'
import { CHAIN_ID, CONTRACT } from './local-vm.mjs'
const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts), 'utf8').digest('hex')
export const nonce = () => randomBytes(32).toString('hex')
export const amount = price => {
  if (!Number.isInteger(price) || price < 1 || price > 1000) throw Error('invalid MEC price')
  return String(BigInt(price) * 1_000_000n)
}
export const privateVersion = (id, version, rules, salt) => digest('praxis/v1/skill', id, version, rules, salt)
export const skillBinding = s => ({ build: s.build, validation: s.validation, executor: s.executor })
const hex = id => id.replaceAll('-', '')
export const termsDigest = t => {
  const fields = [t.id, t.author, t.version, t.commitment, t.title, t.problem,
    t.limits, t.execution, t.checks, t.matched, amount(t.price), 'umec', 'single_use', 1]
  if (t.execution === 'skill') {
    const s = t.skill
    return digest('praxis/skill/1/terms', t.chainId ?? CHAIN_ID, t.contract ?? CONTRACT, ...fields,
      s.build, s.validation, s.executor, s.verifier, s.serial, s.kind, s.questions, s.trials,
      ...(s.uses === undefined ? [] : ['praxis/pack/1', s.uses]))
  }
  if (t.skill || t.certificate) throw Error('交付方式与凭证不匹配')
  return t.contract ? digest('praxis/v1/me-terms', t.chainId, t.contract, ...fields) : digest('praxis/v1/terms', ...fields)
}
export const inputDigest = (o, salt) => {
  const data = [o.id, o.taskId, o.item.passport, o.buyerDid, o.item.author, amount(o.price), o.problem]
  return o.execution === 'skill'
    ? digest('praxis/skill/1/input', ...data, o.facts, salt)
    : digest('praxis/v1/input', ...data, salt)
}
export const reportDigest = (o, text, salt) => digest('praxis/v1/output', o.id, o.taskId, o.item.passport,
  o.inputHash, text, salt)
export const messageDigest = payload => digest('praxis/v1/message', payload)
// One ME escrow order, then signed, off-chain executions. Domain separation prevents replaying
// a use receipt as a contract release or a delivery. No private input is placed on the chain.
export function useStatement(u) {
  return Buffer.from(JSON.stringify(['praxis/pack/1/use', u.orderId, u.passport, u.buyer, u.total, u.index,
    u.requestId, u.at, u.previous, digest('praxis/pack/1/io', u.facts, u.result, u.salt)]))
}
export const verifyUse = (u, verifier) => verifySignature(verifier, useStatement(u), u.signature)
export function publicationStatement(t) {
  return releaseBytes(t.chainId ?? CHAIN_ID, t.contract ?? CONTRACT, t.author, {
    skill_id: hex(t.id.slice(4)), revision: t.version, version: t.commitment, terms: termsDigest(t),
    price: amount(t.price), license: 'single_use', skill: t.skill
  })
}
export function executionStatement(o, t) {
  return deliveryBytes(t.chainId ?? CHAIN_ID, t.contract ?? CONTRACT, {
    author: t.author, buyer: o.buyerDid, id: hex(o.id), version: t.commitment, terms: o.item.passport,
    price: amount(o.price), skill: t.skill, task: o.inputHash, report: o.delivery.hash
  })
}
export function verifyPublication(t, pinned) {
  try {
    const s = t.skill
    return t.execution === 'skill' && t.matched >= 2 && t.checks >= t.matched &&
      Number.isSafeInteger(s.serial) && s.serial > 0 && ['returns','qa','choice','guide','markdown'].includes(s.kind) &&
      (s.uses === undefined || (Number.isSafeInteger(s.uses) && s.uses >= 2 && s.uses <= 100)) &&
      s.trials === (['choice', 'guide', 'markdown'].includes(s.kind) ? 2 : 3) &&
      Array.isArray(s.questions) && s.questions.length > 0 && s.questions.every(x => typeof x === 'string') &&
      Object.values(skillBinding(s)).every(h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h)) &&
      (!pinned || s.verifier === pinned) && verifySignature(s.verifier, publicationStatement(t), t.certificate)
  } catch { return false }
}
export function verifyExecution(o, t, pinned) {
  try {
    return verifyPublication(t, pinned) && o.item.passport === termsDigest(t) && o.price === t.price &&
      o.delivery.via === 'skill' && verifySignature(t.skill.verifier, executionStatement(o, t), o.delivery.receipt)
  } catch { return false }
}
export function verifyMarketItem(x, pinned) {
  try {
    const t = x.terms
    return !t.chainId && !t.contract && termsDigest(t) === x.passport.hash && t.version === x.passport.version &&
      t.author === x.passport.author && t.price === x.passport.price &&
      ['id', 'author', 'price', 'title', 'problem', 'limits', 'execution', 'checks', 'matched'].every(k => t[k] === x[k]) &&
      (t.execution !== 'skill' || verifyPublication(t, pinned))
  } catch { return false }
}
export function verifyInput({ order, terms, inputSalt }) {
  if (terms.execution === 'skill') {
    if (!verifyPublication(terms) || !equal(terms.skill, order.item.skill) || !order.facts ||
        terms.contract || terms.chainId) return false
  } else if (order.item.skill || order.facts || order.delivery?.receipt || order.delivery?.via === 'skill') return false
  return order.item.passport === termsDigest(terms) && terms.id === order.item.id &&
    order.item.author === terms.author && order.price === terms.price && order.item.version === terms.version &&
    order.item.title === terms.title && order.execution === terms.execution &&
    order.inputHash === inputDigest(order, inputSalt)
}
export function verifyReceipt(receipt) {
  const { order, reportSalt } = receipt
  return !!order.delivery && verifyInput(receipt) &&
    (order.execution !== 'skill' || verifyExecution(order, receipt.terms)) &&
    order.delivery.hash === reportDigest(order, order.delivery.text, reportSalt)
}
