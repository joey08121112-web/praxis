// The contract escrows one purchase. Execution 1 is its verified delivery. Each further
// execution is an encrypted, idempotent row, bound to that buyer, release and previous receipt.
import { isDeepStrictEqual as equal } from 'node:util'
import { z } from 'zod'
import { nonce, privateVersion, termsDigest, verifyPublication, verifyUse } from '../../../packages/exchange/commitments.mjs'
import { hash } from './exchange/catalog.mjs'
import { certifyUse } from './exchange/attestor.mjs'
import { atomic } from './exchange/db.mjs'
import { seal, unseal } from './exchange/vault.mjs'
import { storedRelease } from './exchange/runner.mjs'
import { marketFacts, prepareResult } from './exchange/call-runtime.mjs'
import { must, parse } from './errors.mjs'

const useInput = z.strictObject({ requestId: z.uuid(), passport: hash,
  facts: z.record(z.string(), z.unknown()), confirmed: z.literal(true) })
const active = o => ['delivered','completed'].includes(o.status) && !!o.delivery && o.me?.offerStatus !== 'revoked'
const invalid = '请核对原订单、购买账号和套餐版本'
const exhausted = '本套餐次数已用完，不会自动续购'
const queues = new Map()
async function serialized(key, fn) {
  const before = queues.get(key) || Promise.resolve()
  const next = before.then(fn, fn)
  queues.set(key, next)
  try { return await next } finally { if (queues.get(key) === next) queues.delete(key) }
}

export function packInfo(db, o) {
  const total = o.call?.uses
  if (!total) return undefined
  const delivered = ['delivered','completed'].includes(o.status)
  const used = delivered ? 1 + db.prepare('SELECT count(*) AS n FROM venue.call_uses WHERE order_id=?').get(o.id).n : 0
  must(used <= total, invalid)
  return { total, used, remaining: active(o) ? total - used : 0, ledger: 'praxis' }
}

export function callPacks({ store, uid, clock, scope, live, shared, localOrder, enabled }) {
  const db = store.exchange
  db.exec('CREATE TABLE IF NOT EXISTS venue.call_uses (' +
    'order_id TEXT NOT NULL, request TEXT NOT NULL, ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 2 AND 100),' +
    'body TEXT NOT NULL, PRIMARY KEY(order_id,request), UNIQUE(order_id,ordinal))')
  const row = id => db.prepare('SELECT * FROM venue.call_skills WHERE id=?').get(id)
  const buyer = o => o.me?.buyer ?? o.buyerDid
  const current = id => live.has(id) ? live.one(id) : localOrder(shared.order(id))
  function check(o) {
    must(o.side === 'buy' && o.call?.uses && active(o) && o.delivery.receipt, invalid, 403)
    return o
  }
  async function refresh(id) {
    const before = current(id)
    must(before.side === 'buy' && before.call?.uses, invalid, 403)
    if (live.has(id)) await live.sync(id)
    else shared.verify(id)
    scope.validate()
    return check(current(id))
  }
  function history(o) {
    const records = db.prepare('SELECT * FROM venue.call_uses WHERE order_id=? ORDER BY ordinal').all(o.id)
    let previous = o.delivery.receipt
    const runs = records.map((r,i) => {
      const u = unseal(db, 'order', r.body)
      must(u.orderId === o.id && u.buyer === buyer(o) && u.passport === o.item.passport && u.total === o.call.uses &&
        u.index === r.ordinal && u.index === i+2 && u.requestId === r.request && u.previous === previous &&
        verifyUse(u, o.call.verifier), '无法核验套餐使用记录')
      previous = u.signature
      return u
    })
    return { runs, previous, pack: packInfo(db, o) }
  }

  async function use(id, data) {
    const input = parse(useInput, data)
    return serialized(id, async () => {
      const o = await refresh(id)
      must(input.passport === o.item.passport, invalid)
      const facts = marketFacts(o.call, input.facts)
      const lookup = order => {
        const state = history(order)
        const prior = state.runs.find(u => u.requestId === input.requestId)
        if (prior) {
          must(equal(prior.facts, facts), '此请求已用于其他输入，请核对原使用记录')
          return { run: prior, replay: true, pack: state.pack }
        }
        must(state.pack.remaining > 0, exhausted)
        return state
      }
      const first = lookup(o)
      if (first.run) return first
      must(enabled, '本版执行服务暂不可用', 503)
      const listing = row(o.item.skillId)
      must(listing && listing.passport === input.passport && listing.me_status !== 'revoked', invalid)
      const saved = storedRelease(scope.data, listing.seller, input.passport)
      const terms = saved.terms
      must(saved.passport === input.passport && termsDigest(terms) === input.passport &&
        verifyPublication(terms, o.call.verifier) && equal(terms.skill, o.call) &&
        terms.id === 'cap-'+listing.id && privateVersion(terms.id, terms.version, saved.snapshot, saved.salt) === terms.commitment, invalid)
      const ready = await prepareResult(saved.snapshot.execution, terms, facts, scope.skillModel)
      if (o.me && o.call.kind === 'markdown') await refresh(id)
      scope.validate()
      // The SQL transaction rechecks status, retries and capacity even with two workers.
      return atomic(db, () => {
        const order = check(current(id))
        must(order.item.passport === input.passport && buyer(order) === buyer(o) &&
          row(o.item.skillId)?.me_status !== 'revoked', invalid)
        const s = lookup(order)
        if (s.run) return s
        const u = { orderId: id, buyer: buyer(o), passport: input.passport, total: s.pack.total,
          index: s.pack.used+1, requestId: input.requestId, at: clock(), previous: s.previous,
          facts, result: ready(terms, facts), salt: nonce() }
        u.signature = o.me ? scope.meCalls.use(terms, u) : certifyUse(db, terms, u)
        must(verifyUse(u, o.call.verifier), '本次使用回执校验失败')
        const body = seal(db, 'order', { id, execution: 'pack-use', index: u.index }, u)
        db.prepare('INSERT INTO venue.call_uses(order_id,request,ordinal,body) VALUES(?,?,?,?)')
          .run(id, u.requestId, u.index, body)
        return { run: u, replay: false, pack: packInfo(db, order) }
      })
    })
  }
  function beforeWipe() {
    // A delisted version must remain available after settlement until all paid runs are consumed.
    const pending = db.prepare("SELECT 1 FROM venue.call_skills c JOIN (" +
      "SELECT id,substr(item,5) AS skill FROM venue.orders WHERE seller=? AND status IN ('delivered','completed') " +
      "UNION ALL SELECT id,skill FROM venue.me_call_orders WHERE seller=? AND status IN ('delivered','completed')" +
      ") o ON o.skill=c.id WHERE json_extract(c.terms,'$.skill.uses') > 1+" +
      '(SELECT count(*) FROM venue.call_uses u WHERE u.order_id=o.id) LIMIT 1').get(uid,uid)
    must(!pending, '仍有买家的套餐未用完，不能清空执行版本')
  }
  return { use, beforeWipe, async history(id) {
    const { runs, pack } = history(await refresh(id))
    return { runs, pack }
  } }
}
