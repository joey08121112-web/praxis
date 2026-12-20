// ME 按次订单独立于文件与站内额度。服务只签版本和执行声明，钱包逐步确认交易。
// 未入块不执行，未核实 deliver 不展示结果。链上仅保留摘要，不上传原始输入、规则或结果。
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as equal } from 'node:util'
import { z } from 'zod'
import { amount, inputDigest, nonce, privateVersion, reportDigest, termsDigest, verifyExecution, verifyPublication } from '../../../packages/exchange/commitments.mjs'
import { orderCall, orderQuery, releaseCall, versionQuery } from '../../../packages/exchange/messages.mjs'
import { FEE, skillExample, smartUrl, testnet } from '../../../packages/exchange/testnet.mjs'
import { walletRequest } from '../../../packages/exchange/wallet.mjs'
import { hash } from './exchange/catalog.mjs'
import { atomic } from './exchange/db.mjs'
import { seal, unseal } from './exchange/vault.mjs'
import { bindSkill, marketFacts, prepareResult, supportsSkill } from './exchange/call-runtime.mjs'
import { packInfo } from './call-packs.mjs'
import { lookupInput, monotonic, requestInput, wallet } from './me-file-orders.mjs'
import { must, parse, Refused } from './errors.mjs'

const exampleNetwork = testnet({ target: skillExample })
const buyInput = z.strictObject({ buyer: wallet, confirmed: z.literal(true), passport: hash, price: z.int().min(1).max(1000),
  requestId: z.uuid(), facts: z.record(z.string(), z.unknown()) })
const unavailable = 'ME 按次执行服务不可用，请核对服务身份'
const mismatch = '本单与授权的 Skill 版本或回执不符'
const time = ns => new Date(Number(BigInt(ns) / 1_000_000n)).toISOString()
async function read(fn) {
  try { return await fn() }
  catch (e) {
    if (e instanceof Refused) throw e
    throw new Refused('ME 节点暂时无法核实这笔记录。请稍后刷新原单，勿重复签名。', 503)
  }
}

export function meCallOrders(store, uid, clock, scope) {
  const db = store.exchange
  const service = scope.meCalls
  const net = service?.network, target = service?.target
  db.exec(`CREATE TABLE IF NOT EXISTS venue.me_call_orders (
    id TEXT PRIMARY KEY, skill TEXT NOT NULL REFERENCES call_skills(id), buyer TEXT NOT NULL, seller TEXT NOT NULL,
    request TEXT NOT NULL, status TEXT NOT NULL, body TEXT NOT NULL, snapshot TEXT, height INTEGER NOT NULL DEFAULT 0,
    updated TEXT NOT NULL, CHECK(buyer!=seller), UNIQUE(buyer,request),
    CHECK(status IN ('unpaid','closed','escrow','running','delivered','completed','refunded'))
  );
  CREATE TABLE IF NOT EXISTS venue.me_call_previews (
    id TEXT PRIMARY KEY, through_height INTEGER NOT NULL, until_ms INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS venue.me_call_by_skill ON me_call_orders(skill,buyer,status);
  CREATE INDEX IF NOT EXISTS venue.me_call_seller ON me_call_orders(seller,updated);`)
  const find = id => db.prepare('SELECT * FROM venue.me_call_orders WHERE id=? AND status!=\'closed\' AND (buyer=? OR (seller=? AND status!=\'unpaid\'))')
    .get(id, uid, uid)
  const own = id => {
    const r = find(id)
    must(r, '订单不存在', 404)
    return r
  }
  const listing = id => db.prepare('SELECT * FROM venue.call_skills WHERE id=? AND me_status IS NOT NULL').get(id)
  const pin = terms => must(target && terms.contract === target.contract && terms.chainId === target.chainId &&
    terms.skill.verifier === target.verifier, unavailable, 503)
  function available() {
    must(service && scope.privateSkills !== false, unavailable, 503)
    service.check()
  }
  async function ready() {
    available()
    await read(() => net.head())
    scope.validate()
    return target.verifier
  }
  function certify(terms) {
    available()
    Object.assign(terms, { contract: target.contract, chainId: target.chainId })
    terms.certificate = service.publish(terms)
  }
  function checkListing(r) {
    must(r && r.me_status !== 'closed' && (r.me_status !== 'pending' || r.seller === uid), '未找到该测试网版本', 404)
    const t = JSON.parse(r.terms)
    pin(t)
    must(t.id === 'cap-' + r.id && termsDigest(t) === r.passport && verifyPublication(t, target.verifier), mismatch)
    return t
  }
  function release(r, terms) {
    must(r.seller === uid, '只有卖家能登记或下架版本', 403)
    available()
    const saved = store.get('release', r.passport)
    must(saved?.passport === r.passport && saved.id === terms.id && saved.version === terms.version &&
      equal(saved.terms, terms) && privateVersion(saved.id, saved.version, saved.snapshot, saved.salt) === terms.commitment &&
      equal(bindSkill(saved.snapshot.execution, target.verifier), terms.skill), mismatch)
    return saved.snapshot.execution
  }
  function listingView(r, t) {
    const snap = r.snapshot && JSON.parse(r.snapshot)
    return { ...target, contract: t.contract, chainId: t.chainId, verifier: t.skill.verifier, seller: t.author, status: r.me_status, version: t.commitment,
      certificate: t.certificate, history: snap?.history ?? [], height: snap?.height, time: snap?.time,
      url: smartUrl(versionQuery(t), t) }
  }
  async function refreshListing(id) {
    const t = checkListing(listing(id))
    const snap = await read(() => net.listing(t))
    const status = !snap.state ? 'pending' : snap.state.listed ? 'listed' : snap.state.revoked ? 'revoked' : 'retired'
    scope.validate()
    return atomic(db, () => {
      const current = listing(id)
      must(current.me_status !== 'closed', '上架草稿已关闭')
      monotonic(current, snap)
      const removed = ['retired','revoked'].includes(status) ? snap.history.at(-1).at : null
      db.prepare('UPDATE venue.call_skills SET me_status=?,snapshot=?,height=?,removed=coalesce(removed,?) WHERE id=?')
        .run(status, JSON.stringify(snap), Number(snap.height), removed, id)
      if (status === 'listed' && current.me_status === 'pending' && current.seller === uid) {
        const draft = store.list('interview').find(d => d.listedSkill === id)
        if (draft?.package) {
          delete draft.package
          store.put('interview', draft.id, { ...draft, updatedAt: clock() })
        }
      }
      return { ...snap, status }
    })
  }

  const pack = o => seal(db, 'order', { id: o.id, execution: 'me-skill' }, o)
  function unpack(row) {
    const o = unseal(db, 'order', row.body)
    const t = o.terms
    must(o.id === row.id && o.item.skillId === row.skill && o.buyer === row.buyer && o.seller === row.seller &&
      o.execution === 'skill' && t.id === 'cap-' + row.skill && t.author === o.item.author && t.price === o.price &&
      o.item.passport === termsDigest(t) && verifyPublication(t, t.skill.verifier) &&
      o.inputHash === inputDigest(o, o.inputSalt) && (!o.delivery ||
        (verifyExecution(o, t, t.skill.verifier) && o.delivery.hash === reportDigest(o, o.delivery.text, o.reportSalt))), mismatch)
    return o
  }
  function view(r, includeResult = false) {
    const o = unpack(r), t = o.terms, side = uid === r.buyer ? 'buy' : 'sell'
    const snap = r.snapshot && JSON.parse(r.snapshot), state = snap?.state
    const confirmed = ['delivered', 'completed'].includes(r.status) && (r.status === 'completed' || snap?.offerStatus !== 'revoked')
    const delivered = confirmed && state?.report && state.report === o.delivery?.hash && state.receipt === o.delivery?.receipt
    must(!confirmed || delivered, mismatch)
    // 购买人查看正文需要本次联网核对。准备交付时卖家只能看到将签名的摘要与回执。
    const delivery = delivered || (side === 'sell' && r.status === 'running' && o.delivery)
      ? { hash: o.delivery.hash, receipt: o.delivery.receipt,
        ...(includeResult && delivered && side === 'buy' ? { text: o.delivery.text, salt: o.reportSalt } : {}) } : null
    const result = { id: o.id, side, status: r.status, price: o.price, item: o.item, call: t.skill,
      createdAt: o.createdAt, updatedAt: r.updated, counterparty: side === 'buy' ? o.item.authorName : o.buyerDid,
      settlement: 'me-testnet', simulated: false, ...(side === 'buy' ? { facts: o.facts } : {}),
      ...(includeResult && side === 'buy' && r.status !== 'refunded' ? { inputProof: { problem: o.problem, limits: t.limits, salt: o.inputSalt } } : {}),
      escrow: { phase: r.status, remaining: state?.remaining, deadline: state && time(state.deadline) }, delivery,
      me: { ...target, contract: t.contract, chainId: t.chainId, verifier: t.skill.verifier, seller: t.author, buyer: o.buyerDid, orderId: orderQuery(o).order.id,
        version: t.commitment, certificate: t.certificate, task: o.inputHash, url: smartUrl(orderQuery(o), t), offerUrl: smartUrl(versionQuery(t), t),
        state, history: [o.publication, ...(snap?.history ?? [])], height: snap?.height, time: snap?.time, offerStatus: snap?.offerStatus } }
    if (result.call.uses) result.pack = packInfo(db, result)
    return result
  }
  const all = () => db.prepare("SELECT * FROM venue.me_call_orders WHERE status!='closed' AND (buyer=? OR (seller=? AND status!='unpaid')) ORDER BY updated DESC")
    .all(uid, uid).map(r => view(r))
  const sales = id => db.prepare("SELECT count(*) AS n FROM venue.me_call_orders WHERE skill=? AND status='completed'").get(id).n

  async function buy(id, body) {
    const x = parse(buyInput, body, '请确认版本、价格和有效的 ME 测试网买家地址')
    const r = listing(id), terms = checkListing(r)
    available()
    must(supportsSkill(terms.skill, scope.skillModel), unavailable, 503)
    must(uid !== r.seller && x.buyer !== terms.author, '买卖双方须使用不同的账号和钱包')
    must(r.me_status === 'listed' && terms.price === x.price && r.passport === x.passport, '版本或价格已变，请重新核对')
    const facts = marketFacts(terms.skill, x.facts)
    const snap = await refreshListing(id)
    return atomic(db, () => {
      const prior = db.prepare(`SELECT * FROM venue.me_call_orders WHERE buyer=? AND
        (request=? OR (skill=? AND status NOT IN ('completed','refunded','closed'))) ORDER BY request=? DESC LIMIT 1`).get(uid, x.requestId, id, x.requestId)
      if (prior) {
        must(prior.status !== 'closed', '付款草稿已关闭，请重新下单')
        const o = unpack(prior)
        must(prior.skill === id && x.buyer === o.buyerDid && equal(o.facts, facts), '已有其他条件的订单，请先核对原单')
        return view(prior)
      }
      // Completing escrow does not surrender unused runs. Reject a second checkout even on another device.
      if (terms.skill.uses) must(!db.prepare(`SELECT 1 FROM venue.me_call_orders o
        WHERE buyer=? AND skill=? AND status='completed' AND
        1+(SELECT count(*) FROM venue.call_uses u WHERE u.order_id=o.id) < ? LIMIT 1`)
        .get(uid, id, terms.skill.uses), '已有同版套餐待处理或仍有余次，请先使用原订单')
      must(snap.status === 'listed' && listing(id).me_status === 'listed', '此版本已下架')
      const orderId = randomUUID(), at = clock()
      const item = { skillId: id, title: terms.title, authorName: r.author, author: terms.author, passport: r.passport }
      const o = { id: orderId, taskId: orderId, item, buyer: uid, seller: r.seller, createdAt: at, price: terms.price, facts,
        problem: terms.problem, publication: snap.history[0], buyerDid: x.buyer, execution: 'skill', inputSalt: nonce(), terms }
      o.inputHash = inputDigest(o, o.inputSalt)
      db.prepare("INSERT INTO venue.me_call_orders(id,skill,buyer,seller,request,status,body,updated) VALUES(?,?,?,?,?,'unpaid',?,?)")
        .run(orderId, id, uid, r.seller, x.requestId, pack(o), at)
      return view(own(orderId))
    })
  }

  // 卖家可以触发对账，以找回买家签名后关闭网页的订单。未核实付款时卖家看不到草稿。
  async function sync(id, reconcileOnly = false) {
    const visible = () => reconcileOnly
      ? db.prepare('SELECT * FROM venue.me_call_orders WHERE id=? AND (buyer=? OR seller=?)').get(id, uid, uid)
      : own(id)
    const row = visible()
    must(row, '订单不存在', 404)
    const o = unpack(row)
    pin(o.terms)
    const [order, offer] = await Promise.allSettled([read(() => net.order(o)), refreshListing(row.skill)])
    if (order.status === 'rejected') throw order.reason
    if (offer.status === 'rejected') throw offer.reason
    scope.validate()
    must(offer.value.history[0]?.txHash === o.publication.txHash, '上架凭证校验失败')
    const snap = { ...order.value, offerStatus: offer.value.status }
    return atomic(db, () => {
      const current = visible()
      must(current, '订单不存在', 404)
      monotonic(current, snap)
      must(listing(row.skill).me_status === snap.offerStatus, '链上索引仍在同步，请刷新原单')
      // 关闭草稿不会删除记录。若用户另行从终端发起并成功付款，后续对账仍能找回该笔订单。
      const phase = current.status === 'closed' && snap.phase === 'unpaid' ? 'closed' : snap.phase
      db.prepare('UPDATE venue.me_call_orders SET snapshot=?,status=?,height=?,updated=? WHERE id=?')
        .run(JSON.stringify(snap), phase, Number(snap.height), snap.history.at(-1)?.at ?? o.createdAt, id)
      if (reconcileOnly) return phase !== 'closed' && (phase !== 'unpaid' || row.buyer === uid)
      return view(own(id), true)
    })
  }
  const isExpired = me => me.state && BigInt(me.state.deadline) <= BigInt(Date.parse(me.time)) * 1_000_000n

  async function execute(id, body) {
    parse(z.strictObject({ confirmed: z.literal(true) }), body)
    must(own(id).seller === uid, '请用对应一方的账号操作本单', 403)
    await sync(id)
    const current = () => {
      const r = own(id), order = view(r), o = unpack(r)
      must(r.status === 'running' && order.me.state?.remaining === 0 && order.me.offerStatus !== 'revoked' &&
        !isExpired(order.me), '请先领取本单，或核对交付期限')
      const s = listing(r.skill), terms = checkListing(s)
      must(equal(terms, o.terms) && s.me_status !== 'revoked', mismatch)
      return { s, terms, o, order }
    }
    const before = current()
    if (before.o.delivery) return before.order
    const result = await prepareResult(release(before.s, before.terms), before.terms, before.o.facts, scope.skillModel)
    // 模型可能运行数秒，重新查链，不能在此期间退款、撤销或超期后继续签名。
    if (before.terms.skill.kind === 'markdown') await sync(id)
    scope.validate()
    return atomic(db, () => {
      const { terms, o, order } = current()
      if (o.delivery) return order
      const value = result(terms, o.facts)
      o.reportSalt = nonce()
      o.delivery = { via: 'skill', text: value, hash: reportDigest(o, value, o.reportSalt) }
      o.delivery.receipt = service.deliver(o)
      must(verifyExecution(o, terms, target.verifier), mismatch)
      db.prepare('UPDATE venue.me_call_orders SET body=? WHERE id=?').run(pack(o), id)
      return view(own(id))
    })
  }

  async function prepare(id, body, isListing = false) {
    const x = parse(requestInput, body, '请确认操作和签名钱包')
    const action = x.action
    let head, call
    if (isListing) {
      const r = listing(id), t = checkListing(r)
      must(r.seller === uid, '只有卖家能登记或下架版本', 403)
      must(['publish', 'retire'].includes(action), '请选择上架或下架')
      head = await refreshListing(id)
      must(head.status === (action === 'publish' ? 'pending' : 'listed'), '链上已有结果，请刷新技能')
      if (action === 'publish') release(r, t)
      call = releaseCall(t, action, null)
    } else {
      const row = own(id)
      must((row.buyer === uid ? ['buy', 'accept', 'refund'] : ['claim', 'deliver', 'release', 'return_funds']).includes(action),
        '请用对应一方的账号操作本单', 403)
      const order = await sync(id), o = unpack(own(id))
      head = order.me
      const phase = order.status, expired = isExpired(head), revoked = head.offerStatus === 'revoked'
      const enables = {
        buy: phase === 'unpaid' && head.offerStatus === 'listed',
        claim: phase === 'escrow' && !expired && !revoked,
        deliver: phase === 'running' && !expired && !revoked && !!o.delivery,
        accept: phase === 'delivered' && !expired && !revoked && x.report === o.delivery?.hash,
        refund: ['escrow','running'].includes(phase) || (phase === 'delivered' && !expired),
        release: phase === 'delivered' && expired && !revoked,
        return_funds: ['escrow','running','delivered'].includes(phase) && (revoked || (phase !== 'delivered' && expired))
      }
      must(enables[action], '当前链上状态、交付摘要或期限不允许这项操作，请刷新原单')
      if (action === 'buy') {
        available()
        must(supportsSkill(o.terms.skill, scope.skillModel), unavailable, 503)
      }
      if (action === 'claim') release(listing(row.skill), o.terms)
      o.escrow = { expires: Date.parse(head.time) + 270_000 }
      call = orderCall(o, action, null)
    }
    const account = await read(() => net.account(call.sender))
    scope.validate()
    const required = BigInt(call.funds[0]?.amount ?? '0') + BigInt(FEE)
    must(BigInt(account.balance) >= required, '测试网余额不足，含手续费需要 ' + required + ' umec，请先补充测试币')
    let request
    try { request = walletRequest(call, head, account, x.publicKey, target) }
    catch { throw new Refused('钱包与本次签名账户不匹配，请核对地址和 ME 测试网') }
    if (action === 'buy' || action === 'publish') atomic(db, () => {
      // 网络读期间另一标签页可能已关闭草稿。记住所有已返回预览中最晚的失效边界。
      must(isListing ? listing(id).me_status === 'pending' : own(id).status === 'unpaid', '草稿状态已变化，请刷新')
      const until = action === 'buy' ? Number(BigInt(call.msg.buy.valid_until) / 1_000_000n) : 0
      db.prepare(`INSERT INTO venue.me_call_previews(id,through_height,until_ms) VALUES (?,?,?)
        ON CONFLICT(id) DO UPDATE SET through_height=max(through_height,excluded.through_height),
        until_ms=max(until_ms,excluded.until_ms)`).run(id, Number(request.timeoutHeight), until)
    })
    return request
  }

  async function closeDraft(id, body, isListing) {
    const x = parse(z.strictObject({ confirmed: z.literal(true), commitment: hash }), body)
    if (isListing) {
      const r = listing(id)
      must(r?.seller === uid && r.me_status === 'pending' && r.passport === x.commitment, '请核对待签名版本')
    } else {
      const r = own(id)
      must(r.buyer === uid && r.status === 'unpaid' && unpack(r).inputHash === x.commitment, '请核对待付款订单')
    }
    // 用查询前的区块时间判断过期。REST 如落后于这个区块，不能用更新的 RPC 时钟提前关闭草稿。
    must(net, unavailable, 503)
    const probe = await read(() => net.head())
    const head = isListing ? await refreshListing(id) : (await sync(id)).me
    scope.validate()
    must(BigInt(head.height) >= BigInt(probe.height), '链上索引仍在同步，请刷新原单')
    return store.transaction(() => {
      const preview = db.prepare('SELECT * FROM venue.me_call_previews WHERE id=?').get(id)
      must(!preview || Number(head.height) > preview.through_height ||
        (preview.until_ms && Date.parse(probe.time) >= preview.until_ms), '交易预览仍有效，请等待过期后刷新原单')
      const changed = isListing
        ? db.prepare("UPDATE venue.call_skills SET me_status='closed',removed=? WHERE id=? AND seller=? AND me_status='pending'").run(clock(), id, uid)
        : db.prepare("UPDATE venue.me_call_orders SET status='closed' WHERE id=? AND buyer=? AND status='unpaid'").run(id, uid)
      must(changed.changes === 1, '草稿状态已变化，请刷新')
      if (isListing) {
        const draft = store.list('interview').find(d => d.listedSkill === id)
        if (draft) {
          delete draft.listedSkill
          store.put('interview', draft.id, { ...draft, updatedAt: clock() })
        }
      }
      return { closed: true }
    })
  }
  async function receipt(id) {
    const order = await sync(id)
    must(order.me.state, '尚未核实付款，暂时没有链上回执')
    const { orderId, buyer, seller, version, history, state, height, time, url, offerUrl } = order.me
    const o = unpack(own(id))
    return { format: 'praxis-me-skill-v1', ...target, orderId, buyer, seller, version, history, state, height, time, url, offerUrl,
      terms: o.item.passport, certificate: o.terms.certificate, umec: amount(o.price), status: order.status }
  }
  async function lookup(body) {
    const { buyer, orderId, example } = parse(lookupInput.extend({ example: z.boolean().default(false) }), body)
    const network = example ? exampleNetwork : net
    must(network, unavailable, 503)
    const result = await read(() => network.lookup(buyer, orderId))
    must(result, '未找到该测试网订单', 404)
    return result
  }
  // 付款后立即关页的草稿可能还显示为未付款。下架入块后核实过的空单才能安全跳过。
  const pending = `FROM venue.me_call_orders o JOIN venue.call_skills c ON c.id=o.skill
    WHERE (o.buyer=? OR o.seller=?) AND o.status NOT IN ('completed','refunded')
    AND (o.status NOT IN ('unpaid','closed') OR c.me_status NOT IN ('retired','revoked')
      OR o.height < coalesce(CAST(json_extract(c.snapshot,'$.history[#-1].height') AS INTEGER),9223372036854775807))`
  async function reconcile() {
    const ids = db.prepare(`SELECT o.id ${pending} ORDER BY o.height,o.updated DESC LIMIT 6`).all(uid, uid)
    const results = await Promise.allSettled(ids.map(r => sync(r.id, true)))
    return { updated: results.filter(r => r.value).length, failed: results.filter(r => r.status === 'rejected').length }
  }
  function beforeWipe() {
    must(!db.prepare(`SELECT 1 FROM venue.call_skills WHERE seller=? AND me_status IN ('pending','listed')
      UNION ALL SELECT 1 ${pending} AND (o.seller=? OR o.status!='closed') LIMIT 1`)
      .get(uid, uid, uid, uid), '请先下架按次版本、同步测试网订单并结清未完成订单')
  }
  return { ready, certify, sales, listingView, refreshListing, buy, sync, execute, prepare, closeDraft, receipt, lookup, reconcile, beforeWipe, all,
    target, verifier: target?.verifier, has: id => !!find(id), one: id => view(own(id)) }
}
