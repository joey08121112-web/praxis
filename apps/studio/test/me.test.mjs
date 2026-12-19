// 仅测试离线消息编码与节点字段核对。合成交易字节没有真实签名，不能作为 ME 交易使用。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { bech32 } from 'bech32'
import { TxRaw, TxBody } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { MsgInstantiateContract, MsgStoreCode } from 'cosmjs-types/cosmwasm/wasm/v1/tx'
import { storeCode, instantiateCode, prepareME, skillStatements } from '../../../packages/exchange/me.mjs'
import { CHAIN_ID, WASM_SHA256 } from '../../../packages/exchange/local-vm.mjs'
import { compareEvidence, readTestnet } from '../../../packages/exchange/chain-check.mjs'
import { environment, publishExample, requestQuote, purchase, buyPath, rules } from './exchange-fixture.mjs'
import { example, release, facts, problem } from './skill-sale-fixture.mjs'

const addr = (v, size = 20) => bech32.encode('me', bech32.toWords(Buffer.alloc(size, v)))
const target = { chainId: CHAIN_ID, codeId:'17', wasmSha256:WASM_SHA256, buyer:addr(1), author:addr(2), contract:addr(3,32) }
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const evt = (type, fields) => ({ type, attributes: Object.entries(fields).map(([key,value]) => ({key,value})) })
const encode = (type, obj) => type.encode(type.fromPartial(obj)).finish()

function fixture(plan) {
  const { contract, codeId, state } = plan, hashes = []
  const txs = plan.steps.map((step,i) => {
    const { action, sender, msg, funds, unsigned } = step
    const bodyBytes = encode(TxBody, { messages:[{ typeUrl: unsigned.typeUrl, value:Buffer.from(unsigned.value,'base64') }] })
    const bytes = encode(TxRaw, { bodyBytes, signatures:[Buffer.from('NOT_A_SIGNATURE')] })
    const hash = sha(bytes).toUpperCase(), height = String(i+1)
    hashes.push(hash)
    const fields = { _contract_address:contract, action, author:state.author, version:state.version,
      amount:state.price, denom:'umec', terms:state.terms, buyer:state.buyer, task:state.task, id:state.id }
    if (['deliver','accept'].includes(action)) fields.report = state.report
    if (action !== 'publish' && state.skill) Object.assign(fields, state.skill)
    const events = [evt('wasm', fields)]
    if (action === 'buy') events.push(evt('transfer',{ sender, recipient:contract, amount: state.price + 'umec' }))
    if (step.transfers.length) events.push(evt('transfer', { sender:contract, recipient:step.transfers[0].to_address, amount:state.price+'umec' }))
    return {
      rpc:{ result:{ tx: Buffer.from(bytes).toString('base64'), height, hash, tx_result:{code:0} } },
      rest:{ tx:{body:{messages:[{ '@type':unsigned.typeUrl, contract, msg, sender, funds }] }},
        tx_response:{code:0, height, txhash:hash, events} }
    }
  })
  return { hashes, data: {
    latest:{block:{header:{chain_id:CHAIN_ID, height:'100'}}}, status:{result:{node_info:{network:CHAIN_ID},sync_info:{catching_up:false}}},
    info:{address:contract, contract_info:{code_id:codeId, admin:''}}, code:{code_info:{code_id:codeId,data_hash:WASM_SHA256}},
    config:{data:{ ...(plan.verifier ? { verifier: plan.verifier } : {}),
      chain_id:CHAIN_ID, denom:'umec', version:'1.1.0', quote_seconds:300, phase_seconds:86400, author_bps:10000, calls_per_purchase:1 }},
    offer:{data:plan.offer}, order:{data:{...state,deadline:'1850000000000000000'}}, txs
  }}
}

test('上传和无管理员初始化只生成未签名 protobuf，锁定 ME 测试网和本包 Wasm', () => {
  const opts = { ...target, sender:target.author }
  const store = storeCode(opts)
  const uploaded = MsgStoreCode.decode(Buffer.from(store.unsigned.value,'base64'))
  assert.equal(sha(uploaded.wasmByteCode), WASM_SHA256)
  assert.equal(uploaded.sender,target.author)
  const init = instantiateCode(opts)
  const instance = MsgInstantiateContract.decode(Buffer.from(init.unsigned.value,'base64'))
  assert.equal(instance.codeId,17n)
  assert.equal(instance.admin,'')
  assert.equal(Buffer.from(instance.msg).toString(),'{}')
  assert.deepEqual(instance.funds,[])
  assert.throws(() => storeCode({ ...opts, chainId:'mainnet' }))
  assert.throws(() => instantiateCode({ ...opts, codeId:0 }))
  assert.throws(() => instantiateCode({ ...opts, sender:addr(1,32) }))
  assert.throws(() => instantiateCode({ ...opts, wasmSha256:'f'.repeat(64) }))
})

test('ME 只读回执对照放款与退款。拒绝错误原始字节、地址、链、金额、角色、事件和代码', async t => {
  const { seller, buyer } = await environment(t)
  const x = await publishExample(seller, rules)
  for (const action of ['accept','refund']) {
    const o = await buyer(buyPath(x),purchase(await requestQuote(buyer,x)))
    const path = 'orders/' + o.id
    await buyer(path + '/' + action, action === 'accept' ? {confirmed:true, reportHash:o.delivery.hash} : {reason:'取消服务'})
    const receipt = await buyer(path+'/receipt')
    const plan = prepareME(receipt,target)
    assert.equal(plan.mode,'unsigned-preview')
    assert.notEqual(plan.state.terms, o.item.passport)
    assert.notEqual(plan.state.report, o.delivery.hash)
    assert.doesNotMatch(JSON.stringify(plan), /[\u3400-\u9fff]|did:praxis|reportSalt|inputSalt|problem|snapshot/)
    assert.equal(plan.steps.at(-1).transfers[0].to_address, action==='accept' ? target.author : target.buyer)
    assert.throws(() => prepareME(receipt,{ ...target, author:target.buyer }))
    assert.throws(() => prepareME(receipt,{ ...target, buyer:target.buyer.slice(0,-1)+'!' }))
    const { data, hashes } = fixture(plan)
    assert.equal(compareEvidence(receipt,target,hashes,data).phase,receipt.order.status)
    for (const change of [
      e => { e.latest.block.header.chain_id = 'other' },
      e => { e.code.code_info.data_hash = 'f'.repeat(64) },
      e => { e.info.contract_info.admin = target.author },
      e => { e.config.data.author_bps = 9999 },
      e => { e.offer.data.price = '1' },
      e => { e.order.data.report = null },
      e => { e.order.data.phase = 'running' },
      e => { e.txs[1].rpc.result.tx = e.txs[0].rpc.result.tx },
      e => { e.txs[1].rest.tx.body.messages[0].sender = target.author },
      e => { e.txs[1].rest.tx.body.messages[0].contract = addr(4,32) },
      e => { e.txs[1].rest.tx.body.messages[0].funds[0].amount = '1' },
      e => { e.txs.at(-1).rest.tx_response.events.pop() },
      e => { e.txs.at(-1).rest.tx_response.events[1].attributes[1].value = addr(4) },
      e => { e.txs.at(-1).rest.tx_response.code = 7 }
    ]) {
      const changed = structuredClone(data)
      change(changed)
      assert.throws(() => compareEvidence(receipt,target,hashes,changed))
    }
    // 替换所有网络读取。只保留公开地址和查询所需的订单标识。
    const urls = []
    const response = await readTestnet(receipt, target, hashes, async url => {
      urls.push(url)
      if (url.endsWith('/status')) return data.status
      if (url.endsWith('/latest')) return data.latest
      if (url.endsWith(target.contract)) return data.info
      if (url.endsWith('/code/17')) return data.code
      if (url.includes('/smart/')) {
        const request = JSON.parse(Buffer.from(decodeURIComponent(url.split('/smart/')[1]),'base64').toString())
        assert.deepEqual(request, plan.query[Object.keys(request)[0]])
        return data[Object.keys(request)[0]]
      }
      const row = data.txs[hashes.findIndex(h => url.endsWith(h))]
      if (!row) throw Error('unexpected request')
      return url.includes('hash=0x') ? row.rpc : row.rest
    })
    assert.equal(response.history.length, 5)
    assert(urls.every(url => /^https:\/\/beta-hub-(1317|26657)\.explorer-testnet\.me\//.test(url)))
    assert(!urls.join('').includes(receipt.inputSalt))
    assert(!urls.join('').includes(receipt.reportSalt))
  }
})

test('Skill 声明绑定测试网合约和双方身份，不能直接挪用本地签名', async t => {
  const { seller, buyer } = await environment(t)
  const item = await release(seller, await example(seller))
  const o = await buyer(buyPath(item), purchase(await requestQuote(buyer, item), { facts, problem }))
  const path = 'orders/' + o.id
  await buyer(path + '/accept', { confirmed: true, reportHash: o.delivery.hash, receipt: o.delivery.receipt })
  const receipt = await buyer(path + '/receipt')
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const verifier = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64')
  const net = { ...target, verifier }
  const init = instantiateCode({ ...net, sender: target.author })
  const cfg = MsgInstantiateContract.decode(Buffer.from(init.unsigned.value, 'base64'))
  assert.deepEqual(JSON.parse(Buffer.from(cfg.msg).toString()), { verifier })
  assert.throws(() => instantiateCode({ ...net, sender: target.author, verifier: 'invalid' }))
  assert.throws(() => prepareME(receipt, target))
  assert.throws(() => prepareME(receipt, { ...net, verifier: receipt.terms.skill.verifier,
    certificate: receipt.terms.certificate, receipt: receipt.order.delivery.receipt }))
  const statements = skillStatements(receipt, net)
  const confirm = bytes => sign(null, Buffer.from(bytes, 'base64'), privateKey).toString('base64')
  const signed = { ...net, certificate: confirm(statements.publish), receipt: confirm(statements.deliver) }
  assert.throws(() => prepareME(receipt, { ...signed, contract: addr(7, 32) }))
  assert.throws(() => prepareME(receipt, { ...signed, buyer: addr(8) }))
  assert.throws(() => prepareME(receipt, { ...signed, author: addr(9) }))
  const plan = prepareME(receipt, signed)
  assert.doesNotMatch(JSON.stringify(plan), /ZEBRA|凭证是否齐全|主管复核|SKILL\.md/)
  assert.notEqual(plan.state.task, o.inputHash)
  assert.notEqual(plan.state.terms, item.passport)
  assert.equal(plan.state.receipt, signed.receipt)
  const { hashes, data } = fixture(plan)
  assert.equal(compareEvidence(receipt, signed, hashes, data).phase, 'completed')
  data.config.data.verifier = receipt.terms.skill.verifier
  assert.throws(() => compareEvidence(receipt, signed, hashes, data))
})
