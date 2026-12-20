// 技能市场：首页（卖家的技能）、卖家主页、技能详情。
import { h, btn, svg, toast, money, MEC, size, kind, avatar } from '../ui.js'
import { api } from '../api.js'
import { onlineDemo } from '../demo.js'
import { categoryEnglish, categoryLabel, locale, plural, t } from '../i18n.js'
import { sampleAuthor, sampleEnglish, sampleView } from '../samples.js'
import { upload, download } from './skill.js'
import { statusChip } from './orders.js'
import { alternatives, listingPanel } from './me-listing.js'
import { meTag } from './me-wallet.js'
import { startChat } from './create.js'
import { callDetail, perUse, unit } from './call.js'
import { openCall } from './call-publish.js'

const ORDER = {
  hot: (a, b) => b.sales - a.sales || b.listedAt.localeCompare(a.listedAt),
  new: (a, b) => b.listedAt.localeCompare(a.listedAt),
  cheap: (a, b) => a.price - b.price
}

const skillCount = n => t(n + ' ' + plural(n, 'skill'), n + ' 份技能')
const sold = n => t(n + ' sold', '已售 ' + n)
const date = iso => new Date(iso).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
const sampleNote = () => h('p', { class: 'hint' }, t('This seller is fictional. Praxis created this sample.', '卖家为虚构角色，技能内容由 Praxis 编写。'))
const backLink = () => h('a', { class: 'crumb', href: '#/' }, t('← Marketplace', '← 技能市场'))

// Group and link by the original account name, even when a sample has a translated name.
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
const cardName = (name, sample) => sample ? sampleAuthor(name).replace(/(?:·示例| · Sample)$/, '') : name

export async function home() {
  const { items, categories, perCall, fileSales, markdown } = await api('skills')
  // 默认只开放按次出售；文件上架入口仅在站点开启文件出售时出现。
  const sell = fileSales ? upload : () => openCall(null, markdown)
  const all = sellers(items)
  const trades = items.reduce((n, x) => n + x.sales, 0)
  const page = h('div', { class: 'page' })
  const q = h('input', { type: 'search' })
  let category = null, sort = 'hot'
  const chips = h('div', { class: 'chips', role: 'group' })
  const sorts = h('div', { class: 'seg', role: 'group' })
  const featured = h('div')
  const grid = h('div', { class: 'grid' })
  const count = h('span', { class: 'muted', 'aria-live': 'polite' })
  const counts = new Map()
  for (const item of items) counts.set(item.category, (counts.get(item.category) || 0) + 1)

  function draw() {
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const hits = items.filter(x => {
      if (category && x.category !== category) return false
      if (!words.length) return true
      const shown = sampleEnglish(x)
      const text = [x.title, x.summary, x.author, x.category, shown.title, shown.summary, shown.author, categoryEnglish(x.category), x.call ? 'pay per use 按次使用 私有' : 'file 文件', x.me ? 'ME Testnet 测试网' : 'simulation 模拟'].join(' ').toLowerCase()
      return words.every(w => text.includes(w))
    }).sort(ORDER[sort])
    chips.replaceChildren(...[null, ...categories.filter(c => counts.has(c))].map(c =>
      h('button', { type: 'button', 'aria-pressed': String(c === category), onclick: () => { category = c; draw() } },
        c ? categoryLabel(c) : t('All', '全部'), h('small', {}, c ? counts.get(c) : items.length))))
    const options = [['hot', t('Popular', '热门')], ['new', t('Newest', '最新')], ['cheap', t('Lowest price', '价格低')]]
    sorts.replaceChildren(...options.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === sort), onclick: () => { sort = k; draw() } }, l)))
    const browsing = !words.length && !category
    featured.replaceChildren(browsing && all.length ? h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, t('Top sellers', '热门卖家')), h('span', { class: 'muted' }, t(all.length + ' ' + plural(all.length, 'seller'), all.length + ' 位卖家在售'))),
      h('div', { class: 'sellers' }, all.slice(0, 4).map(sellerCard))) : '')
    count.textContent = skillCount(hits.length)
    grid.replaceChildren(...(hits.length ? hits.map(card) : [h('div', { class: 'empty' },
      h('p', {}, items.length ? t('No matching skills. Try a different search or category.', '没有找到，换个说法试试。') : t('No skills listed yet. Be the first to share one.', '还没有卖家上架技能，你可以成为第一位。')),
      items.length || !(fileSales || perCall) ? null : btn(t('List the first skill', '上架第一份技能'), fileSales ? sell : startChat, { kind: 'primary', icon: fileSales ? 'plus' : 'spark' }))]))
  }

  // Keep the current search, sort and category when changing languages.
  function show() {
    document.title = t('Praxis Skill Marketplace', 'Praxis 技能市场')
    q.placeholder = t('Search skills or sellers', '你想解决什么问题？比如：需求验证、退货复核、融资')
    q.setAttribute('aria-label', t('Search skills', '搜索技能'))
    chips.setAttribute('aria-label', t('Categories', '分类'))
    sorts.setAttribute('aria-label', t('Sort by', '排序'))
    page.replaceChildren(
      h('section', { class: 'hero' },
        h('div', { class: 'hero-text' },
          h('p', { class: 'eyebrow' }, t('Praxis Skill Marketplace', 'Praxis 技能市场')),
          h('h1', {}, t('Learn from people who’ve done it', '买别人用实践换来的经验')),
          h('p', { class: 'lead' }, fileSales
            ? t('From testing a product idea to fixing an outage, find a practical guide, a checklist or a skill you can give your AI agent.', '从需求验证到故障排查，找到别人用过的方法。挑一份操作指南、检查清单或能直接交给 AI 使用的技能包。')
            : t('Buy a single run or a pack. Your agent gets the result, while the method stays private.', '单次购买或选次数套餐。Agent 拿到执行结果，作者的方法留在服务端。')),
          h('label', { class: 'search big' }, svg('search'), q),
          h('div', { class: 'hero-stats' },
            h('span', {}, h('b', {}, items.length), t(plural(items.length, 'skill'), '份在售技能')),
            h('span', {}, h('b', {}, all.length), t(plural(all.length, 'seller'), '位卖家')),
            h('span', {}, h('b', {}, trades), t(plural(trades, 'sale'), '次成交')))),
        h('div', { class: 'hero-sell' },
          h('p', { class: 'eyebrow' }, t('For sellers', '我是卖家')),
          h('h3', {}, t('Sell your expertise', '把你的经验卖出去')),
          h('p', { class: 'muted' }, !fileSales ? t('Your rules stay on the server. Buyers pay each time they get a recommendation.', '规则留在服务端，买家每用一次付一次。')
            : perCall ? t('Sell a single recommendation or share a downloadable file.', '按次交付一条建议，或上架可下载的文件。') : t('Upload a file or write a guide, then set your price.', '上传文件或直接写下方法，定个价就能上架。')),
          btn(t('Draft a skill with AI', '和 AI 对话生成技能'), startChat, { kind: 'primary', icon: 'spark' }),
          fileSales ? btn(t('List a skill', '上架技能'), upload, { icon: 'plus' }) : null,
          perCall ? btn(t('Or use a template or SKILL.md', '或用模板、SKILL.md 上架'), () => openCall(null, markdown), { kind: 'quiet alt-link', icon: 'chain' }) : null)),
      featured,
      h('section', {},
        h('div', { class: 'section-head' }, h('h2', {}, t('All skills', '全部技能')), count, h('span', { class: 'spacer' }), sorts),
        chips, grid))
    draw()
  }
  q.addEventListener('input', draw)
  page.onLanguageChange = show
  show()
  return page
}

function sellerCard(s) {
  const name = cardName(s.name, s.sample)
  return h('a', { class: 'card seller', href: sellerHref(s.name) },
    avatar(name, 'lg'),
    h('div', { class: 'grow' }, h('div', { class: 'title' }, name, s.mine ? h('span', { class: 'tag' }, t('You', '我')) : s.sample ? h('span', { class: 'tag' }, t('Sample', '示例')) : null),
      h('div', { class: 'muted' }, [...s.categories].slice(0, 3).map(categoryLabel).join(' · ')),
      h('div', { class: 'meta' }, skillCount(s.skills) + ' · ' + sold(s.sales))))
}

function card(item) {
  const x = sampleView(item)
  const name = cardName(item.author, item.sample)
  return h('a', { class: 'card skill', href: '#/skill/' + x.id },
    h('div', { class: 'row wrap' }, h('span', { class: 'cat' }, categoryLabel(x.category)), h('span', { class: 'badge' }, x.call ? perUse(x.call) : kind(x.file.name)),
      h('span', { class: 'spacer' }), x.me ? meTag() : h('span', { class: 'tag' }, t('Simulation', '模拟')),
      x.sample ? h('span', { class: 'tag' }, t('Sample', '示例')) : null,
      x.mine ? h('span', { class: 'tag' }, t('Your listing', '我上架的')) : x.owned ? h('span', { class: 'tag' }, t('Purchased', '已购买')) : null),
    h('h3', {}, x.title),
    h('p', { class: 'summary' }, x.summary),
    h('div', { class: 'row foot' }, avatar(name, 'sm'), h('span', { class: 'who-name' }, name),
      h('span', { class: 'muted' }, '· ' + sold(x.sales)), h('span', { class: 'spacer' }),
      h('span', { class: 'price' }, money(x.price), h('small', {}, x.call ? unit(x.call) : MEC))))
}

export async function seller(raw) {
  const author = decodeURIComponent(raw)
  const { items } = await api('skills')
  const mine = items.filter(x => x.author === author).sort(ORDER.hot)
  const s = sellers(mine)[0]
  const name = sampleAuthor(author)
  document.title = name + ' · Praxis'
  if (!s) return h('div', { class: 'page' }, backLink(), h('div', { class: 'empty' }, h('p', {}, t('This seller has no active listings.', '这位卖家目前没有在售的技能。'))))
  const topics = [...s.categories].map(categoryLabel).join(t(', ', '、'))
  return h('div', { class: 'page' }, backLink(),
    h('section', { class: 'profile' }, avatar(cardName(author, s.sample), 'xl'),
      h('div', { class: 'grow' }, h('p', { class: 'eyebrow' }, t('Seller', '卖家')), h('h1', {}, name),
        h('p', { class: 'muted' }, t(topics + ' · Selling on Praxis since ' + date(s.since), '擅长 ' + topics + ' · ' + date(s.since) + ' 开始在 Praxis 出售')),
        s.sample ? sampleNote() : null),
      h('div', { class: 'profile-stats' },
        h('div', {}, h('b', {}, s.skills), h('span', {}, t('Active listings', '在售技能'))),
        h('div', {}, h('b', {}, s.sales), h('span', {}, t('Total sales', '累计成交'))))),
    h('section', {}, h('div', { class: 'section-head' }, h('h2', {}, t('Skills by ' + name, name + ' 的技能'))), h('div', { class: 'grid' }, mine.map(card))))
}

export async function detail(id) {
  const [{ items, fileSales }, { item, balance }] = await Promise.all([api('skills'), api('skills/' + id)])
  const x = sampleView(item)
  document.title = x.title + ' · Praxis'
  if (x.call) return h('div', { class: 'page' }, backLink(), callDetail(x, balance))
  const s = sellers(items.filter(i => i.author === item.author))[0]
  const more = items.filter(i => i.author === item.author && i.id !== x.id).sort(ORDER.hot).slice(0, 3)
  const sellerLink = sellerHref(item.author)
  const name = cardName(item.author, item.sample)
  // 文件出售停用后，已购和自己上架的文件仍可下载，但不再接受新订单。
  const canBuy = fileSales && !x.me && !x.mine && !x.owned && !x.removed
  const short = canBuy && balance < x.price
  const action = canBuy
    ? btn(t('Buy now', '立即购买'), async () => {
      const o = await api('skills/' + x.id + '/buy', { confirmed: true, price: x.price })
      try {
        await download(x.id)
        toast(t('Your payment is in escrow. Your file has been delivered.', '付款已进入合约托管，文件已交付'))
      } catch {
        toast(t('Order placed, but the download failed. Open the order and select “Download file” to try again.', '订单已创建，自动下载失败。请在订单里点「下载文件」重试。'), 'error')
      }
      location.hash = '#/order/' + o.id
    }, { kind: 'primary', disabled: short })
    : x.mine || x.owned ? btn(t('Download file', '下载文件'), () => download(x.id), { kind: x.order?.status === 'delivered' ? '' : 'primary', icon: 'down' }) : null
  const o = x.order
  return h('div', { class: 'page' },
    backLink(),
    h('div', { class: 'detail' },
      h('article', { class: 'detail-main' },
        h('div', { class: 'row wrap' }, h('span', { class: 'cat' }, categoryLabel(x.category)), h('span', { class: 'badge' }, kind(x.file.name)),
          x.removed ? h('span', { class: 'tag' }, t('Unlisted', '已下架')) : null, x.sample ? h('span', { class: 'tag' }, t('Sample', '示例')) : null),
        h('h1', {}, x.title),
        h('a', { class: 'byline', href: sellerLink }, avatar(name, 'sm'), x.author,
          h('span', { class: 'muted' }, t('· Listed ', '· 上架于 ') + date(x.listedAt) + ' · ' + sold(x.sales))),
        x.sample ? sampleNote() : null,
        h('div', { class: 'block' }, h('h2', {}, t('About this skill', '这份技能讲什么')), h('p', { class: 'body' }, x.summary)),
        h('div', { class: 'block' }, h('h2', {}, t('What you’ll get', '你将获得')),
          h('div', { class: 'file' }, h('span', { class: 'file-icon' }, kind(x.file.name)),
            h('div', { class: 'grow' }, h('div', { class: 'title' }, x.file.name), h('div', { class: 'muted' }, size(x.file.size),
              onlineDemo ? t(' · Download promptly. Files are deleted when the server restarts.', ' · 请及时下载，服务重启后文件会清空') : null))),
          x.build ? h('p', { class: 'hint' },
            t('This Agent Skill includes SKILL.md and a rules file. ', '这是一个 Agent Skill 技能包，包含 SKILL.md 和规则文件。'),
            x.sample ? t('Praxis built it from a sample method. ', 'Praxis 根据内置方法编译了这份技能包。') : t('Praxis built it after the author reviewed and confirmed the AI chat summary. ', '作者与 AI 对话并逐项确认内容后，Praxis 将其编译成包。'),
            t('The listing contract records the build digest ', '编译摘要 '),
            h('span', { class: 'mono' }, x.build.digest.slice(0, 12)), t('…', ' 已写入上架版本的合约承诺。')) : null)),
      h('aside', { class: 'rail' },
        x.me ? listingPanel(x) : h('div', { class: 'card buy' },
          h('span', { class: 'hint' }, t('Simulated escrow', '模拟托管')),
          h('div', { class: 'price big' }, money(x.price), h('small', {}, MEC)),
          o ? h('a', { class: 'order-state', href: '#/order/' + o.id }, statusChip(o.status),
            h('span', { class: 'grow' }, o.status === 'delivered' ? t('Review your file', '待你确认收货') : t('Settled', '合约已结算')), h('span', { class: 'link' }, t('Order & receipt →', '订单与凭证 →'))) : null,
          o?.status === 'delivered' ? h('a', { class: 'btn primary', href: '#/order/' + o.id }, t('Review delivery', '去确认收货')) : null,
          action ?? h('p', { class: 'muted' }, fileSales || x.removed ? t('This skill has been unlisted.', '这份技能已下架') : t('File sales are closed. This marketplace now sells per use only.', '文件出售已停用，本站只提供按次使用。')),
          x.mine ? h('p', { class: 'hint' }, t('This is your listing.', '这是你上架的技能。')) : x.owned ? h('p', { class: 'hint' }, t('You own this skill. You can also download it from your order.', '你已购买，可在订单里下载。')) :
            short ? h('p', { class: 'error' }, t('Insufficient balance. Available ' + money(balance) + ' ' + MEC, '余额不足（可用 ' + money(balance) + '）')) : h('p', { class: 'hint' }, t('Available balance ', '可用余额 ') + money(balance) + ' ' + MEC),
          h('ul', { class: 'points' },
            h('li', {}, t('Download immediately after purchase. Refunds end download access.', '购买后立即交付，退款后无法再次下载')),
            h('li', {}, t('Confirm receipt or request a full refund within 24 hours.', '24 小时内确认收货或全额退款')),
            h('li', {}, t('After 24 hours, the contract automatically pays the seller.', '期满未处理，合约结算给卖家')),
            h('li', {}, t('Escrow is simulated with test credits. No real funds move and no order is sent to the blockchain.', '使用测试额度模拟托管，订单不上链，不涉及真实资金')))),
        x.me ? null : alternatives(x, items),
        s ? h('a', { class: 'card seller', href: sellerLink }, avatar(name, 'lg'),
          h('div', { class: 'grow' }, h('div', { class: 'title' }, x.author), h('div', { class: 'meta' }, skillCount(s.skills) + ' · ' + sold(s.sales)),
            h('div', { class: 'link' }, t('View seller profile →', '查看卖家主页 →')))) : null)),
    more.length ? h('section', {}, h('div', { class: 'section-head' }, h('h2', {}, t('More by ' + x.author, x.author + ' 的更多技能'))), h('div', { class: 'grid' }, more.map(card))) : null)
}
