// ME file purchases have a separate ledger. An intent never changes a balance or grants access.
// Only the pinned contract's indexed calls AND its current state can move an order forward.
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { address } from '../../../packages/exchange/me.mjs'
import { CHAIN_ID, WASM_SHA256 } from '../../../packages/exchange/local-vm.mjs'
import { deployment, FEE, PLAIN, smartUrl } from '../../../packages/exchange/testnet.mjs'
import { amount, inputDigest, nonce, privateVersion, reportDigest, termsDigest } from '../../../packages/exchange/commitments.mjs'
import { orderCall, orderQuery, releaseCall, versionQuery } from '../../../packages/exchange/messages.mjs'
import { walletRequest } from '../../../packages/exchange/wallet.mjs'
import { must, parse, Refused } from './errors.mjs'
import { atomic } from './exchange/db.mjs'

const uuid = z.uuid()
const hash = z.string().regex(/^[a-f0-9]{64}$/)
export const wallet = z.string().length(41).refine(s => {
  try { return address(s, 20) === s } catch { return false }
})
export const meListing = z.strictObject({ network: z.literal(CHAIN_ID), address: wallet, confirmed: z.literal(true) })
const buyInput = z.strictObject({ confirmed: z.literal(true), buyer: wallet, price: z.int().min(1).max(1000), passport: hash })
export const requestInput = z.strictObject({
  action: z.enum(['publish', 'retire', 'buy', 'claim', 'deliver', 'accept', 'refund', 'release', 'return_funds']),
  confirmed: z.literal(true), report: hash.optional(), publicKey: z.string().length(44).base64().optional()
})
export const lookupInput = z.strictObject({ buyer: wallet, orderId: z.string().regex(/^[a-f0-9]{32}$/) })
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const isDelivered = status => ['delivered', 'completed'].includes(status)
const time = ns => new Date(Number(BigInt(ns) / 1_000_000n)).toISOString()
const termsOf = s => JSON.parse(s.terms)

export function initMe(db) {
  db.exec('CREATE TABLE IF NOT EXISTS venue.me_listings (' +
    "skill TEXT PRIMARY KEY REFERENCES skill_files(id), status TEXT NOT NULL CHECK(status IN ('pending','listed','retired','revoked')), " +
    'version_salt TEXT NOT NULL, source TEXT, snapshot TEXT, height INTEGER NOT NULL DEFAULT 0);' +
    'CREATE TABLE IF NOT EXISTS venue.me_orders (' +
    'id TEXT PRIMARY KEY, skill TEXT NOT NULL REFERENCES me_listings(skill), buyer TEXT NOT NULL, seller TEXT NOT NULL, ' +
    'status TEXT NOT NULL, body TEXT NOT NULL, snapshot TEXT, height INTEGER NOT NULL DEFAULT 0, updated TEXT NOT NULL, ' +
    "CHECK(buyer!=seller), CHECK(status IN ('unpaid','escrow','running','delivered','completed','refunded')));" +
    "CREATE UNIQUE INDEX IF NOT EXISTS venue.me_open ON me_orders(skill,buyer) WHERE status!='refunded';" +
    'CREATE INDEX IF NOT EXISTS venue.me_buyer ON me_orders(buyer,updated);' +
    'CREATE INDEX IF NOT EXISTS venue.me_seller ON me_orders(seller,updated);')
}

export function meTerms(terms, author) {
  return { ...terms, author, chainId: CHAIN_ID, contract: PLAIN,
    limits: 'ME 测试网数字文件。卖家签名交付后可下载，验收期为 24 小时。放款、退款和超时结算均须链上交易。' }
}

export function listingView(r) {
  if (!r.me_status) return null
  const snap = r.me_snapshot && JSON.parse(r.me_snapshot)
  return { ...deployment, seller: r.me_address, version: r.me_version, status: r.me_status,
    example: !!r.me_source, history: snap?.history ?? [], height: snap?.height, time: snap?.time,
    url: smartUrl({ offer: { author: r.me_address, version: r.me_version } }) }
}

function orderView(row, uid) {
  const o = JSON.parse(row.body), snap = row.snapshot && JSON.parse(row.snapshot)
  const state = snap?.state, history = snap?.history ?? []
  const side = uid === row.buyer ? 'buy' : 'sell'
  const delivered = history.find(tx => tx.action === 'deliver')
  const deadline = state && time(state.deadline)
  return {
    id: o.id, side, status: row.status, price: o.price, item: o.item, createdAt: o.createdAt, updatedAt: row.updated,
    counterparty: side === 'buy' ? o.item.authorName : o.buyerDid, simulated: false, settlement: 'me-testnet',
    escrow: { phase: row.status, chain: CHAIN_ID, deadline, remaining: state?.remaining, wasmSha256: WASM_SHA256 },
    delivery: delivered ? { hash: o.delivery.hash, at: delivered.at } :
      side === 'sell' && row.status === 'running' ? { hash: o.delivery.hash } : null,
    me: { ...deployment, buyer: o.buyerDid, seller: o.item.author, version: o.terms.commitment,
      orderId: orderQuery(o).order.id, url: smartUrl(orderQuery(o)), offerUrl: smartUrl(versionQuery(o.terms)),
      history: [o.publication, ...history], state, height: snap?.height, time: snap?.time, task: o.inputHash,
      offerStatus: snap?.offerStatus }
  }
}

// Async reads always finish before a SQLite write. A late response must never restore an earlier entitlement.
export function monotonic(before, after) {
  const old = before.snapshot && JSON.parse(before.snapshot)
  must(BigInt(after.height) >= BigInt(before.height) &&
    (!old || old.history.every((t, i) => t.txHash === after.history[i]?.txHash)), '链上索引仍在同步，请刷新原单')
}

export function meFileOrders(db, uid, clock, net) {
  const listing = id => db.prepare('SELECT s.*, m.status, m.snapshot, m.height, m.version_salt FROM venue.skill_files s ' +
    'JOIN venue.me_listings m ON m.skill=s.id WHERE s.id=?').get(parse(uuid, id))
  const find = id => db.prepare('SELECT * FROM venue.me_orders WHERE id=? AND (buyer=? OR seller=?)').get(parse(uuid, id), uid, uid)
  const own = id => {
    const row = find(id)
    must(row, '订单不存在', 404)
    return row
  }
  const latest = skill => db.prepare("SELECT * FROM venue.me_orders WHERE skill=? AND buyer=? AND status!='refunded'").get(skill, uid)
  const view = r => r && orderView(r, uid)
  const all = () => db.prepare("SELECT * FROM venue.me_orders WHERE buyer=? OR (seller=? AND status!='unpaid') ORDER BY updated DESC").all(uid, uid).map(view)
  const read = async fn => {
    try { return await fn() } catch (e) {
      if (e instanceof Refused) throw e
      throw new Refused('ME 节点暂时无法核实这笔记录。请稍后刷新原单，勿重复签名。', 503)
    }
  }

  function checkFile(s) {
    const terms = termsOf(s)
    const file = { name: s.name, size: s.size, sha256: s.sha256, ...(terms.build ? { build: terms.build.digest } : {}) }
    must(s.data.length === s.size && digest(s.data) === s.sha256 && s.price === terms.price &&
      terms.contract === PLAIN && terms.chainId === CHAIN_ID && termsDigest(terms) === s.passport &&
      terms.commitment === privateVersion(terms.id, terms.version, file, s.version_salt), '文件与上架版本不符，请暂停交易')
  }

  async function refreshListing(id) {
    const s = listing(id)
    must(s && (s.status !== 'pending' || s.seller === uid), '未找到该测试网版本', 404)
    const snap = await read(() => net.listing(termsOf(s)))
    const status = !snap.state ? 'pending' : snap.state.listed ? 'listed' : snap.state.revoked ? 'revoked' : 'retired'
    atomic(db, () => {
      const current = listing(id)
      monotonic(current, snap)
      db.prepare('UPDATE venue.me_listings SET snapshot=?,status=?,height=? WHERE skill=?')
        .run(JSON.stringify(snap), status, Number(snap.height), id)
      if (['retired','revoked'].includes(status)) db.prepare('UPDATE venue.skill_files SET removed=coalesce(removed,?) WHERE id=?')
        .run(snap.history.at(-1).at, id)
    })
    return { status, ...snap }
  }

  async function sync(id) {
    const row = own(id)
    const o = JSON.parse(row.body)
    // Keep the context open until both reads finish, even when one node fails.
    const [order, offer] = await Promise.allSettled([read(() => net.order(o)), refreshListing(row.skill)])
    if (order.status === 'rejected') throw order.reason
    if (offer.status === 'rejected') throw offer.reason
    must(offer.value.history[0]?.txHash === o.publication.txHash, '上架凭证校验失败')
    const snap = { ...order.value, offerStatus: offer.value.status }
    return atomic(db, () => {
      const current = own(id)
      monotonic(current, snap)
      db.prepare('UPDATE venue.me_orders SET snapshot=?,status=?,height=?,updated=? WHERE id=?')
        .run(JSON.stringify(snap), snap.phase, Number(snap.height), snap.history.at(-1)?.at ?? o.createdAt, id)
      return view(own(id))
    })
  }

  // A med user may leave the app before indexing finishes. Recover those payments
  // without disclosing unpaid drafts to sellers or accepting a client-supplied hash.
  async function reconcile(input) {
    parse(z.strictObject({}), input)
    const ids = db.prepare("SELECT id FROM venue.me_orders WHERE (buyer=? OR seller=?) AND status NOT IN ('completed','refunded') " +
      'ORDER BY height, updated DESC LIMIT 6').all(uid, uid)
    const results = await Promise.allSettled(ids.map(({ id }) => sync(id)))
    const failed = results.filter(r => r.status === 'rejected').length
    return { updated: results.length - failed, failed }
  }

  async function buy(id, body) {
    const x = parse(buyInput, body, '请确认版本、价格和有效的 ME 测试网买家地址')
    const s = listing(id)
    must(s && s.status === 'listed' && !s.removed, '尚未上链或已经下架', 409)
    const terms = termsOf(s)
    checkFile(s)
    must(s.seller !== uid && terms.author !== x.buyer, '买卖双方须使用不同的账号和钱包')
    must(x.price === s.price && x.passport === s.passport, '版本或价格已变，请重新核对')
    const publication = await refreshListing(id)
    must(publication.status === 'listed', '此版本已下架')
    return atomic(db, () => {
      const existing = latest(id)
      if (existing) {
        must(JSON.parse(existing.body).buyerDid === x.buyer, '该版本已有订单，请用原买家地址继续')
        return view(existing)
      }
      must(listing(id).status === 'listed', '此版本已下架')
      const orderId = randomUUID(), at = clock()
      const item = { skillId: id, title: s.title, authorName: s.author, author: terms.author, passport: s.passport,
        file: { name: s.name, size: s.size, sha256: s.sha256 } }
      const o = { id: orderId, taskId: orderId, item, createdAt: at, price: s.price, problem: '购买技能文件：' + s.title,
        publication: publication.history[0], buyerDid: x.buyer, execution: 'file', inputSalt: nonce(), reportSalt: nonce(), terms }
      o.inputHash = inputDigest(o, o.inputSalt)
      o.delivery = { hash: reportDigest(o, s.sha256, o.reportSalt) }
      db.prepare("INSERT INTO venue.me_orders(id,skill,buyer,seller,status,body,updated) VALUES (?,?,?,?,'unpaid',?,?)")
        .run(orderId, id, uid, s.seller, JSON.stringify(o), at)
      return view(own(orderId))
    })
  }

  async function prepare(id, body, isListing = false) {
    const x = parse(requestInput, body, '请确认操作和签名钱包')
    const action = x.action
    let call, head
    if (isListing) {
      const s = listing(id)
      must(s && s.seller === uid, '只有卖家能登记或下架版本', 403)
      must(action === 'publish' || action === 'retire', '请选择上架或下架')
      if (action === 'publish') checkFile(s)
      head = await refreshListing(id)
      must(head.status === (action === 'publish' ? 'pending' : 'listed'), '链上已有结果，请刷新技能')
      call = releaseCall(termsOf(s), action, null)
    } else {
      const row = own(id), o = JSON.parse(row.body)
      const buyer = row.buyer === uid
      must((buyer ? ['buy','accept','refund'] : ['claim','deliver','release','return_funds']).includes(action),
        '请用对应一方的账号操作本单', 403)
      const order = await sync(id)
      head = order.me
      const phase = order.status, expired = head.state && BigInt(head.state.deadline) <= BigInt(Date.parse(head.time)) * 1_000_000n
      const revoked = head.offerStatus === 'revoked'
      const enables = {
        buy: phase === 'unpaid' && head.offerStatus === 'listed',
        claim: phase === 'escrow' && !expired && !revoked,
        deliver: phase === 'running' && !expired && !revoked,
        accept: phase === 'delivered' && !expired && !revoked && x.report === o.delivery.hash,
        refund: ['escrow','running'].includes(phase) || (phase === 'delivered' && !expired),
        release: phase === 'delivered' && expired && !revoked,
        return_funds: ['escrow','running','delivered'].includes(phase) && (revoked || (phase !== 'delivered' && expired))
      }
      must(enables[action], '当前链上状态、交付摘要或期限不允许这项操作，请刷新原单')
      if (['buy','deliver','accept'].includes(action)) {
        const s = listing(o.item.skillId)
        checkFile(s)
        must(o.item.passport === s.passport && o.item.file.sha256 === s.sha256 &&
          o.inputHash === inputDigest(o, o.inputSalt) && o.delivery.hash === reportDigest(o, s.sha256, o.reportSalt), '订单与文件不符')
      }
      // Quotes use block time. A refresh reuses the same immutable order ID and payment commitment.
      o.escrow = { expires: Date.parse(head.time) + 270_000 }
      call = orderCall(o, action, null)
    }
    const account = await read(() => net.account(call.sender))
    const required = BigInt(call.funds[0]?.amount ?? '0') + BigInt(FEE)
    must(BigInt(account.balance) >= required, '测试网余额不足，含手续费需要 ' + required + ' umec，请先补充测试币')
    try { return walletRequest(call, head, account, x.publicKey) }
    catch { throw new Refused('钱包与本次签名账户不匹配，请核对地址和 ME 测试网') }
  }

  async function download(id) {
    const s = listing(id)
    must(s, '技能不存在', 404)
    if (s.seller !== uid) {
      const row = latest(id)
      must(row, '完成链上交付后才能下载', 403)
      const o = await sync(row.id)
      must(isDelivered(o.status) && (o.status === 'completed' || o.me.offerStatus !== 'revoked') &&
        o.item.passport === s.passport && o.item.file.sha256 === s.sha256, '尚未交付或已退款', 403)
      const stored = JSON.parse(row.body)
      must(o.me.state.report === reportDigest(stored, s.sha256, stored.reportSalt), '链上交付摘要与文件不一致')
    }
    checkFile(s)
    return { name: s.name, data: Buffer.from(s.data).toString('base64'), sha256: s.sha256 }
  }
  async function receipt(id) {
    const o = await sync(id)
    must(o.me.state, '尚未核实付款，暂时没有链上订单回执')
    const { orderId, buyer, seller, version, history, state, height, time, url, offerUrl } = o.me
    return { format: 'praxis-me-file-v1', ...deployment, orderId, buyer, seller, version, history, state, height, time, url, offerUrl,
      terms: o.item.passport, fileSha256: o.item.file.sha256, umec: amount(o.price), status: o.status }
  }
  async function lookup(input) {
    const { buyer, orderId } = parse(lookupInput, input, '请核对买家 ME 地址和 32 位链上订单号')
    const result = await read(() => net.lookup(buyer, orderId))
    must(result, '未找到该测试网订单', 404)
    return result
  }
  return { listing, refreshListing, buy, sync, reconcile, prepare, download, receipt, lookup, all,
    has: id => !!find(id), one: id => view(own(id)), open: id => view(latest(id)) }
}
