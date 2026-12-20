// ME 原生 x/authz + x/feegrant。只对固定交易合约发放受限执行权，不授予转账、验收或退款权限。
import { createHash } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { bech32 } from 'bech32'
import { secp256k1 } from '@noble/curves/secp256k1.js'
import { keccak_256 } from '@noble/hashes/sha3.js'
import { MsgGrant, MsgRevoke, MsgExec } from 'cosmjs-types/cosmos/authz/v1beta1/tx'
import { MsgGrantAllowance, MsgRevokeAllowance } from 'cosmjs-types/cosmos/feegrant/v1beta1/tx'
import { AllowedMsgAllowance, BasicAllowance } from 'cosmjs-types/cosmos/feegrant/v1beta1/feegrant'
import { SignDoc, TxRaw } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { MsgExecuteContract } from 'cosmjs-types/cosmwasm/wasm/v1/tx'
import { ContractExecutionAuthorization, MaxFundsLimit, MaxCallsLimit, AcceptedMessageKeysFilter } from 'cosmjs-types/cosmwasm/wasm/v1/authz'
import { CHAIN_ID } from './local-vm.mjs'
import { address } from './me-address.mjs'
import { FEE, GAS, PLAIN } from './testnet.mjs'
import { directDocument } from './wallet.mjs'
import { REST } from './chain-check.mjs'

const check = ok => { if (!ok) throw Error('ME 委托范围、账户、金额或有效期不符') }
const encode = (codec, data) => codec.encode(codec.fromPartial(data)).finish()
const any = (codec, data) => ({ typeUrl: codec.typeUrl, value: encode(codec, data) })
const funds = n => [{ denom: 'umec', amount: String(n) }]
const actions = role => role === 'buyer' ? ['buy'] : ['claim', 'deliver']
const positive = n => Number.isSafeInteger(n) && n > 0
const stamp = p => ({ seconds: BigInt(p.expires / 1000) })
const expiry = p => stamp(p).seconds.toString()
const method = MsgExecuteContract.typeUrl
const feeCap = p => BigInt(FEE) * BigInt(p.feeCount)
export const newDelegateKey = () => secp256k1.utils.randomSecretKey()
export function delegateAddress(key) {
  const pub = secp256k1.getPublicKey(key, false)
  return bech32.encode('me', bech32.toWords(keccak_256(pub.slice(1)).slice(-20)))
}

// Separate caps. Copying a total cap onto both contracts would double the maximum.
export function limits(p) {
  address(p.wallet, 20)
  address(p.delegate, 20)
  check(p.wallet !== p.delegate && ['buyer', 'seller'].includes(p.role) &&
    positive(p.expires) && p.expires % 1000 === 0 && positive(p.feeCount) && p.feeCount <= 100)
  const result = []
  for (const [contract, n] of [[PLAIN, p.files], [p.skillContract, p.calls]]) {
    if (n === 0) continue
    check(positive(n) && n <= (p.role === 'buyer' ? 10000 : 100) && address(contract, 32))
    check(!result.some(x => x.contract === contract))
    result.push({ contract, amount: p.role === 'buyer' ? n * 1000000 : n })
  }
  check(result.length > 0)
  return result
}

export function permissionMessages(p, action) {
  const pair = { granter: p.wallet, grantee: p.delegate }
  if (action === 'revoke') return [any(MsgRevoke, { ...pair, msgTypeUrl: method })]
  if (action === 'revoke-fees') return [any(MsgRevokeAllowance, pair)]
  check(action === 'grant')
  const expiration = stamp(p)
  const grants = limits(p).map(({ contract, amount }) => ({
    contract,
    limit: p.role === 'buyer' ? any(MaxFundsLimit, { amounts: funds(amount) }) : any(MaxCallsLimit, { remaining: BigInt(amount) }),
    filter: any(AcceptedMessageKeysFilter, { keys: actions(p.role) })
  }))
  return [
    any(MsgGrant, { ...pair, grant: { authorization: any(ContractExecutionAuthorization, { grants }), expiration } }),
    any(MsgGrantAllowance, { ...pair, allowance: any(AllowedMsgAllowance, {
      allowedMessages: [MsgExec.typeUrl], allowance: any(BasicAllowance, { spendLimit: funds(feeCap(p)), expiration })
    }) })
  ]
}

export function permissionDocument(p, action, head, account, publicKey) {
  const timeoutHeight = String(BigInt(head.height) + 100n)
  check(BigInt(account.balance) >= BigInt(FEE))
  if (action === 'grant') check(Date.parse(head.time) < p.expires && p.expires <= Date.parse(head.time) + 31 * 86400000)
  return { sender: p.wallet, action, chainId: CHAIN_ID, timeoutHeight, fee: FEE, gas: GAS, sequence: account.sequence,
    signDoc: directDocument(permissionMessages(p, action), account, BigInt(timeoutHeight), publicKey) }
}

function coin(coins) {
  check(coins?.length === 1 && coins[0].denom === 'umec' && /^[1-9]\d{0,18}$/.test(coins[0].amount))
  return BigInt(coins[0].amount)
}
const sameExpiration = (time, p) => Date.parse(time) === p.expires

// ME deletes an exhausted allowance. Only this exact response on the feegrant
// endpoint distinguishes absence from a gateway or index failure.
const absentFee = Symbol('feegrant absent')
export const missingFeeGrant = (status, body) => status === 500 && body?.code === 13 && body.message === 'fee-grant not found: not found'
export class FeeGrantMissing extends Error {}

// Require the exact two grants and a fresh matching policy. Never accept a generic authz or unrestricted fee grant.
export function checkAllowance(p, auth, fees, at) {
  const allowed = limits(p)
  const grant = auth.grants?.[0], fee = fees.allowance
  check(Number.isFinite(at) && at < p.expires && auth.grants?.length === 1 && !auth.pagination?.next_key &&
    grant.authorization?.['@type'] === ContractExecutionAuthorization.typeUrl && sameExpiration(grant.expiration, p))
  const remaining = {}
  for (const row of grant.authorization.grants) {
    const cap = allowed.find(x => x.contract === row.contract)
    check(cap && !remaining[row.contract] && row.filter?.['@type'] === AcceptedMessageKeysFilter.typeUrl &&
      same(row.filter.keys, actions(p.role)) &&
      row.limit?.['@type'] === (p.role === 'buyer' ? MaxFundsLimit.typeUrl : MaxCallsLimit.typeUrl))
    const n = p.role === 'buyer' ? coin(row.limit.amounts) : BigInt(row.limit.remaining)
    check(n > 0n && n <= BigInt(cap.amount) && (p.role !== 'buyer' || n % 1000000n === 0n))
    remaining[row.contract] = Number(n) / (p.role === 'buyer' ? 1000000 : 1)
  }
  check(Object.keys(remaining).length > 0)
  if (fees === absentFee) throw new FeeGrantMissing()
  const outer = fee?.allowance, basic = outer?.allowance
  check(fee?.granter === p.wallet && fee.grantee === p.delegate && outer?.['@type'] === AllowedMsgAllowance.typeUrl &&
    same(outer.allowed_messages, [MsgExec.typeUrl]) && basic?.['@type'] === BasicAllowance.typeUrl &&
    sameExpiration(basic.expiration, p))
  const gas = coin(basic.spend_limit)
  check(gas <= feeCap(p))
  return { remaining, feeCount: Number(gas / BigInt(FEE)) }
}

export async function readAllowance(p, net, read = readJSON) {
  const base = REST + '/cosmos/'
  const params = new URLSearchParams({ granter: address(p.wallet, 20), grantee: address(p.delegate, 20), msg_type_url: method })
  const [auth, fees, head] = await Promise.all([
    read(base + 'authz/v1beta1/grants?' + params),
    read(base + 'feegrant/v1beta1/allowance/' + p.wallet + '/' + p.delegate), net.head()
  ])
  return checkAllowance(p, auth, fees, Date.parse(head.time))
}
async function readJSON(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error', cache: 'no-store' })
  const body = await r.json()
  if (!r.ok) {
    if (url.startsWith(REST + '/cosmos/feegrant/v1beta1/allowance/') && missingFeeGrant(r.status, body)) return absentFee
    throw Error('ME 授权查询失败')
  }
  return body
}

// Only the service's isolated delegate signs. The user's wallet is never available here.
// The call is generated by the original order service and pinned again to the selected order.
export function signExecution(p, key, account, order, call, action, allowance) {
  const target = order.call ? p.skillContract : PLAIN
  const buying = action === 'buy'
  check(limits(p).some(c => c.contract === target) && delegateAddress(key) === p.delegate &&
    actions(p.role).includes(action) && call.chainId === CHAIN_ID && call.sender === p.wallet && call.contract === target &&
    order.me.contract === target && order.me.chainId === CHAIN_ID && order.side === (buying ? 'buy' : 'sell') &&
    order.me[buying ? 'buyer' : 'seller'] === p.wallet && order.me.seller !== order.me.buyer &&
    Date.parse(call.blockTime) < p.expires && call.fee === FEE && call.gas === GAS && allowance.feeCount > 0)
  const { me } = order
  const id = order.id.replaceAll('-', '')
  check(id === me.orderId && /^[0-9a-f]{32}$/.test(id) && positive(order.price) && order.price <= 1000)
  const expected = { id }
  if (buying) {
    check(order.status === 'unpaid' && order.price <= p.perOrder && allowance.remaining[target] >= order.price)
    Object.assign(expected, { author: me.seller, version: me.version, terms: order.item.passport,
      task: me.task, valid_until: String(BigInt(Date.parse(call.blockTime) + 270000) * 1000000n) })
  } else {
    check(allowance.remaining[target] > 0)
    expected.buyer = me.buyer
    if (action === 'claim') {
      check(order.status === 'escrow')
      Object.assign(expected, { version: me.version, task: me.task })
    } else {
      check(order.status === 'running' && !!order.delivery?.hash)
      expected.report = order.delivery.hash
      if (order.call) expected.receipt = order.delivery.receipt
    }
  }
  if (order.call && action !== 'deliver') {
    const { build, validation, executor } = order.call
    expected.skill = { build, validation, executor }
  }
  check(same(call.msg, { [action]: expected }) && same(call.funds, buying ? funds(order.price * 1000000) : []))
  const message = any(MsgExecuteContract, { sender: p.wallet, contract: target,
    msg: Buffer.from(JSON.stringify(call.msg)), funds: call.funds })
  const exec = any(MsgExec, { grantee: p.delegate, msgs: [message] })
  const pub = Buffer.from(secp256k1.getPublicKey(key)).toString('base64')
  const doc = directDocument([exec], account, BigInt(call.timeoutHeight), pub, p.wallet)
  const bodyBytes = Buffer.from(doc.bodyBytes, 'base64'), authInfoBytes = Buffer.from(doc.authInfoBytes, 'base64')
  const bytes = encode(SignDoc, { bodyBytes, authInfoBytes, chainId: CHAIN_ID, accountNumber: BigInt(doc.accountNumber) })
  const signed = secp256k1.sign(keccak_256(bytes), key, { prehash: false, format: 'recovered', lowS: true })
  const sig = Buffer.concat([signed.subarray(1), signed.subarray(0, 1)])
  const raw = encode(TxRaw, { bodyBytes, authInfoBytes, signatures: [sig] })
  return { raw, hash: createHash('sha256').update(raw).digest('hex').toUpperCase() }
}

export async function sendExecution({ raw, hash }) {
  const r = await fetch(REST + '/cosmos/tx/v1beta1/txs', { method: 'POST', signal: AbortSignal.timeout(12000),
    redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tx_bytes: Buffer.from(raw).toString('base64'), mode: 'BROADCAST_MODE_SYNC' }) })
  const tx = (await r.json()).tx_response
  check(r.ok && tx?.txhash === hash && tx.code === 0)
  // CheckTx only. The order reader must still verify the indexed raw transaction and state.
  return hash
}
