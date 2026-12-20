// 订单（合约托管）、订单详情（时间线、验收、退款、核验合约、导出回执）与链上记录。
import { h, btn, svg, toast, money, MEC, kind, dialog } from '../ui.js'
import { api } from '../api.js'
import { hosted } from '../demo.js'
import { t, en, locale } from '../i18n.js'
import { sampleView } from '../samples.js'
import { download } from './skill.js'
import { liveOrder, orderLookup } from './me-order.js'
import { meTag } from './me-wallet.js'
import { perUse, resultView } from './call.js'

const executionHost = () => hosted ? t('on the server', '服务器') : t('locally', '本机')
export const STATUS = {
  get unpaid() { return t('Awaiting payment', '待付款') },
  get running() { return t('Awaiting delivery', '待交付') },
  get escrow() { return t('In escrow', '托管中') },
  get delivered() { return t('Awaiting review', '待验收') },
  get completed() { return t('Completed', '已完成') },
  get refunded() { return t('Refunded', '已退款') }
}
export const statusChip = s => h('span', { class: 'chip ' + s }, STATUS[s] || s)
const when = iso => new Date(iso).toLocaleString(locale, { month: en ? 'short' : 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const short = hash => hash ? hash.slice(0, 8) + '…' + hash.slice(-6) : '—'
const refresh = () => window.dispatchEvent(new Event('praxis:refresh'))
function left(deadline) {
  const ms = Date.parse(deadline) - Date.now()
  if (ms <= 0) return t('0 min', '已到期')
  const hrs = Math.floor(ms / 3600_000), mins = Math.floor(ms % 3600_000 / 60_000)
  if (en) return (hrs ? hrs + 'h ' : '') + (hrs || mins ? mins + 'm' : 'less than a minute')
  return (hrs ? hrs + ' 小时 ' : '') + mins + ' 分钟'
}

// 交易库中的时间线是原始回执的一部分。仅翻译内置事件，退款理由按买家原文显示。
const EVENTS = {
  '买家确认报价，本机额度进入托管': 'The buyer approved the quote and placed credits in escrow.',
  '买方 Agent 已交接任务': 'The buyer submitted the task.',
  '已核验本单 Skill 版本和执行回执，等待买家验收': 'The skill version and execution receipt were verified.',
  '买家已签收，托管额度已结算给作者': 'The buyer confirmed and paid the author.',
  '本机托管额度已退回买家': 'The credits were refunded to the buyer.',
  '验收期限内买家未拒收，托管额度已结算给作者': 'The review period ended and the author was paid.',
  '文件已交付，合约登记交付摘要，24 小时验收期开始': 'File delivered. The contract recorded the delivery hash and started the 24-hour review period.',
  '买家确认收货，合约放款给卖家': 'The buyer confirmed receipt. The contract paid the seller.',
  '验收期满买家未退款，合约将托管款结算给卖家': 'The review period ended without a refund. The contract paid the seller.'
}
const REFUND = '买家申请退款，合约全额退回托管款'
function eventLabel(text) {
  if (!en) return text
  const payment = /^买家付款，合约托管 (\d+\.\d{2}) 测试 MEC$/.exec(text)
  if (payment) return 'The buyer paid ' + payment[1] + ' ' + MEC + ' into escrow.'
  if (text === REFUND || text.startsWith(REFUND + '：')) {
    const reason = text.slice(REFUND.length + 1)
    return 'The buyer requested and received a full refund.' + (reason ? ' “' + reason + '”' : '')
  }
  return EVENTS[text] ?? text
}

export async function orders() {
  const list = await api('skill-orders')
  const title = t('Orders', '订单')
  document.title = title + ' · Praxis'
  const bought = list.filter(o => o.side === 'buy'), sold = list.filter(o => o.side === 'sell')
  const section = (title, items, empty) => h('section', {}, h('h2', {}, title),
    items.length ? h('div', { class: 'list' }, items.map(row)) : h('div', { class: 'empty' }, h('p', {}, empty)))
  return h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, title),
      h('p', { class: 'muted' }, t('Open a testnet order to check the contract. Simulated credits are tracked separately.', '打开测试网订单可查询合约和每笔交易。模拟额度独立记账。'))),
      btn(t('Sync testnet orders', '同步测试网订单'), async () => {
        const { updated, failed } = await api('skill-orders/me-sync', {})
        toast(failed ? t('Some records are still being indexed. Check the original orders.', '部分订单暂未核实，请稍后刷新原单。') : t('Updated orders · ', '已核验订单 · ') + updated, failed ? 'error' : '')
        refresh()
      })),
    section(t('Purchases', '我买的'), bought, t('No purchases yet.', '还没有购买。')),
    section(t('Sales', '我卖的'), sold, t('No sales yet.', '还没有卖出。')))
}

function row(o) {
  const item = sampleView(o.item)
  const remaining = o.status === 'delivered' ? left(o.escrow.deadline) : ''
  return h('a', { class: 'item', href: '#/order/' + o.id },
    h('span', { class: 'badge' }, o.call ? perUse(o.call) : kind(item.file.name)),
    h('div', { class: 'grow' }, h('div', { class: 'title' }, item.title, o.me ? meTag() : h('span', { class: 'tag' }, t('Simulation', '模拟'))),
      h('div', { class: 'muted' }, (o.side === 'buy' ? t('From ', '卖家 ') + (item.authorName ?? item.author) : t('Buyer', '买家')) + ' · ' + when(o.createdAt) +
        (remaining ? ' · ' + t(remaining + ' left to review', '验收剩余 ' + remaining) : ''))),
    statusChip(o.status),
    h('span', { class: 'price' }, money(o.price), h('small', {}, MEC)))
}

function reviewNotice(o, buyer) {
  const remaining = left(o.escrow.deadline)
  return buyer
    ? t('Your file is ready. You have ' + remaining + ' to confirm receipt or request a full refund. After that, the contract pays the seller automatically.',
      '文件已交付。请在 ' + remaining + ' 内确认收货或申请退款，期满未处理合约自动结算给卖家。')
    : t('The buyer has ' + remaining + ' left to review the file. If they don’t request a refund, the contract pays you automatically.',
      '买家验收中，剩余 ' + remaining + '。期满未退款，合约自动结算给你。')
}

export async function order(id) {
  const o = await api('skill-orders/' + id)
  if (o.me) return liveOrder(o, statusChip)
  const item = sampleView(o.item)
  document.title = item.title + ' · ' + t('Order', '订单')
  const buyer = o.side === 'buy'
  const result = h('div', { 'aria-live': 'polite' })
  const actions = []
  const expired = !!o.call && Date.now() >= Date.parse(o.escrow.deadline)
  if (o.call && ['escrow', 'delivered'].includes(o.status)) {
    if (expired) actions.push(btn(t('Settle expired order', '按到期规则结算'), async () => {
      await api('orders/' + id + '/settle-expired', { confirmed: true })
      refresh()
    }, { kind: 'primary' }))
    else if (o.status === 'escrow' && buyer) {
      if (!o.agent) actions.push(btn(t('Retry delivery', '重试原单交付'), async () => {
        await api('orders/' + id + '/dispatch', {})
        refresh()
      }, { kind: 'primary' }))
      actions.push(btn(t('Request refund', '申请退款'), () => refund(o)))
    }
  }
  if (!o.call && buyer && o.status !== 'refunded') actions.push(btn(t('Download file', '下载文件'), () => download(o.item.skillId), { icon: 'down' }))
  if (buyer && o.status === 'delivered' && !expired) {
    actions.push(btn(t('Confirm receipt and pay seller', '确认收货，放款给卖家'), async () => {
      await api('skill-orders/' + o.id + '/accept', o.call ? { confirmed: true, reportHash: o.delivery.hash,
        receipt: o.delivery.receipt } : { confirmed: true, report: o.delivery.hash })
      toast(t('Receipt confirmed. The seller has been paid.', '已确认，合约放款给卖家')); refresh()
    }, { kind: 'primary' }))
    actions.push(btn(t('Request refund', '申请退款'), () => refund(o), { kind: 'quiet' }))
  }
  const verify = btn(t('Verify contract', '核验合约'), async () => {
    const v = await api('skill-orders/' + o.id + '/verify')
    result.replaceChildren(h('div', { class: 'verified' },
      h('div', { class: 'title' }, svg('check'), t('Contract replay matched', '合约重放一致')),
      v.releaseVerified ? h('p', {}, v.executionVerified ? t('Release and execution signatures verified.', '上架与执行签名均已核验。')
        : t('Release signature verified. No execution receipt yet.', '上架签名已核验，尚无执行回执。')) : null,
      h('ol', { class: 'steps' }, v.steps.map(s => h('li', {}, s))),
      h('dl', { class: 'kv' },
        h('dt', {}, t('Contract status', '合约状态')), h('dd', {}, v.state.phase),
        h('dt', {}, t('Recipient', '收款方')), h('dd', { class: 'mono' }, v.recipient || t('Still in escrow', '仍在托管')),
        h('dt', {}, t('Wasm hash', 'Wasm 指纹')), h('dd', { class: 'mono' }, short(v.wasmSha256) + (v.deployed ? t(' (matches testnet code 199)', '（与测试网 code 199 一致）') : '')))))
  })
  const exportReceipt = btn(t('Export receipt', '导出回执'), async () => {
    if (o.call && !confirm(t('The local receipt includes the submitted facts and result. Save it privately?', '本机回执包含提交条件和结果正文。确认保存到私人设备？'))) return
    const doc = await api('skill-orders/' + o.id + '/receipt')
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }))
    const a = h('a', { href: url, download: 'praxis-order-' + o.id.slice(0, 8) + '.json' })
    document.body.append(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    toast(t('Verify offline with npm run me:verify -- <file>', '回执可用 npm run me:verify -- <文件> 离线重放'))
  }, { kind: 'quiet' })
  return h('div', { class: 'page' },
    h('a', { class: 'crumb', href: '#/orders' }, t('← Orders', '← 订单')),
    h('div', { class: 'detail' },
      h('article', { class: 'detail-main' },
        h('div', { class: 'row' }, statusChip(o.status), h('span', { class: 'muted' }, buyer ? t('Purchase', '我买的') : t('Sale', '我卖的'))),
        h('h1', {}, h('a', { href: '#/skill/' + o.item.skillId }, item.title)),
        h('p', { class: 'muted' }, (buyer ? t('Sold by ', '卖家 ') + (item.authorName ?? item.author) : t('Buyer', '买家')) + ' · ' + money(o.price) + ' ' + MEC),
        o.call ? [resultView(o), o.status === 'escrow' ? h('p', { class: 'notice' },
          t('Awaiting execution. You may refund before delivery.', '托管款尚未结算，交付前可退款。')) : null,
          o.status === 'delivered' ? h('p', { class: 'notice' }, expired ? t('The review period ended. Settle to pay the author.', '验收已到期，结算后放款给作者。')
            : t('Confirm or refund within ' + left(o.escrow.deadline) + '. The seller can collect after the deadline.',
              '验收剩余 ' + left(o.escrow.deadline) + '，到期前可确认或退款，到期后可结算给作者。')) : null]
          : o.status === 'delivered' ? h('p', { class: 'notice' }, reviewNotice(o, buyer)) : null,
        actions.length ? h('div', { class: 'row wrap' }, actions) : null,
        h('div', { class: 'block' }, h('h2', {}, t('Contract history', '合约记录')),
          h('ol', { class: 'timeline' }, o.events.map(e => h('li', {},
            h('span', { class: 'muted' }, when(e.at)), h('span', { class: 'grow' }, eventLabel(e.text)),
            e.amount ? h('b', { class: e.amount > 0 ? 'plus' : 'minus' }, (e.amount > 0 ? '+' : '') + money(e.amount)) : null))))),
      h('aside', { class: 'rail' },
        h('div', { class: 'card buy' },
          h('h3', {}, t('Simulated escrow receipt', '模拟托管凭证')),
          h('dl', { class: 'kv' },
            h('dt', {}, t('Execution', '执行环境')), h('dd', {}, t('Simulated ' + executionHost() + '. No transaction was sent to ', executionHost() + '模拟执行，未广播到 ') + o.escrow.chain),
            h('dt', {}, t('Contract phase', '合约阶段')), h('dd', {}, o.escrow.phase),
            h('dt', {}, t('Version ID', '版本凭证')), h('dd', { class: 'mono' }, short(o.item.passport)),
            o.call ? [h('dt', {}, t('Build', '编译版本')), h('dd', { class: 'mono' }, short(o.call.build)),
              h('dt', {}, t('Uses left', '剩余次数')), h('dd', {}, o.pack?.remaining ?? o.escrow.remaining),
              h('dt', {}, t('Execution receipt', '执行回执')), h('dd', { class: 'mono' }, short(o.delivery?.receipt))]
              : [h('dt', {}, t('File hash', '文件指纹')), h('dd', { class: 'mono' }, short(o.item.file.sha256))],
            h('dt', {}, t('Delivery hash', '交付摘要')), h('dd', { class: 'mono' }, short(o.delivery?.hash)),
            o.status === 'delivered' ? [h('dt', {}, t('Review deadline', '验收截止')), h('dd', {}, when(o.escrow.deadline))] : null),
          h('div', { class: 'row wrap' }, verify, o.call && o.status === 'refunded' ? null : exportReceipt),
          result,
          h('a', { class: 'link', href: '#/chain' }, t('View testnet deployment →', '查看测试网部署记录 →'))))))
}

function refund(o) {
  return dialog(close => {
    const amount = money(o.price) + ' ' + MEC
    const reason = h('textarea', { rows: 3, maxlength: 300, 'aria-label': t('Reason for refund', '退款原因'), placeholder: o.call ? t('At least 2 characters. Avoid sensitive details.', '请填写至少 2 字的脱敏原因。') : t('Optional. What didn’t meet your expectations?', '可选，比如：内容与简介不符') })
    return h('div', { class: 'dlg' }, h('h2', {}, t('Request refund', '申请退款')),
      h('p', { class: 'muted' }, o.call ? t('Refund ' + amount + ' and close this order?', '将 ' + amount + ' 退回余额，并关闭本单？') : t('The contract will return the full ' + amount + ' to your balance. You’ll lose download access to this file.', '合约会把 ' + amount + ' 全额退回你的余额，之后不能再下载这份文件。')),
      reason,
      h('footer', {}, btn(t('Cancel', '取消'), () => close(), { kind: 'quiet' }), btn(t('Confirm refund', '确认退款'), async () => {
        if (o.call && reason.value.trim().length < 2) {
          reason.setCustomValidity(t('Enter at least 2 characters.', '请填写至少 2 字的原因。'))
          reason.reportValidity()
          reason.setCustomValidity('')
          return
        }
        await api('skill-orders/' + o.id + '/refund', { reason: reason.value })
        close(); toast(t('Refund issued', '已退款')); refresh()
      }, { kind: 'danger' })))
  })
}

const STEPS = {
  '上传合约代码 code 199': 'Uploaded contract code 199',
  '创建合约实例（无管理员，不可升级）': 'Created the contract with no admin or upgrade path',
  'publish 登记版本，价格 0.35 MEC': 'publish · Registered the version at 0.35 MEC',
  '订单一 buy：0.35 MEC 进入托管': 'Order 1 · buy · Placed 0.35 MEC in escrow',
  '订单一 claim：单次许可 1 → 0': 'Order 1 · claim · Used the single-use license (1 → 0)',
  '订单一 deliver：登记交付摘要': 'Order 1 · deliver · Recorded the delivery hash',
  '订单一 accept：放款给作者': 'Order 1 · accept · Released payment to the author',
  '订单二 buy：0.35 MEC 进入托管': 'Order 2 · buy · Placed 0.35 MEC in escrow',
  '订单二 refund：全额退回买家': 'Order 2 · refund · Refunded the buyer in full'
}
const SIGNERS = { 作者: 'author', 买家: 'buyer' }

function transaction(tx) {
  const step = en ? STEPS[tx.step] ?? tx.step : tx.step
  const signer = en ? SIGNERS[tx.signer] ?? tx.signer : tx.signer
  const details = t('Block ' + tx.height + ' · Signed by the ' + signer, '高度 ' + tx.height + ' · ' + signer + '签名')
  return h('div', { class: 'item' },
    h('div', { class: 'grow' }, h('div', { class: 'title' }, step), h('div', { class: 'muted mono' }, short(tx.hash) + ' · ' + details)),
    h('a', { class: 'btn quiet', href: tx.url, target: '_blank', rel: 'noopener noreferrer' }, t('View', '查看')))
}

export async function chain() {
  const [c, orders] = await Promise.all([api('chain'), api('skill-orders')])
  const live = orders.filter(o => o.me)
  document.title = t('Testnet activity', '链上记录') + ' · Praxis'
  const same = c.local.wasmSha256 === c.contract.checksum
  const network = t('Meta Earth testnet', c.name) + ' ' + c.network
  return h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Meta Earth Network'), h('h1', {}, t('Testnet escrow contract', '链上托管合约')),
      h('p', { class: 'muted' }, t('Praxis deployed escrow v' + c.contract.version + ' on the ' + network + '. File purchases signed with a wallet use the standard contract. Simulated orders use separate credits and are never broadcast to the testnet.',
        'Praxis 托管合约 v' + c.contract.version + ' 已部署到 ' + network + '。签名购买文件使用普通订单合约。模拟订单使用独立额度，不会广播到测试网。')))),
    live.length ? h('section', {}, h('h2', {}, t('My testnet orders', '我的测试网订单')), h('div', { class: 'list' }, live.map(row))) : null,
    orderLookup(statusChip, c.examples, c.skillExample),
    h('div', { class: 'stats' },
      h('div', {}, h('b', {}, c.contract.codeId), h('span', {}, 'Code ID')),
      h('div', {}, h('b', {}, c.transactions.length), h('span', {}, t('Historical deployment records', '历史部署与交易记录'))),
      h('div', {}, h('b', {}, same ? t('Match', '一致') : t('Mismatch', '不一致')), h('span', {}, t('App and testnet Wasm', '应用 Wasm 与链上代码')))),
    h('section', {}, h('h2', {}, t('Deployment details', '部署信息')),
      h('div', { class: 'card pad' }, h('dl', { class: 'kv wide' },
        h('dt', {}, t('Network', '网络')), h('dd', {}, c.network + ' · ' + c.unit),
        h('dt', {}, t('On-chain checksum', '链上代码校验值')), h('dd', { class: 'mono' }, c.contract.checksum),
        h('dt', {}, t('App Wasm hash', '应用执行的 Wasm')), h('dd', { class: 'mono' }, c.local.wasmSha256),
        h('dt', {}, t('Standard contract', '普通订单合约')), h('dd', { class: 'mono' }, c.contract.plain),
        h('dt', {}, t('Skill contract', 'Skill 订单合约')), h('dd', { class: 'mono' }, c.contract.skill),
        h('dt', {}, t('Admin', '管理员')), h('dd', {}, t('None (no upgrades)', '无（不可升级）'))))),
    h('section', {}, h('h2', {}, t('Initial deployment and earlier 0.35 test MEC orders', '首次部署与早期 0.35 测试 MEC 订单')),
      h('div', { class: 'list' }, c.transactions.map(transaction))),
    h('p', { class: 'hint' }, t('These historical transactions were signed with med. Check individual purchases in Orders. The contract verifies delivery hashes and settlement. It cannot assess file quality.',
      '上表为项目负责人曾用 med 签名的测试网交易。每笔新购买的记录请在订单页查看。合约核验交付摘要和结算，不评判文件质量。')))
}
