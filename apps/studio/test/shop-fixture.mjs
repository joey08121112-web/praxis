import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { TxRaw, TxBody } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { MsgExec } from 'cosmjs-types/cosmos/authz/v1beta1/tx'
import { MsgExecuteContract } from 'cosmjs-types/cosmwasm/wasm/v1/tx'
import { environment } from './exchange-fixture.mjs'
import { publishCall } from './call-fixture.mjs'
import { callFixture, fixture, me, buyerAddress, sellerAddress, publicKey } from './me-file-fixture.mjs'
import { PLAIN } from '../../../packages/exchange/testnet.mjs'

export async function client(t, origin, token = 'shop_' + randomBytes(32).toString('hex')) {
  const c = new Client({name:'praxis-shop-test',version:'1'})
  t.after(() => c.close())
  await c.connect(new StreamableHTTPClientTransport(new URL('/mcp/shop',origin), {
    requestInit: {headers:{Authorization:'Bearer ' + token},redirect:'error'}
  }))
  assert.deepEqual((await c.listTools()).tools.map(x => x.name).sort(),['praxis_connect','praxis_get_purchase','praxis_purchase_skill','praxis_recent_purchases','praxis_search_skills','praxis_use_pack'])
  return async (name,args={},fail=false) => {
    const x = await c.callTool({name:'praxis_' + name,arguments:args})
    assert.equal(!!x.isError,fail, name + ' ' + (x.isError ? x.content[0].text : ''))
    return x.structuredContent
  }
}
export const terms = { name:'Codex', role:'buyer', confirmed:true, wallet:buyerAddress, days:7, perOrder:40, files:60, calls:40, feeCount:10 }
export const author = { ...terms, name:'Delivery',role:'seller',wallet:sellerAddress,files:12,calls:12,perOrder:0 }
export const inputFor = (x, facts) => ({ skillId:x.skillId ?? x.id, price:x.price, passport:x.passport, requestId:randomUUID(), ...(facts ? {facts} : {}) })
export function shopNetworks(t) {
  const files = fixture(), calls = callFixture(t)
  const sequences = new Map()
  for (const chain of [files,calls]) {
    chain.flags.sequences = sequences
    chain.flags.mutate = (path, data) => {
      if (!path.includes('/accounts/')) return
      const { address } = data.account
      data.account.pub_key = null
      if (![buyerAddress,sellerAddress].includes(address)) data.account.sequence = String(sequences.get(address) ?? 0)
    }
  }
  const flags = {}
  const shopRelay = {
    async allowance(p) {
      if (flags.onAllowance) await flags.onAllowance(p)
      if (flags.denied) throw Error()
      return { remaining: {[PLAIN]:p.files,[p.skillContract]:p.calls}, feeCount: p.feeCount }
    },
    async send({raw,hash}) {
      const tx = TxRaw.decode(raw), msg = TxBody.decode(tx.bodyBytes).messages[0]
      const exec = MsgExec.decode(msg.value)
      const dest = MsgExecuteContract.decode(exec.msgs[0].value)
      const chain = dest.contract === PLAIN ? files : calls
      if (flags.before) await flags.before()
      assert.equal(chain.broadcast(raw),hash)
      if (flags.drop) throw Error('Lost acknowledgement')
      return hash
    }
  }
  return { files, calls, flags, shopRelay, meNetwork:files.meNetwork, meCalls:calls.meCalls }
}
export async function setupShop(t, extra={}) {
  const {files,calls,flags,shopRelay,meNetwork,meCalls} = shopNetworks(t)
  const env = await environment(t,{meNetwork,meCalls,shopRelay,...extra})
  const {seller,buyer,origin} = env
  async function publish(call=false,patch={}) {
    const x = call ? await publishCall(seller,{me, ...patch}) : await seller('skills',{
      title:'退款核查文件',summary:'核对凭证和退货金额',price:35,text:'先确认订单已写入，再通知客户。',me,...patch})
    const path = 'skills/' + x.id
    const req = await seller(path + '/me-prepare',{action:'publish',confirmed:true,publicKey})
    ;(call ? calls : files).execute(req)
    assert.equal((await seller(path + '/me-sync')).status,'listed')
    return x
  }
  const agent = await client(t,origin)
  async function pair(patch={},other=agent) {
    const x = await other('connect')
    assert.equal(x.status,'pairing')
    return buyer('shop/connect',{...terms,code:x.code,...patch})
  }
  return {...env,files,calls,flags,agent,publish,pair}
}
