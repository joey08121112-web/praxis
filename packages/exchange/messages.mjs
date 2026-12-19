// 构造可审查的 CosmWasm 消息。只有这里的固定字段可进合约，禁止直接展开用户对象。
import { isDeepStrictEqual as equal } from 'node:util'
import { amount, skillBinding, termsDigest, verifyInput, verifyReceipt } from './commitments.mjs'
import { CHAIN_ID, KNOWN_SHA256, V1_SHA256, ns, localContract } from './local-vm.mjs'

export const QUOTE_MS = 300_000
export const PHASE_MS = 86_400_000
const hexId = uuid => {
  const hex = uuid.replaceAll('-', '')
  if (!/^[0-9a-f]{32}$/.test(hex)) throw Error('invalid identifier')
  return hex
}
const coin = price => [{ denom: 'umec', amount: amount(price) }]
export const versionQuery = (terms, author = terms.author) => ({ offer: { author, version: terms.commitment } })
export const orderQuery = (o, buyer = o.buyerDid) => ({ order: { buyer, id: hexId(o.id) } })
const tx = (at, sender, msg, funds = [], transfers = []) => ({ at, sender, msg, funds, transfers })

export function releaseCall(terms, action, at, author = terms.author) {
  const version = terms.commitment
  if (action === 'retire' || action === 'revoke') return tx(at, author, { [action]: { version } })
  if (action !== 'publish') throw Error('invalid release action')
  return tx(at, author, { publish: {
    skill_id: hexId(terms.id.slice(4)), revision: terms.version, version, terms: termsDigest(terms),
    price: amount(terms.price), license: 'single_use',
    ...(terms.skill ? { skill: skillBinding(terms.skill), certificate: terms.certificate } : {})
  } })
}
export function orderCall(o, action, at, { buyer = o.buyerDid, author = o.item.author } = {}) {
  const id = hexId(o.id), task = o.inputHash, terms = o.item.passport, version = o.terms.commitment
  const report = o.delivery?.hash, funds = coin(o.price)
  const binding = o.terms.skill ? { skill: skillBinding(o.terms.skill) } : {}
  const evidence = o.terms.skill ? { receipt: o.delivery?.receipt } : {}
  const payout = to_address => [{ to_address, amount: funds }]
  switch (action) {
    case 'buy': return tx(at, buyer, { buy: { id, author, version, terms, task, valid_until: ns(o.escrow.expires), ...binding } }, funds)
    case 'claim': return tx(at, author, { claim: { buyer, id, version, task, ...binding } })
    case 'deliver': return tx(at, author, { deliver: { buyer, id, report, ...evidence } })
    case 'accept': return tx(at, buyer, { accept: { id, report, ...evidence } }, [], payout(author))
    case 'refund': return tx(at, buyer, { refund: { id } }, [], payout(buyer))
    case 'return_funds': return tx(at, author, { return_funds: { buyer, id } }, [], payout(buyer))
    // 合约允许任何人触发。本机由作者身份代发，收款方仍由合约固定为作者。
    case 'release': return tx(at, author, { release: { buyer, id } }, [], payout(author))
    default: throw Error('invalid order action')
  }
}

export function expectedOffer(terms, action, author = terms.author) {
  const fields = releaseCall(terms, 'publish', null, author).msg.publish
  return { ...fields, author, listed: action === 'publish', revoked: action === 'revoke' }
}
export function expectedOrder(o, { buyer = o.buyerDid, author = o.item.author } = {}) {
  const phase = o.status === 'escrow' && o.escrow.claimedAt ? 'running' : o.status
  const deadline = ns(Date.parse(o.delivery?.at ?? o.createdAt) + PHASE_MS)
  return { buyer, author, id: hexId(o.id), version: o.terms.commitment, terms: o.item.passport,
    task: o.inputHash, price: amount(o.price), phase, deadline, report: o.delivery?.hash ?? null,
    remaining: phase === 'escrow' ? 1 : 0,
    ...(o.terms.skill ? { skill: skillBinding(o.terms.skill) } : {}),
    ...(o.delivery?.receipt ? { receipt: o.delivery.receipt } : {}) }
}

// 按单重放所需的最少操作。普通下架不改变既有订单，不需要其他用户的活动历史。
function calls(o) {
  const txs = [releaseCall(o.terms, 'publish', o.escrow.publishedAt), orderCall(o, 'buy', o.createdAt)]
  if (o.escrow.claimedAt) txs.push(orderCall(o, 'claim', o.escrow.claimedAt))
  if (o.delivery) txs.push(orderCall(o, 'deliver', o.delivery.at))
  if (o.escrow.revokedAt) txs.push(releaseCall(o.terms, 'revoke', o.escrow.revokedAt))
  if (o.status === 'completed') txs.push(orderCall(o, o.escrow.released ? 'release' : 'accept', o.updatedAt))
  if (o.status === 'refunded') txs.push(orderCall(o, o.escrow.returned ? 'return_funds' : 'refund', o.updatedAt))
  return txs
}
export function proof(o, state) {
  return { format: 'praxis-exchange-v1', mode: 'offline', chainId: CHAIN_ID,
    ...(o.terms.skill ? { verifier: o.terms.skill.verifier } : {}),
    wasmSha256: o.escrow.wasmSha256, calls: calls(o), state }
}

// 回执只证明材料、自带的状态和合约执行一致。未经第三方签名或链上确认，不能证明真实支付。
export function verifyLocalReceipt(receipt, pinnedVerifier) {
  try {
    const { order, terms, contract } = receipt
    const o = { ...order, terms }
    if (!verifyInput(receipt) || (o.delivery && !verifyReceipt(receipt))) return false
    if (pinnedVerifier && terms.skill?.verifier !== pinnedVerifier) return false
    if (!KNOWN_SHA256.includes(o.escrow.wasmSha256) || (o.escrow.wasmSha256 === V1_SHA256 && terms.skill) || o.escrow.chain !== CHAIN_ID || o.escrow.status !== 'local' ||
        o.escrow.id !== o.id || o.settlement !== 'local' || !o.simulated || !o.shared ||
        !equal(contract, proof(o, expectedOrder(o)))) return false
    const vm = localContract(undefined, o.escrow.wasmSha256)
    vm.instantiate(o.item.author, o.escrow.publishedAt, contract.verifier)
    let last = 0
    for (const call of contract.calls) {
      const at = Date.parse(call.at)
      if (!Number.isSafeInteger(at) || at < last) return false
      vm.execute(call)
      last = at
    }
    const state = vm.query(orderQuery(o))
    return equal(state, contract.state) && state.phase === o.escrow.phase &&
      ns(Date.parse(o.escrow.deadline)) === state.deadline && state.remaining === o.escrow.remaining &&
      equal(vm.query(versionQuery(terms)), expectedOffer(terms, o.escrow.revokedAt ? 'revoke' : 'publish'))
  } catch { return false }
}
