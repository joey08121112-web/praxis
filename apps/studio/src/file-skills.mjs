// 文件技能：卖家上传 PDF / Markdown / 任意文件（或直接写文字）并定价，买家经 Praxis 按次交易合约托管购买。
// 真实测试网版本由 me-file-orders 单独处理。以下流程仅用于原有模拟商品：
//   上架 publish（登记版本、价格与文件指纹承诺）→ 买家 buy（精确托管）→ claim + deliver（文件已预先上传，
//   由平台代卖家领取并登记交付摘要）→ 买家 accept 放款 / 验收期内 refund 退款 / 期满 release 结算给卖家。
// 下架时 retire，已有订单照常履行。每笔订单可导出回执，用 `npm run me:verify` 离线重放合约。
import { randomUUID, createHash } from 'node:crypto'
import { z } from 'zod'
import { must, parse, Refused } from './errors.mjs'
import { atomic } from './exchange/db.mjs'
import { settle, registerVersion, orderProof } from './exchange/settlement.mjs'
import { inputDigest, nonce, privateVersion, reportDigest, termsDigest } from '../../../packages/exchange/commitments.mjs'
import { QUOTE_MS, verifyLocalReceipt } from '../../../packages/exchange/messages.mjs'
import { WASM_SHA256 } from '../../../packages/exchange/local-vm.mjs'
import { CHAIN } from './ledger.mjs'
import { PRICE_MIN, PRICE_MAX } from './trade.mjs'
import { initMe, meFileOrders, meListing, meTerms, listingView } from './me-file-orders.mjs'

export const FILE_MAX = 5 * 1024 * 1024
export const CATEGORIES = ['产品', '工程', '设计', '运营增长', '销售', '投资', '职场', '生活', '其他']
// base64 膨胀 4/3，再留出标题、简介等字段的余量。
export const UPLOAD_BODY_MAX = Math.ceil(FILE_MAX / 3) * 4 + 64 * 1024
const LIMITS = '数字文件。付款进入合约托管后即可下载；交付后 24 小时内可退款，期满未处理自动结算给卖家。'
const OPEN = ['escrow', 'delivered']
const id = z.uuid()
const fileName = z.string().trim().min(1).max(120).refine(n => n.isWellFormed() && !/[\\/\u0000-\u001f]/.test(n))
const uploadInput = z.strictObject({
  title: z.string().trim().min(2).max(60),
  summary: z.string().trim().min(4).max(500),
  price: z.int().min(PRICE_MIN).max(PRICE_MAX),
  me: meListing.optional(),
  category: z.enum(CATEGORIES).default('其他'),
  file: z.strictObject({ name: fileName, data: z.base64().min(1).max(UPLOAD_BODY_MAX) }).optional(),
  text: z.string().trim().min(10).max(200_000).optional()
}).refine(x => !!x.file !== !!x.text)
const buyInput = z.strictObject({ confirmed: z.literal(true), price: z.int().min(PRICE_MIN).max(PRICE_MAX) })
const acceptInput = z.strictObject({ confirmed: z.literal(true), report: z.string().regex(/^[0-9a-f]{64}$/) })
const refundInput = z.strictObject({ reason: z.string().trim().max(300).default('') })
const sha256 = buf => createHash('sha256').update(buf).digest('hex')

// 检查 ZIP 中沿用的 Praxis 保留目录名。只看目录条目，不解压、不执行，不把路径交给文件系统。
// 目录名可被修改，只有整个文件的 SHA-256 相同才是逐字节相同的证据。
function packageNames(bytes) {
  const names = new Set()
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) return names
  let offset = 0
  while ((offset = bytes.indexOf('PK\x01\x02', offset, 'latin1')) >= 0 && offset + 46 <= bytes.length) {
    const length = bytes.readUInt16LE(offset + 28)
    if (length >= 24 && length <= 512) {
      const path = bytes.toString('latin1', offset + 46, offset + 46 + length)
      const match = /(?:^|\/)(praxis-(call-)?(?:guide|returns|qa|choice)-[0-9a-f]{12,16})\/(?:SKILL\.md|references\/criteria\.json|scripts\/invoke\.mjs)$/.exec(path)
      if (match) {
        must(!match[2], '调用客户端免费提供，不能当作技能源包出售', 400)
        names.add(match[1])
      }
    }
    offset += 4
  }
  return names
}

function init(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS venue.skill_files (
      id TEXT PRIMARY KEY, seller TEXT NOT NULL, seller_did TEXT NOT NULL, author TEXT NOT NULL, category TEXT NOT NULL,
      title TEXT NOT NULL, summary TEXT NOT NULL, price INTEGER NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL,
      sha256 TEXT NOT NULL, data BLOB NOT NULL, terms TEXT NOT NULL, passport TEXT UNIQUE NOT NULL, listed TEXT NOT NULL, removed TEXT
    );
    CREATE INDEX IF NOT EXISTS venue.skill_files_by_hash ON skill_files(sha256);
    CREATE INDEX IF NOT EXISTS venue.skill_files_by_build ON skill_files(json_extract(terms,'$.build.name'));
    CREATE INDEX IF NOT EXISTS venue.skill_files_by_seller ON skill_files(seller);
    CREATE TABLE IF NOT EXISTS venue.skill_orders (
      id TEXT PRIMARY KEY, skill TEXT NOT NULL REFERENCES skill_files(id), buyer TEXT NOT NULL, seller TEXT NOT NULL,
      status TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
      CHECK (buyer != seller), CHECK (status IN ('escrow','delivered','completed','refunded'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS venue.skill_orders_open ON skill_orders(skill, buyer) WHERE status != 'refunded';
    CREATE INDEX IF NOT EXISTS venue.skill_orders_by_buyer ON skill_orders(buyer);
    CREATE INDEX IF NOT EXISTS venue.skill_orders_by_seller ON skill_orders(seller);
  `)
}

export function fileSkills(db, user, did, clock, network) {
  if (!db) {
    const off = () => { throw new Refused('交易库未连接', 503) }
    return { orders: () => [], sweep: () => {}, list: off, one: off, mine: off, upload: off, buy: off, unlist: off, download: off,
      trades: off, trade: off, accept: off, refund: off, receipt: off, verify: off, copyToMe: off,
      me: { prepare: off, refreshListing: off, reconcile: off, lookup: off } }
  }
  init(db)
  initMe(db)
  const uid = user.id
  const me = meFileOrders(db, uid, clock, network)
  const source = 'venue.skill_files s LEFT JOIN venue.me_listings m ON m.skill=s.id'
  const columns = `s.id, s.seller, s.author, s.category, s.title, s.summary, s.price, s.name, s.size, s.sha256,
    s.passport, s.listed, s.removed, json_extract(s.terms, '$.build') AS build,
    m.status AS me_status, m.source AS me_source, m.snapshot AS me_snapshot, json_extract(s.terms,'$.author') AS me_address,
    json_extract(s.terms,'$.commitment') AS me_version,
    (SELECT count(*) FROM venue.skill_orders o WHERE o.skill=s.id AND o.status!='refunded') +
    (SELECT count(*) FROM venue.me_orders o WHERE o.skill=s.id AND o.status='completed') AS sales,
    (EXISTS (SELECT 1 FROM venue.skill_orders o WHERE o.skill=s.id AND o.buyer=? AND o.status IN ('delivered','completed')) OR
     EXISTS (SELECT 1 FROM venue.me_orders o WHERE o.skill=s.id AND o.buyer=? AND o.status IN ('delivered','completed'))) AS owned`
  const view = r => ({
    id: r.id, title: r.title, summary: r.summary, category: r.category, price: r.price, author: r.author,
    file: { name: r.name, size: r.size, sha256: r.sha256 }, passport: r.passport, listedAt: r.listed, removed: !!r.removed,
    sales: r.sales, mine: r.seller === uid, owned: !!r.owned, build: r.build ? JSON.parse(r.build) : null,
    sample: r.seller.startsWith('sample:'), ...(r.me_status ? { me: listingView(r) } : {})
  })

  // ── 订单 ──
  const record = (o, text, at, credit) => { o.updatedAt = at; o.events.push({ at, text, ...(credit ? { credit } : {}) }) }
  const load = row => JSON.parse(row.body)
  function save(o, previous) {
    const result = previous === null
      ? db.prepare('INSERT INTO venue.skill_orders(id,skill,buyer,seller,status,body,created,updated) VALUES(?,?,?,?,?,?,?,?)')
        .run(o.id, o.item.skillId, o.parties.buyer, o.parties.seller, o.status, JSON.stringify(o), o.createdAt, o.updatedAt)
      : db.prepare('UPDATE venue.skill_orders SET status=?, body=?, updated=? WHERE id=? AND status=?')
        .run(o.status, JSON.stringify(o), o.updatedAt, o.id, previous)
    must(result.changes === 1, '订单已发生变化，请刷新')
  }
  function party(orderId) {
    parse(id, orderId)
    const row = db.prepare('SELECT * FROM venue.skill_orders WHERE id=? AND (buyer=? OR seller=?)').get(orderId, uid, uid)
    must(row, '订单不存在', 404)
    return { o: load(row), side: row.buyer === uid ? 'buy' : 'sell' }
  }
  const expired = (o, at) => Date.parse(at) >= Date.parse(o.escrow.deadline)
  // 对外视图：不含随机盐与内部账号编号。
  function asParty(o, side) {
    const direction = side === 'buy' ? 'buyer' : 'seller'
    return {
      id: o.id, side, status: o.status, price: o.price, createdAt: o.createdAt, updatedAt: o.updatedAt,
      item: { skillId: o.item.skillId, title: o.item.title, author: o.item.authorName, file: o.item.file, passport: o.item.passport },
      counterparty: side === 'buy' ? o.item.authorName : '买家',
      escrow: { phase: o.escrow.phase, deadline: o.escrow.deadline, chain: o.escrow.chain, wasmSha256: o.escrow.wasmSha256, remaining: o.escrow.remaining },
      delivery: o.delivery ? { at: o.delivery.at, hash: o.delivery.hash } : null,
      refundReason: o.refundReason || null,
      events: o.events.map(({ credit, ...e }) => credit?.[direction] ? { ...e, amount: credit[direction] } : e)
    }
  }
  // 合约不会自行定时发交易。验收期满仍未处理的订单在任一方查看时 release 给卖家。
  function sweep() {
    const rows = db.prepare(`SELECT * FROM venue.skill_orders WHERE status='delivered' AND (buyer=? OR seller=?)`).all(uid, uid)
    const at = clock()
    for (const row of rows) {
      const o = load(row)
      if (!expired(o, at)) continue
      atomic(db, () => {
        o.status = 'completed'
        settle(db, o, 'release', at)
        record(o, '验收期满买家未退款，合约将托管款结算给卖家', at, { seller: o.price })
        save(o, 'delivered')
      })
    }
  }

  // ── 市场 ──
  function list() {
    return db.prepare(`SELECT ${columns} FROM ${source} WHERE s.removed IS NULL AND (m.status IS NULL OR m.status='listed')
      ORDER BY s.listed DESC`).all(uid, uid).map(view)
  }
  // 公开的技能详情：已下架的只对卖家本人和已购买的买家可见。
  function one(skillId) {
    parse(id, skillId)
    const r = db.prepare(`SELECT ${columns} FROM ${source} WHERE s.id=?`).get(uid, uid, skillId)
    must(r && ((!r.removed && r.me_status !== 'pending') || r.seller === uid || r.owned), '这项技能不存在或已下架', 404)
    if (r.me_status) return { ...view(r), order: me.open(skillId) ?? null }
    const open = db.prepare(`SELECT * FROM venue.skill_orders WHERE skill=? AND buyer=? AND status!='refunded'`).get(skillId, uid)
    return { ...view(r), order: open ? asParty(load(open), 'buy') : null }
  }
  function mine() {
    const selling = db.prepare(`SELECT ${columns},
      (SELECT coalesce(sum(json_extract(o.body,'$.price')),0) FROM venue.skill_orders o WHERE o.skill=s.id AND o.status='completed') +
      (SELECT coalesce(sum(json_extract(o.body,'$.price')),0) FROM venue.me_orders o WHERE o.skill=s.id AND o.status='completed') AS earned
      FROM ${source} WHERE s.seller=? ORDER BY s.removed IS NOT NULL, s.listed DESC`).all(uid, uid, uid)
      .map(r => ({ ...view(r), earned: r.earned }))
    const bought = db.prepare(`SELECT o.body FROM venue.skill_orders o WHERE o.buyer=? AND o.status!='refunded' ORDER BY o.created DESC`).all(uid)
      .map(r => asParty(load(r), 'buy'))
    bought.push(...me.all().filter(o => o.side === 'buy' && ['delivered','completed'].includes(o.status)))
    return { selling, bought: bought.sort((a,b) => b.createdAt.localeCompare(a.createdAt)) }
  }
  // build：AI 对话编译出的技能包 { name, digest, compiler }，由服务端传入，浏览器不能指定。
  function upload(body, { build, example } = {}) {
    const x = parse(uploadInput, body, '请填写 2–60 字的名称、4–500 字的简介、0.01–10.00 的价格，并上传一个文件或写下内容')
    const data = x.file ? Buffer.from(x.file.data, 'base64') : Buffer.from(x.text, 'utf8')
    must(data.length > 0 && data.length <= FILE_MAX, '文件需要小于 5 MB', 413)
    const name = x.file ? x.file.name : x.title.replace(/[\\/\u0000-\u001f]/g, ' ').trim() + '.md'
    const skillId = randomUUID(), at = clock(), digest = sha256(data)
    const names = packageNames(data)
    // 文件名、大小和指纹加盐承诺进版本号，链上只出现摘要。
    const salt = nonce()
    const draft = { id: 'fil-' + skillId, author: did, version: 1,
      commitment: privateVersion('fil-' + skillId, 1, { name, size: data.length, sha256: digest, ...(build ? { build: build.digest } : {}) }, salt),
      title: x.title, problem: x.summary, limits: LIMITS, execution: 'file', checks: 0, matched: 0, price: x.price, ...(build ? { build } : {}) }
    const terms = x.me ? meTerms(draft, x.me.address) : draft
    const passport = termsDigest(terms)
    atomic(db, () => {
      // 查重和占位同一写事务。换名、换号和退款不会改变文件指纹。项目示例只能走受控的复制入口。
      if (!example) {
        const other = db.prepare('SELECT 1 FROM venue.skill_files WHERE sha256=? AND seller!=? LIMIT 1').get(digest, uid)
        must(!other, '已有其他账号登记了相同文件，请核对来源和转售授权')
        if (names.size) {
          const prior = db.prepare(`SELECT 1 FROM venue.skill_files WHERE seller!=?
            AND json_extract(terms,'$.build.name') IN (SELECT value FROM json_each(?)) LIMIT 1`).get(uid, JSON.stringify([...names]))
          must(!prior, '文件沿用了其他账号已登记的技能包目录，请核对来源和转售授权')
        }
      }
      db.prepare(`INSERT INTO venue.skill_files(id,seller,seller_did,author,category,title,summary,price,name,size,sha256,data,terms,passport,listed)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(skillId, uid, did, user.username, x.category, x.title, x.summary, x.price, name, data.length, digest, data, JSON.stringify(terms), passport, at)
      if (x.me) db.prepare("INSERT INTO venue.me_listings(skill,status,version_salt,source) VALUES (?,'pending',?,?)")
        .run(skillId, salt, example ?? null)
      else registerVersion(db, terms, 'publish', at)
    })
    return one(skillId)
  }
  // Only a built-in example or the seller's own listing can be copied directly.
  function copyToMe(skillId, body) {
    const x = parse(z.strictObject({ me: meListing, price: z.int().min(PRICE_MIN).max(PRICE_MAX) }), body)
    const r = db.prepare('SELECT * FROM venue.skill_files WHERE id=? AND removed IS NULL').get(parse(id, skillId))
    must(r && !me.listing(skillId) && (r.seller === uid || r.seller.startsWith('sample:')), '只能发布自己的技能或内置示例', 403)
    must(sha256(r.data) === r.sha256, '文件指纹不一致')
    const { build } = JSON.parse(r.terms)
    return upload({ ...x, title: r.title, category: r.category, summary: r.summary,
      file: { name: r.name, data: Buffer.from(r.data).toString('base64') } },
    { build, example: r.seller.startsWith('sample:') ? skillId : null })
  }
  function buy(skillId, body, available, buyerDid) {
    parse(id, skillId)
    if (me.listing(skillId)) return me.buy(skillId, body)
    const { price } = parse(buyInput, body, '请确认价格')
    return atomic(db, () => {
      const s = db.prepare('SELECT * FROM venue.skill_files WHERE id=?').get(skillId)
      must(s && !s.removed, '这项技能已下架', 404)
      must(s.seller !== uid && s.seller_did !== buyerDid, '不能购买自己上架的技能')
      const prior = db.prepare(`SELECT * FROM venue.skill_orders WHERE skill=? AND buyer=? AND status!='refunded'`).get(skillId, uid)
      if (prior) return asParty(load(prior), 'buy')
      must(s.price === price, '价格已变化，请刷新后重试')
      must(available() >= price, '余额不足')
      const terms = JSON.parse(s.terms)
      must(termsDigest(terms) === s.passport, '上架凭证校验失败')
      const at = clock(), orderId = randomUUID()
      const o = {
        id: orderId, taskId: orderId, parties: { buyer: uid, seller: s.seller }, shared: true, simulated: true, settlement: 'local',
        buyerDid, status: 'escrow', price, problem: '购买技能文件：' + s.title, execution: 'file', createdAt: at, updatedAt: at, events: [],
        item: { id: terms.id, skillId, title: s.title, author: s.seller_did, authorName: s.author, version: terms.version, passport: s.passport,
          file: { name: s.name, size: s.size, sha256: s.sha256 } },
        terms, inputSalt: nonce(),
        escrow: { id: orderId, chain: CHAIN.id, status: 'local', expires: Date.parse(at) + QUOTE_MS, publishedAt: s.listed }
      }
      o.inputHash = inputDigest(o, o.inputSalt)
      settle(db, o, 'buy', at)
      record(o, '买家付款，合约托管 ' + (price / 100).toFixed(2) + ' 测试 MEC', at, { buyer: -price })
      // 文件在上架时已经提交，平台代卖家领取单次许可并登记交付摘要（文件指纹）。
      settle(db, o, 'claim', at)
      o.reportSalt = nonce()
      o.delivery = { text: s.sha256, at, via: 'author', hash: reportDigest(o, s.sha256, o.reportSalt) }
      o.status = 'delivered'
      settle(db, o, 'deliver', at)
      record(o, '文件已交付，合约登记交付摘要，24 小时验收期开始', at)
      save(o, null)
      return asParty(o, 'buy')
    })
  }
  function change(orderId, fn) {
    return atomic(db, () => {
      const { o, side } = party(orderId)
      must(side === 'buy', '只有买家可以验收或退款', 403)
      const previous = o.status
      fn(o, clock())
      save(o, previous)
      return asParty(o, side)
    })
  }
  const accept = (orderId, body) => {
    const { report } = parse(acceptInput, body, '请确认你核对过的交付摘要')
    return change(orderId, (o, at) => {
      must(o.status === 'delivered' && o.delivery.hash === report, '交付内容已变更或订单已关闭')
      must(!expired(o, at), '验收期限已过，订单已自动结算')
      o.status = 'completed'
      settle(db, o, 'accept', at)
      record(o, '买家确认收货，合约放款给卖家', at, { seller: o.price })
    })
  }
  const refund = (orderId, body) => {
    const { reason } = parse(refundInput, body, '退款原因最多 300 字')
    return change(orderId, (o, at) => {
      must(OPEN.includes(o.status), '订单已关闭')
      must(!(o.status === 'delivered' && expired(o, at)), '验收期限已过，托管款已归卖家')
      o.status = 'refunded'
      o.refundReason = reason
      settle(db, o, 'refund', at)
      record(o, '买家申请退款，合约全额退回托管款' + (reason ? '：' + reason : ''), at, { buyer: o.price })
    })
  }
  function unlist(skillId) {
    parse(id, skillId)
    must(!me.listing(skillId), '请由卖家在测试网签名下架')
    return atomic(db, () => {
      const s = db.prepare('SELECT * FROM venue.skill_files WHERE id=? AND seller=? AND removed IS NULL').get(skillId, uid)
      must(s, '技能不存在或已下架', 404)
      const at = clock()
      registerVersion(db, JSON.parse(s.terms), 'retire', at)
      db.prepare('UPDATE venue.skill_files SET removed=? WHERE id=?').run(at, skillId)
      return { removed: true }
    })
  }
  // 卖家本人和有效订单的买家可以下载。下架后已购买的买家仍可下载；退款后不能再下载。
  function download(skillId) {
    parse(id, skillId)
    if (me.listing(skillId)) return me.download(skillId)
    const r = db.prepare(`SELECT name, data FROM venue.skill_files s WHERE id=? AND (seller=? OR
      EXISTS (SELECT 1 FROM venue.skill_orders o WHERE o.skill=s.id AND o.buyer=? AND o.status IN ('delivered','completed')))`).get(skillId, uid, uid)
    must(r, '购买后才能下载', 403)
    return { name: r.name, data: Buffer.from(r.data).toString('base64') }
  }
  // 回执格式与共享订单一致，可交给 `npm run me:verify` 离线重放。
  function receipt(orderId) {
    if (me.has(orderId)) return me.receipt(orderId)
    const { o } = party(orderId)
    const { inputSalt, reportSalt, terms, parties, ...order } = o
    const doc = { terms, order, inputSalt, reportSalt, contract: orderProof(db, o) }
    must(verifyLocalReceipt(doc), '凭证与合约重放结果不一致')
    return doc
  }
  function verify(orderId) {
    if (me.has(orderId)) return me.sync(orderId)
    const { contract, order } = receipt(orderId)
    return { id: order.id, status: order.status, verified: true, chain: CHAIN.id, wasmSha256: contract.wasmSha256,
      deployed: contract.wasmSha256 === WASM_SHA256, steps: contract.calls.map(c => Object.keys(c.msg)[0]), state: contract.state,
      recipient: contract.calls.at(-1).transfers[0]?.to_address ?? null }
  }
  const trades = () => db.prepare('SELECT body, buyer FROM venue.skill_orders WHERE buyer=? OR seller=? ORDER BY updated DESC').all(uid, uid)
    .map(r => asParty(load(r), r.buyer === uid ? 'buy' : 'sell')).concat(me.all()).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
  const trade = orderId => {
    if (me.has(orderId)) return me.one(orderId)
    const { o, side } = party(orderId)
    return asParty(o, side)
  }
  // 并入钱包：和其他共享订单一样按状态与入账事件计算。
  const orders = () => db.prepare('SELECT body, buyer FROM venue.skill_orders WHERE buyer=? OR seller=?').all(uid, uid)
    .map(r => ({ ...asParty(load(r), r.buyer === uid ? 'buy' : 'sell'), shared: true, file: true }))
  return { orders, sweep, list, one, mine, upload, buy, unlist, download, trades, trade, accept, refund, receipt, verify, me, copyToMe }
}
