// 首页：问候与采访入口（我的个人 Agent）→ 网络概况与我的位置 → 能力推荐 → 今日动态 → 网络动态
import { onlineDemo, demoNotice, eventLabel } from '../demo.js'
import { h, btn, svg, sample, section, when, money } from '../ui.js'
import { api } from '../api.js'
import { discoveryCard, capRow, interviewRow, starter, itemCard } from './parts.js'
import { personalPanel } from './personal.js'

function greet() {
  const hr = new Date().getHours()
  return hr < 6 ? '夜深了' : hr < 11 ? '早上好' : hr < 14 ? '中午好' : hr < 19 ? '下午好' : '晚上好'
}

export default async function home() {
  const d = await api('home')
  const reload = () => window.dispatchEvent(new Event('praxis:refresh'))
  const page = h('div', { class: 'page wide', 'data-title': '首页' })
  const g = d.growth, n = d.network

  // ───── 问候 + 采访入口（像和 Claude 开始一段对话） ─────
  const status = [
    [d.agent.online ? 'dot' : 'dot off', d.agent.online ? '草稿箱已连接' + (d.agent.count ? ' · ' + d.agent.count + ' 份经验待补充' : '') : d.personal.drafts ? '草稿箱未连接' : 'Agent 草稿已关闭'],
    ['dot warn', (onlineDemo ? '演示身份 ' : '本机身份 ') + n.identity.slice(0, 18) + '…'],
  ]
  page.append(h('section', { class: 'welcome' },
    h('span', { class: 'brand-mark mark', 'aria-hidden': 'true' }),
    h('h1', {}, greet() + (d.name ? '，' + d.name : '')),
    h('p', { class: 'lead' }, '我会像一位研究员那样采访你，把「说不太清、但确实知道」的判断，整理成可验证、可交易的能力。'),
    onlineDemo ? demoNotice() : personalPanel(d.personal),
    starter({ question: g.total ? '今天想聊哪一段经验？' : '最近一次让你觉得「这件事我有把握」的判断，是什么事？' }),
    h('nav', { class: 'quick', 'aria-label': '快捷入口' },
      h('a', { href: onlineDemo ? '#/intel/memory' : '#/intel/extract' }, svg('brain'), '从资料里发现经验'),
      h('a', { href: '#/intel/calibrate' }, svg('shield'), '校准我的能力'),
      h('a', { href: '#/market/discover' }, svg('market'), '逛能力市场'),
      h('a', { href: '#/me/wallet' }, svg('wallet'), '我的钱包')),
    h('div', { class: 'agent-line' }, status.map(([cls, t]) => h('span', {}, h('i', { class: cls }), t)), !onlineDemo && h('a', { href: '#/me/agent' }, 'Agent 授权'))))

  // ───── Praxis 网络 + 我的位置 ─────
  page.append(h('section', { class: 'network' },
    h('div', {},
      h('h2', {}, '个人智能能力交易网络'),
      h('p', {}, onlineDemo ? '和其他演示账号按次交易。订单锁定购买时的版本，验收后作者获得演示额度。' : '和其他账号按次交易。订单锁定购买时的版本，签收后本机额度才会结算给作者。'),
      h('p', {}, sample(onlineDemo ? '示例 + 演示账号数据' : '示例 + 本机数据'), ' ', h('span', { class: 'note' }, onlineDemo ? '未上链 · 模拟结算' : '凭证待上链 · 模拟结算'))),
    h('div', { class: 'net-stats' },
      h('div', {}, h('b', {}, n.listed), h('span', {}, '在售能力')),
      h('div', {}, h('b', {}, n.authors), h('span', {}, '能力作者')),
      h('div', {}, h('b', {}, n.trades), h('span', {}, '累计成交')),
      h('div', {}, h('b', {}, n.checks), h('span', {}, '新场景校准')))))
  page.append(h('div', { class: 'position' },
    h('a', { href: '#/me/wallet' }, h('b', {}, money(d.wallet.balance).replace(' 测试 MEC', '')), h('span', {}, '余额 · 测试 MEC')),
    h('a', { href: '#/mine/published' }, h('b', {}, n.pending), h('span', {}, '我在售的能力')),
    h('a', { href: d.orders.toDeliver ? '#/orders/sold' : '#/orders/bought' }, h('b', {}, d.orders.pending), h('span', {}, '待我处理的订单')),
    h('a', { href: '#/intel/calibrate' }, h('b', {}, (g.verified + g.published) + '/' + g.total), h('span', {}, '已验证 / 全部能力'))))

  // ───── 能力推荐 ─────
  if (d.recommend.length) page.append(section('能力推荐', h('a', { href: '#/market/discover' }, '全部能力'), h('div', { class: 'pp-grid' }, d.recommend.map(itemCard))))

  // ───── 今日动态 ─────
  const today = []
  if (d.discovery.length) today.push(...d.discovery.map(x => discoveryCard(x, { onChange: reload })))
  const pending = [...d.ongoing.map(i => interviewRow(i)), ...d.toConfirm.map(capRow)]
  if (d.orders.pending) pending.unshift(h('a', { class: 'item', href: d.orders.toDeliver ? '#/orders/sold' : '#/orders/bought' }, h('span', { class: 'icon' }, svg('orders')),
    h('div', { class: 'grow' }, h('div', { class: 'title' }, d.orders.pending + ' 笔订单等你处理'), h('div', { class: 'sub' }, '复验作者的交付，或给买家交付。')), h('span', { class: 'chev' }, svg('chev'))))
  if (d.agent.online && d.agent.count) pending.push(h('a', { class: 'item', href: '#/intel/experience' }, h('span', { class: 'icon' }, svg('agent')),
    h('div', { class: 'grow' }, h('div', { class: 'title' }, 'Personal Agent 提交了 ' + d.agent.count + ' 份经验'), h('div', { class: 'sub' }, '补充一次简短采访，就能整理成完整的能力。')), h('span', { class: 'chev' }, svg('chev'))))
  if (pending.length) today.push(h('div', { class: 'list' }, pending))
  if (today.length) page.append(section('今日动态', d.discoveryCount > d.discovery.length ? h('a', { href: '#/intel/extract' }, '还有 ' + (d.discoveryCount - d.discovery.length) + ' 条发现') : null,
    ...today.flatMap(x => [x, h('br')]).slice(0, -1)))

  // ───── 网络动态 ─────
  if (n.feed.length) page.append(section('网络动态', h('span', { class: 'note' }, onlineDemo ? '未上链 · 模拟结算' : '凭证待上链 · 模拟结算'),
    h('div', { class: 'list ticker' }, n.feed.map(f => h('div', { class: 'row' },
      h('span', { class: 't' }, when(f.at)),
      h('span', {}, h('b', {}, f.title), ' · ', eventLabel(f.text), ' ', f.sample ? sample() : null),
      h('span', { class: 'hash' }, '#' + f.tx.slice(0, 8)),
      h('span', { class: 'amt' }, money(f.amount).replace(' 测试 MEC', '')))))))
  return page
}
