import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { archive } from '../../../packages/skill-production/archive.mjs'
import { material } from '../src/shop/market.mjs'
import { FeeGrantMissing } from '../../../packages/exchange/delegation.mjs'
import { setupShop, client, inputFor, author, terms } from './shop-fixture.mjs'
import { facts } from './call-fixture.mjs'
import { publicKey } from './me-file-fixture.mjs'

test('ME shop · Codex-style MCP finds both listings, buys once, receives verified text and a signed judgement', async t => {
  const {buyer,seller,publish,pair,agent,files,calls,flags} = await setupShop(t)
  const file = await publish(), call = await publish(true)
  await seller('shop/connect',author)
  await pair()
  const search = await agent('search_skills',{query:'退货'})
  assert.equal(search.total,2)
  assert.equal((await agent('search_skills',{query:'请帮我找一个退货复核技能'})).items[0].skillId,call.id)
  assert(!JSON.stringify(search).includes('已写入'))
  assert(search.items.every(i => i.automaticDelivery && i.withinLimit))
  flags.drop = true
  for (const x of [inputFor(file), inputFor(call,facts)]) {
    const chain = x.facts ? calls : files
    const a = await agent('purchase_skill',{...x,waitSeconds:0})
    assert.equal(a.status,'awaiting_delivery',JSON.stringify(a))
    const b = await agent('purchase_skill',{...x,waitSeconds:0})
    assert.equal(b.status,'awaiting_delivery',JSON.stringify(b))
    const r = await agent('get_purchase',{requestId:x.requestId})
    assert.equal(r.status,'ready',JSON.stringify(r))
    assert.match(r.result,x.facts ? /主管复核/ : /已写入/)
    assert.equal(r.paymentHash,a.paymentHash)
    assert.equal(r.orderId,a.orderId)
    assert.equal(chain.rows.length,4)
    await agent('purchase_skill',{...x,price:20},true)
    const path = 'skill-orders/' + r.orderId
    const req = await buyer(path + '/me-prepare',{confirmed:true,action:'refund',publicKey})
    chain.execute(req)
    assert.equal((await agent('get_purchase',{requestId:x.requestId})).status,'refunded')
  }
  assert.deepEqual((await buyer('shop/dashboard')).connections[0].remaining,{ files:25,calls:5,feeCount:8 })
})

test('ME shop · over-limit needs buyer decision and direct wallet payment, approval does not raise cap', async t => {
  const {seller,buyer,publish,pair,agent,files,third} = await setupShop(t)
  const x = await publish(false,{price:51})
  await pair()
  const purchase = inputFor(x)
  const r = await agent('purchase_skill',purchase)
  assert.equal(r.status,'approval_required')
  const [row] = await buyer('shop/pending')
  assert.equal(row.reason,'single')
  const path = 'shop/'+row.id+'/decide'
  const decision = {action:'approve',confirmed:true,price:51,passport:x.passport}
  await third(path,decision,409)
  await buyer(path,{...decision,price:50},409)
  assert.equal(files.rows.length,1)
  assert.equal((await buyer('skill-orders')).length,0)
  const result = await buyer(path,decision)
  await buyer(path,decision,409)
  assert.equal((await agent('purchase_skill',purchase)).status,'wallet_required')
  const order = 'skill-orders/' + result.orderId
  await seller('shop/connect',author)
  files.execute(await buyer(order+'/me-prepare',{action:'buy',confirmed:true,publicKey}))
  const verified = await agent('get_purchase',{requestId:purchase.requestId,waitSeconds:5})
  assert.equal(verified.status,'ready')
  assert.equal((await agent('connect')).remaining.files,60)
  assert.equal(files.rows[1].rest.tx.body.messages[0]['@type'],'/cosmwasm.wasm.v1.MsgExecuteContract')
})

test('ME shop · local previews are never debited, manual pairing, unknown facts, duplicate or revoked credentials', async t => {
  const {seller,buyer,origin,publish,pair,agent} = await setupShop(t)
  const another = await client(t,origin)
  const code = (await agent('connect')).code
  const grant = await pair({perOrder:0,files:0,calls:0,feeCount:0})
  await buyer('shop/connect',{...terms,code},400)
  const local = await seller('skills',{title:'本地商品',summary:'本地示例项目',price:1,text:'这只是站内文件，不支持代理购买'})
  assert.equal((await agent('search_skills')).total,0)
  assert.equal((await agent('search_skills',{includeLocal:true})).items[0].purchasable,false)
  await agent('purchase_skill',inputFor(local),true)
  const x = await publish(true)
  await agent('purchase_skill',inputFor(x),true)
  await agent('purchase_skill',inputFor(x,{...facts,notes:'secret'}),true)
  await agent('purchase_skill',{...inputFor(x,facts),confirmed:true},true)
  const args = inputFor(x,facts)
  await agent('purchase_skill',args)
  await pair({},another)
  await another('get_purchase',{requestId:args.requestId},true)
  assert.equal((await another('recent_purchases')).items.length,0)
  const [req] = await buyer('shop/pending')
  await buyer('shop/'+req.id+'/decide',{action:'decline',confirmed:true,price:x.price,passport:x.passport})
  assert.equal((await agent('purchase_skill',args)).status,'declined')
  await buyer('shop/'+grant.id+'/disable',{})
  assert.equal((await agent('connect')).status,'revoked')
  assert.equal((await agent('purchase_skill',{...args,requestId:randomUUID()})).status,'revoked')
})

test('ME shop · concurrent requests share the gross cap, retry and restart cannot debit twice', async t => {
  const {buyer,publish,pair,agent,files,restartStudio} = await setupShop(t)
  const a = inputFor(await publish())
  const b = inputFor(await publish(false,{title:'二次核对',text:'检查客户退货登记与相符的备注。'}))
  await pair()
  const results = await Promise.all([a,b,a,b].map(input => agent('purchase_skill',input)))
  assert.deepEqual(results.map(x=>x.status).sort(),['approval_required','approval_required','awaiting_delivery','awaiting_delivery'])
  const paid = results.find(x=>x.paymentHash)
  assert(results.filter(x=>x.paymentHash).every(x=>x.paymentHash===paid.paymentHash && x.delivery==='seller_required'))
  assert.equal((await buyer('shop/pending')).length,1)
  assert.equal((await buyer('skill-orders')).length,1)
  assert.equal(files.rows.length,3)
  await restartStudio()
  const response = await agent('purchase_skill',paid.requestId===a.requestId ? a : b)
  assert.equal(response.paymentHash,paid.paymentHash)
  assert.deepEqual((await agent('connect')).remaining,{files:25,calls:40,feeCount:9})
  assert.equal(files.rows.length,3)
})

test('ME shop · verified file is reusable on its device only. Later devices need an owner decision',async t=>{
  const {origin,publish,pair,agent,buyer,seller,files} = await setupShop(t)
  const x = await publish(false,{text:'文'.repeat(5999)+'📝剩余正文'})
  await pair()
  await seller('shop/connect',author)
  const first = await agent('purchase_skill',inputFor(x))
  assert.equal(first.status,'ready')
  assert.equal(first.nextOffset,5999)
  assert.equal((await agent('get_purchase',{requestId:first.requestId,offset:first.nextOffset})).result,'📝剩余正文')
  const reuse = await agent('purchase_skill',inputFor(x))
  assert.equal(reuse.paymentHash,first.paymentHash)
  assert.equal(reuse.status,'ready')
  const other = await client(t,origin)
  await pair({},other)
  const request = inputFor(x)
  assert.equal((await agent('search_skills')).items[0].owned,true)
  assert.equal((await other('search_skills')).items[0].owned,false)
  const held = await other('purchase_skill',request)
  assert.equal(held.reason,'existing')
  assert(!held.result)
  const [row] = await buyer('shop/pending')
  await buyer('shop/'+row.id+'/decide',{action:'approve',confirmed:true,price:x.price,passport:x.passport})
  assert.equal((await other('purchase_skill',request)).paymentHash,first.paymentHash)
  assert.equal(files.rows.length,4)
  assert.equal((await other('connect')).remaining.files,60)
})

test('ME shop · no acknowledgement before inclusion stays pending across restart without a second signature',async t=>{
  const {publish,pair,agent,buyer,files,flags,restartStudio} = await setupShop(t)
  const input = {...inputFor(await publish()),waitSeconds:0}
  await pair()
  let sent=0
  flags.before=()=>{sent++;throw Error('network down')}
  const a = await agent('purchase_skill',input)
  assert.equal(a.status,'submitted')
  assert(!a.approvalUrl && !a.result)
  assert.match(a.submittedHash,/^[A-F0-9]{64}$/)
  await buyer('skill-orders/'+a.orderId+'/me-prepare',{action:'buy',confirmed:true,publicKey},409)
  await restartStudio()
  const b = await agent('purchase_skill',input)
  assert.equal(a.submittedHash,b.submittedHash)
  assert.equal(sent,1)
  assert.equal(files.rows.length,1)
  assert.equal((await buyer('shop/pending')).length,0)
  assert.equal((await agent('connect')).remaining.files,25)
  files.flags.offline=true
  assert.equal((await agent('get_purchase',{requestId:input.requestId})).status,'verification_pending')
  files.flags.offline=false
  files.flags.heightOffset=100
  assert.equal((await agent('get_purchase',{requestId:input.requestId})).status,'submitted')
  files.flags.heightOffset=101
  const expired = await agent('get_purchase',{requestId:input.requestId})
  assert.equal(expired.status,'wallet_required')
  assert.equal(expired.orderId,a.orderId)
  files.execute(await buyer('skill-orders/'+a.orderId+'/me-prepare',{action:'buy',confirmed:true,publicKey}))
  const direct = await agent('purchase_skill',input)
  assert.equal(direct.status,'awaiting_delivery')
  assert.notEqual(direct.paymentHash,a.submittedHash)
  assert.equal(sent,1)
})

test('ME shop · expired requests, disabled grants and insufficient funds cannot pay',async t=>{
  let now=Date.now()
  const {publish,pair,agent,buyer,files,flags,studioData}=await setupShop(t,{clock:()=>new Date(now).toISOString()})
  const x=await publish()
  await pair()
  flags.denied=true
  const pending=await agent('purchase_skill',inputFor(x))
  assert.equal(pending.reason,'authorization')
  const [row]=await buyer('shop/pending')
  now=row.expires
  assert.equal((await agent('get_purchase',{requestId:pending.requestId})).status,'expired')
  await buyer('shop/'+row.id+'/decide',{action:'approve',confirmed:true,passport:x.passport,price:x.price},409)
  flags.denied=false
  files.flags.balance='35000000'
  const balance=await agent('purchase_skill',inputFor(x))
  assert.equal(balance.reason,'balance')
  assert.equal((await buyer('skill-orders')).length,0)
  assert.equal((await agent('connect')).remaining.files,60)
  assert.equal(files.rows.length,1)
  assert.equal(readdirSync(join(studioData,'delegates')).length,1)
  await buyer('auth/password',{password:buyer.credentials.password,next:randomUUID()})
  assert.equal((await agent('connect')).status,'revoked')
  assert.equal(readdirSync(join(studioData,'delegates')).length,0)
})

test('ME shop · unsupported or malformed attachments fail before order and payment, ZIP contents are data only',async t=>{
  const {publish,pair,agent,buyer,files}=await setupShop(t)
  await pair()
  for (const name of ['file.pdf','broken.zip','binary.md']) {
    const file = {name,data:Buffer.from('\0'+name).toString('base64')}
    const x=await publish(false,{text:undefined,file})
    await agent('purchase_skill',inputFor(x),true)
  }
  assert.equal((await buyer('skill-orders')).length,0)
  assert.equal(files.rows.length,3)
  const bytes=archive({name:'praxis-guide-0123456789ab',files:{'SKILL.md':'Check the receipt.','references/policy.json':'{"ok":true}'}})
  const meta=()=>({name:'rules.zip',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')})
  assert.match(material(meta(),bytes),/Check the receipt\.[\s\S]*"ok":true/)
  const before=meta()
  bytes[bytes.indexOf('Check')]=0
  assert.throws(()=>material(before,bytes))
  assert.throws(()=>material(meta(),bytes))
})


test('ME shop · first review opens only the pinned site and only when opted in with no visible tab',async t=>{
  const {publish,pair,agent,buyer,origin}=await setupShop(t)
  const item=await publish(false,{price:45})
  await pair({openApproval:true})
  const q=inputFor(item)
  const first=await agent('purchase_skill',q)
  assert.equal(first.openApproval,true)
  assert(first.approvalUrl.startsWith(origin+'/#/agents/'))
  assert.equal((await agent('purchase_skill',q)).openApproval,undefined)
  assert.equal((await agent('get_purchase',{requestId:q.requestId})).openApproval,undefined)
  await buyer('shop/pending')
  assert.equal((await agent('purchase_skill',inputFor(item))).openApproval,undefined)
  await buyer('wipe',{confirmed:true})
  assert.equal((await agent('connect')).status,'revoked')
  assert.deepEqual((await buyer('shop/dashboard')).history,[])
})

test('ME shop · a pending signer blocks wallet races, and revocation during preflight stops payment',async t=>{
  const {publish,pair,agent,buyer,files,flags}=await setupShop(t)
  const q=inputFor(await publish())
  const p=await pair()
  const paused=Promise.withResolvers(), resumed=Promise.withResolvers()
  let checks=0
  flags.onAllowance=async()=>{
    if (++checks===2) {
      paused.resolve()
      await resumed.promise
    }
  }
  const pending=agent('purchase_skill',q,true)
  try {
    await paused.promise
    const [draft]=await buyer('skill-orders')
    const checking=await agent('get_purchase',{requestId:q.requestId})
    assert.equal(checking.status,'preparing')
    assert.equal(checking.approvalUrl,undefined)
    await buyer('skill-orders/'+draft.id+'/me-prepare',{confirmed:true,action:'buy',publicKey},409)
    await buyer('shop/'+p.id+'/disable',{})
  } finally { resumed.resolve() }
  await pending
  assert.equal(files.rows.length,1)
  assert.equal((await agent('connect')).status,'revoked')
})


test('ME shop · optional delivery check stops even an in-budget charge before escrow when the seller is unavailable',async t=>{
  const {buyer,publish,pair,agent,seller,files}=await setupShop(t)
  const x=await publish()
  await pair({instantOnly:true})
  assert.equal((await agent('search_skills')).items[0].automaticDelivery,false)
  const r=await agent('purchase_skill',inputFor(x))
  assert.equal(r.reason,'delivery')
  assert.equal((await buyer('skill-orders')).length,0)
  assert.equal(files.rows.length,1)
  await seller('shop/connect',{...author,files:1})
  assert.equal((await agent('search_skills')).items[0].automaticDelivery,false)
  assert.equal((await agent('purchase_skill',inputFor(x))).reason,'delivery')
  assert.equal(files.rows.length,1)
})

test('ME shop · absent execution fees before or during purchase pause the original request without payment',async t=>{
  const {agent,pair,flags,publish,buyer,files}=await setupShop(t)
  const x=await publish()
  const policy=await pair()
  flags.onAllowance=()=>{throw new FeeGrantMissing()}
  const first=await agent('purchase_skill',inputFor(x))
  assert.equal(first.reason,'fees')
  assert.equal(first.status,'approval_required')
  assert.equal(first.orderId,null)
  assert.equal((await buyer('shop/dashboard')).connections[0].checkedAt,null)
  let checks=0
  flags.onAllowance=()=>{if(++checks===2)throw new FeeGrantMissing()}
  const input=inputFor(x)
  const held=await agent('purchase_skill',input)
  assert.equal(held.reason,'fees')
  assert.equal(held.status,'approval_required')
  assert.ok(held.orderId)
  assert.equal((await agent('purchase_skill',input)).orderId,held.orderId)
  assert.deepEqual((await agent('connect')).remaining,policy.remaining)
  assert.equal((await buyer('skill-orders')).length,1)
  assert.equal(files.rows.length,1)
})
