// Exact wire bytes shared with contract/src/lib.rs. Only public fixed fields, no task or policy text.
import { createPublicKey, verify } from 'node:crypto'

const message = fields => {
  if (!fields.every(s => typeof s === 'string' && s.length > 0)) throw Error('缺少执行凭证字段')
  return Buffer.from(JSON.stringify(fields), 'utf8')
}
const binding = s => [s.build, s.validation, s.executor]
export const releaseBytes = (chain, contract, author, p) => message([
  'praxis/skill/1/publish', chain, contract, author, p.skill_id, String(p.revision), p.version, p.terms,
  p.price, p.denom ?? 'umec', p.license, ...binding(p.skill)
])
export const deliveryBytes = (chain, contract, o) => message([
  'praxis/skill/1/deliver', chain, contract, o.author, o.buyer, o.id, o.version, o.terms, o.price,
  'umec', ...binding(o.skill), o.task, o.report
])

function bytes(value, size) {
  const b = Buffer.isBuffer(value) ? value : Buffer.from(value, 'base64')
  if (b.length !== size || (!Buffer.isBuffer(value) && b.toString('base64') !== value)) throw Error('无效的验签参数')
  return b
}
export function verifySignature(verifier, payload, signature) {
  try {
    const key = bytes(verifier, 32)
    if (!key.some(Boolean)) return false
    const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: key.toString('base64url') } })
    return verify(null, payload, publicKey, bytes(signature, 64))
  } catch { return false }
}
