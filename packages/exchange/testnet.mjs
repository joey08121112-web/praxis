// File sales use the fixed plain instance. A Skill deployment must also pin its verifier.
// The browser never supplies an endpoint or a contract to the server.
// This adapter only reads. Wallets and the separately scoped delegation service handle broadcasts.
import { MsgExec } from 'cosmjs-types/cosmos/authz/v1beta1/tx'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { CHAIN_ID, WASM_SHA256 } from './local-vm.mjs'
import { address } from './me.mjs'
import { RPC, REST, event, matchRaw } from './chain-check.mjs'
import { expectedOffer, orderCall, orderQuery, releaseCall, versionQuery } from './messages.mjs'
import { amount, skillBinding } from './commitments.mjs'
import { releaseBytes, deliveryBytes, verifySignature } from './attestation.mjs'

export const PLAIN = 'me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt'
export const CODE_ID = '199'
export const deployment = Object.freeze({ chainId: CHAIN_ID, contract: PLAIN, codeId: CODE_ID, wasmSha256: WASM_SHA256 })
export const FEE = '50000', GAS = '1000000'
const BASE = REST + '/cosmwasm/wasm/v1'
const instance = contract => BASE + '/contract/' + contract
export function skillDeployment(contract, verifier) {
  address(contract, 32)
  if (contract === PLAIN || typeof verifier !== 'string' || Buffer.from(verifier, 'base64').length !== 32 ||
    !Buffer.from(verifier, 'base64').some(Boolean) || Buffer.from(verifier, 'base64').toString('base64') !== verifier) throw Error('无效的 Skill 合约或服务公钥')
  return Object.freeze({ ...deployment, contract, verifier })
}
// Historical instance for independent read-only checks. It is never a fallback signing target.
export const skillExample = skillDeployment('me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a',
  'RzWoTZGYpbES/S6YfV44sbpaqtPvdP68Fcx97aDOi+w=')
const config = { chain_id: CHAIN_ID, denom: 'umec', version: '1.2.0', quote_seconds: 300,
  phase_seconds: 86400, author_bps: 10000, calls_per_purchase: 1 }
export const txUrl = hash => REST + '/cosmos/tx/v1beta1/txs/' + hash
export const smartUrl = (q, target = deployment) => instance(target.contract) + '/smart/' + encodeURIComponent(Buffer.from(JSON.stringify(q)).toString('base64'))
const validHash = s => typeof s === 'string' && /^[0-9A-F]{64}$/.test(s)
const natural = v => typeof v === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(v)
const check = (ok, field) => { if (!ok) throw Error('ME 核对未通过 · ' + field) }

async function get(url) {
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000), cache: 'no-store' })
  const body = await r.json()
  const smart = url.startsWith(BASE + '/contract/') && url.includes('/smart/')
  const readHeight = r.headers.get('grpc-metadata-x-cosmos-block-height')
  // A missing storage key has a specific wasmd error. Never treat a node outage as an empty order.
  if (smart && r.status === 500 && body.code === 2 &&
    /query wasm contract failed: type: praxis_exchange::(Offer|Order); key: \[[A-F0-9, ]+\] not found$/.test(body.message)) return { data: null, readHeight }
  check(r.ok, '节点未响应')
  return smart ? { data: body.data, readHeight } : body
}

// A fresh RPC head must not make a lagging REST response look current. Store the
// height at which the contract was actually queried and reject stale snapshots.
function snapshot({ readHeight }, head) {
  check(natural(readHeight) && BigInt(readHeight) > 0n, '合约查询高度')
  const lag = BigInt(head.height) - BigInt(readHeight)
  check(lag >= 0n && lag <= 5n, '节点高度不一致')
  return { height: readHeight, time: head.time }
}

function inspectConfig(target, info, code, cfg) {
  check(info.address === target.contract && info.contract_info.code_id === CODE_ID && info.contract_info.admin === '', '合约地址或管理员')
  check(code.code_info.code_id === CODE_ID && code.code_info.data_hash.toLowerCase() === WASM_SHA256 &&
    createHash('sha256').update(Buffer.from(code.data, 'base64')).digest('hex') === WASM_SHA256, 'Wasm')
  check(same(cfg.data, target.verifier ? { ...config, verifier: target.verifier } : config), '合约配置')
}

function message(rest) {
  const outer = rest.tx.body.messages[0]
  const m = outer['@type'] === MsgExec.typeUrl ? outer.msgs[0] : outer
  const msg = typeof m.msg === 'string' ? JSON.parse(Buffer.from(m.msg, 'base64').toString()) : m.msg
  check(msg && Object.keys(msg).length === 1, '消息')
  return { action: Object.keys(msg)[0], msg, sender: m.sender }
}

function verifyTx(target, { rpc, rest, remember }, call, fields, latest, previous) {
  const { contract } = target
  const raw = rpc.result, action = Object.keys(call.msg)[0]
  const { height, events, delegate } = matchRaw({ rpc, rest }, raw.hash, call, contract, BigInt(latest), previous)
  const expected = { _contract_address: contract, action: action === 'return_funds' ? 'refund' : action, ...fields }
  if (call.transfers.length) expected.recipient = call.transfers[0].to_address
  const checkEvent = (type, attrs) => check(event(events, type, attrs) && event(raw.tx_result.events, type, attrs), type)
  checkEvent('wasm', expected)
  if (action === 'buy' || call.transfers.length) {
    const sender = action === 'buy' ? call.sender : contract
    const recipient = action === 'buy' ? contract : call.transfers[0].to_address
    checkEvent('transfer', { sender, recipient, amount: fields.amount + 'umec' })
  }
  const at = rest.tx_response.timestamp
  check(Number.isFinite(Date.parse(at)), '交易时间')
  remember?.()
  return { action, txHash: raw.hash, height, at, sender: call.sender, url: txUrl(raw.hash), ...(delegate ? { delegate } : {}),
    ...(call.transfers.length ? { recipient: call.transfers[0].to_address } : action === 'buy' ? { recipient: contract } : {}) }
}

const transitions = {
  unpaid: { buy: 'escrow' },
  escrow: { claim: 'running', refund: 'refunded', return_funds: 'refunded' },
  running: { deliver: 'delivered', refund: 'refunded', return_funds: 'refunded' },
  delivered: { accept: 'completed', release: 'completed', refund: 'refunded', return_funds: 'refunded' }
}

// Verify the full path, including independently initiated refunds and timeout settlements.
// The transaction index discovers hashes. It cannot establish an app entitlement on its own.
export function inspectOrder(o, state, rows, head, target = deployment) {
  check(!!target.verifier === !!o.terms.skill, '执行方式')
  const { buyer, id } = orderQuery(o).order
  const fields = { author: o.item.author, version: o.terms.commitment, terms: o.item.passport,
    amount: amount(o.price), denom: 'umec', buyer, id, task: o.inputHash }
  let phase = 'unpaid', report = null, last = 0n, deadlineStart
  const history = rows.map(row => {
    const { action, msg, sender } = message(row.rest)
    const next = transitions[phase]
    check(next && Object.hasOwn(next, action), '订单步骤顺序')
    let input = o
    if (action === 'buy') {
      const expiry = msg.buy.valid_until
      check(natural(expiry) && BigInt(expiry) % 1_000_000n === 0n, '报价时间')
      input = { ...o, escrow: { expires: Number(BigInt(expiry) / 1_000_000n) } }
    }
    const call = orderCall(input, action, null)
    // Anyone can trigger these calls. The recipient is still fixed by the contract.
    if (['return_funds', 'release'].includes(action)) call.sender = address(sender, 20)
    if (action === 'deliver') {
      report = o.delivery.hash
      if (target.verifier) check(verifySignature(target.verifier, deliveryBytes(CHAIN_ID, target.contract,
        { ...fields, price: fields.amount, skill: o.terms.skill, report }), o.delivery.receipt), '执行回执')
    }
    const tx = verifyTx(target, row, call, report ? { ...fields, report } : fields, head.height, last)
    if (action === 'buy' || action === 'deliver') deadlineStart = Date.parse(tx.at)
    if (action === 'buy') {
      const window = input.escrow.expires - deadlineStart
      check(window > 0 && window <= 301_000, '下单时效')
    }
    phase = next[action]
    last = BigInt(tx.height)
    return tx
  })
  if (phase === 'unpaid') check(state === null, '付款索引未同步')
  else {
    check(state && natural(state.deadline), '链上截止时间')
    const { deadline, ...actual } = state
    const expected = { author: fields.author, version: fields.version, buyer, id, price: fields.amount,
      task: fields.task, terms: fields.terms, phase, remaining: phase === 'escrow' ? 1 : 0, report }
    if (target.verifier) {
      expected.skill = skillBinding(o.terms.skill)
      if (report) expected.receipt = o.delivery.receipt
    }
    check(same(actual, expected), '买卖双方、订单、许可或摘要')
    // REST tx timestamps have second precision. The contract preserves block nanoseconds.
    const diff = Number(BigInt(deadline) / 1_000_000n) - deadlineStart - 86_400_000
    check(diff >= 0 && diff < 1000, '期限')
  }
  return { ...head, phase, history, state, url: smartUrl(orderQuery(o), target) }
}

export function testnet({ read = get, now = Date.now, target = deployment } = {}) {
  if (target !== deployment) target = skillDeployment(target.contract, target.verifier)
  const queryUrl = q => smartUrl(q, target)
  let verifiedUntil = 0, checking
  async function checkDeployment() {
    if (verifiedUntil > now()) return
    checking ??= Promise.all([read(instance(target.contract)), read(BASE + '/code/' + CODE_ID), read(queryUrl({ config: {} }))])
      .then(args => { inspectConfig(target, ...args); verifiedUntil = now() + 60_000 })
      .finally(() => { checking = undefined })
    await checking
  }
  async function head() {
    const [{ result }] = await Promise.all([read(RPC + '/status'), checkDeployment()])
    const { latest_block_time: time, latest_block_height: height, catching_up: catchingUp } = result.sync_info
    check(result.node_info.network === CHAIN_ID && catchingUp === false && natural(height) && BigInt(height) > 0n &&
      Math.abs(now() - Date.parse(time)) < 120_000, '节点、链或同步状态')
    return { height, time }
  }
  const cache = new Map()
  async function txs(filters) {
    const terms = { _contract_address: target.contract, ...filters }
    const query = Object.entries(terms).map(([key, v]) => {
      check(typeof v === 'string' && /^[a-z0-9_]{1,90}$/.test(v), '索引参数')
      return 'wasm.' + key + "='" + v + "'"
    }).join(' AND ')
    const { result } = await read(RPC + '/tx_search?query=' + encodeURIComponent('"' + query + '"').replaceAll("'", '%27') +
      '&per_page=15&order_by=%22asc%22')
    const rows = result?.txs
    check(Array.isArray(rows) && rows.length <= 15 && String(rows.length) === result.total_count &&
      rows.every(row => validHash(row.hash) && natural(row.height) && Number.isInteger(row.index)) &&
      new Set(rows.map(r => r.hash)).size === rows.length, '交易索引')
    rows.sort((a, b) => Number(BigInt(a.height) - BigInt(b.height)) || a.index - b.index)
    return Promise.all(rows.map(async raw => {
      const rest = cache.get(raw.hash) ?? await read(txUrl(raw.hash))
      const remember = () => {
        if (cache.has(raw.hash)) return
        if (cache.size >= 256) cache.delete(cache.keys().next().value)
        cache.set(raw.hash, rest)
      }
      return { rpc: { result: raw }, rest, remember }
    }))
  }
  async function offer(author, version, terms) {
    const url = queryUrl(versionQuery({ author, commitment: version }))
    const [response, published] = await Promise.all([read(url), txs({ version, author, action: 'publish' })])
    const state = response.data
    const history = []
    const closed = state && !state.listed
    // An author may retire a listing first and revoke the same version later.
    const [retired, revoked] = await Promise.all([
      closed ? txs({ version, author, action: 'retire' }) : [],
      state?.revoked ? txs({ version, author, action: 'revoke' }) : []
    ])
    const current = snapshot(response, await head())
    if (state === null) check(!published.length, '上架索引未同步')
    else {
      const action = state.revoked ? 'revoke' : closed ? 'retire' : 'publish'
      check(published.length === 1 && state.author === author && state.version === version &&
        typeof state.listed === 'boolean' && typeof state.revoked === 'boolean' && !(state.listed && state.revoked), '版本或发布交易')
      const { skill_id, revision, license, price } = state
      // Public lookup can verify the on-chain fields, but cannot reproduce the private terms or file.
      const publish = { skill_id, revision, version, terms: state.terms, price, license }
      check(license === 'single_use' && /^[a-f0-9]{32}$/.test(skill_id) && Number.isSafeInteger(revision) && revision > 0, '上架字段')
      if (target.verifier) {
        check(state.skill && typeof state.certificate === 'string' && same(state.skill, skillBinding(state.skill)) &&
          Object.values(state.skill).every(v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)), '执行版本')
        publish.skill = state.skill
        publish.certificate = state.certificate
        check(verifySignature(target.verifier, releaseBytes(CHAIN_ID, target.contract, author, publish), state.certificate), '发布证书')
      } else check(!state.skill && !state.certificate, '普通文件合约')
      if (terms) check(same(state, expectedOffer(terms, action)), '本地与链上版本')
      const fields = { author, version, terms: state.terms, skill_id: state.skill_id, denom: 'umec', amount: state.price }
      const registration = { sender: author, msg: { publish }, funds: [], transfers: [] }
      history.push(verifyTx(target, published[0], registration, fields, current.height, 0n))
      if (closed) {
        check(retired.length <= 1 && (state.revoked ? revoked.length === 1 : retired.length === 1), '下架索引未同步')
        for (const [step, rows] of [['retire', retired], ['revoke', revoked]]) {
          if (rows.length) history.push(verifyTx(target, rows[0], releaseCall({ author, commitment: version }, step, null),
            { author, version }, current.height, BigInt(history.at(-1).height)))
        }
      }
    }
    return { ...current, state, url, history }
  }
  const listing = terms => offer(address(terms.author, 20), terms.commitment, terms)
  async function order(o) {
    const q = orderQuery(o)
    const [response, rows] = await Promise.all([read(queryUrl(q)), txs(q.order)])
    return inspectOrder(o, response.data, rows, snapshot(response, await head()), target)
  }
  // No application account, session, filename, salts or local ledger are involved.
  // Only the two public components of the contract key can be supplied by a caller.
  async function lookup(buyer, id) {
    address(buyer, 20)
    check(typeof id === 'string' && /^[0-9a-f]{32}$/.test(id), '订单号')
    const query = { order: { buyer, id } }
    const [response, rows] = await Promise.all([read(queryUrl(query)), txs(query.order)])
    const state = response.data
    const current = snapshot(response, await head())
    if (state === null) {
      check(!rows.length, '订单索引未同步')
      return null
    }
    const seller = address(state.author, 20)
    const { version, terms, price: umec, task, report } = state
    check([version, terms, task, ...(report === null ? [] : [report])].every(v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)) &&
      seller !== buyer && natural(umec), '订单字段')
    const price = Number(umec) / 1_000_000
    check(amount(price) === umec, '订单金额')
    const published = await offer(seller, version)
    check(published.state?.terms === terms && published.state.price === umec, '上架条款或价格')
    const o = { id, buyerDid: buyer, price, item: { author: seller, passport: terms },
      terms: { commitment: version, skill: published.state.skill },
      inputHash: task, delivery: { hash: report, receipt: state.receipt } }
    const verified = inspectOrder(o, state, rows, current, target)
    check(BigInt(published.history[0].height) <= BigInt(verified.history[0].height), '上架与付款顺序')
    return { ...target, ...(target.verifier ? { certificate: published.state.certificate, releaseVerified: true,
      executionVerified: !!state.receipt } : {}), orderId: id, buyer, seller, version, terms, umec, status: verified.phase,
      history: [published.history[0], ...verified.history], state, height: verified.height, time: verified.time,
      url: verified.url, offerUrl: published.url }
  }
  async function account(sender) {
    address(sender, 20)
    const [balances, response] = await Promise.all([read(REST + '/cosmos/bank/v1beta1/balances/' + sender),
      read(REST + '/cosmos/auth/v1beta1/accounts/' + sender)])
    const account = response.account?.base_account ?? response.account
    const balance = balances.balances.find(c => c.denom === 'umec')?.amount ?? '0'
    check(natural(balance) && account.address === sender && natural(account.sequence) && natural(account.account_number), '测试网账户')
    return { balance, sequence: account.sequence, number: account.account_number, publicKey: account.pub_key }
  }
  return { head, order, listing, lookup, account, target }
}
