// 本地 DID 与示例商品的演示标识。共享订单使用 packages/exchange 的带盐承诺和 ME 合约。
// Studio 的链上状态保持未广播，买卖双方的本机身份无钱包权限。
import { createHash, randomBytes } from 'node:crypto'

export const CHAIN = { id: 'mechain_400-1', name: 'Meta Earth 测试网', denom: 'umec', status: 'pending' }
export const sha256 = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex')
const b32 = buf => [...buf].map(b => 'abcdefghijkmnpqrstuvwxyz23456789'[b & 31]).join('')

export function localIdentity(store, clock) {
  let me = store.get('meta', 'identity')
  if (!me) {
    me = { did: 'did:praxis:' + b32(randomBytes(12)), createdAt: clock(), updatedAt: clock() }
    store.put('meta', 'identity', me)
  }
  return me
}
// 示例作者的 DID 由名字确定性派生，只用于展示。
export const sampleDid = author => 'did:praxis:' + b32(Buffer.from(sha256('sample:' + author), 'hex').subarray(0, 12))

export function passport(terms) {
  const hash = sha256({ schema: 'praxis-capability-terms-1', ...terms })
  return {
    hash, short: hash.slice(0, 8) + '…' + hash.slice(-6),
    version: terms.version, author: terms.author, price: terms.price,
    chain: CHAIN.id, chainName: CHAIN.name, status: 'pending'
  }
}
export const txHash = (...parts) => sha256(parts.join('|'))
