// ME 测试网离线适配器。只构造公开的消息对象和 protobuf Any，不读钱包，不创建签名，也没有广播方法。
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { bech32 } from 'bech32'
import { MsgExecuteContract, MsgInstantiateContract, MsgStoreCode } from 'cosmjs-types/cosmwasm/wasm/v1/tx'
import { CHAIN_ID, WASM_SHA256 } from './local-vm.mjs'
import { termsDigest, inputDigest, reportDigest, verifyPublication, verifyExecution, publicationStatement, executionStatement } from './commitments.mjs'
import { expectedOffer, expectedOrder, orderCall, orderQuery, releaseCall, versionQuery, verifyLocalReceipt, QUOTE_MS } from './messages.mjs'

function check(ok) { if (!ok) throw Error('ME 测试网参数或凭证校验失败') }
function address(value, size) {
  check(typeof value === 'string' && value.startsWith('me1') && value === value.toLowerCase())
  const { prefix, words } = bech32.decode(value)
  const bytes = bech32.fromWords(words)
  check(prefix === 'me' && bytes.length === size && bytes.some(x => x !== 0) && bech32.encode(prefix, words) === value)
  return value
}
function uint64(value) {
  check(typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= 0xffffffffffffffffn)
  return BigInt(value)
}
function prepare(codec, value) {
  return { typeUrl: codec.typeUrl, value: Buffer.from(codec.encode(codec.fromPartial(value)).finish()).toString('base64') }
}

export function storeCode({ chainId, sender }) {
  check(chainId === CHAIN_ID)
  const wasmByteCode = readFileSync(new URL('./artifacts/praxis_exchange.wasm', import.meta.url))
  check(createHash('sha256').update(wasmByteCode).digest('hex') === WASM_SHA256)
  return { chainId, wasmSha256: WASM_SHA256, unsigned: prepare(MsgStoreCode, { sender: address(sender, 20), wasmByteCode }) }
}
function verifierKey(s) {
  check(typeof s === 'string')
  const key = Buffer.from(s, 'base64')
  check(key.length === 32 && key.some(Boolean) && key.toString('base64') === s)
  return s
}
export function instantiateCode({ chainId, sender, codeId, wasmSha256, verifier }) {
  check(chainId === CHAIN_ID && wasmSha256 === WASM_SHA256)
  const init = verifier === undefined ? {} : { verifier: verifierKey(verifier) }
  const unsigned = prepare(MsgInstantiateContract, { sender: address(sender, 20), codeId: uint64(codeId),
    label: 'praxis-exchange-v1', admin: '', msg: Buffer.from(JSON.stringify(init)), funds: [] })
  return { chainId, wasmSha256, unsigned }
}

// 将本地单映射为独立的 ME 演练计划。保留报价截止时间，不延长旧报价。
// 钱包身份和目标合约发生变化，故逐级重算交易承诺。合约实际截止时间由所在区块决定。
function mapOrder(receipt, target) {
  check(verifyLocalReceipt(receipt))
  const { author, buyer, contract, chainId, wasmSha256, codeId } = target
  check(chainId === CHAIN_ID && wasmSha256 === WASM_SHA256 && author !== buyer)
  address(author, 20); address(buyer, 20); address(contract, 32); uint64(codeId)
  const terms = { ...receipt.terms, author, chainId, contract }
  if (terms.skill) {
    terms.skill = { ...terms.skill, verifier: verifierKey(target.verifier) }
    terms.certificate = target.certificate
  }
  const order = receipt.order
  const left = order.escrow.expires - Date.parse(order.createdAt)
  check(left > 0 && left <= QUOTE_MS)
  const o = { ...order, terms, buyerDid: buyer, item: { ...order.item, author, passport: termsDigest(terms) } }
  if (terms.skill) o.item.skill = terms.skill
  o.inputHash = inputDigest(o, receipt.inputSalt)
  if (order.delivery) o.delivery = { hash: reportDigest(o, order.delivery.text, receipt.reportSalt), at: order.delivery.at,
    ...(terms.skill ? { via: 'skill', receipt: target.receipt } : {}) }
  return o
}

// 仅提供供独立核验的声明字节。外部执行方必须自行核对授权和运行结果，不能盲签。
export function skillStatements(receipt, target) {
  const o = mapOrder(receipt, target)
  check(o.terms.skill)
  return { publish: publicationStatement(o.terms).toString('base64'),
    ...(o.delivery ? { deliver: executionStatement(o, o.terms).toString('base64') } : {}) }
}
export function prepareME(receipt, target) {
  const o = mapOrder(receipt, target)
  const { terms } = o, { contract, chainId, codeId, wasmSha256, verifier } = target
  if (verifier !== undefined) verifierKey(verifier)
  if (terms.skill) {
    check(verifyPublication(terms, verifier))
    if (o.delivery) check(verifyExecution(o, terms, verifier))
    else check(target.receipt === undefined)
  } else check(target.certificate === undefined && target.receipt === undefined)
  const steps = receipt.contract.calls.map(call => {
    const action = Object.keys(call.msg)[0]
    const release = ['publish','retire','revoke'].includes(action)
    const { msg, sender, funds, transfers } = release ? releaseCall(terms, action, null) : orderCall(o, action, null)
    const unsigned = prepare(MsgExecuteContract, { sender, contract, msg: Buffer.from(JSON.stringify(msg)), funds })
    return { action, sender, msg, funds, transfers, unsigned }
  })
  const { deadline, ...state } = expectedOrder(o)
  return {
    mode: 'unsigned-preview', chainId, contract, codeId, wasmSha256, steps, ...(verifier ? { verifier } : {}),
    query: { config: { config: {} }, offer: versionQuery(terms), order: orderQuery(o) },
    offer: expectedOffer(terms, o.escrow.revokedAt ? 'revoke' : 'publish'), state
  }
}
