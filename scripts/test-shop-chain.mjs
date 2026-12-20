#!/usr/bin/env node
// Optional integration. An isolated, single-validator ME chain, real med, real Codex stdio.
// The three wallets, node state, API credentials, service and Codex home exist solely for this run.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { createServer } from 'node:net'
import { secp256k1 } from '@noble/curves/secp256k1.js'
import { keccak_256 } from '@noble/hashes/sha3.js'
import { SignDoc, TxRaw } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { CHAIN_ID } from '../packages/exchange/local-vm.mjs'
import { CODE_ID, FEE, PLAIN } from '../packages/exchange/testnet.mjs'
import { RPC,REST } from '../packages/exchange/chain-check.mjs'
import { newDelegateKey,delegateAddress,readAllowance } from '../packages/exchange/delegation.mjs'
import { initializeMeVerifier,meExecution } from '../apps/studio/src/exchange/attestor.mjs'
import { environment } from '../apps/studio/test/exchange-fixture.mjs'
import { publishCall,facts } from '../apps/studio/test/call-fixture.mjs'
import { inputFor,terms,author } from '../apps/studio/test/shop-fixture.mjs'
import { codexShop } from './shop-codex-client.mjs'
import { chainBrowser } from './shop-chain-browser.mjs'
import { draftBytes, checkSigned, parsePermission } from './me-permission.mjs'

assert.equal(process.platform,'darwin','Requires med, Codex CLI and macOS sandbox-exec')
process.umask(0o077)
const after = [], t = { after: fn=>after.unshift(fn) }
const home = mkdtempSync(join(tmpdir(),'praxis-me-shop-'))
t.after(()=>rmSync(home,{force:true,recursive:true}))
const binary = process.env.MED_BIN ?? join(homedir(),'go/bin/med')
const nodeHome = join(home,'validator')
const env = { HOME:home, TMPDIR:home, PATH:process.env.PATH, LANG:'en_US.UTF-8' }
const encode = (type,data)=>type.encode(type.fromPartial(data)).finish()
const hash = b=>createHash('sha256').update(b).digest('hex').toUpperCase()
const wallet = () => {
  const key = newDelegateKey()
  t.after(()=>key.fill(0))
  const address = delegateAddress(key), publicKey = Buffer.from(secp256k1.getPublicKey(key)).toString('base64')
  return { address,publicKey,sign({signDoc:doc,sender}) {
    assert.equal(sender,address)
    assert.equal(doc.chainId,CHAIN_ID)
    const bodyBytes = Buffer.from(doc.bodyBytes,'base64'), authInfoBytes = Buffer.from(doc.authInfoBytes,'base64')
    const d = encode(SignDoc,{bodyBytes,authInfoBytes,chainId:CHAIN_ID,accountNumber:BigInt(doc.accountNumber)})
    const sig = secp256k1.sign(keccak_256(d),key,{prehash:false,format:'recovered'})
    return encode(TxRaw,{bodyBytes,authInfoBytes,signatures:[Buffer.concat([sig.slice(1),sig.slice(0,1)])]})
  }}
}
const seller = wallet(), buyer = wallet()
async function freePorts() {
  const servers = Array.from({length:4},()=>createServer().listen(0,'127.0.0.1'))
  await Promise.all(servers.map(s=>once(s,'listening')))
  const ports = servers.map(s=>s.address().port)
  for (const s of servers) s.close()
  return ports
}
const [rpcPort,restPort,grpcPort,p2pPort] = await freePorts()
const rpc='http://127.0.0.1:'+rpcPort, rest='http://127.0.0.1:'+restPort
const executable = '/usr/bin/sandbox-exec'
const prefix = ['-p','(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))',binary]
const args = (...argv) => [...prefix,...argv,'--home',nodeHome]
const med = (...argv) => execFileSync(executable,args(...argv),{cwd:home,env,encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim()
const tx = (...argv)=>JSON.parse(med('tx',...argv,'--node',rpc,'--from','fixture','--keyring-backend','test','--chain-id',CHAIN_ID,
  '--gas','12000000','--fees','600000umec','-y','--output','json','--broadcast-mode','sync'))
async function poll(fn) {
  for (let i=0;i<65;i++) {
    try { const x=await fn(); if(x)return x } catch(e) { if(i===64)throw e }
    await wait(200)
  }
  throw Error('Local ME node did not confirm the operation')
}
// Refuse every external destination, including redirects.
const rawFetch = globalThis.fetch
globalThis.fetch = (url,options) => {
  assert.equal(new URL(url).hostname,'127.0.0.1')
  return rawFetch(url,{...options,redirect:'error'})
}
async function read(url) {
  const u = new URL(url)
  assert([RPC,REST].includes(u.origin))
  const res = await fetch((u.origin===RPC?rpc:rest)+u.pathname+u.search)
  const obj = await res.json()
  if (u.pathname.includes('/smart/')) {
    const readHeight = res.headers.get('grpc-metadata-x-cosmos-block-height')
    if (!res.ok && obj.code===2 && /key: .* not found$/.test(obj.message)) return {data:null,readHeight}
    assert(res.ok,obj.message)
    return {...obj,readHeight}
  }
  assert(res.ok,obj.message)
  return obj
}
async function confirmed(data) {
  assert.equal(data.code,0,data.raw_log?.slice(0,300))
  const tx = await poll(async()=>{
    const r=await fetch(rest+'/cosmos/tx/v1beta1/txs/'+data.txhash)
    return r.ok && (await r.json()).tx_response
  })
  assert.equal(tx.code,0,tx.raw_log?.slice(0,300))
  return tx
}
async function send(raw) {
  const response = await fetch(rest+'/cosmos/tx/v1beta1/txs',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({tx_bytes:Buffer.from(raw).toString('base64'),mode:'BROADCAST_MODE_SYNC'})})
  const r=await response.json()
  assert(r.tx_response,r.message)
  assert.equal(r.tx_response.txhash,hash(raw))
  return confirmed(r.tx_response)
}
// Round-trip the same public policy used by the native wallet handoff. The fixture
// keyring is freshly created under this isolated home. Nothing is broadcast here.
function medPermissions(address) {
  const head={time:new Date().toISOString(),height:'10'}
  const account={number:'45',sequence:'7',balance:'1000000'}
  for (const action of ['grant','revoke','revoke-fees']) {
    const p=parsePermission({format:'praxis-me-permission-v1',origin:'https://market.example.org',chainId:CHAIN_ID,
      contract:PLAIN,action,role:'buyer',wallet:address,delegate:buyer.address,files:1,calls:0,feeCount:1,perOrder:1,
      expires:Math.floor(Date.now()/1000+86400)*1000,skillContract:null})
    const input=join(home,'review.json'),output=join(home,'signed-'+action+'.json')
    writeFileSync(input,med('tx','decode',Buffer.from(draftBytes(p,head)).toString('base64'),'--output','json'))
    med('tx','sign',input,'--offline','--chain-id',CHAIN_ID,'--from',address,'--sign-mode','direct',
      '--account-number',account.number,'--sequence',account.sequence,'--keyring-backend','test','--output-document',output)
    const raw=Buffer.from(med('tx','encode',output),'base64')
    assert.equal(checkSigned(raw,p,head,account).hash,hash(raw))
    assert.throws(()=>checkSigned(raw,{...p,delegate:seller.address},head,account))
  }
  console.log('med native grant and both revocations round-tripped offline.')
}
async function node() {
  med('init','isolated-shop','--chain-id',CHAIN_ID,'--default-denom','umec')
  med('keys','add','fixture','--keyring-backend','test','--no-backup')
  const address=med('keys','show','fixture','-a','--keyring-backend','test')
  medPermissions(address)
  for(const who of [address,buyer.address,seller.address]) med('add-genesis-account',who,'100000000000000umec')
  const config=join(nodeHome,'config'), file=join(config,'genesis.json')
  const g=JSON.parse(readFileSync(file)), a=g.app_state
  a.evm.params.evm_denom='umec'
  a.feemarket.params.no_base_fee=true
  a.feemarket.params.base_fee='0'
  for(const k of Object.keys(a.dao.dao_addresses))a.dao.dao_addresses[k]=address
  // Match the configured code ID, never substitute an unverified Wasm hash.
  a.wasm.sequences=[{id_key:Buffer.from('\x04lastCodeId').toString('base64'),value:CODE_ID}]
  writeFileSync(file,JSON.stringify(g))
  const gentx=()=>med('gentx','fixture','1000000000000umec','--keyring-backend','test','--chain-id',CHAIN_ID,'--validator-address',address,'--region-id','chn')
  try { gentx() } catch(e) {
    const missing=/account (me1[a-z0-9]{38}) does not have a balance/.exec(e.stderr)?.[1]
    if(!missing)throw e
    med('add-genesis-account',missing,'40000000000000umec')
    gentx()
  }
  med('collect-gentxs')
  med('validate-genesis')
  for(const [name,pairs] of [
    ['config.toml',[['timeout_commit = "5s"','timeout_commit = "600ms"'],['0.0.0.0:','127.0.0.1:'],
      ['127.0.0.1:26656','127.0.0.1:'+p2pPort],['127.0.0.1:26657','127.0.0.1:'+rpcPort]]],
    ['app.toml',[['tcp://localhost:1317','tcp://127.0.0.1:'+restPort],['localhost:9090','127.0.0.1:'+grpcPort]]]
  ]) {
    const path=join(config,name)
    let s=readFileSync(path,'utf8')
    for(const [before,next] of pairs)s=s.replaceAll(before,next)
    writeFileSync(path,s)
  }
  const child=spawn(executable,args('start','--api.enable','--p2p.pex=false','--grpc-web.enable=false','--json-rpc.enable=false','--minimum-gas-prices=0.05umec'),
    {env,cwd:home,stdio:['ignore','ignore','pipe'],timeout:140000})
  let diagnostic=''
  child.stderr.on('data',b=>{diagnostic=(diagnostic+b.toString()).slice(-3000)})
  t.after(async()=>{
    if(child.exitCode!=null||child.signalCode)return
    const stopped=once(child,'exit')
    child.kill()
    await stopped
  })
  await poll(async()=>{
    if(child.exitCode!=null)throw Error(diagnostic.slice(0,200))
    const s=await read(RPC+'/status')
    return Number(s.result.sync_info.latest_block_height)>1
  })
  const wasm=fileURLToPath(new URL('../packages/exchange/artifacts/praxis_exchange.wasm',import.meta.url))
  await confirmed(tx('wasm','store',wasm))
  const verifier=initializeMeVerifier(home)
  await confirmed(tx('wasm','instantiate',CODE_ID,JSON.stringify({verifier}),'--label','shop','--no-admin'))
  const {contracts}=await read(REST+'/cosmwasm/wasm/v1/code/'+CODE_ID+'/contracts')
  assert.equal(contracts.length,1)
  const service = meExecution(home,contracts[0],verifier,{read})
  await service.network.head()
  console.log('Isolated med blockchain · real Wasm, pinned code ID, no external network.')
  return service
}

async function run() {
  const meCalls = await node(), net=meCalls.network
  const failures=[]
  const relay={
    allowance:(p,net)=>readAllowance(p,net,read),
    send:async tx=>{
      try {const response=await send(tx.raw);assert.equal(response.txhash,tx.hash);console.log('Delegated execution · block',response.height)}
      catch(e){failures.push(e);throw e}
    }
  }
  const {origin,seller:s,buyer:b}=await environment(t,{meNetwork:net,meCalls,shopRelay:relay})
  const agent = await codexShop(t,origin)
  const pairing=await agent('connect')
  assert.equal(pairing.status,'pairing')
  const authorize=await chainBrowser(t,origin,send)
  async function permission(user,wallet,grant) {
    const ui=await authorize(user,wallet,grant)
    const {p}=ui
    const submit=async action=>{
      const request=await user('shop/'+p.id+'/prepare',{action,publicKey:wallet.publicKey})
      return send(wallet.sign(request))
    }
    const live=await readAllowance(p,net,read)
    assert.equal(live.remaining[meCalls.target.contract],p.calls)
    assert.equal(live.feeCount,p.feeCount)
    return {p,submit,ui}
  }
  const item=await publishCall(s,{me:{network:CHAIN_ID,address:seller.address,confirmed:true}})
  const publish=await s('skills/'+item.id+'/me-prepare',{action:'publish',confirmed:true,publicKey:seller.publicKey})
  await send(seller.sign(publish))
  await s('skills/'+item.id+'/me-sync')
  const bp=await permission(b,buyer,{...terms,code:pairing.code})
  const sp=await permission(s,seller,author)
  console.log('Codex pairing · native buyer and seller authz + scoped feegrant verified.')
  const [hit]=(await agent('search_skills',{query:'退货'})).items
  assert.equal(hit.skillId,item.id)
  assert.equal(hit.automaticDelivery,true)
  assert.equal(hit.withinLimit,true)
  const balance=async wallet=>BigInt((await net.account(wallet.address)).balance)
  const beforeBuyer=await balance(buyer), beforeSeller=await balance(seller)
  const q=inputFor(hit,facts)
  let r=await agent('purchase_skill',q)
  for(let i=0;i<6 && r.status!=='ready';i++) {
    if(failures.length)throw failures[0]
    if(r.status==='approval_required')throw Error('Auto-purchase blocked: '+r.reason)
    r=await agent('get_purchase',{requestId:q.requestId})
  }
  if(failures.length)throw failures[0]
  assert.equal(r.status,'ready')
  assert.match(r.result,/主管复核/)
  const verified=await b('skill-orders/'+r.orderId+'/verify')
  assert.equal(verified.status,'delivered')
  assert.equal(verified.me.state.remaining,0)
  assert.deepEqual(verified.me.history.map(x=>x.action),['publish','buy','claim','deliver'])
  assert.equal(verified.me.history[1].delegate,bp.p.delegate)
  assert.equal((await agent('purchase_skill',q)).orderId,r.orderId)
  const allowance=await readAllowance(bp.p,net,read)
  assert.equal(allowance.remaining[meCalls.target.contract],5)
  assert.equal(allowance.feeCount,9)
  assert.equal(bp.ui.count(),1)
  assert.equal(sp.ui.count(),1)
  await bp.ui.viewDelivery(r.orderUrl,'09-自动采购交付')
  await bp.ui.signOrder('确认收货，放款给卖家')
  const completed=await b('skill-orders/'+r.orderId+'/verify')
  assert.equal(completed.status,'completed')
  assert.equal(completed.me.history.at(-1).action,'accept')
  const extra=inputFor(hit,facts)
  const over=await agent('purchase_skill',extra)
  assert.equal(over.status,'approval_required')
  assert.equal(over.reason,'budget')
  assert.equal((await b('skill-orders')).length,1)
  const [pending]=await b('shop/pending')
  assert.equal(pending.requestId,extra.requestId)
  assert.equal(pending.budget.remaining,5)
  await bp.ui.confirmOnce()
  const decision=(await b('shop/dashboard')).history.find(x=>x.id===pending.id)
  assert.equal(decision.status,'approved')
  assert.equal(bp.ui.count(),2)
  const path='skill-orders/'+decision.orderId
  const status=await agent('get_purchase',{requestId:extra.requestId})
  assert.equal(status.status,'wallet_required')
  assert.equal(status.orderId,decision.orderId)
  assert.equal((await b(path)).status,'unpaid')
  const paid=await bp.ui.signOrder()
  const result=await agent('get_purchase',{requestId:extra.requestId,waitSeconds:15})
  if(failures.length)throw failures[0]
  assert.equal(result.status,'ready')
  assert.equal(result.paymentHash,paid.txhash)
  const receipt=await b(path+'/verify')
  assert.equal(receipt.status,'delivered')
  assert.equal(receipt.me.history[1].delegate,undefined)
  assert.equal(receipt.me.history[2].delegate,sp.p.delegate)
  assert.equal(receipt.me.history[3].delegate,sp.p.delegate)
  assert.deepEqual(await readAllowance(bp.p,net,read),allowance)
  assert.equal((await agent('connect')).remaining.calls,5)
  await bp.ui.viewDelivery(result.orderUrl,'11-单独授权交付')
  await bp.ui.signOrder('全额退款')
  const refunded=await agent('get_purchase',{requestId:extra.requestId})
  assert.equal(refunded.status,'refunded')
  assert.equal(refunded.result,undefined)
  const returned=await b(path+'/verify')
  assert.equal(returned.status,'refunded')
  assert.equal(returned.me.history.at(-1).action,'refund')
  // The second principal returns, while the buyer and seller each funded four transactions.
  const buyerDelta=(await balance(buyer))-beforeBuyer, sellerDelta=(await balance(seller))-beforeSeller
  const principal=BigInt(hit.price)*1000000n, fees=BigInt(FEE)*4n
  assert.equal(buyerDelta,-principal-fees)
  assert.equal(sellerDelta,principal-fees)
  const sellerAllowance=await readAllowance(sp.p,net,read)
  assert.equal(sellerAllowance.feeCount,author.feeCount-4)
  assert.equal(sellerAllowance.remaining[meCalls.target.contract],author.calls-4)
  const grants=[]
  const record=tx=>({txHash:tx.txhash,height:tx.height})
  for (const [user,permission] of [[b,bp],[s,sp]]) {
    const {p}=permission
    await user('shop/'+p.id+'/disable',{})
    const revoke=await permission.submit('revoke')
    const revokeFees=await permission.submit('revoke-fees')
    const query=new URLSearchParams({granter:p.wallet,grantee:p.delegate,msg_type_url:'/cosmwasm.wasm.v1.MsgExecuteContract'})
    const auth=await fetch(rest+'/cosmos/authz/v1beta1/grants?'+query)
    const empty=await auth.json()
    if(auth.ok)assert.deepEqual(empty.grants,[])
    else assert.match(empty.message,/authorization not found/)
    const none=await fetch(rest+'/cosmos/feegrant/v1beta1/allowance/'+p.wallet+'/'+p.delegate)
    const feeResponse=await none.json()
    assert(!none.ok && /not found|no allowance|does not exist/i.test(feeResponse.message),'Check fee removal '+none.status+' '+feeResponse.code)
    grants.push({role:p.role,grant:record(permission.ui.grant),revoke:record(revoke),revokeFees:record(revokeFees),remainingGrants:0})
  }
  assert.equal((await agent('connect')).status,'revoked')
  const proof=order=>order.me.history.map(({action,txHash,height,delegate})=>({action,txHash,height,delegated:!!delegate}))
  if (process.env.PRAXIS_SHOP_SHOTS) writeFileSync(join(process.env.PRAXIS_SHOP_SHOTS,'isolated-me-check.json'),JSON.stringify({
    environment:'isolated local med with a real Codex MCP client, Chrome, and synthetic signed wallet adapters, no public chain transaction or model inference',
    checkedAt:new Date().toISOString(), chainId:CHAIN_ID, contractCodeId:CODE_ID,
    unit:'0.01 test MEC', budget:terms.calls, price:hit.price, remaining:allowance.remaining[meCalls.target.contract],
    balanceChangeUmec:{buyer:String(buyerDelta),seller:String(sellerDelta),feesEach:String(fees),excludes:'grant and revocation fees'},grants,
    automatic:{history:proof(completed),result:r.result,ownerAction:'accept',status:'completed'},
    overBudget:{reason:over.reason,createdOrderBeforeApproval:false,history:proof(returned),ownerAction:'refund',status:refunded.status},
    verified:['duplicate request reused','one-off purchase left delegated cap unchanged','refunded result unavailable','both authorizations and both fee grants revoked']
  },null,2)+'\n')
  console.log('PASS · Codex → delegated buy → claim → deliver → verified guidance → owner acceptance. 0.05 left.')
  console.log('PASS · Over-budget stopped → one-off approval → owner signature → delivery → refund. Buyer and seller grants revoked.')
}
try { await run() } finally { for(const clean of after) await clean() }

