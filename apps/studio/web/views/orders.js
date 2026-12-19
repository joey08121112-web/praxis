// 订单（合约托管）、订单详情（时间线、验收、退款、核验合约、导出回执）与链上记录。
import { h, btn, svg, toast, money, MEC, kind, dialog } from '../ui.js'
import { api } from '../api.js'
import { onlineDemo } from '../demo.js'
import { download } from './skill.js'

const executionHost = onlineDemo ? '演示服务器' : '本机'
export const STATUS = { escrow: '托管中', delivered: '待验收', completed: '已完成', refunded: '已退款' }
export const statusChip = s => h('span', { class: 'chip ' + s }, STATUS[s] || s)
const when = iso => new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const short = hash => hash ? hash.slice(0, 8) + '…' + hash.slice(-6) : '—'
const refresh = () => window.dispatchEvent(new Event('praxis:refresh'))
function left(deadline) {
  const ms = Date.parse(deadline) - Date.now()
  if (ms <= 0) return '已到期'
  const hrs = Math.floor(ms / 3600_000), mins = Math.floor(ms % 3600_000 / 60_000)
  return (hrs ? hrs + ' 小时 ' : '') + mins + ' 分钟'
}

export async function orders() {
  const list = await api('skill-orders')
  document.title = '订单 · Praxis'
  const bought = list.filter(o => o.side === 'buy'), sold = list.filter(o => o.side === 'sell')
  const section = (title, items, empty) => h('section', {}, h('h2', {}, title),
    items.length ? h('div', { class: 'list' }, items.map(row)) : h('div', { class: 'empty' }, h('p', {}, empty)))
  return h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, '订单'),
      h('p', { class: 'muted' }, '每一笔都经 Praxis 按次交易合约托管：付款锁在合约里，买家验收或期满后才结算给卖家。'))),
    section('我买的', bought, '还没有购买。'),
    section('我卖的', sold, '还没有卖出。'))
}

function row(o) {
  return h('a', { class: 'item', href: '#/order/' + o.id },
    h('span', { class: 'badge' }, kind(o.item.file.name)),
    h('div', { class: 'grow' }, h('div', { class: 'title' }, o.item.title),
      h('div', { class: 'muted' }, (o.side === 'buy' ? '卖家 ' + o.item.author : '买家') + ' · ' + when(o.createdAt) +
        (o.status === 'delivered' ? ' · 验收剩余 ' + left(o.escrow.deadline) : ''))),
    statusChip(o.status),
    h('span', { class: 'price' }, money(o.price), h('small', {}, MEC)))
}

export async function order(id) {
  const o = await api('skill-orders/' + id)
  document.title = o.item.title + ' · 订单'
  const buyer = o.side === 'buy'
  const result = h('div')
  const actions = []
  if (buyer && o.status !== 'refunded') actions.push(btn('下载文件', () => download(o.item.skillId), { icon: 'down' }))
  if (buyer && o.status === 'delivered') {
    actions.push(btn('确认收货，放款给卖家', async () => {
      await api('skill-orders/' + o.id + '/accept', { confirmed: true, report: o.delivery.hash })
      toast('已确认，合约放款给卖家'); refresh()
    }, { kind: 'primary' }))
    actions.push(btn('申请退款', () => refund(o), { kind: 'quiet' }))
  }
  const verify = btn('核验合约', async () => {
    const v = await api('skill-orders/' + o.id + '/verify')
    result.replaceChildren(h('div', { class: 'verified' },
      h('div', { class: 'title' }, svg('check'), '合约重放一致'),
      h('ol', { class: 'steps' }, v.steps.map(s => h('li', {}, s))),
      h('dl', { class: 'kv' },
        h('dt', {}, '合约状态'), h('dd', {}, v.state.phase),
        h('dt', {}, '收款方'), h('dd', { class: 'mono' }, v.recipient || '仍在托管'),
        h('dt', {}, 'Wasm 指纹'), h('dd', { class: 'mono' }, short(v.wasmSha256) + (v.deployed ? '（与测试网 code 199 一致）' : '')))))
  })
  const exportReceipt = btn('导出回执', async () => {
    const doc = await api('skill-orders/' + o.id + '/receipt')
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }))
    const a = h('a', { href: url, download: 'praxis-order-' + o.id.slice(0, 8) + '.json' })
    document.body.append(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    toast('回执可用 npm run me:verify -- <文件> 离线重放')
  }, { kind: 'quiet' })
  return h('div', { class: 'page' },
    h('a', { class: 'crumb', href: '#/orders' }, '← 订单'),
    h('div', { class: 'detail' },
      h('article', { class: 'detail-main' },
        h('div', { class: 'row' }, statusChip(o.status), h('span', { class: 'muted' }, buyer ? '我买的' : '我卖的')),
        h('h1', {}, h('a', { href: '#/skill/' + o.item.skillId }, o.item.title)),
        h('p', { class: 'muted' }, (buyer ? '卖家 ' + o.item.author : '买家') + ' · ' + money(o.price) + ' ' + MEC),
        o.status === 'delivered' ? h('p', { class: 'notice' }, buyer
          ? '文件已交付。请在 ' + left(o.escrow.deadline) + ' 内确认收货或申请退款，期满未处理合约自动结算给卖家。'
          : '买家验收中，剩余 ' + left(o.escrow.deadline) + '。期满未退款，合约自动结算给你。') : null,
        actions.length ? h('div', { class: 'row wrap' }, actions) : null,
        h('div', { class: 'block' }, h('h2', {}, '合约记录'),
          h('ol', { class: 'timeline' }, o.events.map(e => h('li', {},
            h('span', { class: 'muted' }, when(e.at)), h('span', { class: 'grow' }, e.text),
            e.amount ? h('b', { class: e.amount > 0 ? 'plus' : 'minus' }, (e.amount > 0 ? '+' : '') + money(e.amount)) : null))))),
      h('aside', { class: 'rail' },
        h('div', { class: 'card buy' },
          h('h3', {}, '模拟托管凭证'),
          h('dl', { class: 'kv' },
            h('dt', {}, '执行环境'), h('dd', {}, executionHost + '模拟执行，未广播到 ' + o.escrow.chain),
            h('dt', {}, '合约阶段'), h('dd', {}, o.escrow.phase),
            h('dt', {}, '版本凭证'), h('dd', { class: 'mono' }, short(o.item.passport)),
            h('dt', {}, '文件指纹'), h('dd', { class: 'mono' }, short(o.item.file.sha256)),
            h('dt', {}, '交付摘要'), h('dd', { class: 'mono' }, short(o.delivery?.hash)),
            o.status === 'delivered' ? [h('dt', {}, '验收截止'), h('dd', {}, when(o.escrow.deadline))] : null),
          h('div', { class: 'row wrap' }, verify, exportReceipt),
          result,
          h('a', { class: 'link', href: '#/chain' }, '查看测试网部署记录 →')))))
}

function refund(o) {
  return dialog(close => {
    const reason = h('textarea', { rows: 3, maxlength: 300, 'aria-label': '退款原因', placeholder: '可选，比如：内容与简介不符' })
    return h('div', { class: 'dlg' }, h('h2', {}, '申请退款'),
      h('p', { class: 'muted' }, '合约会把 ' + money(o.price) + ' ' + MEC + ' 全额退回你的余额，之后不能再下载这份文件。'),
      reason,
      h('footer', {}, btn('取消', () => close(), { kind: 'quiet' }), btn('确认退款', async () => {
        await api('skill-orders/' + o.id + '/refund', { reason: reason.value })
        close(); toast('已退款'); refresh()
      }, { kind: 'danger' })))
  })
}

export async function chain() {
  const c = await api('chain')
  document.title = '链上记录 · Praxis'
  const same = c.local.wasmSha256 === c.contract.checksum
  return h('div', { class: 'page' },
    h('div', { class: 'head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Meta Earth Network'), h('h1', {}, '链上托管合约'),
      h('p', { class: 'muted' }, 'Praxis 按次交易合约 v' + c.contract.version + ' 已部署到 ' + c.name + ' ' + c.network + '。应用内订单由' + executionHost + '执行同一份合约代码，不会广播到测试网。'))),
    h('div', { class: 'stats' },
      h('div', {}, h('b', {}, c.contract.codeId), h('span', {}, 'Code ID')),
      h('div', {}, h('b', {}, c.transactions.length), h('span', {}, '已上链交易')),
      h('div', {}, h('b', {}, same ? '一致' : '不一致'), h('span', {}, '应用 Wasm 与链上代码'))),
    h('section', {}, h('h2', {}, '部署信息'),
      h('div', { class: 'card pad' }, h('dl', { class: 'kv wide' },
        h('dt', {}, '网络'), h('dd', {}, c.network + ' · ' + c.unit),
        h('dt', {}, '链上代码校验值'), h('dd', { class: 'mono' }, c.contract.checksum),
        h('dt', {}, '应用执行的 Wasm'), h('dd', { class: 'mono' }, c.local.wasmSha256),
        h('dt', {}, '普通订单合约'), h('dd', { class: 'mono' }, c.contract.plain),
        h('dt', {}, 'Skill 订单合约'), h('dd', { class: 'mono' }, c.contract.skill),
        h('dt', {}, '管理员'), h('dd', {}, '无（不可升级）')))),
    h('section', {}, h('h2', {}, '测试网交易'),
      h('div', { class: 'list' }, c.transactions.map(t => h('div', { class: 'item' },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, t.step), h('div', { class: 'muted mono' }, short(t.hash) + ' · 高度 ' + t.height + ' · ' + t.signer + '签名')),
        h('a', { class: 'btn quiet', href: t.url, target: '_blank', rel: 'noopener noreferrer' }, '查看'))))),
    h('p', { class: 'hint' }, '上表为项目负责人用 med 命令行签名的测试网交易。应用内订单仅使用测试额度。合约核验托管、版本、单次许可、交付摘要、放款和退款，不评判文件质量。'))
}
