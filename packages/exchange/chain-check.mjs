// 只读对照。仅查询已由外部提交的交易，输入的本单回执在本机重建预期消息。没有签名或发送入口。
import { createHash } from 'node:crypto'
import { isDeepStrictEqual as equal } from 'node:util'
import { TxRaw, TxBody } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { MsgExec } from 'cosmjs-types/cosmos/authz/v1beta1/tx'
import { address } from './me-address.mjs'
import { MsgExecuteContract } from 'cosmjs-types/cosmwasm/wasm/v1/tx'
import { CHAIN_ID, WASM_SHA256 } from './local-vm.mjs'
import { prepareME } from './me.mjs'

export const RPC = 'https://beta-hub-26657.explorer-testnet.me'
export const REST = 'https://beta-hub-1317.explorer-testnet.me'
const b64 = data => Buffer.from(data).toString('base64')
function check(ok, field) { if (!ok) throw Error('ME 核对未通过 · ' + field) }
export function event(events, type, fields) {
  return events.some(e => e.type === type && Object.entries(fields).every(([key, value]) => {
    const matches = e.attributes.filter(a => a.key === key)
    return matches.length === 1 && matches[0].value === value
  }))
}

export function matchRaw(snapshot, hash, step, contract, latest, prev) {
  const { rpc, rest } = snapshot
  const raw = rpc.result, index = rest.tx_response
  const bytes = Buffer.from(raw.tx, 'base64')
  check(raw.hash === hash && index.txhash === hash &&
    createHash('sha256').update(bytes).digest('hex').toUpperCase() === hash, '交易哈希')
  check(raw.tx_result.code === 0 && index.code === 0 && index.height === raw.height &&
    BigInt(index.height) > 0n && BigInt(index.height) >= prev && BigInt(index.height) <= latest, '执行结果与高度')
  const decoded = TxRaw.decode(bytes)
  const body = TxBody.decode(decoded.bodyBytes)
  check(decoded.signatures.length === 1 && decoded.signatures[0].length > 0 &&
    body.messages.length === 1 && !body.memo && !body.extensionOptions.length &&
    !body.nonCriticalExtensionOptions.length, '交易结构')
  let [msg] = body.messages
  const list = rest.tx.body.messages
  let [item] = list, delegate
  check(list.length === 1 && item['@type'] === msg.typeUrl, '交易外层')
  if (msg.typeUrl === MsgExec.typeUrl) {
    const wrapper = MsgExec.decode(msg.value)
    delegate = address(wrapper.grantee, 20)
    check(wrapper.msgs.length === 1 && item.grantee === delegate && item.msgs?.length === 1 &&
      delegate !== step.sender && ['buy', 'claim', 'deliver'].includes(Object.keys(step.msg)[0]), '受限委托交易')
    msg = wrapper.msgs[0]
    item = item.msgs[0]
  }
  check(msg.typeUrl === MsgExecuteContract.typeUrl, '合约类型')
  const exec = MsgExecuteContract.decode(msg.value)
  check(exec.sender === step.sender && exec.contract === contract && equal(exec.funds, step.funds) &&
    equal(JSON.parse(Buffer.from(exec.msg).toString('utf8')), step.msg), '原始付款方、合约、金额和消息')
  check(item['@type'] === msg.typeUrl && item.sender === exec.sender &&
    item.contract === contract && equal(item.funds, step.funds) && equal(
      typeof item.msg === 'string' ? JSON.parse(Buffer.from(item.msg, 'base64').toString()) : item.msg,
      step.msg), '交易索引')
  return { height: index.height, events: index.events, ...(delegate ? { delegate } : {}) }
}

// 信任所用节点提供的共识状态。不是独立轻客户端证明，不能把对照结果当作最终性证明。
export function compareEvidence(receipt, target, hashes, evidence) {
  const plan = prepareME(receipt, target)
  const { latest, status, code, info, config, offer, order, txs } = evidence
  const header = latest.block.header
  check(header.chain_id === CHAIN_ID && status.result.node_info.network === CHAIN_ID &&
    status.result.sync_info.catching_up === false && BigInt(header.height) > 0n, '链和同步状态')
  const { contract, codeId, state } = plan
  check(info.address === contract && info.contract_info.code_id === codeId && !info.contract_info.admin &&
    code.code_info.code_id === codeId && [WASM_SHA256, WASM_SHA256.toUpperCase(), b64(Buffer.from(WASM_SHA256, 'hex'))]
      .includes(code.code_info.data_hash), '合约、管理员和代码校验和')
  check(equal(config.data, { ...(plan.verifier ? {verifier:plan.verifier} : {}),
    chain_id: CHAIN_ID, denom: 'umec', version: '1.2.0', quote_seconds:300,
    phase_seconds:86400, author_bps:10000, calls_per_purchase:1 }), '合约规则')
  const { listed, revoked, ...registered } = offer.data
  const { listed: _, revoked: expectedRevoked, ...wanted } = plan.offer
  check(equal(registered, wanted) && typeof listed === 'boolean' && typeof revoked === 'boolean' &&
    !(listed && revoked) && (!expectedRevoked || revoked) && (!revoked || ['completed','refunded'].includes(state.phase)), '发布记录')
  const { deadline, ...observed } = order.data
  check(equal(state, observed) && typeof deadline === 'string' && /^[1-9]\d+$/.test(deadline), '订单、许可和结果')
  check(Array.isArray(hashes) && hashes.length === plan.steps.length && new Set(hashes).size === hashes.length &&
    hashes.every(h => /^[0-9A-F]{64}$/.test(h)) && txs.length === hashes.length, '交易清单')
  let last = 0n
  const history = plan.steps.map((step, i) => {
    const { height, events } = matchRaw(txs[i], hashes[i], step, contract, BigInt(header.height), last)
    last = BigInt(height)
    const action = step.action === 'return_funds' ? 'refund' : step.action
    const fields = { _contract_address: contract, action, version: state.version, author: state.author }
    if (action !== 'revoke' && action !== 'retire') {
      Object.assign(fields, { terms:state.terms, amount:state.price, denom:'umec' })
      if (action !== 'publish') Object.assign(fields, { id: state.id, buyer: state.buyer, task: state.task })
      if (action !== 'publish' && state.skill) Object.assign(fields, state.skill)
      if (action === 'deliver' || action === 'accept' || action === 'release') fields.report = state.report
    }
    check(event(events, 'wasm', fields), '合约事件')
    if (action === 'buy' || step.transfers.length) {
      const sender = action === 'buy' ? state.buyer : contract
      const recipient = action === 'buy' ? contract : step.transfers[0].to_address
      check(event(events, 'transfer', { sender, recipient, amount: state.price + 'umec' }), '银行转账')
    }
    return { action, txHash: hashes[i], height }
  })
  return { chainId: CHAIN_ID, contract, id: state.id, phase: state.phase, umec: state.price, history }
}

async function get(url) {
  const r = await fetch(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw Error('节点查询未完成')
  return r.json()
}

// 此函数只有显式调用才联网，仅向固定 ME 测试网端点发 GET。私密原文和盐永不拼入请求。
export async function readTestnet(receipt, target, hashes, read = get) {
  const { contract, codeId, query, steps } = prepareME(receipt, target)
  check(Array.isArray(hashes) && hashes.length === steps.length && hashes.every(h => typeof h === 'string' &&
    /^[A-F0-9]{64}$/.test(h)) && new Set(hashes).size === hashes.length, '交易清单')
  const base = REST + '/cosmwasm/wasm/v1'
  const instance = base + '/contract/' + contract
  const smart = msg => read(instance + '/smart/' + encodeURIComponent(b64(JSON.stringify(msg))))
  const [status, info, code, config, offer, order, txs] = await Promise.all([
    read(RPC + '/status'), read(instance), read(base + '/code/' + codeId), smart(query.config), smart(query.offer),
    smart(query.order), Promise.all(hashes.map(async hash => ({
      rpc: await read(RPC + '/tx?hash=0x' + hash), rest: await read(REST + '/cosmos/tx/v1beta1/txs/' + hash)
    })))
  ])
  const latest = await read(REST + '/cosmos/base/tendermint/v1beta1/blocks/latest')
  return compareEvidence(receipt, target, hashes, { latest, status, code, info, config, offer, order, txs })
}
