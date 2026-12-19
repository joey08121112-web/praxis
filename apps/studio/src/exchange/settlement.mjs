// 订单写入和本地合约状态共同提交。失败时一并回滚，不访问网络或钱包。
import { isDeepStrictEqual as equal } from 'node:util'
import { CHAIN_ID, V1_SHA256, V1_1_SHA256, WASM_SHA256, KNOWN_SHA256, localContract, ContractRejected } from '../../../../packages/exchange/local-vm.mjs'
import { initializeVerifier } from './attestor.mjs'
import { expectedOffer, expectedOrder, releaseCall, orderCall, versionQuery, orderQuery, proof } from '../../../../packages/exchange/messages.mjs'
import { must, Refused } from '../errors.mjs'

const machines = new WeakMap()
export function initContract(db) {
  if (machines.has(db)) return machines.get(db)
  db.exec('CREATE TABLE IF NOT EXISTS venue.wasm (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID')
  const read = db.prepare('SELECT value FROM venue.wasm WHERE key=?')
  const write = db.prepare('INSERT OR REPLACE INTO venue.wasm(key,value) VALUES(?,?)')
  const remove = db.prepare('DELETE FROM venue.wasm WHERE key=?')
  const storage = {
    get: key => read.get(key)?.value, set: (key, value) => write.run(key, value), delete: key => remove.run(key)
  }
  const vm = localContract(storage)
  const saved = read.get('code')
  const previous = saved && Buffer.from(saved.value).toString()
  if (previous !== WASM_SHA256) {
    // 仅本机兼容升级。v1.0 的 offers 和 orders 键及内容保持原样，新增固定验签公钥。
    // v1.1 的存储布局与 1.2 相同，保留原验签公钥。已有订单继续按下单时记录的版本执行。
    must(db.isTransaction && (!saved || previous === V1_SHA256 || previous === V1_1_SHA256), '本地合约版本不符，请核对存储和升级方案')
    if (!saved) must(!db.prepare('SELECT 1 FROM venue.wasm LIMIT 1').get(), '缺少本地合约部署记录')
    else if (previous === V1_SHA256) must(!vm.query({ config: {} }).verifier, '升级前的合约配置异常')
    else must(vm.query({ config: {} }).verifier, '升级前的合约配置异常')
    if (previous !== V1_1_SHA256) vm.instantiate('did:praxis:studio', new Date().toISOString(), initializeVerifier(db))
    write.run('code', Buffer.from(WASM_SHA256))
  }
  const cfg = vm.query({ config: {} })
  must(cfg.verifier && cfg.version === '1.2.0' && cfg.chain_id === CHAIN_ID && cfg.denom === 'umec' && cfg.author_bps === 10_000 &&
    cfg.calls_per_purchase === 1 && cfg.phase_seconds === 86400 && cfg.quote_seconds === 300, '本地合约配置不符')
  // 首次建表的事务可能回滚。只有表已持久化，才在连接上缓存预编译语句。
  vm.legacy = hash => localContract(storage, hash)
  if (!db.isTransaction || previous === WASM_SHA256) machines.set(db, vm)
  return vm
}

function machine(db, hash = WASM_SHA256) {
  const vm = initContract(db)
  must(KNOWN_SHA256.includes(hash), '未知的合约版本')
  return hash === WASM_SHA256 ? vm : vm.legacy(hash)
}
export const verifierFor = db => initContract(db).query({ config: {} }).verifier

function run(db, call, query, expected, hash) {
  must(db.isTransaction, '合约执行需要订单事务')
  try {
    const vm = machine(db, hash)
    const result = vm.execute(call)
    const action = Object.keys(call.msg)[0]
    const state = vm.query(query, call.at)
    must(result.attributes.action === (action === 'return_funds' ? 'refund' : action) &&
      equal(state, expected), '合约返回与订单不符，操作已回滚')
    return state
  } catch (e) {
    if (e instanceof ContractRejected) throw new Refused('合约拒绝本次操作，请核对授权、期限和订单状态')
    throw e
  }
}

export function registerVersion(db, terms, action, at) {
  return run(db, releaseCall(terms, action, at), versionQuery(terms), expectedOffer(terms, action))
}

export function settle(db, o, action, at) {
  if (action === 'claim') o.escrow.claimedAt = at
  if (action === 'return_funds') o.escrow.returned = true
  if (action === 'release') o.escrow.released = true
  const wasmSha256 = o.escrow.wasmSha256 ?? WASM_SHA256
  must(!o.terms.skill || wasmSha256 !== V1_SHA256, 'Skill 需要新版合约')
  const state = run(db, orderCall(o, action, at), orderQuery(o), expectedOrder(o), wasmSha256)
  Object.assign(o.escrow, {
    phase: state.phase, remaining: state.remaining, wasmSha256,
    deadline: new Date(Number(BigInt(state.deadline) / 1_000_000n)).toISOString()
  })
}
export function orderProof(db, o) {
  const state = machine(db, o.escrow.wasmSha256).query(orderQuery(o))
  must(equal(state, expectedOrder(o)), '订单与合约记录不一致')
  return proof(o, state)
}
