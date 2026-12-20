import { h, btn, money, MEC } from '../ui.js'
import { api } from '../api.js'
import { t } from '../i18n.js'
import { download } from './skill.js'
import { label, option, resultView, closeDraft } from './call.js'
import { skillTarget } from '../me-target.js'
import { verifyCall } from './me-proof.js'
import { review, actionName, meTag, external, when, kv, refresh } from './me-wallet.js'

export function orderLookup(statusChip, examples, example) {
  const input = (label, size, placeholder) => {
    const node = h('input', { type: 'text', class: 'mono', maxlength: size, placeholder, autocomplete: 'off', spellcheck: 'false' })
    return { node, field: h('label', { class: 'field' }, h('span', {}, label), node) }
  }
  const buyer = input(t('Public ME buyer address', '买家 ME 公开地址'), 41, 'me1…')
  const id = input(t('On-chain order ID', '链上订单号'), 36, t('32 hexadecimal characters', '32 位十六进制字符'))
  const output = h('div', { role: 'status', class: 'me-message' })
  let revision = 0
  const reset = () => { revision++; output.replaceChildren() }
  buyer.node.addEventListener('input', reset)
  id.node.addEventListener('input', reset)
  const type = h('select', { onchange: reset },
    skillTarget ? option('skill', t('Pay per use / pack', '按次使用或套餐')) : null,
    option('file', t('File sale', '文件交易')),
    option('example', t('Historical Skill contract', '历史 Skill 合约')))
  const query = btn(t('Verify order on ME', '核验链上订单'), async () => {
    const request = ++revision
    const data = { buyer: buyer.node.value.trim(), orderId: id.node.value.trim().toLowerCase().replaceAll('-', '') }
    output.textContent = t('Checking ME contract state and transactions…', '正在核对 ME 合约状态和交易…')
    try {
      const me = type.value === 'file' ? await api('skill-orders/me-lookup', data)
        : await api('skill-orders/call-lookup', { ...data, example: type.value === 'example' })
      if (request !== revision) return
      const price = Number(me.umec) / 1_000_000
      output.replaceChildren(h('div', { class: 'row wrap' }, statusChip(me.status), h('b', {}, money(price) + ' ' + MEC),
        external(me.url, me.orderId)), h('p', { class: 'hint' }, t('Checked at block ', '核验区块 ') + me.height + ' · ' + when(me.time)),
      me.releaseVerified ? h('p', { class: 'notice' }, me.executionVerified ? t('Release and first execution signatures verified. On-chain uses left · ',
        '上架与执行签名均已核验。链上首单剩余次数 ') + me.state.remaining +
        t('. For a pack, check the remaining runs in your Praxis order.', '。套餐余次请在 Praxis 订单内查看。') : t('Release verified. No execution receipt yet.', '上架签名已核验，尚无执行回执。')) : null,
      timeline({ me, price, delivery: { hash: me.state.report } }))
    } catch (e) { if (request === revision) output.replaceChildren(h('p', { class: 'error' }, e.message)) }
  }, { kind: 'primary' })
  return h('section', {}, h('h2', {}, t('Look up a public order', '查询公开订单')),
    h('div', { class: 'card pad me-lookup' }, h('p', { class: 'hint' },
      t('Choose the contract and enter a buyer address and order ID, or use an example. No signature is needed.',
        '选择合约后填写买家地址和订单号，也可以直接填入示例。只读查询，无需签名。')),
    label(t('Order type', '订单类型'), type),
    h('div', { class: 'pair' }, buyer.field, id.field),
    h('div', { class: 'row wrap' }, query, (examples || []).map(ex => btn(ex.status === 'completed'
      ? t('Fill payout example', '填入放款示例') : t('Fill refund example', '填入退款示例'), () => {
      type.value = 'file'
      buyer.node.value = ex.buyer
      id.node.value = ex.orderId
      reset()
    }, { kind: 'quiet' })), example ? btn(t('Fill single-use example', '填入按次示例'), () => {
      type.value = 'example'
      buyer.node.value = example.buyer
      id.node.value = example.orderId
      reset()
    }, { kind: 'quiet' }) : null), output))
}

function instructions(o, expired, revoked) {
  const buyer = o.side === 'buy'
  if (o.status === 'completed') return t('The seller has received the escrowed amount.', '托管款已转给卖家。')
  if (o.call && o.status === 'refunded') return t('The buyer received a full refund. This order is closed.', '买家已收到全额退款，本单已关闭。')
  if (o.status === 'refunded') return t('The buyer received the full price. Download access has ended.', '买家已收到全额退款，下载权限已关闭。')
  if (o.status === 'unpaid' && o.me.offerStatus && o.me.offerStatus !== 'listed') return t('This listing closed before payment. No payment can be made for this draft.',
    '该版本已下架，未付款的草稿无法继续支付。')
  if (o.status === 'unpaid') return t('Payment has not been confirmed. If you signed already, refresh this order before signing again.',
    '还未查到付款入块。如果已经签名，请先刷新原单，勿重复付款。')
  if (revoked) return t('The seller revoked this version. Return the escrow to the buyer.', '卖家已撤销此版本，请将托管款退还给买家。')
  if (o.status === 'delivered') {
    if (expired) return t('The review period ended. Settlement requires a signed release transaction.', '验收期已结束，仍需签名发起到期放款。')
    if (o.call && buyer) return t('Check your result before paying the seller. A full refund is available until the review deadline.',
      '请核对判断结果，再确认放款。验收截止前可全额退款。')
    return buyer ? t('Delivery verified. Download and check the file before confirming. You can request a full refund until the review deadline.',
      '交付已核验。请先下载检查文件，再确认放款。验收截止前可以全额退款。')
      : t('Delivery verified. The buyer can confirm or refund. Sign to collect payment after the review deadline.', '已核验交付。买家可确认或退款，验收期满后你可以签名结算。')
  }
  if (expired) return t('Delivery is overdue. The escrow can be returned to the buyer.', '已超过交付期限，可以退回买家。')
  if (o.call && buyer) return t('Funds are in escrow. The result will appear after delivery is recorded on ME. You can refund now.',
    '款项已托管。交付回执上链并核验后可查看结果，当前可全额退款。')
  if (o.call && o.status === 'running') return o.delivery ? t('Execution complete. Sign to record the receipt and start the review period.', '执行已完成，签名登记回执后开始验收。')
    : t('One use claimed. Run the approved version, then sign delivery.', '已领取本单的单次许可。运行核准版本后，再签名交付。')
  if (buyer) return t('Funds are in escrow. The file unlocks after the seller signs delivery. You can request a refund now.',
    '款项已进入合约托管。卖家签名交付后可以下载，也可现在退款。')
  return o.status === 'escrow'
    ? t('Claim this order first. You will sign delivery in a separate transaction.', '请先领取订单，再单独签名登记交付。')
    : t('Claim verified. Sign to record the file’s delivery digest and start the 24-hour review.', '已领取订单。签名登记文件交付摘要后，开始 24 小时验收。')
}

function actions(o, expired, revoked) {
  const buyer = o.side === 'buy', phase = o.status
  const beforeDelivery = ['escrow', 'running'].includes(phase)
  const sign = (action, kind = 'primary') => btn(actionName(action), () => review(o, action), { kind })
  if (buyer) return [
    phase === 'unpaid' && !(o.me.offerStatus && o.me.offerStatus !== 'listed') ? sign('buy') : null,
    o.call && phase === 'unpaid' ? closeDraft(o) : null,
    !o.call && (phase === 'delivered' && !revoked || phase === 'completed') ?
      btn(t('Download file', '下载文件'), () => download(o.item.skillId), { icon: 'down' }) : null,
    phase === 'delivered' && !expired && !revoked ? sign('accept') : null,
    beforeDelivery || (phase === 'delivered' && !expired) ? sign('refund', 'quiet') : null
  ]
  if (o.call && phase === 'running' && !o.delivery && !expired && !revoked) return btn(t('Run approved version', '执行核准版本'), async () => {
    await api('skill-orders/' + o.id + '/execute', { confirmed: true })
    refresh()
  }, { kind: 'primary' })
  if (beforeDelivery) return sign(expired || revoked ? 'return_funds' : phase === 'escrow' ? 'claim' : 'deliver')
  if (phase === 'delivered' && (revoked || expired)) return sign(revoked ? 'return_funds' : 'release')
  return null
}

function timeline(o) {
  const { me } = o
  const account = o.side === 'buy' ? me.buyer : o.side === 'sell' ? me.seller : null
  function transfer(tx) {
    if (!tx.recipient) return null
    const incoming = tx.recipient === account, outgoing = tx.action === 'buy' && tx.sender === account
    return [h('span', { class: 'spacer' }), h('b', { class: incoming ? 'plus' : outgoing ? 'minus' : '' },
      (incoming ? '+' : outgoing ? '−' : '') + money(o.price) + ' ' + MEC)]
  }
  const labels = {
    publish: t('Version published', '卖家登记版本'), buy: t('Payment in escrow', '买家付款，合约托管'),
    claim: t('Seller claimed order', '卖家领取订单'), deliver: t('Delivery digest recorded', '卖家登记交付摘要'),
    accept: t('Buyer confirmed and paid seller', '买家确认收货，合约放款给卖家'),
    refund: t('Full refund to buyer', '买家全额退款'), return_funds: t('Funds returned to buyer', '托管款已退回买家'),
    release: t('Paid seller after review', '验收期满，合约放款给卖家')
  }
  return h('ol', { class: 'timeline me-timeline' }, me.history.map(tx =>
    h('li', {}, h('div', { class: 'grow' },
      h('div', { class: 'row wrap' }, h('b', {}, labels[tx.action]), h('code', { class: 'muted' }, tx.action), transfer(tx)),
      h('p', { class: 'muted' }, when(tx.at) + ' · ' + t('Block ', '区块 ') + tx.height),
      h('div', { class: 'mono' }, external(tx.url, tx.txHash)),
      h('details', {}, h('summary', {}, t('Transfer details', '交易详情')),
        h('dl', { class: 'kv' }, kv(t('Signer', '签名地址'), tx.sender),
          tx.recipient ? [kv(t('Recipient', '收款地址'), tx.recipient), kv(t('Amount', '金额'), money(o.price) + ' ' + MEC)] : null,
          tx.action === 'deliver' ? kv(t('Delivery hash', '交付摘要'), me.state?.report ?? o.delivery?.hash) : null))))))
}

async function exportReceipt(id) {
  const doc = await api('skill-orders/' + id + '/receipt')
  const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }))
  const a = h('a', { href: url, download: 'praxis-me-' + doc.orderId + '.json' })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function liveOrder(cached, statusChip) {
  let o = cached, error
  try { o = await api('skill-orders/' + o.id + '/verify') }
  catch (e) { error = e.message }
  const proofNeeded = !error && cached.call && cached.side === 'buy'
  const mismatch = proofNeeded && (o.id !== cached.id || o.me?.task !== cached.me.task || !await verifyCall(o, skillTarget))
  const { me, item } = o
  const expired = o.escrow.deadline && Date.parse(me.time) >= Date.parse(o.escrow.deadline)
  const revoked = me.offerStatus === 'revoked'
  const buyer = o.side === 'buy'
  const canRefund = buyer && (['escrow', 'running'].includes(o.status) || (o.status === 'delivered' && !expired))
  document.title = item.title + ' · ' + t('ME Testnet order', 'ME 测试网订单')
  const checked = me.height ? t('Checked at block ', '核验区块 ') + me.height + ' · ' + when(me.time) : ''
  return h('div', { class: 'page' }, h('a', { class: 'crumb', href: '#/orders' }, t('← Orders', '← 订单')),
    h('div', { class: 'detail me-detail' },
      h('article', { class: 'detail-main' },
        h('div', { class: 'row wrap' }, meTag(), statusChip(o.status),
          h('span', { class: 'muted' }, buyer ? t('Purchase', '我买的') : t('Sale', '我卖的'))),
        h('h1', {}, h('a', { href: '#/skill/' + item.skillId }, item.title)),
        h('p', { class: 'muted' }, t('Seller ', '卖家 ') + item.authorName + ' · ' + money(o.price) + ' ' + MEC),
        o.call && !error && !mismatch ? resultView(o) : null,
        mismatch ? h('p', { class: 'notice', role: 'alert' }, t('The browser could not verify the execution signature or content. Check this order again in a current browser before paying.',
          '浏览器未能核对服务签名或正文摘要，已停止付款和验收。请用新版浏览器刷新原单。'))
          : error ? h('p', { class: 'notice', role: 'alert' }, t('Showing the last saved status. ', '当前为上次保存的状态。') + error)
          : h('div', { class: 'notice' }, h('p', {}, instructions(o, expired, revoked)),
            ['escrow', 'running', 'delivered'].includes(o.status) ? h('b', {}, (o.status === 'delivered' ?
              t('Review deadline · ', '验收截止 · ') : t('Delivery deadline · ', '交付截止 · ')) + when(o.escrow.deadline)) : null),
        proofNeeded && !mismatch && o.delivery?.text ? h('p', { class: 'hint' }, t('This browser checked the inputs, result and both service signatures.',
          '本浏览器已核对输入、结果摘要及两份服务签名。')) : null,
        h('div', { class: 'row wrap' }, error || mismatch ? null : actions(o, expired, revoked),
          mismatch && canRefund && o.id === cached.id && o.me.buyer === cached.me.buyer ?
            btn(actionName('refund'), () => review(o, 'refund'), { kind: 'quiet' }) : null,
          btn(t('Refresh on ME', '刷新链上记录'), refresh, { kind: error ? 'primary' : '' })),
        h('div', { class: 'block' }, h('h2', {}, t('Verified transactions', '已核验的链上交易')),
          h('p', { class: 'hint' }, checked), timeline(o))),
      h('aside', { class: 'rail' }, h('div', { class: 'card buy me-panel' },
        h('h3', {}, t('ME escrow receipt', 'ME 链上托管凭证')),
        h('dl', { class: 'kv' }, kv(t('Network', '网络'), me.chainId + ' · code ' + me.codeId),
          kv(t('Order', '订单号'), me.orderId), kv(t('Phase', '合约阶段'), me.state?.phase ?? t('Unconfirmed', '待确认')),
          kv(t('Buyer', '买家'), me.buyer), kv(t('Seller', '卖家'), me.seller),
          kv(t('Contract', '合约'), me.contract)),
        h('details', {}, h('summary', {}, o.call ? t('Execution evidence', '查看执行凭证') : t('File and commitments', '查看文件与摘要')),
          h('dl', { class: 'kv' }, o.call ? [kv(t('Build', '编译版本'), o.call.build), kv(t('Verifier', '执行服务公钥'), o.call.verifier),
            kv(o.pack ? t('Pack uses left', '套餐剩余次数') : t('Uses left', '剩余次数'), o.pack?.remaining ?? o.escrow.remaining), kv(t('Execution receipt', '执行回执'), me.state?.receipt)]
            : [kv(t('File', '文件'), item.file.name), kv('SHA-256', item.file.sha256)],
            kv(t('Version', '版本'), me.version), kv(t('Terms', '条款'), item.passport), kv(t('Task', '任务'), me.task),
            kv(t('Delivery', '交付'), o.delivery?.hash), kv('Wasm', me.wasmSha256))),
        me.state ? external(me.url, t('Query contract order', '查询合约订单')) : null,
        external(me.offerUrl, t('Query listing', '查询上架版本')),
        btn(t('Export receipt', '导出回执'), () => exportReceipt(o.id), { disabled: !!error || !!mismatch || !me.state }),
        h('p', { class: 'hint' }, o.call ? t('The contract checks the service signatures. Rules, inputs and the result stay off chain. Network fees are separate.',
          '合约核验服务签名。规则、输入和结果正文不上链，网络费另计。') : t('The contract records a delivery digest. The file stays on the server. Transfer amounts exclude network fees.',
          '交付摘要记录在链上，文件保存在服务端。交易金额不含网络手续费。'))))))
}
