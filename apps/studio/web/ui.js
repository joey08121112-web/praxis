// 小型 UI 工具：所有文本都以文本节点插入（不拼接 HTML），避免注入。
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'html') el.append(svg(v))
    else if (k === 'value') el.value = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  append(el, kids)
  return el
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue
    el.append(k instanceof Node ? k : document.createTextNode(String(k)))
  }
}

// 内置图标（静态 SVG 路径，不包含用户内容）。
const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  discover: 'M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-1.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3zM9.5 20.5h5',
  mine: 'M4 5h16M4 12h16M4 19h10',
  market: 'M4 7h16l-1.2 11.1a2 2 0 0 1-2 1.9H7.2a2 2 0 0 1-2-1.9zM8.5 7V6a3.5 3.5 0 0 1 7 0v1',
  earn: 'M4 19V9m6 10V5m6 14v-7m4 7H3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.6 15H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 9.7 4.2V4a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z',
  back: 'M15 18l-6-6 6-6',
  chev: 'M9 6l6 6-6 6',
  send: 'M12 19V5M5 12l7-7 7 7',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  pause: 'M9 5v14M15 5v14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
  file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6',
  agent: 'M12 3v3M7 8h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM9.5 13h.01M14.5 13h.01',
  plus: 'M12 5v14M5 12h14',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  check: 'M5 12l5 5 9-10',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  out: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  brain: 'M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1',
  orders: 'M9 4h6v3H9zM7 5H5v16h14V5h-2M8 11h8M8 15h6',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  wallet: 'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l2-3h11l1 3M16 13.5h2',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2'
}
export function svg(name) {
  const ns = 'http://www.w3.org/2000/svg'
  const s = document.createElementNS(ns, 'svg')
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'i')
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', PATHS[name] || '')
  s.append(p)
  return s
}
export const icon = name => svg(name)

export function btn(label, onClick, { kind = '', icon: ic, small, large, disabled, title, type = 'button' } = {}) {
  const b = h('button', { type, class: ['btn', kind, small && 'small', large && 'large'].filter(Boolean).join(' '), title, disabled })
  if (ic) b.append(svg(ic))
  if (label) b.append(label)
  if (onClick) b.addEventListener('click', async (e) => {
    if (b.classList.contains('busy')) return
    b.classList.add('busy')
    try { await onClick(e) } catch (err) { toast(err.message, 'error') } finally { b.classList.remove('busy') }
  })
  return b
}

export const META = {
  status: {
    candidate: '候选', confirmed: '已确认', calibrating: '校准中', verified: '已验证', published: '已发布'
  },
  scope: { private: '仅自己使用', shared: '分享给指定的人', callable: '允许 Agent 调用', sale: '授权出售' },
  prov: {
    self: ['●', '本人表达'], guided: ['◐', '引导后确认'], source: ['▣', '授权资料'], inferred: ['○', 'AI 推断']
  },
  mode: { daily: '日常观察', moment: '刚刚的时刻', review: '任务复盘' }
}
// 金额统一以「测试 MEC 分」存储（1 = 0.01 测试 MEC）。
export const money = (cents, sign) => (sign && cents > 0 ? '+' : '') + (cents / 100).toFixed(2) + ' 测试 MEC'
export const simulated = (text = '模拟结算') => h('span', { class: 'sample', title: '演示额度与模拟结算，不涉及真实资金' }, text)
export const closed = (text = '未开放') => h('span', { class: 'chip closed', title: '需要认证，暂未开放' }, text)
export const ORDER = { escrow: '托管中', delivered: '待验收', completed: '已完成', refunded: '已退款' }
export const chip = status => h('span', { class: 'chip ' + status }, META.status[status] || status)
export const sample = (text = '示例') => h('span', { class: 'sample', title: '这是示例数据，尚未连接真实数据源' }, text)
export function prov(p) {
  if (!p) return null
  const [mark, label] = META.prov[p] || ['', p]
  return h('span', { class: 'prov ' + p, title: '出处：' + label }, h('i', {}, mark), label)
}

export function toast(text, kind = '') {
  let box = document.querySelector('.toasts')
  if (!box) { box = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box) }
  const t = h('div', { class: 'toast ' + kind }, text)
  box.append(t)
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3200)
}

export function dialog(build) {
  return new Promise(resolve => {
    const d = h('dialog')
    const close = v => { d.close(); d.remove(); resolve(v) }
    d.append(build(close))
    d.addEventListener('cancel', e => { e.preventDefault(); close(null) })
    document.body.append(d)
    d.showModal()
  })
}
export function confirmBox(title, text, { ok = '确定', danger } = {}) {
  return dialog(close => h('div', { class: 'dlg' }, h('h2', {}, title), h('p', { class: 'muted' }, text),
    h('footer', {}, btn('取消', () => close(false), { kind: 'quiet' }), btn(ok, () => close(true), { kind: danger ? 'danger' : 'primary' }))))
}

export function empty(title, text, action) {
  return h('div', { class: 'empty' }, h('h3', {}, title), h('p', {}, text), action || null)
}

export function when(iso) {
  if (!iso) return ''
  const d = new Date(iso), now = new Date()
  const mins = Math.round((now - d) / 60000)
  if (mins < 1) return '刚刚'
  if (mins < 60) return mins + ' 分钟前'
  if (mins < 60 * 24 && d.getDate() === now.getDate()) return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  if (mins < 60 * 48) return '昨天'
  return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日'
}

export function autosize(t) {
  const fit = () => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 180) + 'px' }
  t.addEventListener('input', fit)
  requestAnimationFrame(fit)
  return t
}

export function more(summary, ...content) {
  return h('details', { class: 'more' }, h('summary', {}, summary), h('div', {}, ...content))
}

export function section(title, action, ...content) {
  return h('section', { class: 'section' }, h('header', {}, h('h2', {}, title), action || null), ...content)
}

export function toggle(on, onChange, label) {
  const b = h('button', { class: 'switch', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label })
  b.addEventListener('click', async () => {
    const next = b.getAttribute('aria-checked') !== 'true'
    b.setAttribute('aria-checked', String(next))
    try { await onChange(next) } catch (e) { b.setAttribute('aria-checked', String(!next)); toast(e.message, 'error') }
  })
  return b
}
