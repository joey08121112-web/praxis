// 技能市场（首页、技能详情、卖家主页）、订单（合约托管）、我的技能（含和 AI 对话生成技能）、链上记录。
import { locale, switchLanguage, t } from './i18n.js'
import { h, btn, svg, toast } from './ui.js'
import { api, hasKey, AuthError, signIn, signOut, watchSession } from './api.js'
import { home, seller, detail } from './views/market.js'
import mine from './views/mine.js'
import { orders, order, chain } from './views/orders.js'
import create from './views/create.js'
import { agentRequest } from './views/agent-install.js'
import { agents, watchApprovals } from './views/agents.js'
import { agentSkill } from './views/agent-skill.js'

// [路径, 视图, 顶栏高亮]
const ROUTES = [
  [/^\/$/, home, '/'],
  [/^\/agents(?:\/([a-f0-9-]{36}))?$/, agents, '/agents'],
  [/^\/quote\/[a-f0-9-]{36}$/, () => agents(null,true), '/agents'],
  [/^\/agent\/([a-f0-9]{32})$/, agentRequest, '/'],
  [/^\/agent-skill\/([a-f0-9]{32})$/, agentSkill, '/mine'],
  [/^\/skill\/([a-f0-9-]{36})$/, detail, '/'],
  [/^\/seller\/([^/]{1,200})$/, seller, '/'],
  [/^\/mine$/, mine, '/mine'],
  [/^\/create\/([a-f0-9-]{36}|new)$/, create, '/mine'],
  [/^\/orders$/, orders, '/orders'],
  [/^\/order\/([a-f0-9-]{36})$/, order, '/orders'],
  [/^\/chain$/, chain, '/chain']
]
const main = document.getElementById('main')
const top = document.getElementById('top')
let user

document.documentElement.lang = locale
document.title = t('Praxis Skill Marketplace', 'Praxis 技能市场')
main.querySelector('.loading').textContent = t('Loading…', '正在打开…')

function languageButton(refresh) {
  const button = h('button', { type: 'button', class: 'language' })
  const label = () => {
    button.title = t('Switch to Chinese', '切换到英文')
    button.replaceChildren(svg('globe'), h('span', { lang: t('zh-CN', 'en') }, t('中文', 'English')))
  }
  label()
  button.addEventListener('click', () => {
    switchLanguage()
    document.documentElement.lang = locale
    label()
    refresh()
  })
  return button
}

function chrome(path) {
  const link = (href, label) => h('a', { href: '#' + href, 'aria-current': path === href ? 'page' : null }, label)
  const language = languageButton(() => {
    const page = main.firstElementChild
    if (main.dataset.path === (location.hash.slice(1) || '/') && page?.onLanguageChange) {
      chrome(path)
      page.onLanguageChange()
    } else render()
    top.querySelector('.language')?.focus({ preventScroll: true })
  })
  top.hidden = false
  top.replaceChildren(
    h('a', { class: 'brand', href: '#/', 'aria-label': 'Praxis' }, h('span', { class: 'mark', 'aria-hidden': 'true' }), h('span', { class: 'label' }, 'Praxis')),
    h('nav', { class: 'tabs', 'aria-label': t('Main navigation', '主导航') },
      link('/', t('Marketplace', '技能市场')), link('/orders', t('Orders', '订单')), link('/mine', t('My skills', '我的技能')), link('/agents', t('Agents', 'Agent 采购'))),
    h('a', { class: 'chain-pill', href: '#/chain', 'aria-current': path === '/chain' ? 'page' : null,
      title: t('Escrow contract deployed on the Meta Earth testnet', '托管合约已部署到 Meta Earth 测试网') },
      h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 'long' }, t('ME Testnet', 'ME 测试网合约')), h('span', { class: 'short' }, t('Testnet', '链上'))),
    h('div', { class: 'who' }, language, h('span', { class: 'muted' }, user.username), btn(t('Sign out', '退出'), () => signOut(), { kind: 'quiet' })))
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
    main.replaceChildren(node)
    if (!same) window.scrollTo(0, 0)
  } catch (e) {
    if (n !== seq) return
    if (e instanceof AuthError) return gate()
    main.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'empty' }, h('p', {}, e.message), btn(t('Try again', '重试'), render))))
  }
}

function gate(register = false, previous = '') {
  top.hidden = true
  const heading = h('h1')
  const intro = h('p', { class: 'muted' })
  const nameLabel = h('label', { for: 'username' })
  const nameLength = h('span', { class: 'hint', id: 'username-length' })
  const nameHint = h('p', { class: 'hint', id: 'username-format' })
  const name = h('input', { id: 'username', type: 'text', autocomplete: 'username', value: previous, maxlength: 32, required: true,
    spellcheck: 'false', autocapitalize: 'none', 'aria-describedby': register ? 'username-length username-format' : 'username-length' })
  const secretLabel = h('label', { for: 'password' })
  const secretLength = h('span', { class: 'hint', id: 'password-length' })
  const secret = h('input', { id: 'password', type: 'password', autocomplete: register ? 'new-password' : 'current-password',
    minlength: 12, maxlength: 128, required: true, 'aria-describedby': 'password-length' })
  const checkLabel = h('span')
  const check = h('input', { type: 'password', autocomplete: 'new-password', required: true })
  const message = h('p', { class: 'error', role: 'alert' })
  const submit = btn('', null, { type: 'submit', kind: 'primary' })
  const swap = btn('', () => gate(!register, name.value), { kind: 'quiet' })
  // Relabel the form in place. Never copy password values to a new form or storage.
  function labels() {
    const lengthHint = (min, max) => t(`${min}–${max} characters`, `${min}–${max} 位`)
    document.title = heading.textContent = register ? t('Create account', '创建账号') : t('Sign in to Praxis', '登录 Praxis')
    intro.textContent = t('Buy and sell practical skills.', '买卖经过实践检验的个人技能。')
    nameLabel.textContent = t('Username', '账号名')
    nameLength.textContent = lengthHint(3, name.maxLength)
    nameHint.textContent = t('Use letters, numbers or Chinese characters. You can add - or _ after the first character.',
      '首位用汉字、字母或数字，之后也可用 - 和 _。')
    secretLabel.textContent = t('Password', '密码')
    secretLength.textContent = lengthHint(secret.minLength, secret.maxLength)
    checkLabel.textContent = t('Confirm password', '确认密码')
    submit.textContent = register ? t('Create account and sign in', '创建并登录') : t('Sign in', '登录')
    swap.textContent = register ? t('Already have an account? Sign in', '已有账号，去登录') : t('Create an account', '注册新账号')
    message.textContent = ''
  }
  labels()
  const form = h('form', { class: 'card login' },
    h('div', { class: 'login-head' }, heading, languageButton(labels)),
    intro,
    h('div', { class: 'field' }, h('span', { class: 'row' }, nameLabel, nameLength), name, register ? nameHint : null),
    h('div', { class: 'field' }, h('span', { class: 'row' }, secretLabel, secretLength), secret),
    register ? h('label', { class: 'field' }, checkLabel, check) : null,
    message, submit, swap)
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (submit.disabled) return
    if (secret.value.trim().length < secret.minLength) {
      message.textContent = t(`Use at least ${secret.minLength} characters excluding leading and trailing spaces.`,
        `不计首尾空格，密码至少需要 ${secret.minLength} 位。`)
      secret.focus()
      return
    }
    if (register && check.value !== secret.value) { message.textContent = t('Passwords don’t match.', '两次密码不一致'); check.focus(); return }
    submit.disabled = swap.disabled = true
    message.textContent = ''
    try { await signIn(register ? 'register' : 'login', name.value, secret.value) }
    catch (err) { message.textContent = err.message; submit.disabled = swap.disabled = false }
  })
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
    watchApprovals()
    await render()
  } catch (error) {
    if (!(error instanceof AuthError)) main.replaceChildren(h('div', { class: 'empty' }, h('p', {}, error.message), btn(t('Try again', '重试'), () => location.reload())))
  }
}
window.addEventListener('unhandledrejection', e => { if (!(e.reason instanceof AuthError)) toast(e.reason?.message || t('Something went wrong.', '出现了一个问题'), 'error') })
