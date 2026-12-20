// 小型 UI 工具：所有文本都以文本节点插入（不拼接 HTML），避免注入。
import { t } from './i18n.js'
export { MEC } from './i18n.js'

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'value') el.value = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of kids.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue
    el.append(c instanceof Node ? c : document.createTextNode(String(c)))
  }
  return el
}

const PATHS = {
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2C6.5 7 6.5 17 12 22C17.5 17 17.5 7 12 2Z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  plus: 'M12 5v14M5 12h14',
  down: 'M12 4v12M6 11l6 6 6-6M5 20h14',
  upload: 'M12 16V4M6 9l6-6 6 6M5 20h14',
  file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5',
  check: 'M5 12l5 5 9-10',
  send: 'M5 12h14M13 6l6 6-6 6',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  chain: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  clip: 'M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l8-8'
}
export function svg(name) {
  const ns = 'http://www.w3.org/2000/svg'
  const s = document.createElementNS(ns, 'svg')
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'i')
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', PATHS[name] || '')
  s.append(p)
  return s
}

export function btn(label, onClick, { kind = '', icon, type = 'button', disabled } = {}) {
  const b = h('button', { type, class: ['btn', kind].filter(Boolean).join(' '), disabled }, icon ? svg(icon) : null, label)
  if (onClick) b.addEventListener('click', async e => {
    if (b.classList.contains('busy')) return
    b.classList.add('busy')
    try { await onClick(e) } catch (err) { toast(err.message, 'error') } finally { b.classList.remove('busy') }
  })
  return b
}

// 金额以「测试 MEC 分」存储（1 = 0.01 测试 MEC）。
export const money = cents => (cents / 100).toFixed(2)
export const size = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB'
export const kind = name => {
  const ext = (name.split('.').pop() || '').toLowerCase()
  return { pdf: 'PDF', md: 'MD', markdown: 'MD', txt: 'TXT', doc: 'DOC', docx: 'DOC', zip: 'ZIP', json: 'JSON' }[ext] || t('File', '文件')
}

// 卖家头像：取名字首字，按名字固定配色（不含用户控制的样式）。
export function avatar(name, sz = '') {
  let n = 0
  for (const c of name) n = (n * 31 + c.codePointAt(0)) >>> 0
  return h('span', { class: 'av av' + (n % 6) + (sz ? ' ' + sz : ''), 'aria-hidden': 'true' }, [...name][0]?.toUpperCase() || '?')
}

export function toast(text, tone = '') {
  let box = document.querySelector('.toasts')
  if (!box) { box = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box) }
  const t = h('div', { class: 'toast ' + tone }, text)
  box.append(t)
  setTimeout(() => t.remove(), tone === 'error' ? 6000 : 3000)
}

export function dialog(build) {
  return new Promise(resolve => {
    const d = h('dialog')
    const close = v => { d.close(); d.remove(); resolve(v) }
    d.append(build(close))
    d.addEventListener('cancel', e => { e.preventDefault(); close(null) })
    d.addEventListener('click', e => { if (e.target === d) close(null) })
    document.body.append(d)
    d.showModal()
  })
}
