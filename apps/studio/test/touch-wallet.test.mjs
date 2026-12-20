import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {attachCheckout} from '../../../scripts/touch-wallet/checkout.mjs'
import {AuthInfo,TxRaw} from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import {policyIntent,checkOrder,nativeDraft} from '../../../scripts/touch-wallet/session.mjs'
import {buyerAddress as buyer,sellerAddress as seller,otherAddress as delegate,publicKey} from './me-file-fixture.mjs'
import {walletRequest} from '../../../packages/exchange/wallet.mjs'
import {deployment} from '../../../packages/exchange/testnet.mjs'
import {randomUUID} from 'node:crypto'
const origin='https://praxis.example.org'
const next=()=>new Promise(r=>setImmediate(r))
test('Touch ID · fresh file-only native grant, no extra roles, no regrant',()=>{
 const p={role:'buyer',wallet:buyer,files:1,perOrder:1,calls:0,feeCount:1,active:true,delegate,expires:Math.floor(Date.now()/1000+3600)*1000}
 assert.equal(policyIntent(p,origin,buyer,'buyer').files,1)
 for(const patch of [{calls:1},{wallet:seller},{delegate:buyer},{active:false},{checkedAt:Date.now()},{role:'seller'},{perOrder:2}])
   assert.throws(()=>policyIntent({...p,...patch},origin,buyer,'buyer'))
})
test('Touch ID · match owner, verified order, price, hash, expiry and unsigned bytes',()=>{
 const id=randomUUID(),now=Date.now(),skillId=randomUUID(),passport='b'.repeat(64),task='f'.repeat(64),version='a'.repeat(64)
 const a={number:'3',balance:'8000000',sequence:'1',publicKey:{'@type':'/ethermint.crypto.v1.ethsecp256k1.PubKey',key:publicKey}}
 const order={side:'buy',id,price:1,status:'unpaid',item:{skillId,passport},me:{...deployment,seller,buyer,version,task,orderId:id.replaceAll('-','')}}
 const ok={orderId:id,price:1,skillId,passport,buyer,seller,contract:deployment.contract,status:'approved',reason:'budget',expires:now+250000,lastKnownPhase:'unpaid'}
 const msg={buy:{id:order.me.orderId,author:seller,version,terms:passport,task,valid_until:String(BigInt(now+270000)*1000000n)}}
 const request=walletRequest({sender:buyer,msg,funds:[{denom:'umec',amount:'1000000'}],transfers:[]},{height:'707',time:new Date(now).toISOString()},a,publicKey)
 const validate=(approval,r=request)=>checkOrder(order,r,a,buyer,'buyer',approval,now)
 validate(ok)
 const draft=TxRaw.decode(nativeDraft(request.signDoc))
 assert.equal(Buffer.from(draft.bodyBytes).toString('base64'),request.signDoc.bodyBytes)
 const auth=AuthInfo.decode(draft.authInfoBytes)
 assert.equal(auth.signerInfos.length,0)
 assert.deepEqual(auth.fee.amount,[{denom:'umec',amount:'50000'}])
 for(const patch of [{status:'review'},{price:2},{seller:delegate},{expires:now},{reason:'existing'},{lastKnownPhase:'submitted'},{orderId:randomUUID()},{passport:task}])
  assert.throws(()=>validate({...ok,...patch}))
 assert.throws(()=>validate(ok,{...request,signDoc:{...request.signDoc,bodyBytes:'AA=='}}))
})
test('Touch ID · only a fresh first-party one-off approval prompts, cancellation never retries',async()=>{
 const page=new EventEmitter(),id=randomUUID(),orderId=randomUUID(),events=[]
 let prompts=0,closed=false
 Object.assign(page,{isClosed:()=>false,url:()=>origin+'/#/order/'+orderId,mainFrame:()=>page,waitForURL:async()=>{},evaluate:async()=>{}})
 const result={id,orderId,status:'approved',kind:'file',reason:'budget',lastKnownPhase:'unpaid'}
 const reply=(url,body)=>page.emit('response',{status:()=>200,url:()=>url,request:()=>({method:()=>'POST',frame:()=>page}),json:async()=>body})
 const path='/api/shop/'+id+'/decide'
 attachCheckout(page,origin,{close(){closed=true},async submit(target,action,valid){
   assert.equal(target,orderId);assert.equal(action,'buy');assert.ok(valid());prompts++;throw Error('Touch ID 已取消')
 }},e=>events.push(e))
 reply('https://other.example'+path,result)
 reply(origin+path,{...result,status:'declined'})
 await next()
 reply(origin+path,{...result,reason:'existing'})
 await next()
 assert.equal(prompts,0)
 reply(origin+path,result)
 reply(origin+path,result)
 await next()
 assert.equal(prompts,1)
 assert.equal(events.at(-1).cancelled,true)
 page.emit('close')
 assert.equal(closed,true)
})
