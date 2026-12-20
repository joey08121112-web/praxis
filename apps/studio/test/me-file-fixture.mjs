// Test-only RPC and REST adapter. Use actual ME address encodings to preserve signed
// statements at the Wasm boundary. Synthetic wallet signatures cannot authorize payments.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { meExecution, initializeMeVerifier } from '../src/exchange/attestor.mjs'
import { bech32 } from 'bech32'
import { TxRaw, TxBody, AuthInfo } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { MsgExec } from 'cosmjs-types/cosmos/authz/v1beta1/tx'
import { MsgExecuteContract } from 'cosmjs-types/cosmwasm/wasm/v1/tx'
import { CHAIN_ID, WASM_SHA256, rehearsalContract, ContractRejected } from '../../../packages/exchange/local-vm.mjs'
import { deployment, skillDeployment, testnet, CODE_ID, FEE, GAS } from '../../../packages/exchange/testnet.mjs'
import { RPC, REST } from '../../../packages/exchange/chain-check.mjs'

const addr = v => bech32.encode('me', bech32.toWords(Buffer.alloc(20, v)))
export const sellerAddress = addr(5), buyerAddress = addr(6), otherAddress = addr(7)
export const publicKey = Buffer.alloc(33, 2).toString('base64')
export const me = { network: CHAIN_ID, address: sellerAddress, confirmed: true }
export function callFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'praxis-me-call-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const verifier = initializeMeVerifier(dir)
  const contract = bech32.encode('me', bech32.toWords(Buffer.alloc(32, 9)))
  const chain = fixture(skillDeployment(contract, verifier))
  return { ...chain, dir, meCalls: meExecution(dir, contract, verifier, { read: chain.read, now: chain.now }) }
}
const evt = (type, fields) => ({ type, attributes: Object.entries(fields).map(([key, value]) => ({ key, value })) })
const wasm = readFileSync(new URL('../../../packages/exchange/artifacts/praxis_exchange.wasm', import.meta.url)).toString('base64')

export function fixture(target = deployment) {
  const vm = rehearsalContract(target.contract)
  const rows = []
  const flags = { balance: '500000000', offline: false, lag: false }
  let now = Math.floor(Date.now() / 1000) * 1000
  const time = () => new Date(now).toISOString()
  const height = () => String(rows.length + 100 + (flags.heightOffset ?? 0))
  vm.instantiate(sellerAddress, time(), target.verifier)
  function query(q) {
    try { return vm.query(q, time()) }
    catch (e) {
      if (e instanceof ContractRejected && /not found/.test(e.message)) return null
      throw e
    }
  }
  async function read(url) {
    if (flags.offline) throw Error('simulated outage')
    const u = new URL(url)
    assert([RPC, REST].includes(u.origin))
    const path = u.pathname, tail = decodeURIComponent(path.split('/').at(-1))
    let response
    if (path === '/status') response = { result: { node_info: { network: CHAIN_ID }, sync_info: {
      catching_up: false, latest_block_time: time(), latest_block_height: height() } } }
    else if (path.endsWith('/contract/' + target.contract)) response = { address: target.contract, contract_info: { code_id: CODE_ID, admin: '' } }
    else if (path.endsWith('/code/' + CODE_ID)) response = { code_info: { code_id: CODE_ID, data_hash: WASM_SHA256 }, data: wasm }
    else if (path.includes('/smart/')) response = { data: query(JSON.parse(Buffer.from(tail, 'base64'))), readHeight: height() }
    else if (path.includes('/balances/')) response = { balances: [{ denom: 'umec', amount: flags.balance }] }
    else if (path.includes('/accounts/')) response = { account: { address: tail, sequence: String(rows.length), account_number: '7',
      pub_key: { '@type': '/ethermint.crypto.v1.ethsecp256k1.PubKey', key: publicKey } } }
    else if (path.includes('/txs/')) response = rows.find(r => r.rpc.hash === tail).rest
    else if (path === '/tx_search') {
      const clauses = JSON.parse(u.searchParams.get('query')).split(' AND ').map(part => /^wasm\.([a-z_]+)='([a-z0-9_]+)'$/.exec(part))
      assert(clauses.every(Boolean))
      const matches = rows.filter(r => clauses.every(([, key, value]) => r.fields[key] === value))
      if (flags.lag) matches.pop()
      response = { result: { txs: matches.map(r => r.rpc), total_count: String(matches.length) } }
    } else throw Error('unexpected request')
    const data = structuredClone(response)
    flags.mutate?.(path, data)
    return data
  }
  // wallet: the transaction was assembled by a wallet such as Meta Earth Wallet, which picks its own
  // fee and gas and sets no timeout height. The message, funds, memo and sender rules still apply.
  function broadcast(raw, wallet = false) {
    const tx = TxRaw.decode(raw), body = TxBody.decode(tx.bodyBytes), auth = AuthInfo.decode(tx.authInfoBytes)
    assert.equal(tx.signatures.length, 1)
    assert.equal(body.messages.length, 1)
    const wrapped = body.messages[0].typeUrl === MsgExec.typeUrl && MsgExec.decode(body.messages[0].value)
    if (wrapped) assert.equal(wrapped.msgs.length, 1)
    const message = wrapped ? wrapped.msgs[0] : body.messages[0]
    assert.equal(message.typeUrl, MsgExecuteContract.typeUrl)
    assert.equal(body.memo, '')
    const sequence = wrapped && flags.sequences ? (flags.sequences.get(wrapped.grantee) ?? 0) : rows.length
    if (!wallet) {
      assert(body.timeoutHeight > BigInt(height()))
      assert.deepEqual(auth.fee.amount, [{ denom: 'umec', amount: FEE }])
      assert.equal(auth.fee.gasLimit, BigInt(GAS))
      assert.equal(auth.signerInfos[0].modeInfo.single.mode, 1)
      assert.equal(auth.signerInfos[0].sequence, BigInt(sequence))
    }
    const { sender, contract, funds, msg: bytes } = MsgExecuteContract.decode(message.value)
    if (wrapped) assert.equal(auth.fee.granter, sender)
    assert.equal(contract, target.contract)
    const msg = JSON.parse(Buffer.from(bytes))
    const action = Object.keys(msg)[0], input = msg[action]
    const transfers = []
    if (['accept', 'refund', 'return_funds', 'release'].includes(action)) {
      const order = query({ order: { buyer: input.buyer ?? sender, id: input.id } })
      const to = ['accept', 'release'].includes(action) ? order.author : order.buyer
      transfers.push({ to_address: to, amount: [{ denom: 'umec', amount: order.price }] })
    }
    now += 2000
    const res = vm.execute({ sender, at: time(), funds, msg, transfers })
    const fields = { _contract_address: target.contract, ...res.attributes }
    const events = [evt('wasm', fields)]
    if (funds.length || transfers.length) events.push(evt('transfer', {
      sender: funds.length ? sender : target.contract, recipient: funds.length ? target.contract : transfers[0].to_address, amount: fields.amount + 'umec'
    }))
    const hash = createHash('sha256').update(raw).digest('hex').toUpperCase()
    const rpc = { hash, height: height(), index: 0, tx: Buffer.from(raw).toString('base64'), tx_result: { code: 0, events } }
    const inner = { '@type': MsgExecuteContract.typeUrl, contract, sender, funds, msg }
    const rest = { tx: { body: { messages: [wrapped ? { '@type': MsgExec.typeUrl, grantee: wrapped.grantee, msgs: [inner] } : inner] } },
      tx_response: { code: 0, height: height(), txhash: hash, events, timestamp: time() } }
    if (wrapped && flags.sequences) flags.sequences.set(wrapped.grantee, sequence + 1)
    rows.push({ rpc, rest, fields })
    return hash
  }
  function execute(r) {
    const d = r.signDoc
    assert.equal(d.chainId, CHAIN_ID)
    assert.equal(d.accountNumber, '7')
    const raw = TxRaw.encode(TxRaw.fromPartial({ bodyBytes: Buffer.from(d.bodyBytes, 'base64'),
      authInfoBytes: Buffer.from(d.authInfoBytes, 'base64'), signatures: [Buffer.from('UNSIGNED_TEST_FIXTURE')] })).finish()
    return broadcast(raw)
  }
  // What Meta Earth Wallet's requestTransaction('ContractExecution') builds: one MsgExecuteContract, empty memo.
  function walletExecute({ sender, contract, msg, funds = [] }) {
    const message = { typeUrl: MsgExecuteContract.typeUrl, value: MsgExecuteContract.encode(MsgExecuteContract.fromPartial({
      sender, contract, msg: Buffer.from(msg), funds })).finish() }
    const raw = TxRaw.encode(TxRaw.fromPartial({
      bodyBytes: TxBody.encode(TxBody.fromPartial({ messages: [message] })).finish(),
      authInfoBytes: AuthInfo.encode(AuthInfo.fromPartial({ signerInfos: [{ sequence: BigInt(rows.length), modeInfo: { single: { mode: 1 } } }],
        fee: { amount: [{ denom: 'umec', amount: '31250' }], gasLimit: 250000n } })).finish(),
      signatures: [Buffer.from('ME_WALLET_TEST_FIXTURE')] })).finish()
    return broadcast(raw, true)
  }
  const network = () => testnet({ read, now: () => now, target })
  return { rows, flags, read, now: () => now, network, meNetwork: network(), execute, broadcast, walletExecute, advance: ms => { now += ms } }
}
