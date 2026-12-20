// 作者先试算并核对每一种输出，再授权这一个版本。公开介绍必须单独编写。
import { h, btn, money, dialog } from '../ui.js'
import { api } from '../api.js'
import { categoryLabel, categoryKeys, en, t } from '../i18n.js'
import { onlineDemo } from '../demo.js'
import { skillTarget } from '../me-target.js'
import { addressField } from './me-wallet.js'
import { label, check, option, unit, questions, factsLabel, resultLabel } from './call.js'

const field = (placeholder, minlength, maxlength) => h('input', { required: true, minlength, maxlength, placeholder })
const number = (min, max, value) => h('input', { required: true, type: 'number', step: 1, min, max, value })
const hint = text => h('p', { class: 'hint' }, text)
const submit = text => btn(text, null, { kind: 'primary', type: 'submit' })
const alert = () => h('p', { class: 'error me-message', role: 'alert' })

function method(interview) {
  if (interview) return { nodes: h('p', { class: 'notice' }, t('Using the rules you just reviewed. Write the public description separately.',
    '使用刚才确认的规则。请另写公开说明，避免泄露判断方法。')), value: () => interview }
  const kind = h('select', {}, option('returns', t('Return review', '退货复核')), option('qa', t('Visual inspection', '外观质检')),
    option('choice', t('Custom yes/no decision', '自定义二选一')))
  const limits = { returns: number(1, 9999, 100), qa: number(0, 99, 2) }
  const condition = field(t('The sample is complete', '样本已经收齐'), 2, 100)
  const yes = field(t('Start review', '开始评审'), 1, 120), no = field(t('Collect more samples', '补齐样本'), 1, 120)
  const fields = h('div', { class: 'call-form' })
  function draw() {
    if (kind.value === 'choice') fields.replaceChildren(label(t('Public condition', '公开条件'), condition),
      h('div', { class: 'pair' }, label(t('Result if yes', '满足时的建议'), yes), label(t('Result if no', '不满足时的建议'), no)))
    else fields.replaceChildren(label(kind.value === 'qa' ? t('Private defect limit', '瑕疵上限（私有）')
      : t('Private fast-review limit (CNY)', '快速复核金额上限（元，私有）'), limits[kind.value]))
  }
  draw()
  kind.addEventListener('change', draw)
  return { nodes: [label(t('Decision method', '判断方式'), kind), fields], value: () => kind.value === 'choice'
    ? { kind: 'choice', condition: condition.value, yes: yes.value, no: no.value } : { kind: kind.value, limit: limits[kind.value].valueAsNumber } }
}

function settlement() {
  const select = h('select', {}, option('local', t('Simulation · test credits', '模拟托管 · 站内测试额度')),
    h('option', { value: 'me', disabled: !skillTarget }, skillTarget ? t('ME Testnet · sign with wallet', 'ME 测试网 · 钱包签名')
      : t('ME Testnet · service offline', 'ME 测试网 · 执行服务未配置')))
  const seller = addressField()
  const panel = h('div', { hidden: true }, seller.field,
    hint(t('Sign listing, claim and delivery separately. ME makes addresses, amounts and digests public. Network fees apply.',
      '上架、领取和交付都要单独签名并支付网络费。地址、金额和摘要会公开。')))
  select.addEventListener('change', () => { panel.hidden = select.value !== 'me' })
  return { field: label(t('Settlement', '结算方式'), select), panel, value: () => select.value === 'me' ? seller.value() : undefined }
}

function review(x, back, close) {
  const checked = x.runs.map(() => h('input', { type: 'checkbox', required: true }))
  const consent = h('input', { type: 'checkbox', required: true })
  const issue = alert()
  const send = submit(x.me ? t('Create listing for signature', '创建待签名版本') : t('Publish per use', '确认按次上架'))
  const edit = btn(t('Back to edit', '返回修改'), back, { kind: 'quiet' })
  const form = h('form', { class: 'dlg me-dialog' },
    h('h2', {}, t('Review before listing', '核对后上架')),
    h('div', { class: 'call-result' },
      h('div', { class: 'eyebrow' }, t('Public listing', '公开内容')),
      h('h3', {}, x.title), h('p', {}, x.summary), h('p', {}, x.limits),
      h('p', {}, questions(x).join(' · ')),
      h('b', {}, (x.me ? t('ME Testnet', 'ME 测试网') : t('Simulation', '模拟托管')) + ' · ' + money(x.price) + ' ' + unit()),
      x.me ? h('p', { class: 'mono' }, x.me.address) : null),
    h('div', {}, h('h3', {}, t('Check each sample', '逐项核对试算结果')),
      hint(t('Only you see these samples. Buyers receive the single matching output. Results may give clues about your rules.',
        '这组样例仅你可见。买家会看到命中的一条建议，多次购买可能推断部分规则。'))),
    x.runs.map((run, i) => check(checked[i], h('span', {}, factsLabel(x, run.facts), h('strong', { class: 'call-answer' }, resultLabel(x, run.text)),
      en ? h('span', { class: 'hint' }, 'Original · ' + run.text) : null))),
    check(consent, t('I have the right to sell this version and authorize the service to run it and deliver one result per order.',
      '我有权出售本版本，并授权服务按订单执行，每单交付一次结果。')),
    hint(t('Review expires in 10 minutes. Build ', '核对有效期 10 分钟。版本 ') + x.build.slice(0, 12)),
    issue, h('footer', {}, edit, send))
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (send.disabled) return
    edit.disabled = send.disabled = true
    try {
      const item = await api('skills/call-publish', { reviewId: x.reviewId, build: x.build,
        checked: x.runs.filter((_, i) => checked[i].checked).map(r => r.checkId), authorizeSale: consent.checked })
      if (form.isConnected) { close(item); location.hash = '#/skill/' + item.id }
    } catch (err) { issue.textContent = err.message; edit.disabled = send.disabled = false }
  })
  return form
}

export function openCall(interview) {
  return dialog(close => {
    const title = field(t('Example · Returns desk', '例 · 电商售后分流'), 2, 60)
    const summary = field(t('Who is this for? Keep rules private.', '适合谁，在什么情况下使用？请勿填写规则。'), 4, 400)
    const limits = field(t('When should the buyer skip this?', '哪些情况需要另行处理？'), 2, 300)
    const category = h('select', {}, categoryKeys.map(k => option(k, categoryLabel(k))))
    category.value = '其他'
    const price = h('input', { type: 'number', required: true, min: '0.01', max: 10, step: '0.01', placeholder: '0.01 – 10.00' })
    const methodFields = method(interview), payment = settlement()
    const issue = alert(), next = submit(t('Preview results', '试算并核对'))
    const cancel = btn(t('Cancel', '取消'), () => close(), { kind: 'quiet' })
    const form = h('form', { class: 'dlg me-dialog' },
      h('h2', {}, t('Sell per use', '按次出售')),
      hint(t('Keep the method on the service. The buyer receives one recommendation per order.', '方法留在服务端。买家每次购买只获得一条建议。')),
      onlineDemo ? h('p', { class: 'notice' }, t('Demo data is temporary. Avoid sensitive inputs.', '演示数据重启清空，请勿输入敏感信息。')) : null,
      methodFields.nodes, label(t('Public title', '公开标题'), title), label(t('Public description', '公开说明'), summary),
      label(t('Limits and exceptions', '适用限制与例外'), limits),
      h('div', { class: 'pair' }, label(t('Category', '分类'), category), label(t('Price per use in test MEC', '单次价格（测试 MEC）'), price)),
      payment.field, payment.panel, issue, h('footer', {}, cancel, next))
    const body = h('div', {}, form)
    const show = page => { body.replaceChildren(page); body.closest('dialog').scrollTop = 0; page.querySelector('input')?.focus({ preventScroll: true }) }
    form.addEventListener('submit', async e => {
      e.preventDefault()
      if (next.disabled) return
      next.disabled = true
      issue.textContent = ''
      try {
        const x = await api('skills/call-preview', { title: title.value, summary: summary.value, limits: limits.value,
          price: Math.round(price.valueAsNumber * 100), category: category.value, source: methodFields.value(), me: payment.value() })
        if (form.isConnected) show(review(x, () => show(form), close))
      } catch (err) { issue.textContent = err.message }
      finally { next.disabled = false }
    })
    return body
  })
}
