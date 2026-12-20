// The user's private key stays in the wallet extension. Its signed bytes go directly to the chain.
import { t } from '../i18n.js'
import { skillTarget } from '../me-target.js'

export const network = 'mechain_400-1'
export const contract = 'me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt'
export const rest = 'https://beta-hub-1317.explorer-testnet.me'
const rpc = 'https://beta-hub-26657.explorer-testnet.me'
const coin = { coinDenom: 'MEC', coinMinimalDenom: 'umec', coinDecimals: 8 }
const chain = {
  chainId: network, chainName: 'Meta Earth Testnet', rpc, rest, bip44: { coinType: 60 },
  bech32Config: {
    bech32PrefixAccAddr: 'me', bech32PrefixAccPub: 'mepub',
    bech32PrefixValAddr: 'mevaloper', bech32PrefixValPub: 'mevaloperpub',
    bech32PrefixConsAddr: 'mevalcons', bech32PrefixConsPub: 'mevalconspub'
  },
  currencies: [coin], stakeCurrency: coin, feeCurrencies: [{ ...coin, gasPriceStep: { low: 0.05, average: 0.05, high: 0.1 } }],
  features: ['eth-address-gen', 'eth-key-sign', 'cosmwasm']
}

const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0))
const base64 = b => btoa(String.fromCharCode(...b))
const hex = data => [...data].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
const check = ok => {
  if (!ok) throw Error(t('Unexpected wallet, network or transaction details. Nothing was sent.', '钱包、网络或交易内容不一致，未发送交易。'))
}
const natural = n => typeof n === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(n)

// The official Meta Earth Wallet extension (Chrome id baokghoddjopfpobfonciijjedpfbnfc, v3.5) injects
// window.meWallet. It has no signDirect: it builds, signs and broadcasts the contract call itself and
// returns only the hash. Every request goes through a JSON string and resolves to { status, code, message }
// on failure. The server still verifies sender, contract, exact message, funds and an empty memo on chain.
const meWallet = () => typeof window.meWallet?.requestTransaction === 'function' ? window.meWallet : null
export function extension() { return meWallet() || window.keplr || window.leap }
export const isMeWallet = connection => connection?.kind === 'me'

function meError(res) {
  const code = typeof res?.code === 'string' ? res.code : ''
  const text = code + ' ' + (typeof res?.message === 'string' ? res.message : '')
  if (res?.message === 'cancelled' || /USER_REJECTED|POPUP_CLOSED|NO_ADDRESS_SELECTED/.test(code))
    return t('Cancelled in Meta Earth Wallet. Nothing was sent.', '已在 Meta Earth Wallet 中取消，未发送交易。')
  if (/SESSION_EXPIRED|SIGNER_NOT_PERMITTED|not authorized|unlocked/.test(text))
    return t('Unlock Meta Earth Wallet, reconnect and choose the signer address.', '请解锁 Meta Earth Wallet，重新连接并选择签名地址。')
  if (/GAS_ESTIMATE_FAILED/.test(code))
    return t('Meta Earth Wallet couldn’t prepare the transaction. Switch the wallet to Testnet and check its test MEC balance. Nothing was sent.',
      'Meta Earth Wallet 未能生成交易。请在钱包中切换到测试网（Testnet），并确认测试 MEC 余额足够。未发送交易。')
  if (/TIMEOUT|SUBMIT_FAILED|RESULT_INVALID|RESPONSE_INVALID/.test(code)) {
    // Only surface known bridge codes, never the wallet payload for an uncertain payment.
    const known = ['BRIDGE_REQUEST_TIMEOUT', 'BRIDGE_RESPONSE_INVALID', 'TX_SUBMIT_FAILED', 'TX_RESULT_INVALID']
    return t('Meta Earth Wallet didn’t confirm the result. Check on ME before trying again. Don’t pay twice.',
      'Meta Earth Wallet 未返回明确结果。请先查询链上结果再决定是否重试，切勿重复付款。') + (known.includes(code) ? ' [' + code + ']' : '')
  }
  return t('Meta Earth Wallet: ', 'Meta Earth Wallet：') + (text.trim() || t('no response', '无响应'))
}

async function connectMe(wallet, prefer) {
  const res = await wallet.connect(JSON.stringify({ appName: 'Praxis' }))
  if (res?.status !== 'success' || !Array.isArray(res.addressList)) throw Error(meError(res))
  const list = res.addressList.map(a => typeof a === 'string' ? a : a?.address).filter(a => /^me1[a-z0-9]{38}$/.test(a))
  check(list.length > 0)
  return { wallet, kind: 'me', address: list.includes(prefer) ? prefer : list[0], addresses: list }
}

// Only for requests already pinned by checkRequest. The wallet chooses the fee and shows it in its own popup.
export async function requestMe(r, connection) {
  check(isMeWallet(connection) && connection.address === r.sender && r.chainId === network &&
    (r.contract === contract || (skillTarget && r.contract === skillTarget.contract)) && Object.keys(r.msg).length === 1)
  const params = { transactionType: 'ContractExecution', initiatingAddress: r.sender, contractAddress: r.contract, msg: JSON.stringify(r.msg) }
  if (r.funds.length) params.funds = JSON.stringify(r.funds)
  const res = await connection.wallet.requestTransaction(JSON.stringify(params))
  if (typeof res?.txHash !== 'string' || !/^[0-9a-fA-F]{64}$/.test(res.txHash)) throw Error(meError(res))
  return res.txHash.toUpperCase()
}

export async function connect(prefer) {
  const me = meWallet()
  if (me) return connectMe(me, prefer)
  const wallet = window.keplr || window.leap
  if (!wallet) throw Error(t('Use Meta Earth Wallet, an Ethermint-compatible wallet or the med CLI.', '请使用 Meta Earth Wallet、兼容 Ethermint 的钱包或 med 命令行。'))
  if (wallet.experimentalSuggestChain) await wallet.experimentalSuggestChain(chain)
  await wallet.enable(network)
  const key = await wallet.getKey(network)
  check(/^me1[a-z0-9]{38}$/.test(key.bech32Address) && key.pubKey?.length === 33)
  return { wallet, address: key.bech32Address, publicKey: base64(key.pubKey) }
}

// Pin the intent shown in the UI before asking a wallet to sign.
export function checkRequest(r, item, action) {
  const { me, price, call } = item, msg = r.msg[action]
  const target = call ? skillTarget?.contract : contract
  if (call) check(!!target && call.verifier === skillTarget.verifier && me.verifier === skillTarget.verifier)
  const keys = {
    publish: ['skill_id', 'revision', 'version', 'terms', 'price', 'license'], retire: ['version'],
    buy: ['id', 'author', 'version', 'terms', 'task', 'valid_until'], claim: ['buyer', 'id', 'version', 'task'],
    deliver: ['buyer', 'id', 'report'], accept: ['id', 'report'], refund: ['id'], release: ['buyer', 'id'], return_funds: ['buyer', 'id']
  }[action]
  check(Array.isArray(keys) && msg)
  if (call && ['publish', 'buy', 'claim'].includes(action)) {
    keys.push('skill')
    check(msg.skill && Object.keys(msg.skill).length === 3 && ['build', 'validation', 'executor'].every(k =>
      /^[a-f0-9]{64}$/.test(call[k]) && msg.skill[k] === call[k]))
  }
  if (call && action === 'publish') {
    keys.push('certificate')
    check(msg.certificate === me.certificate && /^[A-Za-z0-9+/]{86}==$/.test(msg.certificate))
  }
  if (call && ['accept', 'deliver'].includes(action)) {
    keys.push('receipt')
    check(msg.receipt === item.delivery?.receipt && /^[A-Za-z0-9+/]{86}==$/.test(msg.receipt) && msg.report === item.delivery.hash)
  }
  check(Object.keys(msg).length === keys.length && keys.every(k => Object.hasOwn(msg, k)))
  const buyer = ['buy', 'refund', 'accept'].includes(action)
  const funds = action === 'buy' ? [{ denom: 'umec', amount: String(price * 1_000_000) }] : []
  const recipient = { buy: target, refund: me.buyer, return_funds: me.buyer, accept: me.seller, release: me.seller }[action] ?? null
  check(me.chainId === network && r.chainId === network && me.contract === target && r.contract === target &&
    r.rpc === rpc && r.rest === rest && r.action === action && r.sender === (buyer ? me.buyer : me.seller) &&
    r.recipient === recipient && r.fee === '50000' && r.gas === '1000000' &&
    JSON.stringify(r.funds) === JSON.stringify(funds) && msg && Object.keys(r.msg).length === 1)
  if (me.orderId) check(msg.id === me.orderId && msg.id === item.id.replaceAll('-', ''))
  if (['publish', 'retire', 'buy', 'claim'].includes(action)) check(msg.version === me.version)
  if (action === 'publish') check(msg.license === 'single_use' && msg.revision === 1 && msg.price === String(price * 1_000_000) && msg.terms === item.passport && msg.skill_id === item.id.replaceAll('-', ''))
  if (action === 'buy') check(natural(msg.valid_until) && BigInt(msg.valid_until) === BigInt(Date.parse(r.blockTime) + 270_000) * 1_000_000n && msg.author === me.seller && msg.terms === item.item.passport && msg.task === me.task)
  if (action === 'claim') check(msg.task === me.task)
  if (['claim', 'deliver', 'release', 'return_funds'].includes(action)) check(msg.buyer === me.buyer)
  if (action === 'accept') check(msg.report === item.delivery.hash)

  // Never put an arbitrary response string on the user's clipboard. Only the exact
  // interactive command for this preview, with a restricted alphabet, is accepted.
  const text = JSON.stringify(r.msg)
  const safe = call ? /^[{}":,a-zA-Z0-9_+/=]+$/ : /^[{}":,a-z0-9_]+$/
  check(safe.test(text) && /^me1[a-z0-9]{38}$/.test(r.sender) &&
    natural(r.timeoutHeight) && Number.isSafeInteger(price) && price > 0 && price <= 1000)
  const cmd = '"$HOME/go/bin/med" tx wasm execute ' + target + " '" + text + "' --from " + r.sender +
    ' --chain-id ' + network + ' --node ' + rpc + ':443 --gas 1000000 --fees 50000umec --timeout-height ' + r.timeoutHeight +
    ' --broadcast-mode sync --keyring-backend file --yes=false --output json' +
    (funds.length ? ' --amount ' + funds[0].amount + 'umec' : '') +
    ' --keyring-dir "${PRAXIS_ME_KEYRING_DIR:-$HOME/.mechain}"'
  check(r.command === cmd)
}

// TxRaw contains three length-delimited protobuf fields. Keep the exact signed bytes.
function field(tag, data) {
  const result = [tag]
  let size = data.length
  while (size >= 128) { result.push((size & 127) | 128); size >>>= 7 }
  return [...result, size, ...data]
}

// Rebuild both authorization messages from the visible policy using a separate, browser-side encoder.
// A wallet never signs a server-selected recipient, method, unlimited fee grant or added instruction.
function policyMessages(p, action, r, { text, uint, any, coin }) {
  check(r.action === action && r.sender === p.wallet && r.chainId === network && natural(r.timeoutHeight) &&
    r.fee === '50000' && r.gas === '1000000' && /^me1[a-z0-9]{38}$/.test(p.delegate) && p.delegate !== p.wallet)
  const pair = [...text(10,p.wallet), ...text(18,p.delegate)]
  if (action === 'revoke') return [any('/cosmos.authz.v1beta1.MsgRevoke', [...pair, ...text(26,'/cosmwasm.wasm.v1.MsgExecuteContract')])]
  if (action === 'revoke-fees') return [any('/cosmos.feegrant.v1beta1.MsgRevokeAllowance',pair)]
  const buying = p.role === 'buyer'
  check(action === 'grant' && p.active && (buying || p.role === 'seller') && p.expires > Date.now() &&
    p.expires <= Date.now()+31*86400000 && p.expires % 1000 === 0 && Number.isInteger(p.feeCount) && p.feeCount > 0 && p.feeCount <= 100)
  const time = uint(8,p.expires / 1000)
  const grants = []
  for (const [address,n] of [[contract,p.files],[skillTarget?.contract,p.calls]]) {
    if (!n) continue
    check(address && Number.isInteger(n) && n > 0 && n <= (buying ? 10000 : 100) &&
      (address === contract || address === p.skillContract))
    const limit = buying ? any('/cosmwasm.wasm.v1.MaxFundsLimit',field(10,coin(String(n * 1000000)))) :
      any('/cosmwasm.wasm.v1.MaxCallsLimit',uint(8,n))
    const methods = (buying ? ['buy'] : ['claim','deliver']).flatMap(x => text(10,x))
    const filter = any('/cosmwasm.wasm.v1.AcceptedMessageKeysFilter', methods)
    grants.push(...field(10,[...text(10,address),...field(18,limit),...field(26,filter)]))
  }
  check(grants.length)
  const permission = any('/cosmwasm.wasm.v1.ContractExecutionAuthorization',grants)
  const grant = any('/cosmos.authz.v1beta1.MsgGrant',[...pair,...field(26,[...field(10,permission),...field(18,time)])])
  const budget = any('/cosmos.feegrant.v1beta1.BasicAllowance',[...field(10,coin(String(50000 * p.feeCount))), ...field(18,time)])
  const allowed = any('/cosmos.feegrant.v1beta1.AllowedMsgAllowance',[...field(10,budget),...text(18,'/cosmos.authz.v1beta1.MsgExec')])
  return [grant,any('/cosmos.feegrant.v1beta1.MsgGrantAllowance',[...pair,...field(26,allowed)])]
}
function checkSignDoc(r, publicKey, policy, action) {
  const doc = r.signDoc
  if (!policy) check(r.contract === contract || (skillTarget && r.contract === skillTarget.contract))
  check(doc && doc.chainId === network && natural(doc.accountNumber) && natural(r.sequence))
  const text = (tag, s) => field(tag, new TextEncoder().encode(s))
  function uint(tag, value) {
    let n = BigInt(value)
    if (!n) return []
    const out = [tag]
    while (n > 127n) { out.push(Number(n & 127n) | 128); n >>= 7n }
    return [...out, Number(n)]
  }
  const coin = amount => [...text(10, 'umec'), ...text(18, amount)]
  const any = (type, value) => [...text(10, type), ...field(18, value)]
  const messages = policy ? policyMessages(policy,action,r,{ text,uint,any,coin }) :
    [any('/cosmwasm.wasm.v1.MsgExecuteContract',[...text(10, r.sender), ...text(18, r.contract), ...text(26, JSON.stringify(r.msg)),
      ...r.funds.flatMap(c => field(42, coin(c.amount)))])]
  const body = [...messages.flatMap(m => field(10,m)), ...uint(24, r.timeoutHeight)]
  const key = any('/ethermint.crypto.v1.ethsecp256k1.PubKey', field(10, bytes(publicKey)))
  const signer = [...field(10, key), ...field(18, field(10, [8, 1])), ...uint(24, r.sequence)]
  const fee = [...field(10, coin(r.fee)), ...uint(16, r.gas)]
  const auth = [...field(10, signer), ...field(18, fee)]
  check(base64(body) === doc.bodyBytes && base64(auth) === doc.authInfoBytes)
}

export async function sign(request, connection, policy, action) {
  if (isMeWallet(connection)) throw Error(t('Meta Earth Wallet can’t sign authorization grants yet. Use Keplr or Leap with ME Testnet, or med in Terminal.',
    'Meta Earth Wallet 暂不支持授权类交易。请改用已添加 ME 测试网的 Keplr / Leap，或在终端用 med 签名。'))
  const { wallet, address, publicKey } = connection
  const doc = request.signDoc
  checkSignDoc(request, publicKey, policy, action)
  const key = await wallet.getKey(network)
  check(address === request.sender && key.bech32Address === address && base64(key.pubKey) === publicKey && doc.chainId === network)
  const { signed, signature } = await wallet.signDirect(network, address, {
    chainId: network, accountNumber: BigInt(doc.accountNumber),
    bodyBytes: bytes(doc.bodyBytes), authInfoBytes: bytes(doc.authInfoBytes)
  }, { preferNoSetFee: true, preferNoSetMemo: true })
  check(signed.chainId === network && String(signed.accountNumber) === doc.accountNumber &&
    base64(signed.bodyBytes) === doc.bodyBytes && base64(signed.authInfoBytes) === doc.authInfoBytes)
  const sig = bytes(signature.signature)
  check([64, 65].includes(sig.length) && (!signature.pub_key || signature.pub_key.value === publicKey))
  const raw = Uint8Array.from([...field(10, signed.bodyBytes), ...field(18, signed.authInfoBytes), ...field(26, sig)])
  const hash = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)))
  return { hash, send: async () => hex(await wallet.sendTx(network, raw, 'sync')) === hash }
}
