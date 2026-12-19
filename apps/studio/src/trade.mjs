// 一端买卖：同一个账号既能购买别人的能力，也能出售自己的能力。
// 共享订单由 exchange/orders.mjs 执行本机 Wasm 托管，示例订单沿用本账号的演示账本。
// 金额单位为测试 MEC 分（1 = 0.01 测试 MEC），钱包是本机演示额度，
// 不连接真实钱包、不签名、不上链。交易台（apps/field）中的托管合约与订单流程保持不变。
//
// 订单状态：escrow（付款进入托管）→ delivered（作者已交付）→ completed（买家签收，结算给作者）
//                                        └──────────────→ refunded（买家拒收或未交付，托管款退回）
import { randomUUID } from 'node:crypto'
import { txHash, CHAIN } from './ledger.mjs'

export const START_BALANCE = 1000 // 演示额度：10.00 测试 MEC
export const PRICE_MIN = 1, PRICE_MAX = 1000
const OPEN = ['escrow', 'delivered']

export function createTrade(store, clock, { Refused, findItem, sellerDelivery, demoProblem, capability, shared, files }) {
  const must = (ok, message, code = 409) => { if (!ok) throw new Refused(message, code) }
  const orders = () => [...shared.all(), ...(files?.orders() ?? []), ...store.list('order')].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const order = id => store.get('order', id) ?? shared.order(id)
  // 每条订单记录带一个本机模拟的交易哈希，用来演示上链后的样子；不是链上交易。
  const event = (o, text, amount) => { const at = clock(); o.events.push({ at, text, tx: txHash(o.id, o.events.length, at, text), ...(amount ? { amount } : {}) }); o.updatedAt = at }
  const save = o => store.put('order', o.id, o)

  function wallet() {
    const all = orders()
    const sum = (side, states) => all.filter(o => o.side === side && states.includes(o.status)).reduce((n, o) => n + o.price, 0)
    const spent = sum('buy', ['completed']), held = sum('buy', OPEN)
    const earned = sum('sell', ['completed']), incoming = sum('sell', OPEN)
    const ledger = all.flatMap(o => o.events.filter(e => e.amount).map(e => ({ at: e.at, text: e.text, amount: e.amount, order: o.id, title: o.item.title, side: o.side })))
      .sort((a, b) => b.at.localeCompare(a.at))
    // 演示买家不能给真实跨账号交易增发可用额度。
    const available = Math.min(START_BALANCE - spent - held + earned, START_BALANCE + all.filter(o => o.shared)
      .reduce((n, o) => n + o.events.reduce((v, e) => v + (e.amount ?? 0), 0), 0))
    return {
      available, simulated: true, unit: '测试 MEC', start: START_BALANCE,
      balance: START_BALANCE - spent - held + earned, held, incoming, spent, earned, ledger
    }
  }

  function buy(itemId, input = {}) {
    const { problem, confirmed } = input
    if (itemId.startsWith('cap-')) {
      must(!findItem(itemId)?.mine, '不能购买自己发布的能力')
      return shared.buy(itemId, input, () => wallet().available)
    }
    const item = findItem(itemId)
    must(item, '没有找到这项能力', 404)
    must(!item.mine && item.sample, '不能购买自己发布的能力')
    must(item.buyable, '这项能力需要在交易台购买')
    must(confirmed === true, '请确认订单信息', 400)
    const text = String(problem || '').trim()
    must(text.length >= 4 && text.length <= 400, '请用一两句话描述你遇到的问题（4–400 字）', 400)
    must(wallet().balance >= item.price, '演示余额不足', 409)
    const at = clock()
    const o = {
      id: randomUUID(), side: 'buy', simulated: true, status: 'escrow', price: item.price, problem: text,
      item: { id: item.id, title: item.title, author: item.author, domain: item.domain, sample: !!item.sample, passport: item.passport.hash, version: item.passport.version },
      escrow: { id: 'escrow-' + txHash('escrow', at, item.id).slice(0, 12), chain: CHAIN.id, status: 'simulated' },
      counterparty: item.author, events: [], createdAt: at, updatedAt: at
    }
    event(o, '付款进入托管，作者在你签收前拿不到钱', -item.price)
    // 示例能力的作者是虚构的：立即生成一份示例交付，便于体验完整流程。
    if (item.sample) {
      o.delivery = { text: sampleDelivery(item, text), sample: true, at: clock() }
      o.status = 'delivered'
      event(o, '作者交付了建议（示例交付），等待你复验')
    }
    return save(o)
  }

  function accept(id, data) {
    if (shared.has(id)) return shared.accept(id, data)
    const o = order(id)
    must(o.side === 'buy', '只有买家可以签收')
    must(o.status === 'delivered', '作者交付后才能签收')
    o.status = 'completed'
    event(o, '你已签收，托管款结算给作者')
    return save(o)
  }

  function refund(id, data) {
    if (shared.has(id)) return shared.refund(id, data)
    const { reason } = data
    const o = order(id)
    must(o.side === 'buy', '只有买家可以申请退款')
    must(OPEN.includes(o.status), '已结算或已退款的订单不能再退款')
    const why = String(reason || '').trim()
    must(why.length >= 2 && why.length <= 300, '请写下退款原因', 400)
    o.status = 'refunded'
    o.refundReason = why
    event(o, '拒收并退款：' + why, o.price)
    return save(o)
  }

  // 卖家侧：模拟一位买家下单（演示用），由你本人交付，演示买家验收后结算到你的钱包。
  function demoOrder(capId) {
    const cap = capability(capId)
    must(cap.status === 'published' && cap.listing, '发布到市场后才会有买家')
    must(cap.listing.execution !== 'skill', 'Skill 仅接受其他账号确认的按次订单')
    const used = new Set(orders().filter(o => o.item.id === 'cap-' + capId).map(o => o.problem))
    const at = clock()
    const o = {
      id: randomUUID(), side: 'sell', simulated: true, demo: true, status: 'escrow', price: cap.listing.price,
      problem: demoProblem(cap, used), counterparty: '演示买家',
      item: { id: 'cap-' + capId, capId, title: cap.name, author: '你', domain: '我发布的', passport: findItem('cap-' + capId)?.passport.hash, version: cap.versions.at(-1).v },
      escrow: { id: 'escrow-' + txHash('escrow', at, capId).slice(0, 12), chain: CHAIN.id, status: 'simulated' },
      events: [], createdAt: at, updatedAt: at
    }
    const { signals, logic, steps, exceptions } = cap
    return store.transaction(() => {
      must(capability(capId).versions.at(-1).v === o.item.version, '能力版本已变化，请重新下单')
      store.put('demo-release', o.id, { signals, logic, steps, exceptions })
      event(o, '演示买家付款进入托管，等待你交付')
      return save(o)
    })
  }

  function draft(id) {
    const o = order(id)
    must(o.side === 'sell', '只有卖家可以交付')
    must(o.execution !== 'skill', '此订单只能由已授权的 Skill 执行')
    must(o.status === 'escrow', '订单已经关闭或交付')
    must(!o.shared || o.dispatched, '等待买家交接任务')
    must(!o.shared || Date.parse(o.escrow.deadline) > Date.parse(clock()), '任务已过期，请办理退款')
    const cap = o.shared ? store.get('release', o.item.passport)?.snapshot : store.get('demo-release', id)
    must(cap, '缺少下单时的能力快照，请手动核对后填写交付内容')
    return { text: sellerDelivery(cap, o.problem) }
  }

  function deliver(id, data) {
    if (shared.has(id)) return shared.deliver(id, data)
    const { text } = data
    const o = order(id)
    must(o.side === 'sell', '只有卖家可以交付')
    must(o.status === 'escrow', '这笔订单已经交付或结束')
    const body = String(text || '').trim()
    must(body.length >= 10 && body.length <= 2000, '交付内容需要 10–2000 字', 400)
    o.delivery = { text: body, at: clock() }
    o.status = 'delivered'
    event(o, '你交付了结果，等待买家复验')
    return save(o)
  }

  function demoAccept(id) {
    const o = order(id)
    must(o.side === 'sell' && o.demo, '只能替演示买家操作')
    must(o.status === 'delivered', '交付后买家才能签收')
    o.status = 'completed'
    event(o, '演示买家签收，收益结算到你的钱包', o.price)
    return save(o)
  }

  function earnings() {
    const sold = orders().filter(o => o.side === 'sell')
    const done = sold.filter(o => o.status === 'completed')
    const now = Date.parse(clock())
    const day = 86400e3
    const trend = Array.from({ length: 7 }, (_, i) => {
      const end = now - (6 - i) * day
      return done.filter(o => { const t = Date.parse(o.updatedAt); return t <= end && t > end - day }).reduce((n, o) => n + o.price, 0)
    })
    const byCap = Object.values(sold.reduce((m, o) => {
      const k = o.item.capId
      m[k] ||= { capId: k, title: o.item.title, orders: 0, earned: 0 }
      m[k].orders++; if (o.status === 'completed') m[k].earned += o.price
      return m
    }, {}))
    const month = new Date(now).toISOString().slice(0, 7)
    return {
      simulated: true,
      total: done.reduce((n, o) => n + o.price, 0),
      month: done.filter(o => o.updatedAt.startsWith(month)).reduce((n, o) => n + o.price, 0),
      pending: sold.filter(o => OPEN.includes(o.status)).reduce((n, o) => n + o.price, 0),
      count: sold.length, trend, byCap,
      records: sold.map(o => ({ id: o.id, at: o.updatedAt, who: o.counterparty, what: o.item.title, amount: o.price, status: o.status }))
    }
  }

  return {
    orders: side => orders().filter(o => !side || o.side === side),
    order, wallet, buy, accept, refund, demoOrder, draft, deliver, demoAccept, earnings,
    pendingActions: () => orders().filter(o => (o.side === 'buy' && o.status === 'delivered') || (o.side === 'sell' && o.status === 'escrow')).length
  }
}

function sampleDelivery(item, problem) {
  const p = [...problem].length > 60 ? [...problem].slice(0, 60).join('') + '…' : problem
  return [
    '针对你描述的情况：「' + p + '」',
    '作者的判断方式：' + item.method,
    '先对照这几个信号：' + item.signals.join('；') + '。',
    '不适用的情况：' + item.limits,
    '怎么复验：把你的实际情况逐条对照上面的信号；如果有两条以上对不上，这份建议不适用，可以拒收并退款。'
  ].join('\n')
}
