import { h, btn, dialog, money, MEC, svg, toast } from '../ui.js'
import { api } from '../api.js'
import { t } from '../i18n.js'
import { addressField, refresh, when, review, external } from './me-wallet.js'
import { connect, contract, sign, rest, network } from './me-sign.js'

const price = n => money(n) + ' ' + MEC
const short = s => s.slice(0,8) + '…' + s.slice(-6)
const row = (...args) => h('div',{class:'row wrap'},args)
const hint = s => h('p',{class:'hint'},s)
const field = (title,input) => h('label',{class:'field'},h('span',{},title),input)
const more = (label, ...nodes) => h('details',{class:'shop-more'},h('summary',{},label),...nodes)
const lines = entries => h('dl',{class:'shop-values'},entries.filter(x => x[1] != null).flatMap(([k,v]) => [h('dt',{},k),h('dd',{},v)]))
const footer = (...items) => h('footer',{class:'wrap'},items)
const tag = label => h('span',{class:'shop-tag'},label)
const unit = (p,n) => p.role === 'buyer' ? price(n) : t(n + ' actions',n + ' 次操作')
function budget(p) {
  return lines([
    ...(p.files ? [[t('Files','文件技能'),unit(p,p.files)]] : []),
    ...(p.calls ? [[t('Per-use skills','按次技能'),unit(p,p.calls)]] : []),
    ...(p.role === 'buyer' ? [[t('Per purchase','单笔上限'),price(p.perOrder)]] : []),
    ...(p.instantOnly ? [[t('Automatic purchases','自动采购'),t('Verified auto-delivery only','仅限可自动交付')]] : []),
    [t('Fee allowance','手续费上限'),(p.feeCount * 0.0005).toFixed(4) + ' ' + MEC],
    [t('Expires','到期时间'),when(p.expires)]
  ])
}

const walletDetails = p => lines([[t('Wallet','本人钱包'),p.wallet],[t('Delegate','受托地址'),p.delegate],
  [t('File contract','文件合约'),p.files ? contract : null],[t('Per-use contract','按次合约'),p.calls ? p.skillContract : null]])
const labels = () => ({
  grant:t('Authorize on ME','在 ME 上授权'),revoke:t('Revoke contract access','撤销合约权限'),
  'revoke-fees':t('Revoke fee allowance','撤销手续费授权')
})
// med receives only a declarative, public policy. The local CLI builds the two native
// messages, checks the chain and asks for human confirmation in a terminal.
function medPermission(p,action) {
  const file = 'praxis-me-' + action + '-' + p.id.slice(0,8) + '.json'
  const download = () => {
    const { role,wallet,delegate,files,calls,perOrder,feeCount,expires } = p
    const doc = { format:'praxis-me-permission-v1',origin:location.origin,chainId:network,contract,action,
      role,wallet,delegate,files,calls,perOrder,feeCount,expires,skillContract:calls ? p.skillContract : null }
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}))
    const a = h('a',{href:url,download:file})
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(()=>URL.revokeObjectURL(url),10000)
  }
  return more(t('Sign locally with med','用本机 med 签名'),
    hint(t('Download the public policy. From a trusted Praxis checkout, check the site, both addresses and limits in your terminal before unlocking med.',
      '下载公开授权参数。在可信的 Praxis 项目根目录运行下方命令，核对站点、双方地址和额度后再解锁 med。')),
    btn(t('Download public policy','下载公开授权参数'),download),
    h('pre',{class:'mono'},'node scripts/me-permission.mjs ~/Downloads/'+file),
    hint(t('Check the actual download path. Enter your wallet password only in med. After inclusion, check the allowance on this page.',
      '请以实际下载路径为准。口令只输入到 med。授权入块后回到此页核验授权。')))
}
async function permission(p,action) {
  const route = location.hash
  let verified = false
  await dialog(close => {
    const status = h('div',{role:'status',class:'shop-message'})
    const grant = action === 'grant'
    let sent = false
    const approve = btn(t('Sign in wallet','打开钱包签名'),async () => {
      if (sent) return
      status.textContent = t('Checking wallet and network…','正在核对钱包和网络…')
      try {
        const signer = await connect()
        if (signer.address !== p.wallet) throw Error(t('Switch to the wallet shown here.','请切换到此处显示的钱包。'))
        const request = await api('shop/'+p.id+'/prepare',{action,publicKey:signer.publicKey})
        if (!status.isConnected || route !== location.hash) return
        const tx = await sign(request,signer,p,action)
        if (!status.isConnected || route !== location.hash) return
        sent = true
        approve.disabled = true
        const ok = await tx.send().catch(() => false)
        status.replaceChildren(hint(ok ? t('Submitted. Check ME before retrying.','已提交，重试前请先查链。') :
          t('Broadcast unknown. Check the original transaction.','广播结果未明，请查询原交易。')),
          external(rest+'/cosmos/tx/v1beta1/txs/'+tx.hash,short(tx.hash)))
        if (grant && ok) {
          for (let n=0; n<6 && status.isConnected; n++) {
            try {
              await api('shop/'+p.id+'/check',{})
              verified = true
              status.prepend(h('strong',{},t('Delegation verified on ME.','ME 已核实链上授权。')))
              break
            } catch { await new Promise(resolve => setTimeout(resolve,2200)) }
          }
        }
      } catch(e) { status.replaceChildren(h('p',{class:'error'},e.message)) }
    },{kind:'primary'})
    return h('div',{class:'dlg shop-dialog'},tag('ME · mechain_400-1'),h('h2',{},labels()[action]),
      grant ? h('p',{},p.role === 'buyer' ? t('Allow only purchases on the listed contracts. Praxis enforces the per-order limit. The chain enforces the contract totals, fees and expiry.',
        '仅允许在下方合约购买。Praxis 检查单笔上限，ME 限制各合约总额、手续费和有效期。') :
        t('Allow only claim and delivery, with no transfer of sale funds. Each order uses two actions.','只允许领取和登记交付，不能转移货款。每单消耗两次操作。')) : hint(t('Contract access and fees have separate revocations. Check both on ME.','合约权限和手续费授权各自撤销，请在 ME 上分别核对。')),
      grant && budget(p),walletDetails(p),
      hint(t('This signature costs 0.0005 test MEC. The delegate key stays on the Praxis server.','本次签名另需 0.0005 测试 MEC。受托密钥由 Praxis 服务保管。')),
      medPermission(p,action),status,footer(btn(t('Close','关闭'),()=>close(),{kind:'quiet'}),approve))
  })
  if (verified && route === location.hash) refresh()
}

function whole(s,max=100) {
  if (!/^\d{1,3}$/.test(s) || Number(s)>max) throw Error(t('Enter a whole number up to '+max+'.','请输入不超过 '+max+' 的整数。'))
  return Number(s)
}
function amount(s,max) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s) || Number(s)>max) throw Error(t('Enter up to '+max+' MEC with at most two decimals.','金额不超过 '+max+' MEC，最多两位小数。'))
  const [a,b=''] = s.split('.')
  return Number(a)*100 + Number(b.padEnd(2,'0'))
}
function setup(settings,seller=false) {
  return dialog(close => {
    const name = h('input',{value:seller ? t('Fulfilment','自动交付') : 'Codex',maxlength:32,required:true})
    const code = h('input',{class:'mono',placeholder:'ABCD 1234 EF56',autocomplete:'off',maxlength:16})
    const days = h('select',{},[1,7,30].map(n=>h('option',{value:n,selected:n===7},t(n+(n===1?' day':' days'),n+' 天'))))
    const address = addressField(seller)
    const number = (value='0')=>h('input',{value,inputmode:seller?'numeric':'decimal',autocomplete:'off'})
    const files = number(), calls = number(), limit = number(), count = number('10')
    const warning = h('p',{class:'error',role:'alert'})
    const accepted = h('input',{type:'checkbox'})
    const auto = h('input',{type:'checkbox',checked:seller})
    const openApproval = h('input',{type:'checkbox',checked:true})
    const instantOnly = h('input',{type:'checkbox'})
    const fields = h('div',{class:'shop-fields'},
      hint(seller ? t('Two actions per order. Only orders initiated through Praxis MCP are eligible.','一笔订单消耗两次操作，只处理通过采购 MCP 发起的订单。') :
        !settings.fileContract ? t('Set a total spending limit in test MEC. Pack usage incurs no extra payment.', '填写按次采购的测试 MEC 总预算。套餐内使用不再扣款。') : t('Amounts in test MEC. Each contract has its own non-renewing cap. Set either to zero to require approval.','单位为测试 MEC。两个合约分别限额，到期不续。某项设为零时，每次都需要你确认。')),
      h('div',{class:'pair'},settings.fileContract && field(seller?t('File actions','文件操作次数'):t('File budget','文件技能预算'),files),
        settings.skillContract ? field(seller?t('Per-use actions','按次操作次数'):t('Per-use budget','按次技能预算'),calls) :
          hint(t('No per-use contract configured.','该站点尚未配置按次合约。'))),
      h('div',{class:'pair'},!seller && field(t('Per purchase','单笔上限'),limit),field(t('Fee uses (1–100)','手续费次数（1–100）'),count)),
      !seller && h('label',{class:'shop-check'},instantOnly,t('Ask first if automatic delivery cannot be verified.','无法核实卖家可自动交付时，先问我。')),
      !seller && hint(t('Otherwise the payment may wait in escrow for the seller.','未勾选时，货款可能先进入托管，等待卖家手动交付。')),
      hint(t('Each delegated transaction can use 0.0005 test MEC in fees. Refunds do not replenish the allowance.','每笔代签手续费为 0.0005 测试 MEC。退款不会恢复自动额度。')))
    fields.hidden = !seller
    auto.onchange = () => { fields.hidden = !auto.checked }
    const submit = btn(t('Save connection','保存连接'),async () => {
      try {
        if (!accepted.checked) throw Error(t('Review and check the authorization first.','请先阅读并勾选授权。'))
        const n = node => !auto.checked ? 0 : seller ? whole(node.value) : amount(node.value,100)
        const form = { role:seller?'seller':'buyer', name:name.value.trim(), days:Number(days.value), confirmed:true,
          files:n(files), calls:n(calls), perOrder:!seller && auto.checked ? amount(limit.value,10) : 0,
          feeCount:auto.checked ? whole(count.value) : 0, openApproval:!seller && openApproval.checked,
          instantOnly:!seller && auto.checked && instantOnly.checked,
          wallet:seller ? address.value().address : address.value(), ...(!seller && {code:code.value.toUpperCase().replace(/[\s-]/g,'')}) }
        if (!seller && !/^[A-F0-9]{12}$/.test(form.code)) throw Error(t('Enter the 12 characters shown by your own Codex.','请输入自己 Codex 显示的 12 位配对码。'))
        if (auto.checked && (!form.feeCount || !(form.files+form.calls) || (!seller && (!form.perOrder || form.perOrder>Math.max(form.files,form.calls))))) {
          throw Error(t('Set a positive budget and fee count. The per-order cap must fit a budget.','请设置正数额度和手续费次数。单笔上限不能超过最大的分项预算。'))
        }
        const p = await api('shop/connect',form)
        const agreed = ['role','name','wallet','files','calls','feeCount','perOrder','days','openApproval','instantOnly']
        if (agreed.some(k=>form[k]!==p[k]) || !!p.delegate!==auto.checked ||
          p.skillContract!==settings.skillContract || p.expires>Date.now()+form.days*86400000+60000) {
          refresh()
          throw Error(t('Connection differs from your settings. Do not sign. Check and disable this connection.','返回的连接与设置不符，请勿签名。请核对并停用该连接。'))
        }
        close()
        refresh()
        if (p.delegate) await permission(p,'grant')
        else toast(t('Connected. Purchases require your wallet.','已连接。每笔购买都需要你签名。'))
      } catch(e) { warning.textContent=e.message }
    },{kind:'primary'})
    return h('div',{class:'dlg shop-dialog'},h('h2',{},seller?t('Automate delivery','开启自动交付'):t('Connect an agent','连接 Agent')),
      !seller && field(t('Pairing code from Codex','Codex 配对码'),code),
      h('div',{class:'pair'},field(t('Connection name','连接名称'),name),field(t('Expires after','授权期限'),days)),
      address.field,
      settings.automatic && !seller && h('label',{class:'shop-check'},auto,t('Buy automatically within my limits','在预算内自动购买')),
      fields,
      !seller && h('label',{class:'shop-check'},openApproval,t('Open the Praxis review page on this agent’s computer if no active tab is detected.',
        '需要确认且没有打开的网页时，在 Agent 所在电脑自动打开 Praxis 确认页。')),
      h('label',{class:'shop-check'},accepted,seller ? t('I authorize the service to fulfil my eligible sales and run my published rules.','我同意服务代为交付符合条件的订单，并执行我已发布的规则。') :
        t('This code came from my own agent. Allow it to receive what it buys. Only I can accept or refund.','配对码来自我自己的 Agent。我允许它读取所购内容。签收和退款由我决定。')),
      warning,footer(btn(t('Cancel','取消'),()=>close(),{kind:'quiet'}),submit))
  })
}

function connection(p) {
  const buyer = p.role === 'buyer', left = p.remaining
  const status = h('div',{class:'shop-message',role:'status'})
  const verify = async () => {
    status.textContent=t('Checking ME…','正在查询 ME…')
    try {
      const a = await api('shop/'+p.id+'/check',{})
      if (grant) grant.hidden = true
      status.replaceChildren(h('strong',{},t('Verified on ME','链上已核实')),lines([
        ...(p.files ? [[t('Files left','文件剩余'),unit(p,a.remaining[contract]??0)]] : []),
        ...(p.calls ? [[t('Per-use left','按次剩余'),unit(p,a.remaining[p.skillContract]??0)]]:[]),
        [t('Fee uses left','手续费剩余次数'),a.feeCount]
      ]))
    } catch(e) { status.textContent=e.message }
  }
  const grant = p.delegate && p.active && !p.checkedAt ? btn(labels().grant,()=>permission(p,'grant')) : null
  const disable = async () => {
    if (!confirm(t('Disable this connection immediately? Wallet revocation is separate.','立即停用该连接？链上权限仍需在钱包中单独撤销。'))) return
    await api('shop/'+p.id+'/disable',{})
    refresh()
  }
  const meter = (title,remaining,total) => total ? h('div',{class:'shop-meter'},
    hint(title),h('strong',{},buyer ? money(remaining) : remaining), h('span',{},' / '+unit(p,total)),
    h('progress',{max:total,value:remaining,'aria-label':title})) : null
  return h('article',{class:'card shop-card'},
    row(h('h2',{},p.name),tag(buyer?t('Buyer','采购'):t('Seller','交付')),hint(p.active ? t('Expires ','到期 ')+when(p.expires) : t('Inactive','已停用'))),
    p.delegate && p.active ? h('div',{class:'shop-meters'},meter(t('File balance','文件剩余'),left.files,p.files),meter(t('Per-use balance','按次剩余'),left.calls,p.calls),
      buyer && h('div',{class:'shop-meter'},hint(t('Per purchase','单笔上限')),h('strong',{},money(p.perOrder)),' '+MEC)) : null,
    p.active && hint(!p.delegate?t('Your signature is required for each purchase.','每次购买前都要由你签名。'):
      t('Local limits include pending transactions. Check ME for active allowances.','本地额度已扣除待核实的交易，实际授权以链上核验为准。')),
    p.active && p.instantOnly && hint(t('Ask first if automatic delivery is unavailable.','无法核实自动交付时需确认。')),
    p.active && p.delegate && hint(p.checkedAt ?
      t('Last verified on ME ','上次链上核验 ')+when(p.checkedAt)+' · '+t(left.feeCount+' fee uses left','手续费剩余 '+left.feeCount+' 次') :
      t('Pending wallet authorization. If you already signed, check the allowance first.','等待钱包授权。如已签名，请先核验授权。')),
    status,
    row(p.delegate && p.active && btn(t('Check allowance','核验授权'),verify),
      grant,
      p.active && btn(t('Disable','停用'),disable,{kind:'quiet'})),
    more(t('Wallet and revocation','钱包与撤销'),walletDetails(p),p.delegate && [
      hint(t('Disable locally, then sign both revocations. Spent or expired grants may already be gone.','先停用本地连接，再分别签名撤销。用完或过期的授权可能已移除。')),
      row(['revoke','revoke-fees'].map(action=>btn(labels()[action],()=>permission(p,action))))]))
}

const reasons = () => ({
  single:t('Above the per-purchase limit','超过单笔上限'), budget:t('Not enough budget left','剩余预算不足'),
  fees:t('Fee allowance unavailable','手续费额度不足或已撤销'), manual:t('Your approval is required','需要你逐笔确认'),
  balance:t('Wallet balance too low','钱包余额不足'), existing:t('An order already exists','已有订单，请核对是否共享'),
  delivery:t('Automatic delivery could not be verified','暂时无法核实自动交付'),
  interrupted:t('Interrupted before submission. Review this original request.','提交前服务中断，请核对原请求'),
  authorization:t('Automatic payment unavailable','自动授权暂不可用')
})
const seen = new Set()
async function approval(r) {
  seen.add(r.id)
  const result = await dialog(close => {
    let saving = false
    const status = h('p',{class:'error',role:'alert'})
    const decide = async action => {
      if (saving) return
      saving = true
      try {
        const result = await api('shop/'+r.id+'/decide',{action,confirmed:true,price:r.price,passport:r.passport})
        close(result)
      } catch(e) { status.textContent=e.message; saving=false }
    }
    const facts = r.facts
    const values = facts?.task ? [facts.task] : facts?.known ?? (facts?.condition != null ? [facts.condition] : [facts?.gate,facts?.value])
    return h('div',{class:'dlg shop-dialog'},
      row(tag(r.name),hint('ME · mechain_400-1')),
      h('h2',{},reasons()[r.reason]),h('div',{class:'shop-offer'},h('strong',{},r.title),hint(r.author),
        h('div',{class:'shop-price'},price(r.price))),
      lines([[t('Order type','交付形式'),r.uses ? t(r.uses+' uses in one purchase',r.uses+' 次套餐，含首次执行') : r.kind==='call'?t('One verified result','一次执行结果'):t('File contents','文件内容')],
        ...(r.budget && r.reason!=='existing' ? [[t('Per purchase','单笔上限'),price(r.budget.perOrder)],
          [t('Remaining budget','当前剩余预算'),price(r.budget.remaining)]] : []),
        [t('Wallet','付款钱包'),short(r.buyer)],[t('Expires','请求到期'),when(r.expires)]]),
      r.reason==='delivery' && hint(t('Escrow may need to wait for the seller. Review the order if fulfilment is delayed.',
        '购买后可能需要等待卖家手动交付。若交付延迟，可到原订单查看退款选项。')),
      r.reason==='balance' && hint(t('Wallet funds must cover the full price and fee. A higher allowance cannot fund the wallet.',
        '请先补足测试币，余额需覆盖货款和手续费。提高预算无法补足钱包余额。')),
      r.questions && [hint(r.limits),lines(r.questions.map((q,i)=>[q,typeof values[i]==='boolean' ?
        values[i]?t('Yes','是'):t('No','否') : values[i] ?? '—']))],
      more(t('Verify request','核对请求'),lines([[t('Request','请求编号'),r.requestId],[t('Wallet','本人钱包'),r.buyer],
        [t('Seller','卖家钱包'),r.seller],[t('Contract','合约'),r.contract],[t('Version','版本摘要'),r.passport]])),
      h('p',{},r.reason === 'existing' ?
        t('Allow this agent to read this matching order. Paid orders will not be charged again.','允许此 Agent 读取匹配订单。已经付款的订单不会重复扣款。') :
        t('Share only this delivery. Your automatic budget stays the same. Any payment needs your wallet signature plus a 0.0005 test MEC fee.',
          '只共享本单交付内容，不提高自动预算。付款还需你在钱包签名，另付 0.0005 测试 MEC 手续费。')),
      status,footer(btn(t('Later','稍后'),()=>close(),{kind:'quiet'}),btn(t('Decline','拒绝'),()=>decide('decline')),
        btn(t('Approve once','仅批准本单'),()=>decide('approve'),{kind:'primary'})))
  })
  if (!result) {
    if (location.hash.startsWith('#/agents/')) location.hash='/agents'
    else if (location.hash==='#/agents') refresh()
    return
  }
  if (result.orderId) {
    const order = await api('skill-orders/'+result.orderId)
    location.hash = '/order/'+result.orderId
    if (order.status === 'unpaid' && result.lastKnownPhase !== 'submitted') await review(order,'buy')
  } else {
    toast(t('Request declined.','已拒绝请求。'))
    if (location.hash.startsWith('#/agents/')) location.hash='/agents'
    else refresh()
  }
}

// Only open an approval when an authenticated Praxis tab is visible and idle. A deep link works after login too.
export function watchApprovals() {
  let running = false
  async function check() {
    if (running || document.hidden || document.querySelector('dialog[open]')) return
    running = true
    try {
      const requests = await api('shop/pending')
      const tab = document.querySelector('a[href="#/agents"]')
      if (tab) tab.dataset.pending = requests.length ? String(requests.length) : ''
      const deepLink = /^#\/agents\/([a-f0-9-]{36})$/.exec(location.hash)
      const request = requests.find(x => !seen.has(x.id) && (!deepLink || x.id === deepLink[1]))
      if (request && !document.hidden && !document.querySelector('dialog[open]') &&
        !document.activeElement?.matches('input,textarea,select,[contenteditable]')) await approval(request)
    } catch { /* Offline tabs retry when visible. */ }
    finally { running = false }
  }
  void check()
  setInterval(check,4000)
  document.addEventListener('visibilitychange',check)
}
function install(settings) {
  const step = (n,title,...content) => h('li',{},h('span',{class:'shop-num'},n),h('div',{},h('h3',{},title),content))
  const command = 'node ~/Downloads/praxis-shop.mjs install'
  return h('article',{class:'card shop-card'},
    h('h2',{},t('Use Praxis from Codex','把 Praxis 接入 Codex')),
    h('ol',{class:'shop-steps'},
      step(1,t('Install the MCP connector','安装 MCP 连接器'),
        hint(t('Node.js 22+ and Codex CLI on macOS, Linux or WSL. Run the file from your downloads folder.','需要 Node.js 22+ 和 Codex CLI，支持 macOS、Linux 或 WSL。下载后在终端运行，路径以实际下载位置为准。')),
        row(h('a',{class:'btn',download:'praxis-shop.mjs',href:'/praxis-shop.mjs'},svg('down'),t('Download connector','下载连接器'))),
        h('div',{class:'shop-command'},h('code',{},command),btn(t('Copy','复制'),async () => {await navigator.clipboard.writeText(command);toast(t('Copied.','已复制。'))},{kind:'quiet'}))),
      step(2,t('Ask Codex for a pairing code','让 Codex 显示配对码'),hint(t('Start a new chat and say “Call praxis_connect.” Only use the code shown by your own agent.',
        '新开 Codex 会话，发送「调用 praxis_connect」。只使用自己发起的配对码。'))),
      step(3,t('Choose your limits','设置购买权限'),hint(settings.automatic ?
        t('Approve each order, or authorize a limited ME delegation for automatic purchases.','可逐笔签名，或在 ME 上授权限额自动购买。') :
        t('This temporary demo only supports wallet confirmation, not automatic signing.','临时体验站仅支持本人逐笔签名。')),
        btn(t('Enter pairing code','输入配对码'),()=>setup(settings),{kind:'primary'}))))
}
const statuses = () => ({
  review:t('Needs approval','待确认'),preparing:t('Preparing','准备中'),approved:t('Approved once','已批准本单'),
  automatic:t('Delegated','委托订单'),reused:t('Reused','复用原单'),
  submitted:t('Checking payment','查链中，勿重签'),unpaid:t('Wallet required','待钱包签名'),escrow:t('In escrow','已托管'),
  running:t('In progress','交付中'),delivered:t('Delivered','已交付'),completed:t('Completed','已结算'),
  refunded:t('Refunded','已退款'),closed:t('Closed','已关闭'),declined:t('Declined','已拒绝'),expired:t('Expired','已过期')
})
export async function agents(id,legacy=false) {
  const { settings,connections,pending,history } = await api('shop/dashboard')
  const selected = pending.find(r=>r.id===id)
  const list = h('section',{class:'shop-history'})
  function line(r) {
    const state = r.status === 'review' && !pending.some(x=>x.id===r.id) ? t('Inactive','已停用') : statuses()[r.status==='reused' ? 'reused' : r.lastKnownPhase ?? r.status]
    return h('div',{class:'shop-line'},
      h('div',{},h('strong',{},r.title),hint(r.name+' · '+when(r.created))),
      h('strong',{},r.status==='reused' ? t('No charge','未扣款') : price(r.price)),
      pending.some(x=>x.id===r.id) ? btn(t('Review','核对请求'),()=>approval(r)) :
        r.orderId ? h('a',{class:'link',href:'#/order/'+r.orderId},state,' ↗') : hint(state))
  }
  const active = connections.filter(p=>p.active), old=connections.filter(p=>!p.active)
  if (history.length) list.append(h('h2',{},t('Recent requests','最近的采购请求')),h('div',{class:'card'},history.map(line)))
  if (selected) setTimeout(()=> {
    if (location.hash === '#/agents/'+id && !document.querySelector('dialog[open]')) void approval(selected)
  },0)
  return h('div',{class:'page shop'},
    h('div',{class:'shop-heading'},h('div',{},h('h1',{},t('Agent purchases','Agent 采购')),
      hint(t('Connect once. Your agent can find skills, purchase on ME and use verified deliveries.',
        '接入一次，Agent 就能找技能、在 ME 上购买并使用核验后的交付内容。'))),
      active.length ? btn(t('Connect agent','连接 Agent'),()=>setup(settings),{kind:'primary',icon:'plus'}) : null),
    legacy && h('p',{class:'notice'},t('This link is from the legacy quote tool. No payment was made here. Connect praxis_shop and search again for an ME listing.',
      '这是旧版询价链接，本页没有发起付款。请连接 praxis_shop，重新查找在售的 ME 技能。')),
    id && !selected ? hint(t('This request is no longer pending for this account.','当前账号没有这笔待确认请求。')) : null,
    pending.length ? h('section',{},h('h2',{},t('Waiting for you','等你确认')),h('div',{class:'card'},pending.map(line))) : null,
    h('div',{class:'shop-layout'},
      h('section',{},active.length ? [active.map(connection),more(t('Connect another Codex client','接入另一台 Codex 客户端'),install(settings))] : install(settings)),
      h('section',{},h('article',{class:'card shop-card'},row(svg('chain'),h('h2',{},t('ME testnet','ME 测试网'))),
        h('p',{},t('Over budget? Review the exact price here and approve just one purchase.','超出预算时，网页会弹出订单，你可以只批准这一次。')),
        hint(t('No bank card. Your wallet retains acceptance and refund rights. Signing a grant lets the service use its own delegate key within the on-chain caps.',
          '签收和退款仍由你的钱包操作。签署委托后，服务可使用独立受托密钥，在链上限额内代为执行。')),
        hint(t('Unreviewed deliveries settle to the seller after the 24-hour review window when settlement is triggered.',
          '交付后有 24 小时验收期，逾期未退款，触发结算后将放款给卖家。'))),
        settings.automatic && h('article',{class:'card shop-card'},h('h2',{},t('For sellers','我是卖家')),
          hint(t('Preauthorize claim and delivery on MCP orders. Without it, you fulfil orders in Orders.','可单独授权领取和交付 MCP 订单。未开启时，在订单页手动交付。')),
          btn(t('Set up fulfilment','设置自动交付'),()=>setup(settings,true))))),
    list,old.length ? more(t('Inactive connections','已停用的连接'),old.map(connection)) : null)
}
