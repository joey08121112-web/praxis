import { api } from '../api.js'
import { h, btn, money, dialog, MEC } from '../ui.js'
import { t } from '../i18n.js'
import { onlineDemo } from '../demo.js'
import { addressField, review, actionName, meTag, external, refresh, kv } from './me-wallet.js'

export const termsNote = () => h('p', { class: 'hint' }, t(
  'Sign each step with a testnet wallet or med. Addresses, amounts and digests are public. The file stays on the server.',
  '每一步都需用测试网钱包或 med 签名。地址、金额和摘要公开，文件保存在服务端。'),
  onlineDemo ? t(' Files and order links are cleared when the server restarts. Save the receipt and file promptly.',
    ' 服务重启后会清空文件和订单关联，请及时保存回执和文件。') : null)

export function settlementField(onChange) {
  const seller = addressField()
  const select = h('select', { onchange: () => {
    details.hidden = select.value !== 'me'
    onChange(!details.hidden)
  } }, h('option', { value: 'local' }, t('Simulation · test credits', '模拟托管 · 站内测试额度')),
  h('option', { value: 'me' }, t('ME Testnet · wallet signature', 'ME 测试网 · 钱包签名')))
  const details = h('div', { hidden: true }, seller.field, termsNote())
  return { node: h('div', { class: 'field' },
    h('label', { class: 'field' }, h('span', {}, t('Settlement', '结算方式')), select), details),
    value: () => select.value === 'me' ? seller.value() : undefined }
}

function copy(item) {
  return dialog(close => {
    const seller = addressField()
    const price = h('input', { type: 'number', min: '0.01', max: '10', step: '0.01', value: money(item.price), required: true })
    const alert = h('p', { class: 'error', role: 'alert' })
    const prepare = btn(t('Create listing draft', '创建待签名版本'), async () => {
      try {
        if (!price.reportValidity()) return
        const draft = await api('skills/' + item.id + '/me-copy', { me: seller.value(), price: Math.round(Number(price.value) * 100) })
        close()
        location.hash = '#/skill/' + draft.id
      } catch (e) { alert.textContent = e.message }
    }, { kind: 'primary' })
    return h('div', { class: 'dlg me-dialog' }, h('h2', {}, t('List a copy on ME Testnet', '另发 ME 测试网版本')),
      h('p', {}, item.title), h('p', { class: 'hint' }, t('You will be the seller. The original listing, its price and orders stay unchanged.',
        '你将作为新版本的卖家。原商品、价格和订单保持不变。')),
      h('label', { class: 'field' }, h('span', {}, t('Price per copy in test MEC', '每份价格（测试 MEC）')), price),
      seller.field, termsNote(), alert, h('footer', {}, btn(t('Cancel', '取消'), () => close(), { kind: 'quiet' }), prepare))
  })
}

export function alternatives(item, items) {
  const versions = items.filter(x => x.me && x.file?.sha256 === item.file.sha256)
  if (!versions.length && (!item.sample && !item.mine || item.removed)) return null
  return h('div', { class: 'card buy' }, h('h3', {}, t('ME Testnet', 'ME 测试网')),
    versions.map(x => h('a', { href: '#/skill/' + x.id, class: 'link' }, x.author + ' · ' + money(x.price) + ' ' + MEC + ' →')),
    (item.sample || item.mine) && !item.removed ? btn(t('List a copy on ME', '另发测试网版本'), () => copy(item)) : null)
}

export function listingPanel(x) {
  const { me, order } = x
  const seller = x.mine, active = me.status === 'listed'
  const pending = me.status === 'pending'
  const path = 'skills/' + x.id
  const sign = action => btn(actionName(action), () => review(x, action), { kind: action === 'retire' ? 'quiet' : 'primary' })
  function actions() {
    if (seller) return [pending ? sign('publish') : null,
      active ? h('a', { href: '#/orders', class: 'btn primary' }, t('Manage sales', '查看订单并交付')) : null,
      active ? sign('retire') : null]
    if (order) return h('a', { class: 'btn primary', href: '#/order/' + order.id },
      order.status === 'unpaid' ? t('Continue to payment', '继续付款') : t('View order and receipt', '订单与凭证'))
    if (!active) return null
    const buyer = addressField(false)
    return [buyer.field, btn(t('Buy on ME Testnet', '在 ME 测试网购买'), async () => {
      const draft = await api(path + '/buy', { confirmed: true, price: x.price, passport: x.passport, buyer: buyer.value() })
      location.hash = '#/order/' + draft.id
    }, { kind: 'primary' }), h('p', { class: 'hint' }, t('Review the order before signing payment.', '下一步核对订单并签名付款。'))]
  }
  return h('div', { class: 'card buy me-panel' }, h('div', { class: 'row wrap' }, meTag(), h('span', { class: 'hint' },
    pending ? t('Awaiting signature', '待签名上架') : active ? t('Listed on chain', '已上链') : t('Closed', '已关闭'))),
    h('div', { class: 'price big' }, money(x.price), h('small', {}, MEC)),
    me.example ? h('p', { class: 'hint' }, t('A copy of a Praxis example.', '此版本来自 Praxis 内置示例。')) : null,
    h('dl', { class: 'kv' }, kv(t('Seller', '卖家地址'), me.seller), kv(t('Version', '版本'), me.version),
      me.history.map(tx => kv(tx.action, external(tx.url, '#' + tx.height)))),
    actions(),
    btn(t('Check listing on ME', '刷新链上版本'), async () => { await api(path + '/me-sync'); refresh() }),
    me.history.length ? external(me.url, t('View on-chain listing', '查看合约版本')) : null,
    h('ul', { class: 'points' },
      h('li', {}, t('The buyer pays into escrow. The seller claims the order and signs delivery before the file unlocks.',
        '买家签名付款到合约。卖家领取订单并签名交付后，买家才能下载。')),
      h('li', {}, t('Refund before delivery or within 24 hours after it. Confirming receipt pays the seller immediately.',
        '交付前或交付后 24 小时内可全额退款。确认收货立即放款。')),
      h('li', {}, t('After the review period, the seller can sign to collect payment.', '验收期满后，卖家可签名结算。'))),
    termsNote())
}
