// 独立重建合约签名消息与买家看到的输入、输出承诺。只用浏览器标准 API，盐不进入链上回执。
// 线格式与 packages/exchange/{attestation,commitments}.mjs 相同，由实际 Wasm 回执交叉验证。
const encode = fields => new TextEncoder().encode(JSON.stringify(fields))
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0))
const hash = async fields => [...new Uint8Array(await crypto.subtle.digest('SHA-256', encode(fields)))]
  .map(n => n.toString(16).padStart(2, '0')).join('')
const hex = uuid => uuid.replaceAll('-', '')

export async function verifyCall(o, target) {
  try {
    const { call, me, item, inputProof, delivery, status } = o
    const { chainId, contract, verifier } = target
    const id = hex(o.id), price = String(o.price * 1_000_000)
    const binding = [call.build, call.validation, call.executor]
    if (o.side !== 'buy' || me.chainId !== chainId || me.contract !== contract || me.verifier !== verifier ||
        call.verifier !== verifier || me.orderId !== id || item.author !== me.seller) return false
    const key = await crypto.subtle.importKey('raw', bytes(verifier), 'Ed25519', false, ['verify'])
    const signed = (sig, data) => crypto.subtle.verify('Ed25519', key, bytes(sig), encode(data))
    const published = ['praxis/skill/1/publish', chainId, contract, me.seller, hex(item.skillId), '1',
      me.version, item.passport, price, 'umec', 'single_use', ...binding]
    if (!await signed(me.certificate, published)) return false
    if (status !== 'refunded') {
      const terms = await hash(['praxis/skill/1/terms', chainId, contract, 'cap-' + item.skillId, me.seller, 1,
        me.version, item.title, inputProof.problem, inputProof.limits, 'skill', call.trials, call.trials, price,
        'umec', 'single_use', 1, ...binding, verifier, call.serial, call.kind, call.questions, call.trials,
        ...(call.uses === undefined ? [] : ['praxis/pack/1', call.uses])])
      if (terms !== item.passport) return false
      const task = await hash(['praxis/skill/1/input', o.id, o.id, item.passport, me.buyer, me.seller, price,
        inputProof.problem, o.facts, inputProof.salt])
      if (task !== me.task) return false
    }
    const state = me.state
    if (status === 'unpaid') return !state && !delivery
    if (!state || state.phase !== status || state.buyer !== me.buyer || state.author !== me.seller || state.id !== id ||
        state.version !== me.version || state.price !== price || state.terms !== item.passport || state.task !== me.task ||
        ['build', 'validation', 'executor'].some(k => state.skill[k] !== call[k])) return false
    if (status === 'refunded' || (me.offerStatus === 'revoked' && status !== 'completed')) return !delivery
    if (!['delivered', 'completed'].includes(status)) return !delivery && !state.report
    if (state.remaining !== 0 || state.receipt !== delivery.receipt || state.report !== delivery.hash ||
        typeof delivery.text !== 'string' || !delivery.text) return false
    const report = await hash(['praxis/v1/output', o.id, o.id, item.passport, me.task, delivery.text, delivery.salt])
    return report === state.report && await signed(state.receipt, ['praxis/skill/1/deliver', chainId, contract, me.seller,
      me.buyer, id, me.version, item.passport, price, 'umec', ...binding, me.task, report])
  } catch { return false }
}

// Check off-chain use receipts against the original order's signed delivery, never a key supplied by a run.
export async function verifyUses(o, { runs, pack }) {
  try {
    if (!o.call.uses || pack.total !== o.call.uses || runs.length + 1 !== pack.used ||
        pack.remaining !== pack.total - pack.used || pack.remaining < 0) return false
    const key = await crypto.subtle.importKey('raw', bytes(o.call.verifier), 'Ed25519', false, ['verify'])
    let previous = o.delivery.receipt
    for (const [i,u] of runs.entries()) {
      if (u.previous !== previous || u.index !== i+2 || u.total !== pack.total || u.passport !== o.item.passport ||
          u.orderId !== o.id || u.buyer !== (o.me?.buyer ?? o.buyerDid)) return false
      const io = await hash(['praxis/pack/1/io', u.facts, u.result, u.salt])
      const msg = ['praxis/pack/1/use', u.orderId, u.passport, u.buyer, u.total, u.index, u.requestId, u.at, previous, io]
      if (!await crypto.subtle.verify('Ed25519', key, bytes(u.signature), encode(msg))) return false
      previous = u.signature
    }
    return true
  } catch { return false }
}
