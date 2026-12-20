import { api } from '../api.js'
import { h, btn, money, dialog, toast, MEC } from '../ui.js'
import { t, locale } from '../i18n.js'
import { network, connect, extension, checkRequest, rest, sign, isMeWallet, requestMe } from './me-sign.js'

export const refresh = () => window.dispatchEvent(new Event('praxis:refresh'))
export const meTag = () => h('span', { class: 'chip me-tag' }, t('ME Testnet', 'ME 测试网'))
export const external = (url, text) => h('a', { href: url, class: 'link', target: '_blank', rel: 'noopener noreferrer' }, text, ' ↗')
export const kv = (label, value) => [h('dt', {}, label), h('dd', { class: 'mono' }, value ?? '—')]
export const when = iso => new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'medium' })
export function actionName(action) {
  return {
    publish: t('Publish on ME', '签名上架'), retire: t('Unlist on ME', '签名下架'),
    buy: t('Pay into escrow', '付款托管'), claim: t('Claim order', '领取订单'),
    deliver: t('Record delivery', '登记交付'), accept: t('Confirm receipt and pay seller', '确认收货，放款给卖家'),
    refund: t('Request full refund', '全额退款'), return_funds: t('Return escrow to buyer', '退回买家'),
    release: t('Release after review', '到期放款')
  }[action]
}

export function addressField(seller = true) {
  const input = h('input', { type: 'text', class: 'mono', autocomplete: 'off', spellcheck: 'false', maxlength: 41, placeholder: 'me1…' })
  const message = h('span', { class: 'error', role: 'alert' })
  const link = extension() && btn(t('Use wallet address', '从钱包填入地址'), async () => {
    try { input.value = (await connect()).address; message.textContent = '' }
    catch { message.textContent = t('Couldn’t connect. Enter the public ME address for med.', '未连接钱包。可手动填写 med 的 ME 公开地址。') }
  })
  const label = seller ? t('Seller’s public ME address', '卖家 ME 公开地址') : t('Buyer’s public ME address', '买家 ME 公开地址')
  const field = h('div', { class: 'field me-field' }, h('label', { class: 'field' }, h('span', {}, label), input),
    link, message, h('p', { class: 'hint' }, t('Use your testnet address only. Never enter a seed phrase, private key or wallet password.',
      '只填你控制的测试网地址。切勿在网页填写助记词、私钥或钱包口令。')))
  const value = () => {
    const address = input.value.trim()
    if (!/^me1[a-z0-9]{38}$/.test(address)) {
      message.textContent = t('Enter the 41-character ME address starting with me1.', '请填入以 me1 开头的 41 位 ME 地址。')
      input.focus()
      throw Error(message.textContent)
    }
    message.textContent = ''
    return seller ? { network, address, confirmed: true } : address
  }
  return { field, value }
}

const txLink = hash => external(rest + '/cosmos/tx/v1beta1/txs/' + hash, hash)
const pause = () => new Promise(resolve => setTimeout(resolve, 3500))
const format = umec => (Number(umec) / 1e8).toFixed(8).replace(/0+$/, '').replace(/\.$/, '') + ' ' + MEC

export async function review(item, action) {
  const route = location.hash
  const listing = !item.me.orderId
  const path = (listing ? 'skills/' : 'skill-orders/') + item.id
  const sync = path + (listing ? '/me-sync' : '/verify')
  const prepare = async publicKey => {
    const r = await api(path + '/me-prepare', { action, confirmed: true, publicKey,
      ...(action === 'accept' ? { report: item.delivery.hash } : {}) })
    checkRequest(r, item, action)
    return r
  }
  let request = await prepare(), connection
  if (route !== location.hash) return
  return dialog(close => {
    const status = h('div', { role: 'status', class: 'me-message' })
    const summary = h('div', { class: 'me-summary' })
    const controls = h('div', { class: 'row wrap' })
    const actionButton = (label, fn, kind) => btn(label, async () => {
      if (pending) return
      pending = true
      status.replaceChildren()
      try { await fn() }
      catch (e) { status.replaceChildren(h('p', { class: 'error' }, e.message)) }
      finally { pending = false }
    }, { kind })
    let pending = false
    const check = async (hash, count = 1, background = false) => {
      for (let i = 0; i < count && status.isConnected; i++) {
        try {
          const result = await api(sync)
          if (background && (pending || location.hash !== route)) return
          const history = listing ? result.history : result.me.history
          const tx = history.find(x => x.action === action)
          if (tx && status.isConnected) {
            if (hash && tx.txHash !== hash) {
              status.replaceChildren(h('p', { class: 'notice' }, t('The order advanced under a different transaction hash. Review the confirmed record before continuing.',
                '本单已通过另一笔交易更新。请核对已入块的交易，勿重复签名。')), txLink(tx.txHash))
              refresh()
              return
            }
            close()
            toast(t('Verified on ME at block ', 'ME 已核验，区块高度 ') + tx.height)
            refresh()
            return
          }
        } catch (e) { if (count === 1 && !background) throw e }
        if (i + 1 < count) await pause()
      }
      if (background) return
      status.replaceChildren(h('p', { class: 'notice' }, t('No confirmed result yet. Check the original transaction before signing again.',
        '暂未查到已确认的结果。请先查原交易，勿重复签名。')))
      if (hash) status.append(txLink(hash))
    }
    function show() {
      const r = request
      const deadline = r.msg.buy?.valid_until
      const command = h('textarea', { class: 'mono', readonly: true, rows: 5, 'aria-label': 'med', value: r.command })
      const cli = h('details', { open: !extension() }, h('summary', {}, t('Sign in Terminal with med', '在终端用 med 签名')),
        h('p', { class: 'hint' }, t('Run this command on your own device. If needed, set PRAXIS_ME_KEYRING_DIR to your existing file keyring directory. Review the transaction in med, then check the chain here.',
          '请在自己的设备上执行。若使用独立文件密钥环，先把 PRAXIS_ME_KEYRING_DIR 设为已有目录。核对后在 med 内签名，再回这里查链。')),
        command, actionButton(t('Copy command', '复制命令'), async () => {
          try { await navigator.clipboard.writeText(r.command); status.textContent = t('Copied.', '已复制。') }
          catch { command.select(); status.textContent = t('Select and copy the command.', '请手动复制已选中的命令。') }
        }))
      summary.replaceChildren(
        h('dl', { class: 'kv' },
          kv(listing ? t('Version', '版本') : t('Order ID', '订单号'), item.me.orderId ?? item.me.version),
          kv(t('Signer', '签名地址'), r.sender), kv(t('Contract', '合约'), r.contract),
          action === 'buy' ? kv(t('Seller', '卖家'), item.me.seller) : null,
          item.call?.uses ? kv(t('Pack size', '套餐次数'), t(item.call.uses+' runs including the first', item.call.uses+' 次，含首次执行')) : null,
          kv(item.call?.uses ? t('Total pack price', '套餐总价') : t('Order price', '价格'), money(item.price) + ' ' + MEC),
          kv(t('New deposit', '本次转入托管'), format(r.funds[0]?.amount ?? '0')),
          r.recipient ? kv(t('Recipient', '收款地址'), r.recipient) : null,
          kv(t('Network fee', '网络手续费'), isMeWallet(connection) ? t('Set by Meta Earth Wallet. Check it in the wallet popup.', '由 Meta Earth Wallet 设定，请在钱包弹窗中核对') : format(r.fee)),
          kv(t('Wallet balance', '钱包余额'), format(r.balance)),
          isMeWallet(connection) ? null : kv(t('Block limit', '最晚区块'), r.timeoutHeight),
          deadline ? kv(t('Quote expires', '报价到期'), when(Number(BigInt(deadline) / 1_000_000n))) : null),
        h('details', {}, h('summary', {}, t('Contract message', '查看合约消息')), h('pre', { class: 'mono' }, JSON.stringify(r.msg, null, 2))),
        cli)
      controls.replaceChildren()
      if (extension()) controls.append(actionButton(connection ? t('Sign and broadcast', '签名并广播') : t('Connect wallet', '连接钱包'), async () => {
        if (!connection) {
          const next = await connect(r.sender)
          if (next.address !== r.sender) throw Error(t('Switch to the signer address above.', '请切换到上方签名地址。'))
          request = await prepare(next.publicKey)
          connection = next
          show()
          return
        }
        if (deadline && Date.now() >= Number(BigInt(deadline) / 1_000_000n)) throw Error(t('Refresh the expired quote.', '报价已到期，请刷新交易预览。'))
        if (isMeWallet(connection)) {
          // The wallet signs and broadcasts in one step, so the hash only exists afterwards.
          controls.replaceChildren()
          status.textContent = t('Review and confirm in the Meta Earth Wallet popup…', '请在 Meta Earth Wallet 弹窗中核对并确认…')
          let hash
          try { hash = await requestMe(r, connection) }
          catch (e) { if (status.isConnected) show(); throw e }
          if (!status.isConnected || location.hash !== route) return
          controls.replaceChildren(actionButton(t('Check transaction', '查询原交易'), () => check(hash)))
          summary.replaceChildren(h('p', { class: 'hint' }, t('Transaction hash', '交易哈希')), txLink(hash))
          status.textContent = t('Waiting for inclusion in a block…', '正在等待入块…')
          await check(hash, 10)
          return
        }
        const { hash, send } = await sign(r, connection)
        if (!status.isConnected || location.hash !== route) return
        // From here on, a network failure is an uncertain result. Never resubmit automatically.
        controls.replaceChildren(actionButton(t('Check transaction', '查询原交易'), () => check(hash)))
        summary.replaceChildren(h('p', { class: 'hint' }, t('Transaction hash', '交易哈希')), txLink(hash))
        status.textContent = t('Waiting for inclusion in a block…', '正在等待入块…')
        const sent = await send().catch(() => false)
        if (!sent) status.textContent = t('Broadcast result unknown. Checking the chain…', '广播结果未明，正在查链…')
        await check(hash, 10)
      }, 'primary'))
      controls.append(actionButton(t('Check on ME', '查询链上结果'), () => check(), extension() ? '' : 'primary'),
        actionButton(t('Refresh preview', '刷新交易预览'), async () => {
          request = await prepare(connection?.publicKey)
          show()
        }, 'quiet'))
    }
    show()
    // med signs in a separate terminal. A completed transfer must not leave a stale
    // payment command on screen. Poll only the original order, never a fresh quote.
    if (action === 'buy' && !extension()) {
      const until = Date.now() + 10 * 60_000
      const poll = async () => {
        if (!status.isConnected || route !== location.hash || Date.now() >= until || extension()) return
        if (!pending && !document.hidden) await check(null, 1, true)
        if (status.isConnected) setTimeout(poll, 10_000)
      }
      setTimeout(poll, 6_000)
    }
    return h('div', { class: 'dlg me-dialog' }, h('p', { class: 'eyebrow' }, network + ' · ' + action),
      h('h2', {}, actionName(action)), h('p', {}, listing ? item.title : item.item.title),
      h('p', { class: 'notice' }, action === 'accept'
        ? t('This pays the seller and ends your refund right. Check the delivery first.', '确认后立即放款，无法再退款。请先核对交付。')
        : action === 'refund' ? t('The full price returns to the buyer. This closes the order. Network fees are separate.', '全额退回买家，订单随即关闭。网络手续费另计。')
          : t('Review these public testnet details. Sign only inside your wallet or med.', '请核对下列公开的测试网交易信息。只在钱包或 med 内签名。')),
      extension() && extension() === window.meWallet ? h('p', { class: 'hint' }, t('Meta Earth Wallet: switch the wallet’s network to Testnet before connecting.',
        'Meta Earth Wallet：连接前请先在钱包里把网络切换到测试网（Testnet）。')) : null,
      summary, status, controls, btn(t('Close', '关闭'), () => close(), { kind: 'quiet' }))
  })
}
