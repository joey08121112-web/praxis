// 订单中心：我购买的、我出售的，以及订单详情（托管 → 交付 → 复验 → 签收 / 退款）
import { onlineDemo, eventLabel } from '../demo.js'
import { h, btn, svg, sample, section, toast, autosize, dialog, when, money, simulated, ORDER, confirmBox, empty } from '../ui.js'
import { api } from '../api.js'
import { subPage } from '../nav.js'
import { revokeRelease, verifyOrder } from './exchange.js'
import { describeFacts, proofPanel } from './skill-sale.js'

const reload = () => window.dispatchEvent(new Event('praxis:refresh'))
const NEXT = {
  buy: { escrow: '等待作者交付', delivered: '作者已交付，等你复验', completed: '已签收', refunded: '已退款' },
  sell: { escrow: '买家已付款，等你交付', delivered: '已交付，等待买家复验', completed: '已结算到钱包', refunded: '买家已退款' }
}
const needsMe = o => (o.side === 'buy' && o.status === 'delivered') || (o.side === 'sell' && o.status === 'escrow' && !o.item.skill)
const nextStep = o => o.item.skill && o.status === 'escrow' ? '等待本版 Skill 执行' : NEXT[o.side][o.status]

function row(o) {
  return h('a', { class: 'item', href: '#/order/' + o.id },
    h('span', { class: 'icon' }, svg(o.side === 'buy' ? 'market' : 'wallet')),
    h('div', { class: 'grow' },
      h('div', { class: 'title' }, o.item.title, h('span', { class: 'chip ' + (needsMe(o) ? 'candidate' : o.status === 'completed' ? 'confirmed' : '') }, ORDER[o.status]), o.item.sample ? sample() : null, o.shared ? h('span', { class: 'chip live' }, o.execution === 'manual' ? '跨用户' : 'Agent 订单') : null, o.demo ? sample('演示买家') : null),
      h('div', { class: 'sub' }, (o.side === 'buy' ? '作者：' : '买家：') + o.counterparty + ' · ' + nextStep(o))),
    h('div', { class: 'meta' }, h('span', { class: 'price' }, (o.side === 'sell' ? '+' : '') + money(o.price)), h('br'), when(o.updatedAt)),
    h('span', { class: 'chev' }, svg('chev')))
}

function listPage(side, list, page) {
  const todo = list.filter(needsMe), rest = list.filter(o => !needsMe(o))
  if (todo.length) page.append(section(side === 'buy' ? '等你复验' : '等你交付', null, h('div', { class: 'list' }, todo.map(row))))
  page.append(section(todo.length ? '全部订单' : '订单', null, rest.length ? h('div', { class: 'list' }, rest.map(row)) : (todo.length ? h('p', { class: 'note' }, '没有其他订单。') : null)))
  return page
}

export async function bought() {
  const list = (await api('orders')).filter(o => o.side === 'buy')
  const page = subPage('orders', 'bought', { lead: '你购买的能力。付款先进入托管，你复验满意后签收，才会结算给作者。', action: simulated() })
  if (!list.length) {
    page.append(h('div', { class: 'list' }, empty('还没有购买过能力', '在能力市场里找一项能解决你问题的能力。', btn('去能力市场', () => { location.hash = '#/market/discover' }, { kind: 'primary' }))))
    return page
  }
  return listPage('buy', list, page)
}

export async function sold() {
  const [list, caps] = await Promise.all([api('orders').then(x => x.filter(o => o.side === 'sell')), api('capabilities')])
  const listed = caps.filter(c => c.status === 'published' && c.listing)
  const personal = listed.filter(c => !c.listing.shared)
  const page = subPage('orders', 'sold', { lead: '别人购买你的能力后，你在这里交付。买家签收后，收益结算到你的钱包。', action: simulated() })
  if (personal.length) {
    page.append(h('div', { class: 'callout warm' },
      h('div', {}, h('b', {}, '演示：模拟一位买家下单'), h('p', {}, '仅用于旧版私有演示。重新发布到共享市场后可以接收其他账号的订单。')),
      h('div', { class: 'row-actions' }, personal.slice(0, 3).map(c => btn(c.name.length > 12 ? c.name.slice(0, 12) + '…' : c.name, async () => {
        const o = await api('capabilities/' + c.id + '/demo-order', {}); toast('演示买家已下单，付款进入托管'); location.hash = '#/order/' + o.id
      }, { small: true })))))
    page.append(h('br'))
  }
  if (!list.length) {
    page.append(h('div', { class: 'list' }, empty('还没有出售记录', listed.length ? '其他账号确认购买后，订单会出现在这里。' : '先把一项已验证的能力发布到市场。',
      listed.length ? null : btn('去发布能力', () => { location.hash = '#/mine/access' }, { kind: 'primary' }))))
    return page
  }
  return listPage('sell', list, page)
}

const STEPS = ['托管中', '已交付', '已完成']
export async function detail(id) {
  const o = await api('orders/' + id)
  const buyer = o.side === 'buy'
  const page = h('div', { class: 'page', 'data-title': '订单' })
  page.append(h('a', { class: 'crumb', href: buyer ? '#/orders/bought' : '#/orders/sold' }, svg('back'), buyer ? '我购买的' : '我出售的'))
  const at = { escrow: 0, delivered: 1, completed: 2, refunded: 2 }[o.status]
  page.append(h('div', { class: 'head' }, h('div', {},
    h('p', { class: 'eyebrow' }, (buyer ? '购买订单' : '出售订单') + ' · ' + o.id.slice(0, 8)),
    h('h1', {}, o.item.title),
    h('p', {}, (buyer ? '作者：' : '买家：') + o.counterparty + ' · ' + money(o.price) + ' · ' + nextStep(o) + ' ', simulated()))))
  page.append(h('div', { class: 'order-flow', 'aria-hidden': 'true' }, STEPS.map((s, i) =>
    h('span', { class: i <= at ? (o.status === 'refunded' && i === 2 ? 'bad' : 'on') : '' }, o.status === 'refunded' && i === 2 ? '已退款' : s))))

  const short = x => x ? x.slice(0, 8) + '…' + x.slice(-6) : '—'
  page.append(h('div', { class: 'escrow', 'aria-label': '托管合约' },
    h('div', {}, h('span', {}, o.shared && !onlineDemo ? '托管编号（本地）' : '托管编号（模拟）'), h('b', { title: o.escrow?.id }, o.shared ? short(o.id) : o.escrow?.id || '—')),
    h('div', {}, h('span', {}, '托管金额'), h('b', {}, money(o.price))),
    h('div', {}, h('span', {}, '能力凭证 v' + (o.item.version || 1)), h('b', {}, '#' + short(o.item.passport))),
    h('div', {}, h('span', {}, o.shared ? 'ME 合约' : '链上状态'), h('b', { class: 'warm' }, onlineDemo ? '模拟结算 · 未广播' : o.shared ? '本地运行 · 未广播' : '待上链'))))
  const doc = h('article', { class: 'doc' },
    h('div', { class: 'fields' },
      h('div', { class: 'f' }, h('header', {}, h('h4', {}, o.item.skill ? '本单判断条件' : buyer ? '你描述的问题' : '买家描述的问题')),
        h('p', {}, o.problem || '任务尚未交接或领取，条件暂不可见。'),
        o.facts ? h('p', {}, describeFacts(o.item.skill, o.facts) + ' · 适用且无例外') : null,
        o.facts?.known ? h('ul', {}, o.item.skill.questions.map((q, i) => h('li', {}, q + (o.facts.known[i] ? ' · 已核实' : ' · 待核实')))) : null),
      h('div', { class: 'f' }, h('header', {}, h('h4', {}, '交付内容 '), o.delivery?.sample ? sample('示例交付') : null),
        o.delivery ? h('div', { class: 'delivery' }, o.delivery.text) : h('p', { class: 'missing' }, buyer ? '作者还没有交付。' : '你还没有交付。')),
      o.refundReason ? h('div', { class: 'f' }, h('header', {}, h('h4', {}, '退款原因')), h('p', {}, o.refundReason)) : null))
  if (o.shared) {
    const canRead = buyer || (o.dispatched && (!o.item.skill || o.escrow.claimedAt))
    if (o.item.skill) page.append(proofPanel(o.item.skill, o.delivery?.receipt))
    page.append(h('div', { class: 'trade-handoff' },
      h('div', {}, h('b', {}, o.clientName || (o.agent ? '外部客户端' : 'Praxis Studio')), h('span', {}, '买方 Agent')),
      svg('chev'), h('div', {}, h('b', {}, o.dispatched ? '已交接' : '等待交接'), h('span', {}, 'A2A 1.0')),
      svg('chev'), h('div', {}, h('b', {}, o.delivery?.via === 'author' || o.execution === 'manual' || o.assistance === 'manual' ? '作者本人' :
        o.execution === 'skill' ? '指定 Skill' : o.execution === 'rules' ? (onlineDemo ? '关键词交付' : '本机 Agent') : '外部 Agent'), h('span', {}, '卖方执行'))))
    page.append(h('div', { class: 'row-actions' },
      btn('刷新订单', reload, { small: true }),
      canRead ? btn('核验合约', () => verifyOrder(o), { small: true }) : null,
      canRead ? btn('导出本单凭证', () => exportReceipt(o), { small: true }) : null,
      o.delivery ? h('span', { class: 'note', title: o.delivery.hash }, '报告摘要 ' + short(o.delivery.hash) + ' · 内容一致') : null), h('br'))
  }
  page.append(doc, h('br'), actions(o))
  if (o.shared && (o.status === 'escrow' || o.status === 'delivered')) {
    page.append(h('div', { class: 'row-actions' },
      h('span', { class: 'note' }, (o.status === 'escrow' ? '交付' : '验收') + '截止至 ' +
        new Date(o.escrow.deadline).toLocaleString('zh-CN') + (o.status === 'delivered' && o.releasesOnTimeout
          ? '，逾期未拒收将结算给作者。' : '，逾期后仅能退回买方。')),
      !buyer ? revokeRelease(o.item.capId, o.item.passport, o.item.version, o.item.skill) : null))
  }

  page.append(section('订单记录', null, h('ul', { class: 'timeline' }, [...o.events].reverse().map(e => h('li', {}, eventLabel(e.text), e.amount ? h('b', {}, '　' + money(e.amount, true)) : null, h('small', {}, new Date(e.at).toLocaleString('zh-CN')), e.tx ? h('span', { class: 'tx', title: onlineDemo ? '模拟交易哈希，未上链' : '本机模拟的交易哈希，不是链上交易' }, 'tx ' + short(e.tx) + ' · 模拟') : null)))))
  page.append(h('p', { class: 'note' }, o.shared
    ? '双方共享同一笔订单。演示额度由' + (onlineDemo ? '服务器' : '本地') + '运行的 ME 托管合约管理，未使用真实资产或钱包。签收后全部托管额度转给提供者。'
    : onlineDemo ? '仅模拟结算，不涉及真实资金、钱包签名或链上交易。' : '仅使用本机演示额度，不涉及真实资金、钱包签名或链上交易。'))
  return page
}

async function settleExpired(o, title, body, ok) {
  if (!await confirmBox(title, body, { ok })) return
  await api('orders/' + o.id + '/settle-expired', { confirmed: true })
  reload()
}

function actions(o) {
  if (o.shared && ['escrow','delivered'].includes(o.status) && Date.parse(o.escrow.deadline) <= Date.now()) {
    if (o.status === 'delivered' && o.releasesOnTimeout) {
      return h('div', { class: 'callout warm' }, h('div', {}, h('b', {}, '验收期限已过'),
        h('p', {}, '买家未在期限内拒收，按合约规则视为接受，托管额度结算给作者。')),
        btn('结算给作者', () => settleExpired(o, '结算本单托管额度？', money(o.price) + ' 将从托管结算给作者，之后不能退款。', '确认结算')))
    }
    return h('div', { class: 'callout warm' }, h('div', {}, h('b', {}, '本单已超时'), h('p', {}, '托管额度只能原路退回买家。')),
      o.side === 'buy' ? btn('办理退款', () => refund(o))
        : btn('退回买家', () => settleExpired(o, '退回本单托管额度？', '本单已逾期，买家将收到全额退款。', '确认退款')))
  }
  if (o.shared && o.side === 'sell' && !o.dispatched && o.status === 'escrow') {
    return h('div', { class: 'callout warm' }, h('p', {}, '买家已托管，等待买方 Agent 交接任务。'))
  }
  if (o.side === 'buy' && o.status === 'delivered') {
    return h('div', { class: 'callout' }, h('div', {}, h('b', {}, '复验交付内容'), h('p', {}, '对照这项能力写明的信号和不适用情况检查建议。满意就签收，托管款结算给作者。不满意可在 ' +
        new Date(o.escrow.deadline).toLocaleString('zh-CN') + ' 前拒收退款' + (o.releasesOnTimeout ? '，逾期未处理视为签收。' : '。'))),
      h('div', { class: 'row-actions' },
        btn('签收', async () => {
          if (!await confirmBox('签收这笔订单？', '签收后，' + money(o.price) + ' 会从托管结算给作者，之后不能再退款。', { ok: '签收并结算' })) return
          await api('orders/' + o.id + '/accept', o.shared ? { confirmed: true, reportHash: o.delivery.hash, receipt: o.delivery.receipt } : {})
          toast('已签收')
          reload()
        }, { kind: 'primary' }),
        btn('拒收并退款', () => refund(o), { kind: 'quiet' })))
  }
  if (o.side === 'buy' && o.status === 'escrow' && o.shared) {
    const retry = !o.dispatched || o.assistance === 'offline'
    return h('div', { class: 'callout warm' },
      h('div', {}, h('b', {}, retry ? '继续交接这笔订单' : '等待卖家交付'),
        h('p', {}, retry ? '让原买方 Agent 继续，或在这里交接已确认的问题，不会再次扣款。'
          : o.assistance === 'manual' ? '没有唯一符合的规则，已请作者本人判断。' : '刷新可查看最新状态，验收前可以退款。')),
      h('div', { class: 'row-actions' }, retry ? btn('交接任务', async () => {
        await api('orders/' + o.id + '/dispatch', {}); reload()
      }, { kind: 'primary' }) : null, btn('取消并退款', () => refund(o), { kind: 'quiet' })))
  }
  if (o.side === 'buy' && o.status === 'escrow') {
    return h('div', { class: 'callout warm' }, h('div', {}, h('b', {}, '等待作者交付'), h('p', {}, '作者交付前，你可以随时取消并退款。')), btn('取消并退款', () => refund(o), { kind: 'quiet' }))
  }
  if (o.side === 'sell' && o.status === 'escrow') {
    if (o.item.skill) return h('div', { class: 'callout warm' },
      h('p', {}, '仅限已授权版本执行。无法执行时买家可重试或退款，你也可以撤销本版许可。'))
    return h('div', { class: 'callout warm' }, h('div', {}, h('b', {}, '买家已付款，等你交付'), h('p', {}, o.shared && o.execution !== 'manual' ? '可由你接手。请检查草稿，确保不含私有规则和原始案例。' : '我会按你的能力内容起草一份交付，你修改确认后再发出。')), btn('起草交付', () => deliver(o), { kind: 'primary' }))
  }
  if (o.side === 'sell' && o.status === 'delivered' && o.demo) {
    return h('div', { class: 'callout' }, h('div', {}, h('b', {}, '等待买家复验'), h('p', {}, '这是演示订单，可以替演示买家完成签收，看看收益如何结算到你的钱包。')),
      btn('演示：买家签收', async () => { await api('orders/' + o.id + '/demo-accept', {}); toast('演示买家已签收，收益已结算'); reload() }, { kind: 'primary' }))
  }
  if (o.status === 'completed') {
    return h('div', { class: 'callout' }, h('div', {}, h('b', {}, o.side === 'buy' ? '订单已完成' : '收益已结算'), h('p', {}, o.side === 'buy' ? '觉得有帮助？之后的版本会根据使用反馈持续改进。' : money(o.price) + ' 已结算到你的钱包。')),
      o.side === 'buy' ? h('a', { class: 'btn small', href: '#/market/discover' }, '继续逛逛') : h('a', { class: 'btn small', href: '#/me/wallet' }, '查看钱包'))
  }
  return h('div')
}

function refund(o) {
  return dialog(close => {
    const why = autosize(h('textarea', { placeholder: '比如：建议没有考虑到我们是 B2C 产品', maxlength: '300' }))
    setTimeout(() => why.focus(), 30)
    return h('div', { class: 'dlg' }, h('h2', {}, '拒收并退款'), h('p', { class: 'muted' }, money(o.price) + ' 会从托管退回你的钱包。退款原因会告诉作者，帮助能力改进。'),
      h('label', { class: 'field' }, h('span', {}, '退款原因'), why),
      h('footer', {}, btn('取消', () => close(), { kind: 'quiet' }), btn('确认退款', async () => {
        await api('orders/' + o.id + '/refund', { reason: why.value }); close(); toast('已退款，托管款退回钱包'); reload()
      }, { kind: 'danger' })))
  })
}

async function deliver(o) {
  const { text } = await api('orders/' + o.id + '/draft')
  return dialog(close => {
    const ta = autosize(h('textarea', { value: text, maxlength: '2000' }))
    return h('div', { class: 'dlg' }, h('h2', {}, '交付给买家'),
      h('p', { class: 'muted' }, onlineDemo ? '草稿由演示服务器根据能力内容生成。请核对内容，只提交虚构资料。' : '草稿由本机规则按你的能力内容生成。请读一遍，改成你真正会给的建议，再发出。'),
      h('p', {}, h('b', {}, '买家的问题　'), o.problem),
      h('label', { class: 'field' }, h('span', {}, '交付内容'), ta),
      h('footer', {}, btn('取消', () => close(), { kind: 'quiet' }), btn('交付', async () => {
        await api('orders/' + o.id + '/deliver', { text: ta.value }); close(); toast('已交付，等待买家复验'); reload()
      }, { kind: 'primary' })))
  })
}

async function exportReceipt(o) {
  if (!await confirmBox('导出到这台电脑？', '文件含本单的问题、交付内容与复验用的随机盐，请仅保存在可信位置。', { ok: '导出凭证' })) return
  const data = await api('orders/' + o.id + '/receipt')
  const link = h('a', { download: 'praxis-' + o.id + '.json',
    href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })) })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
