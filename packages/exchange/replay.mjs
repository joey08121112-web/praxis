import { isDeepStrictEqual as equal } from 'node:util'
import { localContract, CHAIN_ID, WASM_SHA256, V1_SHA256, ns } from './local-vm.mjs'
import { verifyLocalReceipt, orderQuery } from './messages.mjs'

// 只导出验证状态迁移所需的哈希、假名、时间、交易和预期转账。真实订单仍应私下保存。
export function replayPlan(receipts) {
  const orders = receipts.map(r => {
    if (!verifyLocalReceipt(r)) throw Error('回执未通过离线重放')
    const calls = r.contract.calls.map(({ at, ...request }) => ({ ...request, timeNs: ns(Date.parse(at)) }))
    return { calls, query: orderQuery(r.order), state: r.contract.state,
      ...(r.contract.verifier ? { verifier: r.contract.verifier } : {}) }
  })
  const wasmSha256 = receipts[0]?.contract.wasmSha256
  if (!wasmSha256 || receipts.some(r => r.contract.wasmSha256 !== wasmSha256)) throw Error('请按合约版本分别重放')
  return { mode: 'offline', chainId: CHAIN_ID, wasmSha256, orders }
}

export function verifyPlan(input, pinnedVerifier) {
  if (input.chainId !== CHAIN_ID || ![WASM_SHA256, V1_SHA256].includes(input.wasmSha256) || input.mode !== 'offline' ||
      !Array.isArray(input.orders) || !input.orders.length || input.orders.length > 32) throw Error('重放目标不符')
  return input.orders.map(({ calls, state, query, verifier }) => {
    if (!!state.skill !== !!verifier || (verifier && input.wasmSha256 !== WASM_SHA256) ||
        (pinnedVerifier && pinnedVerifier !== verifier)) throw Error('执行服务身份不符')
    const vm = localContract(undefined, input.wasmSha256)
    vm.instantiate('did:praxis:studio', '2026-01-01T00:00:00.000Z', verifier)
    let last = 0
    if (calls.length < 2 || calls.length > 7) throw Error('请检查交易数量')
    for (const call of calls) {
      const ms = Number(BigInt(call.timeNs) / 1_000_000n)
      if (ns(ms) !== call.timeNs || ms < last) throw Error('交易时间不符')
      last = ms
      vm.execute({ ...call, at: new Date(ms).toISOString() })
    }
    if (!equal(vm.query(query), state)) throw Error('订单状态与合约不一致')
    return { phase: state.phase, umec: state.price, calls: calls.length }
  })
}
