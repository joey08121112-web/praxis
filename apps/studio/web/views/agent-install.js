// 登录会话和领取凭据始终分开。当前标签页只保留待核对的请求编号、公开版本和有效期。
import { h, btn } from '../ui.js'
import { api } from '../api.js'
import { t } from '../i18n.js'

const slot = 'praxis.agent.request'
const refresh = () => window.dispatchEvent(new Event('praxis:refresh'))
const tag = id => id.slice(0, 8).toUpperCase()
const orderLink = id => h('a', { href: '#/order/' + id }, t('Open order', '查看订单'))
let prefill

function pending(skillId, passport) {
  let r
  try { r = JSON.parse(sessionStorage.getItem(slot)) } catch { return }
  if (r && r.skillId === skillId && r.passport === passport && /^[a-f0-9]{32}$/.test(r.id) && r.expires > Date.now()) return r
}

// Keep optional answers out of storage and URLs. The buyer always confirms applicability by hand.
export function agentSuggestion(x) {
  const r = pending(x.id, x.passport)
  return r && r.id === prefill?.id && !r.orderId ? prefill.suggestion : undefined
}

function disconnect(r) {
  return btn(t('Disconnect', '断开连接'), async () => {
    try { await api('skills/agent-cancel', { id: r.id }) }
    catch (err) { if (err.status !== 410) throw err }
    sessionStorage.removeItem(slot)
    prefill = undefined
    refresh()
  }, { kind: 'quiet' })
}

export function agentRequest(id) {
  const code = h('input', { id: 'agent-code', type: 'text', inputmode: 'numeric', autocomplete: 'off',
    pattern: '[0-9]{8}', required: true, maxlength: 8, placeholder: '00000000' })
  const message = h('p', { class: 'error', role: 'alert' })
  const connect = btn(t('Review skill and price', '核对技能和价格'), null, { kind: 'primary', type: 'submit' })
  const form = h('form', { class: 'card login' },
    h('h1', {}, t('Connect your AI client', '连接你的 AI 客户端')),
    h('p', { class: 'muted' }, t('Request ', '请求编号 ') + tag(id) + ' · Codex / Claude Code'),
    h('p', { class: 'notice' }, t('Only enter the code from a request you started yourself. Connecting won’t place an order or send a result.',
      '只输入你刚在自己设备上发起请求后看到的配对码。连接时不会扣款，也不会发送结果。')),
    h('label', { class: 'field' }, h('span', {}, t('8-digit pairing code', '8 位配对码')), code),
    h('p', { class: 'hint' }, t('The request expires 30 minutes after it was started.', '请求自客户端发起后 30 分钟内有效。')),
    message, connect, h('a', { class: 'crumb', href: '#/' }, t('Back to marketplace', '返回技能市场')))
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (connect.disabled) return
    connect.disabled = true
    try {
      const { suggestion, ...r } = await api('skills/agent-connect', { id, code: code.value })
      if (!form.isConnected) return
      prefill = { id, suggestion }
      sessionStorage.setItem(slot, JSON.stringify(r))
      location.replace('#/skill/' + r.skillId)
    } catch (err) { message.textContent = err.message; code.select() }
    finally { connect.disabled = false }
  })
  return h('div', { class: 'page' }, h('div', { class: 'agent-connect' }, form))
}

async function download(x, note) {
  const pkg = await api('skills/' + x.id + '/client')
  const bytes = Uint8Array.from(atob(pkg.data), c => c.charCodeAt(0))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('')
  if (pkg.sha256 !== hex || pkg.passport !== x.passport || pkg.origin !== location.origin ||
      !/^praxis-call-(?:guide|choice|qa|returns|markdown)-[a-f0-9]{16}\.zip$/.test(pkg.name)) {
    throw Error(t('Package verification failed. Reload the listing.', '安装包校验失败，请刷新技能详情。'))
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
  const a = h('a', { href: url, download: pkg.name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
  const name = pkg.name.slice(0, -4)
  note.replaceChildren(h('p', { class: 'hint' }, 'SHA-256 ', h('code', {}, hex)),
    h('p', {}, t('After installation, invoke this skill with', '安装后可这样调用')),
    h('p', {}, 'Codex ', h('code', {}, '$' + name)), h('p', {}, 'Claude Code ', h('code', {}, '/' + name)))
}

export function agentInstall(x) {
  if (!x.call) return null
  const r = pending(x.id, x.passport)
  const note = h('div', { 'aria-live': 'polite' })
  return h('section', { class: 'card pad agent-install' },
    h('h2', {}, t('Use in Codex or Claude Code', '在 Codex 或 Claude Code 中使用')),
    r ? h('div', { class: 'notice' }, h('strong', {}, t('Connected · ', '已连接 · ') + tag(r.id)),
      h('p', {}, r.orderId ? t('You approved one result. Return to your client to collect it.', '已确认发送一份结果，请回到客户端领取。') :
        t('Check the price and inputs. After delivery, approve sending this result from the order page. For a previous result, open its original order.',
          '核对条件和价格，交付后在订单页确认发送结果。已有结果可直接打开原订单。')),
      h('div', { class: 'row wrap' }, r.orderId ? orderLink(r.orderId) : x.order && orderLink(x.order.id), disconnect(r))) : null,
    h('p', { class: 'muted' }, t('Connect the Praxis shopping MCP once. Codex can then find and use this skill without a separate download.',
      '接入一次 Praxis 采购 MCP，Codex 即可搜索和调用此技能，无需逐个下载安装包。')),
    h('a', { class: 'btn', href: '#/agents' }, t('Connect your agent', '接入我的 Agent')),
    h('p', { class: 'hint' }, x.call.uses
      ? t('Use further runs from the original order or shopping MCP. The optional ZIP only lets you request the first result with your approval. It contains no private method or credits.',
        '后续次数请在原订单或采购 MCP 使用。可选的 ZIP 仅用于经本人确认领取首份结果，不含私有方法、使用次数或凭据。')
      : t('The optional ZIP is a caller. You approve sharing a result from a paid order. It contains no private method or payment rights.',
        '可选安装包只含调用工具，不含私有方法或支付权限。本人确认后才会向它发送已购结果。')),
    h('div', { class: 'row wrap' },
      btn(t('Download client ZIP', '下载客户端 ZIP'), () => download(x, note), { icon: 'down' }),
      h('span', { class: 'hint' }, 'Node.js 22+ · macOS / Linux / WSL')),
    note,
    h('details', {}, h('summary', {}, t('Install and run', '安装与使用')),
      h('p', {}, t('Only run the ZIP downloaded from this site. Unzip and run one command in the folder containing SKILL.md.',
        '请只运行本站下载的安装包。解压后，在包含 SKILL.md 的目录打开终端，按需执行其中一条命令。')),
      h('code', {}, 'node scripts/invoke.mjs install codex'),
      h('code', {}, 'node scripts/invoke.mjs install claude'),
      h('code', {}, 'node scripts/invoke.mjs install both'),
      h('p', {}, t('Restart the client and invoke the installed skill by its printed name. Open its Praxis link, enter the pairing code and review the order. Only share a result with a client you trust.',
        '重启客户端，按安装时显示的名称调用技能。打开它提供的 Praxis 链接，输入配对码并核对订单。只向你信任的客户端发送结果。')),
      h('p', { class: 'hint' }, t('Use the same Praxis server. A local installation requires Praxis to be running on this computer.',
        '使用同一台 Praxis 服务。本机版需要在这台电脑上保持 Praxis 运行。'))))
}

export function agentShare(o) {
  if (!o.call || o.side !== 'buy' || !['delivered', 'completed'].includes(o.status) || !o.delivery?.hash) return null
  const r = pending(o.item.skillId, o.item.passport)
  if (!r || (r.orderId && r.orderId !== o.id)) return null
  const send = btn(t('Send this result once', '确认发送本次结果'), async () => {
    const { expires } = await api('skills/agent-share', { id: r.id, orderId: o.id, report: o.delivery.hash, confirmed: true })
    sessionStorage.setItem(slot, JSON.stringify({ ...r, expires, orderId: o.id }))
    refresh()
  }, { icon: 'send' })
  return h('section', { class: 'card pad agent-install' },
    h('h2', {}, t('Client request · ', '客户端请求 · ') + tag(r.id)),
    r.orderId ? h('p', { class: 'notice', role: 'status' }, t('Approved for one collection within five minutes. Stay signed in until your client retrieves the result. Permission ends when collected.',
      '已授权。请在 5 分钟内回到客户端领取结果，领取前请保持登录。领取后授权自动失效。')) :
      h('p', {}, t('Check the request ID on your device. Your AI client will receive only this order’s result. This cannot pay, accept delivery or start another run.',
        '请与自己设备上的请求编号核对。AI 客户端只能领取这笔订单的结果，无法代扣、验收或再次执行。')),
    h('div', { class: 'row wrap' }, !r.orderId && send, disconnect(r)))
}
