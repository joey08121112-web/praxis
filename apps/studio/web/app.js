import { h, svg, toast, btn } from './ui.js'
import { onlineDemo, demoNotice } from './demo.js'
import { api, hasKey, AuthError, signIn, signOut, watchSession } from './api.js'
import { GROUPS, groupHref, enableSkills, skillsEnabled } from './nav.js'
import { skillList, skillPage } from './views/skills.js'
import home from './views/home.js'
import interview from './views/interview.js'
import capability from './views/capability.js'
import * as intel from './views/intel.js'
import * as market from './views/market.js'
import * as mine from './views/mine.js'
import * as orders from './views/orders.js'
import * as me from './views/me.js'

// [路径, 视图, 所属板块, 子页面]
const ROUTES = [
  [/^\/home$/, home, 'home'],
  [/^\/intel\/memory$/, intel.memory, 'intel', 'memory'],
  [/^\/intel\/experience$/, intel.experience, 'intel', 'experience'],
  [/^\/intel\/extract$/, intel.extract, 'intel', 'extract'],
  [/^\/intel\/calibrate$/, intel.calibrate, 'intel', 'calibrate'],
  [/^\/interview\/([\w-]{36})$/, interview, null],
  [/^\/market\/discover$/, market.discover, 'market', 'discover'],
  [/^\/market\/search$/, market.search, 'market', 'search'],
  [/^\/market\/buy$/, market.buy, 'market', 'buy'],
  [/^\/market\/item\/([\w-]{1,48})$/, market.item, 'market', 'buy'],
  [/^\/quote\/([a-f0-9-]{36})$/, market.confirmQuote, 'market', 'buy'],
  [/^\/mine\/create$/, mine.create, 'mine', 'create'],
  [/^\/mine\/skills$/, skillList, 'mine', 'skills'],
  [/^\/skill\/([a-f0-9-]{36})(?:\/(review))?$/, skillPage, 'mine', 'skills'],
  [/^\/mine\/published$/, mine.published, 'mine', 'published'],
  [/^\/mine\/versions$/, mine.versions, 'mine', 'versions'],
  [/^\/mine\/access$/, mine.access, 'mine', 'access'],
  [/^\/capability\/([\w-]{36})(?:\/(calibrate|publish))?$/, capability, 'mine', null],
  [/^\/orders\/bought$/, orders.bought, 'orders', 'bought'],
  [/^\/orders\/sold$/, orders.sold, 'orders', 'sold'],
  [/^\/order\/([\w-]{36})$/, orders.detail, 'orders', null],
  [/^\/me\/wallet$/, me.wallet, 'me', 'wallet'],
  [/^\/me\/earnings$/, me.earnings, 'me', 'earnings'],
  [/^\/me\/agent$/, me.agent, 'me', 'agent'],
  [/^\/me\/privacy$/, me.privacy, 'me', 'privacy'],
  [/^\/me\/review$/, me.review, 'me', 'review']
]
// 旧地址与板块根地址
const ALIASES = {
  ...(onlineDemo ? { '/me/agent': '/me/privacy' } : {}),
  '/discover': '/intel/extract', '/capabilities': '/mine/published', '/earnings': '/me/earnings', '/settings': '/me/privacy',
  ...Object.fromEntries(GROUPS.filter(g => g.subs.length).map(g => ['/' + g.id, groupHref(g).slice(1)]))
}

const main = document.getElementById('main')
const status = document.getElementById('chain-status')
status.parentElement.title = onlineDemo ? '交易仅作演示，不向 Meta Earth 网络广播。' : '能力凭证哈希已在本机生成，尚未写入 Meta Earth 测试网；买卖为模拟结算'
status.append(onlineDemo ? 'Praxis 在线演示' : 'Meta Earth 测试网',
  h('small', {}, onlineDemo ? '模拟结算 · 未上链' : '凭证待上链 · 模拟结算'),
  h('small', {}, onlineDemo ? '服务器临时保存 · 仅用虚构资料' : '原始经验只保存在这台电脑'))
let user
const badge = n => n ? h('span', { class: 'count' }, n) : null
function chrome(group, sub, counts = {}) {
  document.getElementById('nav').replaceChildren(...GROUPS.map(g => {
    const here = g.id === group
    const link = h('a', { href: groupHref(g), 'aria-current': here && (!sub || !g.subs.length) ? 'page' : null, class: here ? 'here' : null },
      svg(g.icon), h('span', {}, g.label), here ? null : badge(counts[g.id]))
    if (!here || !g.subs.length) return link
    return h('div', { class: 'group' }, link, h('div', { class: 'subs' }, g.subs.map(([id, label]) =>
      h('a', { href: '#/' + g.id + '/' + id, 'aria-current': id === sub ? 'page' : null }, h('span', {}, label), badge(counts[g.id + '/' + id])))))
  }))
  document.getElementById('nav2').replaceChildren(h('div', { class: 'account-bar' },
    h('a', { href: '#/me/privacy', title: user.username }, svg('user'), h('span', {}, user.username)),
    btn('退出', () => signOut(), { kind: 'quiet', small: true })))
  document.getElementById('tabbar').replaceChildren(...GROUPS.map(g =>
    h('a', { href: groupHref(g), 'aria-current': g.id === group ? 'page' : null }, svg(g.icon), h('span', {}, g.short))))
}

let counts = {}
export async function refreshCounts() {
  try {
    const [caps, os] = await Promise.all([api('capabilities'), api('orders')])
    const toCalibrate = caps.filter(c => c.status === 'candidate' || (['confirmed', 'calibrating'].includes(c.status))).length || null
    const pending = os.filter(o => (o.side === 'buy' && o.status === 'delivered') || (o.side === 'sell' && o.status === 'escrow'))
    counts = {
      intel: toCalibrate, 'intel/calibrate': toCalibrate,
      orders: pending.length || null,
      'orders/bought': pending.filter(o => o.side === 'buy').length || null,
      'orders/sold': pending.filter(o => o.side === 'sell').length || null
    }
  } catch {}
}

let seq = 0
export async function render() {
  if (!user) return
  const n = ++seq
  let path = location.hash.replace(/^#/, '') || '/home'
  if (ALIASES[path]) { location.replace('#' + ALIASES[path]); return }
  if (path.startsWith('/market/') && /^\/market\/[\w-]+$/.test(path) && !ROUTES.some(([re]) => re.test(path))) { location.replace('#/market/item/' + path.split('/')[2]); return }
  const match = ROUTES.map(([re, view, group, sub]) => [re.exec(path), view, group, sub]).find(([m]) => m)
  if (!match) { location.hash = '#/home'; return }
  const [m, view, group, sub] = match
  if (sub === 'skills' && !skillsEnabled()) { location.hash = '#/mine/create'; return }
  document.body.classList.toggle('immersive', view === interview)
  chrome(group, sub, counts)
  try {
    const node = await view(...m.slice(1))
    if (n !== seq) return
    main.replaceChildren(node)
    if (view !== interview) window.scrollTo(0, 0)
    document.title = (node.dataset?.title ? node.dataset.title + ' · ' : '') + 'Praxis'
  } catch (e) {
    if (n !== seq) return
    if (e instanceof AuthError) return gate()
    main.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'empty' }, h('h3', {}, '页面没有打开'), h('p', {}, e.message), h('a', { href: '#/home' }, '回到首页'))))
  }
  refreshCounts().then(() => { if (n === seq) chrome(group, sub, counts) })
}

function gate(register = false, previous = '') {
  document.body.classList.add('immersive')
  const title = register ? (onlineDemo ? '创建演示账号' : '创建本机账号') : '登录 Praxis'
  document.title = title
  const name = h('input', { type: 'text', autocomplete: 'username', name: 'username', value: previous,
    maxlength: 32, required: true, spellcheck: 'false', autocapitalize: 'none', placeholder: '输入账号名' })
  const secret = h('input', { type: 'password', autocomplete: register ? 'new-password' : 'current-password',
    name: 'password', minlength: 12, maxlength: 128, required: true, placeholder: register ? '至少 12 位' : '输入密码' })
  const check = h('input', { type: 'password', autocomplete: 'new-password', name: 'repeat', required: true, placeholder: '再次输入密码' })
  const message = h('p', { class: 'auth-message', role: 'alert' })
  const submit = btn(register ? '创建账号并登录' : '登录', null, { type: 'submit', kind: 'primary', large: true })
  const swap = btn(register ? '已有账号，去登录' : '注册新账号', () => gate(!register, name.value), { kind: 'quiet' })
  const form = h('form', { class: 'panel login-panel' },
    h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }), h('span', { class: 'name' }, 'Praxis')),
    h('h1', {}, title),
    onlineDemo ? demoNotice() : h('p', { class: 'muted' }, register ? '创建独立的个人 Agent、记忆空间和经验库。' : '继续你的采访、记忆和经验整理。'),
    h('label', { class: 'field' }, h('span', {}, '账号名'), name),
    register ? h('p', { class: 'note login-hint' }, '3–32 位，可用汉字、英文字母、数字、短横线和下划线。') : null,
    h('label', { class: 'field' }, h('span', {}, '密码'), secret),
    register ? h('label', { class: 'field' }, h('span', {}, '确认密码'), check) : null,
    message, submit, swap)
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (submit.disabled) return
    if (register && check.value !== secret.value) { message.textContent = '两次密码不一致'; check.focus(); return }
    submit.disabled = swap.disabled = true
    message.textContent = ''
    try { await signIn(register ? 'register' : 'login', name.value, secret.value) }
    catch (e) { message.textContent = e.message; submit.disabled = swap.disabled = false }
  })
  main.replaceChildren(h('div', { class: 'gate' }, h('div', { class: 'login-wrap' }, form,
    h('p', { class: 'note' }, onlineDemo ? '演示账号与本机账号相互独立。体验结束后请退出。' : '账号仅在这台电脑上可用。共用设备时，请在使用后退出。'))))
}

window.addEventListener('hashchange', render)
window.addEventListener('praxis:refresh', render)
if (!hasKey()) gate()
else {
  try {
    const session = await api('auth/me')
    if ((await api('meta')).privateSkills) enableSkills()
    user = session.user
    watchSession(session.expires)
    if (!location.hash || location.hash === '#') history.replaceState(null, '', '/#/home')
    await render()
  } catch (error) {
    if (!(error instanceof AuthError)) main.replaceChildren(h('div', { class: 'empty' }, error.message, btn('重试', () => location.reload())))
  }
}
window.addEventListener('unhandledrejection', e => { if (!(e.reason instanceof AuthError)) toast(e.reason?.message || '出现了一个问题', 'error') })
