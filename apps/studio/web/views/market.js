// 技能市场：首页（卖家的技能）、卖家主页、技能详情。
import { h, btn, svg, toast, money, MEC, size, kind, avatar } from '../ui.js'
import { api } from '../api.js'
import { onlineDemo } from '../demo.js'
import { upload, download } from './skill.js'
import { statusChip } from './orders.js'
import { startChat } from './create.js'

const SORTS = [['hot', '热门'], ['new', '最新'], ['cheap', '价格低']]
const ORDER = {
  hot: (a, b) => b.sales - a.sales || b.listedAt.localeCompare(a.listedAt),
  new: (a, b) => b.listedAt.localeCompare(a.listedAt),
  cheap: (a, b) => a.price - b.price
}

// 按卖家汇总：技能数、成交数、最早上架时间。
function sellers(items) {
  const map = new Map()
  for (const x of items) {
    const s = map.get(x.author) ?? { name: x.author, skills: 0, sales: 0, since: x.listedAt, categories: new Set(), mine: x.mine, sample: x.sample }
    s.skills++; s.sales += x.sales; s.categories.add(x.category)
    if (x.listedAt < s.since) s.since = x.listedAt
    map.set(x.author, s)
  }
  return [...map.values()].sort((a, b) => b.sales - a.sales || b.skills - a.skills)
}
const sellerHref = name => '#/seller/' + encodeURIComponent(name)
// 只在已有「示例」标签的卡片里省去重复后缀。路由和订单始终使用完整的卖家名。
const cardName = (name, sample) => sample ? name.replace(/·示例$/, '') : name

export async function home() {
  const { items, categories } = await api('skills')
  document.title = 'Praxis 技能市场'
  const all = sellers(items)
  const q = h('input', { type: 'search', placeholder: '你想解决什么问题？比如：需求验证、退货复核、融资', 'aria-label': '搜索技能' })
  let category = '全部', sort = 'hot'
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': '分类' })
  const sorts = h('div', { class: 'seg', role: 'group', 'aria-label': '排序' })
  const featured = h('div')
  const grid = h('div', { class: 'grid' })
  const count = h('span', { class: 'muted' })
  const draw = () => {
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const hits = items.filter(x => (category === '全部' || x.category === category) &&
      words.every(w => (x.title + ' ' + x.summary + ' ' + x.author + ' ' + x.category).toLowerCase().includes(w))).sort(ORDER[sort])
    const used = new Set(items.map(x => x.category))
    chips.replaceChildren(...['全部', ...categories.filter(c => used.has(c))].map(c =>
      h('button', { type: 'button', 'aria-pressed': String(c === category), onclick: () => { category = c; draw() } },
        c, h('small', {}, c === '全部' ? items.length : items.filter(x => x.category === c).length))))
    sorts.replaceChildren(...SORTS.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === sort), onclick: () => { sort = k; draw() } }, l)))
    const browsing = !words.length && category === '全部'
    featured.replaceChildren(browsing && all.length ? h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, '热门卖家'), h('span', { class: 'muted' }, all.length + ' 位卖家在售')),
      h('div', { class: 'sellers' }, all.slice(0, 4).map(sellerCard))) : '')
    count.textContent = hits.length + ' 份技能'
    grid.replaceChildren(...(hits.length ? hits.map(card) : [h('div', { class: 'empty' },
      h('p', {}, items.length ? '没有找到，换个说法试试。' : '还没有卖家上架技能，你可以成为第一位。'),
      items.length ? null : btn('上架第一份技能', upload, { kind: 'primary', icon: 'plus' }))]))
  }
  q.addEventListener('input', draw)
  draw()
  const trades = items.reduce((n, x) => n + x.sales, 0)
  return h('div', { class: 'page' },
    h('section', { class: 'hero' },
      h('div', { class: 'hero-text' },
        h('p', { class: 'eyebrow' }, 'Praxis 技能市场'),
        h('h1', {}, '买别人用实践换来的经验'),
        h('p', { class: 'lead' }, '从需求验证到故障排查，找到别人用过的方法。挑一份操作指南、检查清单或能直接交给 AI 使用的技能包。'),
        h('label', { class: 'search big' }, svg('search'), q),
        h('div', { class: 'hero-stats' },
          h('span', {}, h('b', {}, items.length), '份在售技能'),
          h('span', {}, h('b', {}, all.length), '位卖家'),
          h('span', {}, h('b', {}, trades), '次成交'))),
      h('div', { class: 'hero-sell' },
        h('p', { class: 'eyebrow' }, '我是卖家'),
        h('h3', {}, '把你的经验卖出去'),
        h('p', { class: 'muted' }, '上传文件或直接写下方法，定个价就能上架。'),
        btn('上架技能', upload, { kind: 'primary', icon: 'plus' }),
        btn('说不清？和 AI 对话生成', startChat, { kind: 'quiet ai-link', icon: 'spark' }))),
    featured,
    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, '全部技能'), count, h('span', { class: 'spacer' }), sorts),
      chips, grid))
}

function sellerCard(s) {
  return h('a', { class: 'card seller', href: sellerHref(s.name) },
    avatar(s.name, 'lg'),
    h('div', { class: 'grow' }, h('div', { class: 'title' }, cardName(s.name, s.sample), s.mine ? h('span', { class: 'tag' }, '我') : s.sample ? h('span', { class: 'tag' }, '示例') : null),
      h('div', { class: 'muted' }, [...s.categories].slice(0, 3).join(' · ')),
      h('div', { class: 'meta' }, s.skills + ' 份技能 · 已售 ' + s.sales)))
}

function card(x) {
  return h('a', { class: 'card skill', href: '#/skill/' + x.id },
    h('div', { class: 'row' }, h('span', { class: 'cat' }, x.category), h('span', { class: 'badge' }, kind(x.file.name)),
      h('span', { class: 'spacer' }), x.sample ? h('span', { class: 'tag' }, '示例') : null,
      x.mine ? h('span', { class: 'tag' }, '我上架的') : x.owned ? h('span', { class: 'tag' }, '已购买') : null),
    h('h3', {}, x.title),
    h('p', { class: 'summary' }, x.summary),
    h('div', { class: 'row foot' }, avatar(x.author, 'sm'), h('span', { class: 'who-name' }, cardName(x.author, x.sample)),
      h('span', { class: 'muted' }, '· 已售 ' + x.sales), h('span', { class: 'spacer' }),
      h('span', { class: 'price' }, money(x.price), h('small', {}, MEC))))
}

export async function seller(raw) {
  const name = decodeURIComponent(raw)
  const { items } = await api('skills')
  const mine = items.filter(x => x.author === name).sort(ORDER.hot)
  const s = sellers(mine)[0]
  document.title = name + ' · Praxis'
  const back = h('a', { class: 'crumb', href: '#/' }, '← 技能市场')
  if (!s) return h('div', { class: 'page' }, back, h('div', { class: 'empty' }, h('p', {}, '这位卖家目前没有在售的技能。')))
  return h('div', { class: 'page' }, back,
    h('section', { class: 'profile' }, avatar(name, 'xl'),
      h('div', { class: 'grow' }, h('p', { class: 'eyebrow' }, '卖家'), h('h1', {}, name),
        h('p', { class: 'muted' }, '擅长 ' + [...s.categories].join('、') + ' · ' + new Date(s.since).toLocaleDateString('zh-CN') + ' 开始在 Praxis 出售'),
        s.sample ? h('p', { class: 'hint' }, '卖家为虚构角色，技能内容由 Praxis 编写。') : null),
      h('div', { class: 'profile-stats' },
        h('div', {}, h('b', {}, s.skills), h('span', {}, '在售技能')),
        h('div', {}, h('b', {}, s.sales), h('span', {}, '累计成交')))),
    h('section', {}, h('div', { class: 'section-head' }, h('h2', {}, name + ' 的技能')), h('div', { class: 'grid' }, mine.map(card))))
}

export async function detail(id) {
  const [{ items }, { item: x, balance }] = await Promise.all([api('skills'), api('skills/' + id)])
  document.title = x.title + ' · Praxis'
  const s = sellers(items.filter(i => i.author === x.author))[0]
  const more = items.filter(i => i.author === x.author && i.id !== x.id).sort(ORDER.hot).slice(0, 3)
  const canBuy = !x.mine && !x.owned && !x.removed
  const short = canBuy && balance < x.price
  const action = canBuy
    ? btn('立即购买', async () => {
      const o = await api('skills/' + x.id + '/buy', { confirmed: true, price: x.price })
      try {
        await download(x.id)
        toast('付款已进入合约托管，文件已交付')
      } catch {
        toast('订单已创建，自动下载失败。请在订单里点「下载文件」重试。', 'error')
      }
      location.hash = '#/order/' + o.id
    }, { kind: 'primary', disabled: short })
    : x.mine || x.owned ? btn('下载文件', () => download(x.id), { kind: x.order?.status === 'delivered' ? '' : 'primary', icon: 'down' }) : null
  const o = x.order
  return h('div', { class: 'page' },
    h('a', { class: 'crumb', href: '#/' }, '← 技能市场'),
    h('div', { class: 'detail' },
      h('article', { class: 'detail-main' },
        h('div', { class: 'row' }, h('span', { class: 'cat' }, x.category), h('span', { class: 'badge' }, kind(x.file.name)),
          x.removed ? h('span', { class: 'tag' }, '已下架') : null, x.sample ? h('span', { class: 'tag' }, '示例') : null),
        h('h1', {}, x.title),
        h('a', { class: 'byline', href: sellerHref(x.author) }, avatar(x.author, 'sm'), x.author,
          h('span', { class: 'muted' }, '· 上架于 ' + new Date(x.listedAt).toLocaleDateString('zh-CN') + ' · 已售 ' + x.sales)),
        x.sample ? h('p', { class: 'hint' }, '卖家为虚构角色，技能内容由 Praxis 编写。') : null,
        h('div', { class: 'block' }, h('h2', {}, '这份技能讲什么'), h('p', { class: 'body' }, x.summary)),
        h('div', { class: 'block' }, h('h2', {}, '你将获得'),
          h('div', { class: 'file' }, h('span', { class: 'file-icon' }, kind(x.file.name)),
            h('div', { class: 'grow' }, h('div', { class: 'title' }, x.file.name), h('div', { class: 'muted' }, size(x.file.size),
              onlineDemo ? ' · 请及时下载，服务重启后文件会清空' : null))),
          x.build ? h('p', { class: 'hint' }, '这是一个 Agent Skill 技能包，包含 SKILL.md 和规则文件。' + (x.sample ? 'Praxis 根据内置方法编译了这份技能包。' : '作者与 AI 对话并逐项确认内容后，Praxis 将其编译成包。') + '编译摘要 ',
            h('span', { class: 'mono' }, x.build.digest.slice(0, 12)), ' 已写入上架版本的合约承诺。') : null)),
      h('aside', { class: 'rail' },
        h('div', { class: 'card buy' },
          h('div', { class: 'price big' }, money(x.price), h('small', {}, MEC)),
          o ? h('a', { class: 'order-state', href: '#/order/' + o.id }, statusChip(o.status),
            h('span', { class: 'grow' }, o.status === 'delivered' ? '待你确认收货' : '合约已结算'), h('span', { class: 'link' }, '订单与凭证 →')) : null,
          o?.status === 'delivered' ? h('a', { class: 'btn primary', href: '#/order/' + o.id }, '去确认收货') : null,
          action ?? h('p', { class: 'muted' }, '这份技能已下架'),
          x.mine ? h('p', { class: 'hint' }, '这是你上架的技能。') : x.owned ? h('p', { class: 'hint' }, '你已购买，可在订单里下载。') :
            short ? h('p', { class: 'error' }, '余额不足（可用 ' + money(balance) + '）') : h('p', { class: 'hint' }, '可用余额 ' + money(balance) + ' ' + MEC),
          h('ul', { class: 'points' }, h('li', {}, '购买后立即交付，退款后无法再次下载'), h('li', {}, '24 小时内确认收货或全额退款'), h('li', {}, '期满未处理，合约结算给卖家'), h('li', {}, '使用测试额度模拟托管，订单不上链，不涉及真实资金'))),
        s ? h('a', { class: 'card seller', href: sellerHref(x.author) }, avatar(x.author, 'lg'),
          h('div', { class: 'grow' }, h('div', { class: 'title' }, x.author), h('div', { class: 'meta' }, s.skills + ' 份技能 · 已售 ' + s.sales),
            h('div', { class: 'link' }, '查看卖家主页 →'))) : null)),
    more.length ? h('section', {}, h('div', { class: 'section-head' }, h('h2', {}, x.author + ' 的更多技能')), h('div', { class: 'grid' }, more.map(card))) : null)
}
