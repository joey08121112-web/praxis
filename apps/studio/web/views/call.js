// 按次页只收集固定条件。每份报价或付款草稿绑定一次提交，网络重试沿用原编号。
import { h, btn, money, MEC, avatar } from '../ui.js'
import { api } from '../api.js'
import { categoryLabel, en, t } from '../i18n.js'
import { skillTarget } from '../me-target.js'
import { addressField, review, actionName, meTag, external, refresh, kv } from './me-wallet.js'
import { agentInstall, agentShare, agentSuggestion } from './agent-install.js'

export const perUse = () => t('Pay per use', '按次使用')
export const unit = () => MEC + t(' / use', ' / 次')
export const label = (name, node) => h('label', { class: 'field' }, h('span', {}, name), node)
export const check = (node, text) => h('label', { class: 'consent call-check' }, node, h('span', {}, text))
export const option = (value, text) => h('option', { value }, text)
export const questions = s => ({
  returns: [t('Are the receipts complete?', '凭证是否齐全'), t('Item value (whole CNY)', '商品金额（元）')],
  qa: [t('Is the image clear?', '图像是否清晰'), t('Number of visible defects', '外观瑕疵（处）')]
}[s.kind] ?? s.questions)
export function factsLabel(s, f) {
  const [a, b] = questions(s)
  if (s.kind === 'guide') return f.known.every(Boolean) ? t('All items checked', '已逐项核实') : t('Checklist incomplete', '清单未核实')
  const yes = s.kind === 'choice' ? f.condition : f.gate
  return a + ' · ' + (yes ? t('Yes', '是') : t('No', '否')) + (f.gate ? ' · ' + b + ' ' + f.value : '')
}

// 仅翻译固定的模板文案。作者的原话和交易所签署的正文保持原样，可供核对。
export function resultLabel(skill, text) {
  if (!en) return text
  const canned = {
    returns: { '补齐凭证': 'Collect missing receipts', '进入快速复核': 'Use expedited review', '主管复核': 'Request supervisor review' },
    qa: { '重新拍摄': 'Retake the photo', '常规复核': 'Use standard review', '加严复检': 'Apply stricter inspection' }
  }
  const match = /^(?:本次判断建议为|第一步建议为)「(.+)」。$/s.exec(text)
  if (!match) return skill.kind === 'guide' ? 'Complete the checklist before ordering.' : text
  return (skill.kind === 'guide' ? 'Suggested first step · ' : 'Recommendation · ') +
    (canned[skill.kind]?.[match[1]] ?? match[1])
}

function inputs(s, suggestion) {
  const qs = questions(s), ok = { applies: true, exception: 'none' }
  if (s.kind === 'guide') {
    const list = qs.map(() => h('input', { type: 'checkbox', required: true }))
    return { nodes: qs.map((q, i) => check(list[i], q)), value: () => ({ ...ok, known: list.map(n => n.checked) }) }
  }
  const choice = s.kind === 'choice'
  const gate = h('select', { required: true }, option('', t('Choose…', '请选择')), option('yes', t('Yes', '是')), option('no', t('No', '否')))
  const amount = h('input', { type: 'number', min: 0, step: 1, required: true, disabled: true, inputmode: 'numeric' })
  const field = label(qs[1], amount)
  field.hidden = true
  gate.addEventListener('change', () => { field.hidden = amount.disabled = gate.value !== 'yes' })
  if (suggestion) {
    gate.value = (choice ? suggestion.condition : suggestion.gate) ? 'yes' : 'no'
    if (!choice && suggestion.gate) {
      field.hidden = amount.disabled = false
      amount.value = suggestion.value
    }
  }
  return { nodes: [label(qs[0], gate), choice ? null : field], value: () => choice ? { ...ok, condition: gate.value === 'yes' }
    : { ...ok, gate: gate.value === 'yes', value: amount.disabled ? null : amount.valueAsNumber } }
}

function purchase(x, balance) {
  if (x.removed || (x.me && x.me.status !== 'listed')) return null
  if (!x.canExecute) return h('p', { class: 'error' }, t('Execution is unavailable for this version.', '本版执行服务暂不可用'))
  if (x.me && (!skillTarget || x.me.contract !== skillTarget.contract || x.call.verifier !== skillTarget.verifier)) {
    return h('p', { class: 'error' }, t('The ME execution service for this version is offline.', '本版 ME 执行服务未连接，暂停购买。'))
  }
  const buyer = x.me && addressField(false)
  const suggested = agentSuggestion(x)
  const choice = inputs(x.call, suggested)
  const applies = h('input', { type: 'checkbox', required: true })
  const error = h('p', { role: 'alert', class: 'error me-message' })
  const form = h('form', { class: 'call-form' }, h('h3', {}, t('Your case', '本次判断条件')),
    suggested ? h('p', { class: 'notice' }, t('Check the inputs suggested by your client.', '条件已由客户端预填，请逐项核对。')) : null, choice.nodes, buyer?.field,
    check(applies, t('I meet the listed conditions and no exception applies.', '我已核对适用范围，确认没有触发例外。')), error)
  const low = !x.me && balance < x.price
  const path = 'skills/' + x.id + '/buy'
  let quote, requestId, waiting = false
  const submit = btn(x.me ? t('Review ME order', '核对 ME 订单') : t('Pay and run once', '确认托管并运行一次'), null, { kind: 'primary', type: 'submit', disabled: low })
  form.append(submit, h('p', { class: low ? 'error' : 'hint' }, x.me
    ? t('Sign payment separately. The seller must claim and deliver this order.', '下一步单独签名付款。卖家领取后执行并签名交付。')
    : (low ? t('Insufficient credits · ', '额度不足 · ') : t('Available · ', '可用额度 · ')) + money(balance) + ' ' + MEC))
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (waiting || low) return
    waiting = submit.disabled = true
    error.textContent = ''
    const facts = choice.value(), passport = x.passport
    try {
      let order
      if (x.me) {
        requestId ??= crypto.randomUUID()
        order = await api(path, { buyer: buyer.value(), confirmed: true, passport, price: x.price, requestId, facts })
      } else {
        quote ??= await api('market/cap-' + x.id + '/quote', { passport, maxPrice: x.price })
        if (!form.isConnected) return
        order = await api(path, { quoteId: quote.id, passport, confirmed: true, problem: x.summary, facts })
      }
      if (form.isConnected) location.hash = '#/order/' + order.id
    } catch (err) {
      error.textContent = err.message + t(' Check Orders before trying again.', ' 重试前请先核对订单列表。')
      waiting = submit.disabled = false
    }
  })
  return form
}

export function closeDraft(x, listing = false) {
  const label = listing ? t('Close listing draft', '关闭上架草稿') : t('Close unpaid draft', '关闭未付款草稿')
  return btn(label, async () => {
    if (!confirm(t('Close only if you have not signed. A signed transaction may still be pending. Check ME first.',
      '仅在还未签名时关闭草稿。若已签名，可能仍在等待入块，请先刷新链上记录。'))) return
    const path = listing ? 'skills/' : 'skill-orders/'
    await api(path + x.id + '/call-close', { confirmed: true, commitment: listing ? x.passport : x.me.task })
    location.hash = listing ? '#/mine' : '#/skill/' + x.item.skillId
  }, { kind: 'quiet' })
}

function actions(x, balance) {
  const { me, order } = x
  if (x.mine) {
    const sign = action => btn(actionName(action), () => review(x, action), { kind: action === 'publish' ? 'primary' : '' })
    return [me?.status === 'pending' ? sign('publish') : h('a', { class: 'btn primary', href: '#/orders' }, t('Manage sales', '查看销售订单')),
      me?.status === 'listed' ? sign('retire') : me?.status === 'pending' ? closeDraft(x, true) : null,
      h('p', { class: 'hint' }, me?.status === 'pending' ? t('Only you can see this pending version.', '待签名版本仅你可见。')
        : t('You keep the rules. Each order delivers one result.', '规则由你保留，每份订单只交付一次结果。'))]
  }
  const active = order && !['refunded', 'completed'].includes(order.status)
  return [order ? h('a', { href: '#/order/' + order.id, class: active ? 'btn primary' : 'link' }, active
    ? t('Continue existing order', '继续处理已有订单') : t('View last result →', '查看上次结果 →')) : null,
  active ? null : purchase(x, balance)]
}

export function callDetail(x, balance) {
  const { call: s, me } = x
  return h('div', { class: 'detail me-detail call-detail' },
    h('article', { class: 'detail-main' },
      h('div', { class: 'row wrap' }, h('span', { class: 'cat' }, categoryLabel(x.category)), h('span', { class: 'badge' }, perUse()),
        h('span', { class: 'call-mobile-price' }, money(x.price) + ' ' + unit()),
        x.removed ? h('span', { class: 'tag' }, t('Unlisted', '已下架')) : null),
      h('h1', {}, x.title),
      h('a', { class: 'byline', href: '#/seller/' + encodeURIComponent(x.author) }, avatar(x.author, 'sm'), x.author,
        h('span', { class: 'muted' }, ' · ' + t(x.sales + ' paid uses', '已成交 ' + x.sales + ' 次'))),
      h('div', { class: 'block' }, h('h2', {}, t('When to use it', '适用场景')), h('p', { class: 'body' }, x.summary)),
      h('div', { class: 'block' }, h('h2', {}, t('Limits and exceptions', '适用限制与例外')), h('p', { class: 'body' }, x.limits)),
      h('div', { class: 'block' }, h('h2', {}, t('What you receive', '你将获得')),
        h('p', { class: 'body' }, s.kind === 'guide' ? t('Check every item to get the author’s first suggested step.', '核对清单后，获得作者建议的第一步。')
          : t('Submit the facts to receive one recommendation and its receipt.', '提交条件后，获得一条判断建议和本单回执。')),
        h('p', { class: 'hint' }, t('The service runs the rules privately. No source package or resale rights are included.',
          '规则留在执行服务中。购买仅含单次使用权，不提供规则源包或转售授权。')))),
    h('aside', { class: 'rail' }, h('div', { class: 'card buy me-panel' },
      me ? meTag() : h('span', { class: 'hint' }, t('Simulation · no blockchain transfer', '模拟托管 · 不上链')),
      h('div', { class: 'price big' }, money(x.price), h('small', {}, unit())),
      actions(x, balance),
      me ? [h('dl', { class: 'kv' }, kv(t('Seller', '卖家地址'), me.seller), kv(t('Contract', '合约'), me.contract)),
        btn(t('Check listing on ME', '刷新链上版本'), async () => { await api('skills/' + x.id + '/me-sync'); refresh() }),
        me.history.length ? external(me.url, t('View on-chain listing', '查看合约版本')) : null] : null,
      h('ul', { class: 'points' },
        h('li', {}, t('Review or refund within 24 hours of delivery. The seller can collect after that.', '交付后 24 小时内可验收或退款，到期后可结算给卖家。')),
        h('li', {}, me ? t('ME addresses, amounts and digests are public. Wallet fees apply.', 'ME 地址、金额与摘要公开。每笔签名交易另付网络费。')
          : t('The seller can see the facts after claiming. Keep inputs non-sensitive.', '卖家领取后可见判断条件，请勿提交敏感信息。'))))),
    h('div', { class: 'call-extras' },
      !x.removed && !x.mine ? agentInstall(x) : null,
      h('div', { class: 'block' }, h('h2', {}, t('Version evidence', '版本凭证')),
        h('p', { class: 'hint' }, t('The author checked ' + s.trials + ' examples. The service signs each execution. Check the advice independently.',
          '作者核对了 ' + s.trials + ' 组样例。服务为每次执行签发回执，建议是否适用仍需你判断。')),
        h('details', {}, h('summary', { class: 'link' }, t('View version identifiers', '查看版本与核对摘要')),
          h('dl', { class: 'kv call-proof' }, kv(t('Build', '版本'), s.build), kv(t('Approval', '核对记录'), s.validation), kv(t('Executor', '执行器'), s.executor))))))
}

export function resultView(o) {
  return [
    o.facts ? h('p', { class: 'hint' }, factsLabel(o.call, o.facts)) : null,
    o.delivery?.text && ['delivered', 'completed'].includes(o.status) ? [
      h('div', { class: 'call-result' }, h('p', { class: 'eyebrow' }, t('Single-use result', '本次结果')), h('p', {}, resultLabel(o.call, o.delivery.text)),
        en ? h('details', {}, h('summary', {}, 'Original signed text'), h('p', {}, o.delivery.text)) : null),
      agentShare(o)] : null,
    h('p', { class: 'hint' }, (o.escrow.remaining === 0 ? t('No uses left.', '剩余次数为 0。') : '') +
      t(' One order covers one case. Changing the inputs requires a new order.', ' 一单只处理一组条件，变更条件需另下单。'))
  ]
}
