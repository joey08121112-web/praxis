// 我的能力：创建能力、已发布能力、版本管理、授权管理
import { onlineDemo, scopeOptions } from '../demo.js'
import { h, btn, svg, section, toast, when, more, chip, empty, money, confirmBox, simulated } from '../ui.js'
import { api } from '../api.js'
import { revokeRelease } from './exchange.js'
import { selectSale } from './skill-sale.js'
import { subPage, skillsEnabled } from '../nav.js'
import { starter, interviewRow, capRow } from './parts.js'
import { topicRow } from './intel.js'

const reload = () => window.dispatchEvent(new Event('praxis:refresh'))
const go = href => () => { location.hash = href }

export async function create() {
  const ivs = await api('interviews')
  const page = subPage('mine', 'create', { lead: skillsEnabled() ? '和 AI 聊一次具体的判断。确认提炼结果后，你可以一键生成个人 Skill，用新情况试一试。' : '和 AI 聊一段具体的经历，确认判断方法，再校准、决定是否发布。' })
  page.append(starter())
  page.append(h('div', { class: 'steps3' },
    h('div', {}, h('b', {}, '1　提炼'), h('span', {}, 'AI 一次问一个问题，整理出候选能力，每一句都标明出处。')),
    h('div', {}, h('b', {}, '2　本人确认'), h('span', {}, '核对适用范围、判断逻辑和例外。你可以逐项修改。')),
    h('div', {}, h('b', {}, skillsEnabled() ? '3　私有试用' : '3　校准与授权'), h('span', {}, skillsEnabled() ? '生成个人 Skill，先自己试用。校准和市场发布另行决定。' : '用不同的示例题校准，再决定授权范围。'))))
  const ongoing = ivs.filter(i => ['active', 'paused', 'review'].includes(i.status))
  if (ongoing.length) page.append(section('没聊完的', null, h('div', { class: 'list' }, ongoing.map(i => interviewRow(i)))))
  page.append(section('其他开始方式', null, h('div', { class: 'list' },
    topicRow(),
    h('a', { class: 'item', href: '#/intel/memory' }, h('span', { class: 'icon' }, svg('file')), h('div', { class: 'grow' }, h('div', { class: 'title' }, '从资料开始'), h('div', { class: 'sub' }, onlineDemo ? '粘贴虚构资料，找出其中的判断句。' : '导入笔记或复盘文档，AI 找出其中的判断句，再从那里聊起。')), h('span', { class: 'chev' }, svg('chev'))),
    !onlineDemo && h('a', { class: 'item', href: '#/intel/experience' }, h('span', { class: 'icon' }, svg('agent')), h('div', { class: 'grow' }, h('div', { class: 'title' }, '从 Personal Agent 提交的经验开始'), h('div', { class: 'sub' }, '补充一次简短采访，把 Agent 整理的摘要变成完整的能力。')), h('span', { class: 'chev' }, svg('chev'))))))
  return page
}

export async function published() {
  const [caps, orders] = await Promise.all([api('capabilities'), api('orders')])
  const live = caps.filter(c => c.status === 'published' && c.listing)
  const page = subPage('mine', 'published', { lead: '已经发布到能力市场的能力。其他人可以按次购买，你在订单中心交付，签收后收益进入钱包。',
    action: btn('创建能力', go('#/mine/create'), { kind: 'primary', icon: 'plus' }) })
  if (!live.length) {
    page.append(h('div', { class: 'list' }, empty('还没有发布的能力', '能力通过校准（已验证）后，可以在「授权管理」里定价发布。', btn('去授权管理', go('#/mine/access'), { kind: 'primary' }))))
  } else {
    page.append(h('div', { class: 'list' }, live.map(c => {
      const sold = orders.filter(o => o.side === 'sell' && o.item.capId === c.id)
      const earned = sold.filter(o => o.status === 'completed').reduce((n, o) => n + o.price, 0)
      return h('div', { class: 'item' },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, h('a', { href: '#/capability/' + c.id }, c.name), chip(c.status)),
          h('div', { class: 'sub' }, '每次 ' + money(c.listing.price) + ' · ' + sold.length + ' 笔订单 · 已结算 ' + money(earned) + ' · 发布于 ' + when(c.listing.at))),
        h('a', { class: 'btn small', href: '#/market/item/cap-' + c.id }, '市场页'),
        h('a', { class: 'btn small quiet', href: '#/capability/' + c.id }, '管理'))
    })))
  }
  const rest = caps.filter(c => !(c.status === 'published' && c.listing))
  if (rest.length) page.append(section('尚未发布 ' + rest.length, h('a', { href: '#/intel/calibrate' }, '去校准'), h('div', { class: 'list' }, rest.map(capRow))))
  return page
}

export async function versions() {
  const caps = await api('capabilities')
  const page = subPage('mine', 'versions', { lead: '每一次修改、校准、授权变化都会生成一个新版本，并记录前后差异。已发布的能力被修改后，会回到「校准中」，重新验证后再发布。' })
  if (!caps.length) { page.append(h('div', { class: 'list' }, empty('还没有能力', '创建第一项能力后，版本记录会出现在这里。'))); return page }
  for (const c of caps) {
    const vs = [...c.versions].reverse()
    const line = v => h('li', {}, h('b', {}, 'v' + v.v + '　'), v.note, h('small', {}, new Date(v.at).toLocaleString('zh-CN')),
      v.change ? h('div', { class: 'diff' }, h('del', {}, [].concat(v.change.before || '（空）').join('；')), ' → ', h('ins', {}, [].concat(v.change.after || '（空）').join('；'))) : null)
    page.append(section(c.name, h('span', { class: 'row-actions' }, chip(c.status), h('span', { class: 'chip' }, '当前 v' + c.versions.at(-1).v)),
      h('div', { class: 'panel' }, h('ul', { class: 'timeline' }, vs.slice(0, 3).map(line)),
        vs.length > 3 ? more('更早的 ' + (vs.length - 3) + ' 个版本', h('ul', { class: 'timeline' }, vs.slice(3).map(line))) : null,
        h('div', { class: 'row-actions' }, h('a', { class: 'btn small quiet', href: '#/capability/' + c.id }, '打开能力')))))
  }
  return page
}

const SCOPE_NOTE = { private: '只有你能看到和使用', shared: '对方可以阅读，不能转售', callable: '你授权的 Agent 可以按次调用', sale: '其他人可以按次购买' }
export async function access() {
  const caps = await api('capabilities')
  const page = subPage('mine', 'access', { lead: '每项能力由你决定谁能用、怎么用。授权出售需要先通过校准；发布后可以随时调价或下架，进行中的订单照常完成。' })
  if (!caps.length) { page.append(h('div', { class: 'list' }, empty('还没有能力', '创建第一项能力后，可以在这里管理授权。'))); return page }
  page.append(h('div', { class: 'list' }, caps.map(c => {
    const k = c.check, isLive = c.status === 'published' && c.listing
    const scopes = h('div', { class: 'seg', role: 'group', 'aria-label': '授权范围' }, scopeOptions.map(([s, label]) => {
      const blocked = isLive || (s !== 'private' && c.status === 'candidate') || (s === 'sale' && !k.canSell && c.scope !== 'sale')
      return h('button', { type: 'button', 'aria-pressed': String(c.scope === s), disabled: blocked && c.scope !== s, title: SCOPE_NOTE[s],
        onclick: async () => {
          if (c.scope === s || (s === 'sale' && !await selectSale(c))) return
          await api('capabilities/' + c.id + '/scope', { scope: s, contentRevision: c.contentRevision, grantEpoch: c.grantEpoch })
          toast('授权范围已更新')
          reload()
        } }, label)
    }))
    let control = null
    if (isLive) {
      const price = h('input', { type: 'number', min: '0.01', max: '10', step: '0.01', value: (c.listing.price / 100).toFixed(2), "aria-label": "每次价格（测试 MEC）", class: "price-input" })
      control = h('div', { class: 'row-actions' }, price, h('span', { class: 'note' }, '测试 MEC / 次'),
        btn('调价', async () => {
          if (!price.checkValidity() || !price.value) throw Error('请输入 0.01 到 10.00 之间的价格，最多两位小数')
          await api('capabilities/' + c.id + '/price', { price: Math.round(Number(price.value) * 100), passport: c.listing.passport })
          toast('价格已更新'); reload()
        }, { small: true }),
        btn('下架', async () => {
          if (!await confirmBox('下架「' + c.name + '」？', '下架后不会再有新订单，进行中的订单照常完成。之后可以重新发布。', { ok: '下架' })) return
          await api('capabilities/' + c.id + '/unlist', { passport: c.listing.passport }); toast('已下架'); reload()
        }, { small: true, kind: 'quiet' }),
        c.listing.shared ? revokeRelease(c.id, c.listing.passport, c.versions.at(-1).v, c.listing.skill) : null)
    } else if (c.scope === 'sale' && k.canSell) {
      control = h('div', { class: 'row-actions' }, h('a', { class: 'btn small primary', href: '#/capability/' + c.id + '/publish' }, '定价并发布'))
    } else if (c.scope === 'sale' || !k.canSell) {
      control = h('p', { class: 'note' }, k.canSell ? '' : '授权出售前需要：' + (k.reasons[0] || '完成校准'))
    }
    return h('div', { class: 'item wrap' },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, h('a', { href: '#/capability/' + c.id }, c.name), chip(c.status), isLive ? h('span', { class: 'chip published' }, '在售 ' + money(c.listing.price)) : null),
        h('div', { class: 'sub' }, SCOPE_NOTE[c.scope] + '。')),
      h('div', { class: 'stack-end' }, scopes, control))
  })))
  page.append(h('p', { class: 'note' }, h('br'), onlineDemo ? '价格使用测试 MEC，' : '「分享给指定的人」与「允许 Agent 调用」目前只记录授权意向，通道尚未开放。价格使用测试 MEC，', simulated(), '。'))
  return page
}
