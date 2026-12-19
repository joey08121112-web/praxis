// 技能市场（首页、技能详情、卖家主页）、订单（合约托管）、我的技能（含和 AI 对话生成技能）、链上记录。
import { h, btn, toast } from './ui.js'
import { onlineDemo, demoNotice } from './demo.js'
import { api, hasKey, AuthError, signIn, signOut, watchSession } from './api.js'
import { home, seller, detail } from './views/market.js'
import mine from './views/mine.js'
import { orders, order, chain } from './views/orders.js'
import create from './views/create.js'

// [路径, 视图, 顶栏高亮]
const ROUTES = [
  [/^\/$/, home, '/'],
  [/^\/skill\/([a-f0-9-]{36})$/, detail, '/'],
  [/^\/seller\/([^/]{1,200})$/, seller, '/'],
  [/^\/mine$/, mine, '/mine'],
  [/^\/create\/([a-f0-9-]{36})$/, create, '/mine'],
  [/^\/orders$/, orders, '/orders'],
  [/^\/order\/([a-f0-9-]{36})$/, order, '/orders'],
  [/^\/chain$/, chain, '/chain']
]
const main = document.getElementById('main')
const top = document.getElementById('top')
let user

function chrome(path) {
  const link = (href, label) => h('a', { href: '#' + href, 'aria-current': path === href ? 'page' : null }, label)
  top.hidden = false
  top.replaceChildren(
    h('a', { class: 'brand', href: '#/' }, h('span', { class: 'mark', 'aria-hidden': 'true' }), h('span', { class: 'label' }, 'Praxis')),
    h('nav', { class: 'tabs', 'aria-label': '主导航' }, link('/', '技能市场'), link('/orders', '订单'), link('/mine', '我的技能')),
    h('a', { class: 'chain-pill', href: '#/chain', 'aria-current': path === '/chain' ? 'page' : null, title: '托管合约已部署到 Meta Earth 测试网' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 'long' }, 'ME 测试网合约'), h('span', { class: 'short' }, '链上')),
    h('div', { class: 'who' }, h('span', { class: 'muted' }, user.username), btn('退出', () => signOut(), { kind: 'quiet' })))
}

let seq = 0
export async function render() {
  if (!user) return
  const n = ++seq
  const path = location.hash.replace(/^#/, '') || '/'
  const match = ROUTES.map(([re, view, tab]) => [re.exec(path), view, tab]).find(([m]) => m)
  if (!match) { location.replace('#/'); return }
  const [m, view, tab] = match
  chrome(tab)
  try {
    const node = await view(...m.slice(1))
    if (n !== seq) return
    const same = main.dataset.path === path
    main.dataset.path = path
    if (onlineDemo) node.prepend(demoNotice())
    main.replaceChildren(node)
    if (!same) window.scrollTo(0, 0)
  } catch (e) {
    if (n !== seq) return
    if (e instanceof AuthError) return gate()
    main.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'empty' }, h('p', {}, e.message), btn('重试', render))))
  }
}

function gate(register = false, previous = '') {
  top.hidden = true
  const title = register ? '创建账号' : '登录 Praxis'
  const name = h('input', { type: 'text', 'aria-label': '账号名', autocomplete: 'username', value: previous, maxlength: 32, required: true, spellcheck: 'false', autocapitalize: 'none', placeholder: '账号名' })
  const secret = h('input', { type: 'password', 'aria-label': '密码', autocomplete: register ? 'new-password' : 'current-password', minlength: 12, maxlength: 128, required: true, placeholder: register ? '密码，至少 12 位' : '密码' })
  const check = h('input', { type: 'password', 'aria-label': '确认密码', autocomplete: 'new-password', required: true, placeholder: '再次输入密码' })
  const message = h('p', { class: 'error', role: 'alert' })
  const submit = btn(register ? '创建并登录' : '登录', null, { type: 'submit', kind: 'primary' })
  const swap = btn(register ? '已有账号，去登录' : '注册新账号', () => gate(!register, name.value), { kind: 'quiet' })
  const form = h('form', { class: 'card login' },
    h('h1', {}, title),
    h('p', { class: 'muted' }, '买卖经过实践检验的个人技能。'),
    onlineDemo ? demoNotice() : null,
    name, register ? h('p', { class: 'hint' }, '3–32 位，可用汉字、字母、数字、- 和 _') : null,
    secret, register ? check : null, message, submit, swap)
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (submit.disabled) return
    if (register && check.value !== secret.value) { message.textContent = '两次密码不一致'; check.focus(); return }
    submit.disabled = swap.disabled = true
    message.textContent = ''
    try { await signIn(register ? 'register' : 'login', name.value, secret.value) }
    catch (err) { message.textContent = err.message; submit.disabled = swap.disabled = false }
  })
  document.title = title
  main.replaceChildren(h('div', { class: 'gate' }, form))
  name.focus()
}

window.addEventListener('hashchange', render)
window.addEventListener('praxis:refresh', render)
if (!hasKey()) gate()
else {
  try {
    const session = await api('auth/me')
    user = session.user
    watchSession(session.expires)
    await render()
  } catch (error) {
    if (!(error instanceof AuthError)) main.replaceChildren(h('div', { class: 'empty' }, h('p', {}, error.message), btn('重试', () => location.reload())))
  }
}
window.addEventListener('unhandledrejection', e => { if (!(e.reason instanceof AuthError)) toast(e.reason?.message || '出现了一个问题', 'error') })
