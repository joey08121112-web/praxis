// An MCP connection identifies one device. Spending also requires the wallet's native, scoped ME grants.
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { openSync, closeSync, fstatSync, constants, readFileSync, writeFileSync, fsyncSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { privateDir } from '../../../inbox/src/accounts.mjs'
import { must, parse, Refused } from '../errors.mjs'
import { wallet } from '../me-file-orders.mjs'
import { FEE, PLAIN } from '../../../../packages/exchange/testnet.mjs'
import { newDelegateKey, delegateAddress, readAllowance, permissionDocument, signExecution, sendExecution, FeeGrantMissing } from '../../../../packages/exchange/delegation.mjs'
import { atomic } from '../exchange/db.mjs'

const digest = value => createHash('sha256').update(value).digest('hex')
const cap = z.int().min(0).max(10000)
const consent = z.strictObject({
  confirmed: z.literal(true), name: z.string().trim().min(1).max(32).regex(/^[\p{L}\p{N} _.-]+$/u),
  role: z.enum(['buyer', 'seller']), wallet, days: z.literal([1,7,30]), files: cap, calls: cap,
  perOrder: z.int().min(0).max(1000), feeCount: z.int().min(0).max(100),
  code: z.string().regex(/^[A-F0-9]{12}$/).optional(),
  openApproval: z.boolean().default(false),
  instantOnly: z.boolean().default(false)
})
const document = z.strictObject({ action: z.enum(['grant','revoke','revoke-fees']), publicKey: z.string().base64().length(44) })
export class FeeUnavailable extends Refused {
  constructor() { super('手续费授权已用尽、已撤销或不足一次执行') }
}
const noAuth = '该连接未授权、已撤销或已到期'
function keyFile(dir, id) {
  return join(privateDir(join(dir, 'delegates')), z.uuid().parse(id) + '.key')
}
function provision(file) {
  const key = newDelegateKey()
  let fd
  try {
    fd = openSync(file, constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | constants.O_WRONLY, 0o600)
    writeFileSync(fd, key)
    fsyncSync(fd)
    return delegateAddress(key)
  } finally { key.fill(0); if (fd !== undefined) closeSync(fd) }
}
function signed(file, ...args) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  let key
  try {
    const s = fstatSync(fd)
    must(s.isFile() && s.uid === process.getuid() && s.nlink === 1 && (s.mode & 0o777) === 0o600 && s.size === 32,
      '请检查独立签名账户的文件权限', 503)
    key = readFileSync(fd)
    const [p, ...rest] = args
    return signExecution(p, key, ...rest)
  } finally { key?.fill(0); closeSync(fd) }
}

export function permissions({ db, accounts, cfg, net, meCalls, clock, relay }) {
  const market = accounts.market, pairs = new Map()
  const now = () => Date.parse(clock())
  const skillContract = meCalls?.target?.contract ?? null
  const live = !cfg.demoOrigin
  // The client secret never crosses into Studio's browser. Only its digest reaches the account store.
  function connect(token) {
    const actor = market.shopToken(token)
    if (actor) return { status: 'connected', ...summary(get(actor.id, actor.client)) }
    const hash = digest(token)
    if (market.shopUsed(hash)) return { status: 'revoked', next: 'Run the local Praxis connector with renew to pair a new device.' }
    const at = now()
    for (const [code, pair] of pairs) {
      if (pair.expires <= at) pairs.delete(code)
      else if (pair.hash === hash) return { status: 'pairing', code, expires: pair.expires }
    }
    must(pairs.size < 256, '请稍后重新配对', 429)
    let code
    do { code = randomBytes(6).toString('hex').toUpperCase() } while (pairs.has(code))
    const expires = at + 600000
    pairs.set(code, { hash, expires })
    return { status: 'pairing', code, expires }
  }
  db.exec(`CREATE TABLE IF NOT EXISTS venue.shop_policies (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, role TEXT NOT NULL, wallet TEXT NOT NULL, policy TEXT NOT NULL,
    created INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS venue.shop_owner ON shop_policies(owner,created);
    CREATE TABLE IF NOT EXISTS venue.shop_submissions (
      orderId TEXT NOT NULL, action TEXT NOT NULL, policy TEXT NOT NULL, contract TEXT NOT NULL,
      cost INTEGER NOT NULL, hash TEXT UNIQUE NOT NULL, height TEXT NOT NULL, created INTEGER NOT NULL,
      PRIMARY KEY(orderId,action));
    CREATE INDEX IF NOT EXISTS venue.shop_sub_policy ON shop_submissions(policy,contract);
    CREATE TABLE IF NOT EXISTS venue.shop_verified (
      policy TEXT PRIMARY KEY, checked INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS venue.shop_nonces (
      policy TEXT PRIMARY KEY, sequence TEXT NOT NULL, height TEXT NOT NULL);`)
  const valid = p => p && p.expires > now() && market.shopValid(p.owner, p.id, p.role)
  function get(user, id, active = true) {
    const row = db.prepare('SELECT policy FROM venue.shop_policies WHERE id=? AND owner=?').get(id, user)
    const p = row && JSON.parse(row.policy)
    must(p && (!active || valid(p)), noAuth, 403)
    return p
  }
  function remaining(p) {
    const sums = db.prepare('SELECT contract,sum(cost) AS used,count(*) AS fees FROM venue.shop_submissions WHERE policy=? GROUP BY contract').all(p.id)
    const left = (n, contract) => Math.max(0, n - (sums.find(s => s.contract === contract)?.used ?? 0))
    return { files: left(p.files, PLAIN), calls: left(p.calls, p.skillContract), feeCount: p.feeCount - sums.reduce((n,s) => n + s.fees, 0) }
  }
  const checkedAt = id => db.prepare('SELECT checked FROM venue.shop_verified WHERE policy=?').get(id)?.checked ?? null
  function summary(p) {
    const { owner, ...publicInfo } = p
    return { ...publicInfo, active: !!valid(p), checkedAt: checkedAt(p.id), remaining: remaining(p) }
  }
  function list(owner) {
    // Never hide a still-revocable authorization behind expired ones.
    return db.prepare(`SELECT policy FROM venue.shop_policies WHERE owner=? AND (expires>? OR id IN
      (SELECT id FROM venue.shop_policies WHERE owner=? AND expires<=? ORDER BY created DESC LIMIT 50))
      ORDER BY created DESC`).all(owner,now(),owner,now()).map(r => summary(JSON.parse(r.policy)))
  }
  function attach(actor, body) {
    const { confirmed, code, ...x } = parse(consent, body)
    must(!x.files || cfg.fileSales === true, '本站已关闭文件销售，请把授权用于按次服务', 400)
    const buyer = x.role === 'buyer', auto = x.files + x.calls > 0
    must(!x.instantOnly || (buyer && auto), '请核对预算、合约与手续费次数', 400)
    must(buyer ? !!code : !x.openApproval && code === undefined && auto && x.files <= 100 && x.calls <= 100, '请核对设备码或交付次数', 400)
    must((!auto || live) && (!x.calls || skillContract) && (x.feeCount > 0) === auto &&
      (x.perOrder > 0) === (auto && buyer) && x.perOrder <= Math.max(x.files, x.calls), '请核对预算、合约与手续费次数', 400)
    const pair = buyer ? pairs.get(code) : { hash: digest(randomUUID()), expires: now() + 10000 }
    must(pair && pair.expires > now(), '配对码无效或已过期', 400)
    const { id, expires } = market.createShop(actor, { ...x, hash: pair.hash })
    pairs.delete(code)
    try {
      const delegate = auto ? provision(keyFile(cfg.data, id)) : null
      const p = { id, ...x, delegate, owner: actor.user.id, skillContract, expires, created: now() }
      db.prepare('INSERT INTO venue.shop_policies VALUES(?,?,?,?,?,?,?)')
        .run(id, p.owner, p.role, p.wallet, JSON.stringify(p), p.created, expires)
      return summary(p)
    } catch (e) {
      market.revoke(actor, id)
      if (auto) discardKey(id)
      throw e
    }
  }
  function discardKey(id) {
    try { unlinkSync(keyFile(cfg.data, id)) }
    catch (e) { if (e.code !== 'ENOENT') throw new Refused('已停用，请核对链上撤销和本机密钥文件', 503) }
  }
  function disable(actor, id) {
    const p = get(actor.user.id, id, false)
    market.revoke(actor, id)
    if (p.delegate) discardKey(id)
    return summary(p)
  }
  function cleanup(user) {
    const policies = db.prepare('SELECT policy FROM venue.shop_policies WHERE owner=?').all(user)
    for (const row of policies) {
      const p = JSON.parse(row.policy)
      if (p.delegate && !valid(p)) discardKey(p.id)
    }
  }
  const network = p => p.calls && !p.files ? meCalls?.network : net
  async function prepare(actor, id, body) {
    const { action, publicKey } = parse(document, body)
    const p = get(actor.user.id, id, action === 'grant')
    must(live && p.delegate && (action !== 'grant' || !p.calls || skillContract === p.skillContract), noAuth, 403)
    must(action !== 'grant' || !checkedAt(id), '已核实过该委托，请核验剩余额度或创建新连接')
    try {
      const [head, account] = await Promise.all([net.head(), net.account(p.wallet)])
      if (action === 'grant' && p.calls) await meCalls.network.head()
      if (action === 'grant') must(valid(p), noAuth)
      return permissionDocument(p, action, head, account, publicKey)
    } catch { throw new Refused('请检查钱包、测试网余额、合约和链上授权', 503) }
  }
  async function allowance(p) {
    must(live && valid(p) && p.delegate && (!p.calls || skillContract === p.skillContract), noAuth, 403)
    try {
      const approved = await (relay?.allowance ?? readAllowance)(p, network(p))
      must(valid(p), noAuth)
      if (approved.feeCount === 0) throw new FeeGrantMissing()
      if (now() - (checkedAt(p.id) ?? 0) > 30000) db.prepare('INSERT OR REPLACE INTO venue.shop_verified VALUES(?,?)').run(p.id,now())
      return approved
    }
    catch (error) {
      if (error instanceof FeeGrantMissing) throw new FeeUnavailable()
      throw new Refused('没有可核实的限额授权，请检查链上授权和手续费', 409)
    }
  }
  async function canDeliver(p, call) {
    if (!p) return false
    const left = remaining(p)
    if (left.feeCount < 2 || (call ? left.calls : left.files) < 2) return false
    try {
      const [approved, account] = await Promise.all([allowance(p),network(p).account(p.wallet)])
      return valid(p) && BigInt(account.balance) >= BigInt(FEE) * 2n && approved.feeCount >= 2 &&
        approved.remaining[call ? p.skillContract : PLAIN] >= 2
    } catch { return false }
  }
  const submitted = (id, action) => db.prepare('SELECT * FROM venue.shop_submissions WHERE orderId=? AND action=?').get(id, action)
  // Serialize quote → reservation per delegate, without blocking other devices or polling.
  const queues = new Map()
  async function serial(p, work) {
    const queue = queues.get(p.id) ?? { size: 0, tail: Promise.resolve() }
    must(queue.size < 16, '该连接待处理的请求过多，请稍后查询原单', 429)
    const prior = queue.tail, slot = Promise.withResolvers()
    queue.tail = slot.promise
    queue.size++
    queues.set(p.id,queue)
    try {
      await prior
      must(valid(p), noAuth, 403)
      return await work()
    } finally {
      if (--queue.size === 0) queues.delete(p.id)
      slot.resolve()
    }
  }
  // CheckTx is not a commit. Keep the last signed sequence across restarts and both contracts.
  const nonce = id => db.prepare('SELECT sequence,height FROM venue.shop_nonces WHERE policy=?').get(id)
  function usable(previous, account, height) {
    return !previous || BigInt(account.sequence) > BigInt(previous.sequence) ||
      (previous.sequence === account.sequence && BigInt(height) > BigInt(previous.height))
  }
  async function signer(p, network) {
    const until = Date.now() + 8000
    while (true) {
      must(valid(p), noAuth, 403)
      const [account, head] = await Promise.all([network.account(p.delegate), network.head()])
      if (usable(nonce(p.id),account,head.height)) return { account, height: head.height }
      must(Date.now() < until, '上一笔代签还在确认，请稍后查询原单', 409)
      await delay(900)
    }
  }
  async function submit(p, order, action, prepare, checkRequest) {
    if (submitted(order.id, action)) return
    const { account, height } = await signer(p, order.call ? meCalls.network : net)
    const call = await prepare(order.id, { action, confirmed: true })
    const approved = await allowance(p)
    const tx = market.withShop(p.owner, p.id, p.role, () => atomic(db, () => {
      if (submitted(order.id, action)) return null
      checkRequest()
      const left = remaining(p), cost = p.role === 'buyer' ? order.price : 1
      must(usable(nonce(p.id),account,height), '上一笔代签还在确认，请稍后查询原单')
      must(valid(p) && left.feeCount > 0 && (order.call ? left.calls : left.files) >= cost, '已超出该连接的自动额度')
      const tx = signed(keyFile(cfg.data, p.id), p, account, order, call, action, approved)
      db.prepare('INSERT INTO venue.shop_submissions VALUES(?,?,?,?,?,?,?,?)')
        .run(order.id, action, p.id, call.contract, cost, tx.hash, call.timeoutHeight, now())
      db.prepare('INSERT OR REPLACE INTO venue.shop_nonces VALUES(?,?,?)').run(p.id,account.sequence,call.timeoutHeight)
      return tx
    }))
    if (tx) {
      try { await (relay?.send ?? sendExecution)(tx) }
      catch { /* Never re-sign. Only a verified order state can resolve a missing acknowledgement. */ }
    }
  }
  function seller(owner, wallet, call) {
    return db.prepare(`SELECT policy FROM venue.shop_policies WHERE owner=? AND role='seller'
      AND wallet=? AND expires>? ORDER BY created DESC`).all(owner, wallet, now())
      .map(r => JSON.parse(r.policy)).find(p => {
        if (!valid(p) || (call && p.skillContract !== skillContract)) return false
        const left = remaining(p)
        return left.feeCount > 0 && (call ? left.calls : left.files) > 0
      })
  }
  return { connect, attach, list, get, valid, summary, remaining, disable, cleanup, prepare, allowance, serial, submit, submitted, seller, canDeliver,
    settings: { automatic: live, skillContract, fileContract: cfg.fileSales === true ? PLAIN : null } }
}
