// 能力市场：发现能力、搜索能力、购买能力
import { onlineDemo } from '../demo.js'
import { h, btn, svg, sample, section, toast, autosize, dialog, money, simulated, closed } from '../ui.js'
import { api } from '../api.js'
import { subPage } from '../nav.js'
import { quoteTerms } from './exchange.js'
import { proofPanel, buyerInputs } from './skill-sale.js'
import { itemCard, passportPanel, score } from './parts.js'

const umec = v => { const n = Number(v) / 1e8; return (n >= 0.01 ? n.toFixed(2) : n.toPrecision(2)) + ' 测试 MEC' }
async function openField() { const { url } = await api('links/field', {}); window.open(url, '_blank', 'noopener,noreferrer') }

function liveList(d, filter = () => true) {
  if (!d.fieldOnline) return h('div', { class: 'list' }, h('div', { class: 'item' }, h('span', { class: 'dot off' }), h('div', { class: 'grow' }, h('div', { class: 'sub' }, '交易台未运行。运行 npm run dev 后，这里会显示交易台中经过链上托管验证的能力。'))))
  const live = d.live.filter(filter)
  if (!live.length) return h('div', { class: 'list' }, h('div', { class: 'empty' }, h('p', {}, '交易台里暂时没有在售的能力。')))
  return h('div', { class: 'list' }, live.map(o => h('div', { class: 'item' },
    h('span', { class: 'icon' }, svg('shield')),
    h('div', { class: 'grow' }, h('div', { class: 'title' }, o.title, h('span', { class: 'chip live' }, o.reviewed ? '已通过独立评审' : '在售')),
      h('div', { class: 'sub' }, '软件可靠性 · 提交可能已经成功、但没收到回复时，该回查、补试还是停止？买家可以在模拟服务里复验建议。')),
    h('div', { class: 'price' }, umec(o.price)),
    btn('在交易台购买', openField, { small: true, icon: 'out' }))))
}

const SORTS = [['trust', '可信度'], ['trades', '成交'], ['price', '价格'], ['new', '最新']]
export async function discover() {
  const d = await api('market')
  const page = subPage('market', 'discover', { wide: true, title: '能力交易市场', lead: '每一项能力都有一份能力凭证：属于谁、哪个版本、在多少新场景里被验证过。付款进入托管，验收后才结算。' })
  const q = h('input', { type: 'search', placeholder: '用你的话描述问题，比如：客户一直说再考虑一下', 'aria-label': '搜索能力' })
  const domains = ['全部', ...new Set(d.items.map(x => x.domain))]
  let domain = '全部', sort = 'trust'
  const chips = h('div', { class: 'filters' }), sorts = h('div', { class: 'seg', role: 'group', 'aria-label': '排序' }), grid = h('div', { class: 'pp-grid' }), count = h('span', { class: 'note' })
  const rank = {
    trust: (a, b) => (b.matched / Math.max(b.checks, 1)) - (a.matched / Math.max(a.checks, 1)) || b.checks - a.checks,
    trades: (a, b) => (b.calls || 0) - (a.calls || 0), price: (a, b) => a.price - b.price,
    new: (a, b) => (b.listedAt || '').localeCompare(a.listedAt || '')
  }
  const draw = () => {
    const words = q.value.trim().split(/\s+/).filter(Boolean)
    const items = d.items.filter(x => (domain === '全部' || x.domain === domain) && (!words.length || words.some(w => (x.title + x.problem + x.method + x.signals.join('')).includes(w)))).sort((a, b) => Number(!!b.shared) - Number(!!a.shared) || rank[sort](a, b))
    chips.replaceChildren(...domains.map(x => h('button', { type: 'button', 'aria-pressed': String(x === domain), onclick: () => { domain = x; draw() } }, x)))
    sorts.replaceChildren(...SORTS.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === sort), onclick: () => { sort = k; draw() } }, l)))
    grid.replaceChildren(...(items.length ? items.map(itemCard) : [h('div', { class: 'list' }, h('div', { class: 'empty' }, h('p', {}, '没有找到。换个说法试试？')))]))
    count.replaceChildren(items.length + ' 项能力')
  }
  q.addEventListener('input', draw)
  draw()
  page.append(h('div', { class: 'market-head' }, h('div', { class: 'search' }, svg('search'), q), sorts), chips, h('br'),
    h('div', { class: 'row-actions' }, count, h('span', { class: 'note' }, '· 价格单位：测试 MEC / 次 · ', simulated())), h('br'), grid)
  if (!onlineDemo) page.append(section('交易台：链上托管验证', h('span', { class: 'note' }, '真实数据 · 模拟 umec 结算'), liveList(d),
    h('p', { class: 'note' }, h('br'), '交易台是 Praxis 的链上托管验证版：托管合约在本地重放验证，测试网只读核对。目前上架「报名超时」一个模板能力。')))
  return page
}

export async function search() {
  const d = await api('market')
  const page = subPage('market', 'search', { wide: true, lead: '用你自己的话描述遇到的问题，不需要知道专业术语。' })
  const q = h('input', { type: 'search', placeholder: '比如：客户一直说再考虑一下', 'aria-label': '搜索能力' })
  const domains = ['全部', ...new Set(d.items.map(x => x.domain)), ...(onlineDemo ? [] : ['软件可靠性'])]
  let domain = '全部'
  const filters = h('div', { class: 'filters' })
  const box = h('div')
  const words = () => q.value.trim().split(/\s+/).filter(Boolean)
  const match = (text, dom) => (domain === '全部' || dom === domain) && (!words().length || words().some(w => text.includes(w)))
  const draw = () => {
    filters.replaceChildren(...domains.map(x => h('button', { type: 'button', 'aria-pressed': String(x === domain), onclick: () => { domain = x; draw() } }, x)))
    const items = d.items.filter(x => match(x.title + x.problem + x.method + x.domain + x.signals.join(''), x.domain))
    const live = onlineDemo ? [] : d.live.filter(o => match(o.title + ' 报名 超时 重复 写入 提交', '软件可靠性'))
    box.replaceChildren(
      h('p', { class: 'note' }, '找到 ' + (items.length + live.length) + ' 项能力'), h('br'),
      items.length ? h('div', { class: 'list' }, items.map(x => h('a', { class: 'item', href: '#/market/item/' + x.id },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, x.title, x.mine ? h('span', { class: 'chip published' }, '你发布的') : h('span', { class: 'chip' }, x.domain), x.sample ? sample() : null), h('div', { class: 'sub' }, x.problem + ' ' + x.validated + '。')),
        h('div', { class: 'meta' }, '每次 ' + money(x.price), h('br'), x.rating || (x.calls + ' 次使用')), h('span', { class: 'chev' }, svg('chev'))))) : null,
      live.length ? [h('br'), liveList(d, o => live.includes(o))] : null,
      !items.length && !live.length ? h('div', { class: 'list' }, h('div', { class: 'empty' }, h('p', {}, '没有找到。换个说法试试？'))) : null)
  }
  q.addEventListener('input', draw)
  draw()
  page.append(h('div', { class: 'search' }, svg('search'), q), filters, h('br'), box)
  setTimeout(() => q.focus(), 30)
  return page
}

const FLOW = [['付款进入托管', '钱先放在托管里，作者拿不到'], ['作者交付', '针对你描述的问题给出建议'], ['你来复验', '对照能力写明的信号和适用范围'], ['签收或退款', '满意就签收结算；不满意可以拒收退款']]
export async function buy() {
  const d = await api('market')
  const page = subPage('market', 'buy', { lead: '一个账号既可以买，也可以卖。购买别人的能力时，钱先进入托管，你验收满意后才结算给作者。' })
  page.append(h('div', { class: 'stats' },
    h('div', {}, h('b', {}, money(d.balance)), h('span', {}, '可用余额 '), simulated('演示额度')),
    h('div', {}, h('b', {}, d.items.filter(x => x.buyable).length), h('span', {}, '可以购买的能力')),
    h('div', {}, h('b', {}, '托管'), h('span', {}, '付款方式')),
    h('div', {}, h('b', {}, '可退款'), h('span', {}, '验收期限内'))))
  page.append(section('购买是怎样进行的', null, h('div', { class: 'list' }, FLOW.map(([t, n], i) => h('div', { class: 'item' },
    h('span', { class: 'icon' }, String(i + 1)), h('div', { class: 'grow' }, h('div', { class: 'title' }, t), h('div', { class: 'sub' }, n)))))))
  page.append(section('可以购买的能力', h('a', { href: '#/orders/bought' }, '我购买的'), h('div', { class: 'list' }, d.items.filter(x => x.buyable).map(x => h('div', { class: 'item' },
    h('div', { class: 'grow' }, h('div', { class: 'title' }, h('a', { href: '#/market/item/' + x.id }, x.title), h('span', { class: 'chip' }, x.domain), x.sample ? sample() : null), h('div', { class: 'sub' }, x.problem)),
    h('div', { class: 'price' }, money(x.price)),
    btn(x.shared ? '询价购买' : '购买', () => purchase(x, x.shared ? d.available : d.balance), { small: true, kind: 'primary' }))))))
  page.append(h('p', { class: 'note' }, onlineDemo ? '演示额度仅用于模拟买卖，不涉及真实资金、钱包签名或链上交易。' : '演示环境使用本机的演示额度与模拟结算，不涉及真实资金、钱包签名或链上交易。'))
  return page
}

export async function item(id) {
  const d = await api('market')
  const x = d.items.find(i => i.id === id)
  if (!x) { location.hash = '#/market/discover'; return h('div') }
  const page = h('div', { class: 'page wide', 'data-title': x.title })
  page.append(h('a', { class: 'crumb', href: '#/market/discover' }, svg('back'), '能力市场'))
  const doc = h('article', { class: 'doc' },
    h('div', { class: 'titleline' }, h('div', { class: 'row-actions' }, x.mine ? h('span', { class: 'chip published' }, '你发布的') : h('span', { class: 'chip' }, x.domain), x.sample ? sample('示例能力') : null), h('span', { class: 'note' }, x.author)),
    h('h1', {}, x.title),
    h('p', { class: 'desc' }, '解决的问题：' + x.problem),
    x.terms?.skill ? proofPanel(x.terms.skill) : null,
    h('div', { class: 'fields' },
      x.signals.length ? h('div', { class: 'f' }, h('header', {}, h('h4', {}, '作者关注的关键信号')), h('ul', {}, x.signals.map(s => h('li', {}, s)))) : null,
      h('div', { class: 'f' }, h('header', {}, h('h4', {}, x.shared ? '交付方式' : '判断方式（摘要）')), h('p', {}, x.shared ? x.invocation.join(' · ') : x.method || '—'), h('p', { class: 'note' }, x.shared ? '买家只收到本单的建议。请核对交付方式和适用范围。' : '完整的判断逻辑、私有案例和规则由作者保留。')),
      h('div', { class: 'f' }, h('header', {}, h('h4', {}, '不适用的情况')), h('p', {}, x.limits)),
      h('div', { class: 'f' }, h('header', {}, h('h4', {}, '验证与反馈'), score(x.matched, x.checks)), h('p', {}, x.validated + '。' + x.calls + ' 次成交' + (x.rating ? '，' + x.rating : '') + '。')),
      h('div', { class: 'f' }, h('header', {}, h('h4', {}, '独立评审 '), closed()), h('p', { class: 'muted' }, '独立评审需要评审资格认证。认证暂未开放，目前的验证来自作者本人在新场景中的校准。'))))
  const action = x.mine
    ? [h('p', { class: 'note' }, '这是你发布的能力，不能购买自己的能力。'), h('br'), h('a', { class: 'btn primary', href: '#/capability/' + x.capId }, '管理这项能力')]
    : [btn(x.shared ? '询价购买' : '购买', () => purchase(x, x.shared ? d.available : d.balance), { kind: 'primary', large: true }), h('p', { class: 'note' }, h('br'), '可用余额 ' + money(x.shared ? d.available : d.balance) + ' ', simulated('演示额度'))]
  const rail = h('aside', { class: 'rail' },
    h('div', { class: 'panel' }, h('h4', {}, '价格'), h('p', { class: 'price balance' }, money(x.price)), h('p', { class: 'note' }, '按次 · ' + x.invocation.join(' · ')), h('br'), ...action),
    passportPanel(x.passport, { extra: [['校准', x.matched + ' / ' + x.checks + ' 一致'], ['托管', '先托管，验收后结算']] }),
    h('div', { class: 'panel' }, h('h4', {}, '交易如何保护你'), h('ul', { class: 'note' },
      h('li', {}, '付款先进入托管，你签收或验收期满前作者拿不到钱'), h('li', {}, '作者未交付，或你在验收期限内复验不满意，可以拒收退款'), h('li', {}, '签收或验收期满结算后不能再退款'))))
  page.append(h('div', { class: 'detail' }, doc, rail))
  return page
}

export async function confirmQuote(id) {
  const [q, w] = await Promise.all([api('quotes/' + id), api('wallet')])
  const page = h('div', { class: 'page', 'data-title': '确认报价' },
    h('a', { class: 'crumb', href: '#/market/discover' }, svg('back'), '能力市场'),
    h('div', { class: 'head' }, h('div', {}, h('p', { class: 'eyebrow' }, q.clientName + ' · 请求确认'), h('h1', {}, q.item.title))),
    h('article', { class: 'panel trade-quote' }, h('p', {}, q.item.problem), h('p', { class: 'note' }, q.item.limits), quoteTerms(q),
      q.orderId ? h('a', { class: 'btn primary', href: '#/order/' + q.orderId }, '查看已创建的订单') :
        q.invalid ? h('p', { class: 'muted' }, '这份报价已失效，请重新询价。') :
          btn('核对并下单', () => purchase(q.item, w.available, q), { kind: 'primary' })))
  return page
}

export async function purchase(x, balance, existing) {
  const q = existing ?? (x.shared ? await api('market/' + x.id + '/quote', { passport: x.passport.hash, maxPrice: x.price }) : null)
  const skill = q?.item.terms.skill
  return dialog(close => {
    const problem = autosize(h('textarea', { placeholder: '比如：我们的大客户连续三周说「再考虑一下」，团队想继续加推……', maxlength: '400' }))
    const ok = h('input', { type: 'checkbox' }), share = h('input', { type: 'checkbox' })
    const short = balance < x.price
    const inputs = skill ? buyerInputs(skill) : null
    if (!skill) setTimeout(() => problem.focus(), 30)
    return h('div', { class: 'dlg' }, h('h2', {}, '购买「' + x.title + '」'),
      skill ? [proofPanel(skill), h('p', {}, x.problem), h('p', { class: 'note' }, x.limits), inputs.container] :
        [h('p', { class: 'muted' }, onlineDemo ? '请只写虚构情节。共享订单的问题会发给卖家，用于本次交付。' : '描述你遇到的问题，作者会按这项能力给出针对你的建议。请不要写入姓名、联系方式等可识别信息。'),
          h('label', { class: 'field' }, h('span', {}, '你遇到的问题'), problem)],
      q ? quoteTerms(q) : h('dl', { class: 'kv' }, h('dt', {}, '价格'), h('dd', {}, money(x.price) + '（本次）'), h('dt', {}, '付款方式'), h('dd', {}, '先进入托管，签收后结算给作者'),
        h('dt', {}, '可用余额'), h('dd', {}, money(balance) + ' ', simulated('演示额度'))),
      q ? h('p', { class: 'note' }, '当前可用 ' + money(balance) + (onlineDemo ? '。仅使用演示额度，验收后结算给作者。' : '。仅限本机额度，验收后结算给作者。')) : null,
      short ? h('p', { class: 'note' }, '演示余额不足。') : null,
      q?.agent ? h('label', { class: 'check' }, share, '同意「' + q.clientName + '」交接这一单并获取交付结果，授权不含签收和付款。') : null,
      h('label', { class: 'check' }, ok, h('span', {}, skill ? (onlineDemo ? '同意按报价下单，由演示服务器执行所选条件，领取后作者可见。' : '同意按报价下单，将所选条件交给本机服务执行，领取后作者可见。') :
        q ? '我已脱敏，同意把问题交给作者' + (x.execution === 'manual' ? '' : '及其卖方 Agent') + '，按上述报价下单。' : '我已阅读这项能力的不适用情况，确认下单。')),
      h('footer', {}, btn('取消', () => close(), { kind: 'quiet' }), btn('确认购买', async () => {
        if (!ok.checked) { toast('请先勾选确认'); return }
        if (q?.agent && !share.checked) throw Error('请先核对发起询价的 Agent')
        const o = await api('market/' + x.id + '/buy', { problem: skill ? x.problem : problem.value, confirmed: true,
          ...(skill ? { facts: inputs.read() } : {}),
          ...(q ? { quoteId: q.id, passport: q.item.passport.hash, shareWithAgent: share.checked } : {}) })
        close(); toast('已下单，付款进入托管'); location.hash = '#/order/' + o.id
      }, { kind: 'primary', disabled: short })))
  })
}
