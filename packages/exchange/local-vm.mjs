// 本机预演仅运行随包固定的 Wasm。不是通用合约宿主，不接受用户上传的二进制。
// 相同 ABI 另由 cosmwasm-vm 实跑。这里用本地 DID 代替已验签的地址，不模拟签名、共识或 gas。
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { address } from './me-address.mjs'
import { verifySignature } from './attestation.mjs'

export const CHAIN_ID = 'mechain_400-1'
export const V1_SHA256 = 'f990b8f4257bd7d9f74817b20e8cb40282c7cbdf5af29835837fbd4b1072aebc'
// 1.1 在交付后逾期时退回买家，仅用于按原规则完成或重放 1.1 下的订单。
export const V1_1_SHA256 = '14e99d431ddc5ccfdf8dfa4e368536f3f4d51ef4f0a41e3c04095456540b3c3d'
export const WASM_SHA256 = '7fd72f025a58f99d2b53db1a1befaf296a02039fd743fde378b1b2b5b82f5d7c'
const FILES = { [V1_SHA256]: 'praxis_exchange_v1.wasm', [V1_1_SHA256]: 'praxis_exchange_v1_1.wasm', [WASM_SHA256]: 'praxis_exchange.wasm' }
export const KNOWN_SHA256 = Object.keys(FILES)
export const CONTRACT = 'did:praxis:contract'
export const ns = ms => String(BigInt(ms) * 1_000_000n)
const localId = name => typeof name === 'string' && /^did:[a-z0-9]{2,16}:[a-z0-9-]{3,64}$/.test(name)
const fail = () => { throw Error('offline contract integrity check failed') }
const compiled = new Map()
function code(hash) {
  if (!compiled.has(hash)) {
    const file = Object.hasOwn(FILES, hash) ? FILES[hash] : fail()
    const bytes = readFileSync(new URL('./artifacts/' + file, import.meta.url))
    if (createHash('sha256').update(bytes).digest('hex') !== hash) fail()
    compiled.set(hash, new WebAssembly.Module(bytes))
  }
  return compiled.get(hash)
}

export class ContractRejected extends Error {}

// 每次调用使用独立线性内存。CosmWasm Region 是三个小端 u32（地址、容量、长度）。
// 合约抛错或消息核对失败时丢弃全部暂存写，调用方还须把提交放在订单事务内。
export function localContract(storage = new Map(), hash = WASM_SHA256) {
  return machine(storage, hash, CONTRACT, localId)
}

// 在隔离内存中用 ME 地址预演服务签名。真实交易仍须由钱包签名广播。
export function rehearsalContract(contract) {
  return machine(new Map(), WASM_SHA256, address(contract, 32), value => {
    try { return address(value, 20) === value } catch { return false }
  })
}

function machine(storage, hash, contract, validAccount) {
  function call(method, at, msg, sender, funds = [], transfers = []) {
    const pending = new Map()
    const wasm = code(hash)
    let instance
    const memory = () => Buffer.from(instance.exports.memory.buffer)
    const read = ptr => {
      const view = memory()
      const start = view.readUInt32LE(ptr), cap = view.readUInt32LE(ptr + 4), n = view.readUInt32LE(ptr + 8)
      if (n > cap || start + n > view.length) fail()
      return Buffer.from(view.subarray(start, start + n))
    }
    const write = value => {
      const bytes = Buffer.from(value)
      const ptr = instance.exports.allocate(bytes.length)
      const view = memory()
      if (view.readUInt32LE(ptr + 4) < bytes.length) fail()
      view.writeUInt32LE(bytes.length, ptr + 8)
      if (bytes.copy(view, view.readUInt32LE(ptr)) !== bytes.length) fail()
      return ptr
    }
    const key = p => read(p).toString('hex')
    // 未使用的接口显式拒绝。特别是网络请求、动态加载和链外查询。
    const env = Object.fromEntries(WebAssembly.Module.imports(wasm).map(x => [x.name, fail]))
    Object.assign(env, {
      db_read(p) {
        const k = key(p)
        const value = pending.has(k) ? pending.get(k) : storage.get(k)
        return value == null ? 0 : write(value)
      },
      db_write(p, v) { pending.set(key(p), read(v)) },
      db_remove(p) { pending.set(key(p), null) },
      addr_validate(p) { return validAccount(read(p).toString()) ? 0 : write('invalid account') },
      ed25519_verify(message, signature, publicKey) {
        return verifySignature(read(publicKey), read(message), read(signature)) ? 0 : 1
      }
    })
    instance = new WebAssembly.Instance(wasm, { env })
    const args = [{ block: { height: 1, time: ns(Date.parse(at)), chain_id: CHAIN_ID },
      transaction: null, contract: { address: contract } }]
    if (method !== 'query') {
      if (!validAccount(sender) || sender === contract) fail()
      args.push({ sender, funds })
    }
    args.push(msg)
    const result = read(instance.exports[method](...args.map(arg => write(JSON.stringify(arg)))))
    const response = JSON.parse(result.toString())
    if (response.error) throw new ContractRejected(response.error)
    if (method === 'query') {
      if (pending.size || typeof response.ok !== 'string') fail()
      return JSON.parse(Buffer.from(response.ok, 'base64').toString())
    }
    const out = response.ok
    const actual = out.messages.map(m => {
      if (m.id !== 0 || m.reply_on !== 'never' || !m.msg.bank?.send) fail()
      return m.msg.bank.send
    })
    if (!isDeepStrictEqual(actual, transfers)) fail()
    for (const [k, v] of pending) v === null ? storage.delete(k) : storage.set(k, v)
    return { attributes: Object.fromEntries(out.attributes.map(a => [a.key, a.value])), transfers: actual }
  }
  return {
    instantiate: (sender, at, verifier) => call('instantiate', at, verifier ? { verifier } : {}, sender),
    execute: ({ at, sender, msg, funds, transfers }) => call('execute', at, msg, sender, funds, transfers),
    query: (msg, at = '2026-01-01T00:00:00.000Z') => call('query', at, msg)
  }
}
