'use strict'
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const f=require('./flow.cjs'),l=require('./release.cjs'),v=require('./vault.cjs'),b=require('../ops/me.cjs'),p=require('../provision.cjs')
const {context}=require('../contract/me-messages.json')
const staged=process.argv.includes('--from-stage')?JSON.parse(fs.readFileSync(0,'utf8')):null
const alternate=!!staged||process.argv.includes('--linked')
const price=alternate?'735001':'1000000'
const config={...context,chain:b.chain,codeId:42,wasm:'b'.repeat(64)}
const data=[false,true] .map((dedupe,i)=>({id:String(i+1).repeat(32),mode:i?'B':'A',ticket:String(i+7).repeat(64),task:{operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe,retryLimit:i}}))
const linked={source:'linked',revision:1,version:'a'.repeat(64),review:'b'.repeat(64)}
const {c,secret}=staged|| (alternate?f.fixture({...config,price,link:{...linked,runner:context.runner,price},requestIds:data.map(x=>x.id)},2,linked,data):f.fixture(config,2))
const single=c.orders.length===1
assert.equal(c.price||'1000000',price)
const clock=Date.now,origin=clock(),sec=1000000000n
let tick=0,offer,drop=false
Date.now=()=>origin+1000*tick
const ns=()=>BigInt(Date.now())*1000000n
const txs=new Map(),orders=new Map(),blocks=new Map(),records=[]
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'praxis-live-')),journal=b.journal(temp)
const header=()=>({height:String(100+txs.size),time:new Date(Date.now()).toISOString(),chain_id:c.chain})
const ev=(type,a)=>({type,attributes:Object.entries(a).map(([key,value])=>({key,value}))})
function send({sender,contractAddress:contract,msg,funds,layer}){
 assert.equal(layer,'wasm');assert.equal(contract,c.contract)
 const [op]=Object.keys(msg),d=msg[op],id=d.id
 if(op==='publish')offer={...d,author:c.author,evidence:null,expires:String(ns()),paused:false,retired:false}
 if(op==='attest')Object.assign(offer,d)
 if(op==='retire')offer.retired=true
 if(op==='pause')offer.paused=true
 const events=[ev('wasm',{_contract_address:contract,action:op,...(id?{id}:{})})]
 if(op==='buy'){
  assert(!orders.has(id));assert.equal(sender,c.buyer)
  orders.set(id,{id,buyer:sender,state:'escrow',total:price,deadline:String(ns()+900n*sec),closed_at:null,rows:[{runner:c.runner,pick:d.items[0],claimed:false,report:null}]})
 }
 const o=orders.get(id)
 if(op==='claim'){o.state='running';o.rows[0].claimed=true}
 if(op==='deliver'){o.state='review';o.rows[0].report=d.report;o.deadline=String(ns()+600n*sec)}
 if(['accept','refund'].includes(op)){o.state=op==='accept'?'settled':'refunded';o.closed_at=String(ns())}
 if(['buy','accept','refund'].includes(op))events.push(ev('transfer',{sender:op==='buy'?sender:contract,recipient:op==='buy'?contract:op==='accept'?c.author:c.buyer,amount:price+'umec'}))
 const m={'@type':'/cosmwasm.wasm.v1.MsgExecuteContract',sender,contract,msg,funds}
 const bytes=Buffer.from(JSON.stringify(m)),hash=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase()
 const height=String(101+txs.size)
 txs.set(hash,{raw:{result:{hash,height,tx:bytes.toString('base64'),tx_result:{code:0}}},tx:{tx_response:{txhash:hash,height,code:0,events},tx:{body:{messages:[m]},auth_info:{fee:{amount:alternate?[{amount:'771',denom:'umec'}]:[]}}}}})
 blocks.set(height,{block:{header:header()}})
 return hash
}
const wallet=role=>({address:c[role],chainId:c.chain,sdk:{contract:{executeContract:send}}})
async function read(url){
 if(url.endsWith('/status'))return {result:{node_info:{network:c.chain},sync_info:{catching_up:false,latest_block_time:header().time}}}
 if(url.endsWith('/latest'))return {block:{header:header()}}
 if(url.endsWith('/codes/params'))return {params:{instantiate_default_permission:'Everybody',code_upload_access:{permission:'Everybody'}}}
 if(url.endsWith('/code/42'))return {code_info:{code_id:'42',data_hash:c.wasm}}
 if(url.endsWith(c.contract))return {contract_info:{creator:c.author,code_id:'42'}}
 if(url.includes('/blocks/'))return blocks.get(url.split('/').pop())
 if(url.includes('/tx?'))return txs.get(url.split('0x').pop()).raw
 if(url.includes('/txs/')){if(drop)throw Error('index unavailable');return txs.get(url.split('/').pop()).tx}
 if(url.includes('/smart/')){
  const q=JSON.parse(Buffer.from(decodeURIComponent(url.split('/smart/')[1]),'base64'))
  return {data:structuredClone(q.config?{reviewer:c.reviewer,denom:'umec',deliver_seconds:900,review_seconds:600}:q.offer?offer:orders.get(q.order.id))}
 }
 throw Error('unrecognized endpoint')
}
async function release(op,role){
 const plan=await l.prepare(c,op,read)
 await assert.rejects(l.submit(c,op,plan,wallet('buyer'),journal,read))
 return l.submit(c,op,plan,wallet(role),journal,read)
}
const store=require('./workspaces.cjs')(path.join(temp,'work'))
const feed=require('./monitor.cjs')
const m=feed.monitor(store,{read,interval:1000})
const row=i=>({id:c.orders[i].id,ticket:c.orders[i].ticket,version:c.link.version,mode:i?'B':'A',chain:b.chain,author:c.author,runner:c.runner,wallet:c.buyer,price,contract:c.contract})
const project=async (i,state)=>{
 const r=row(i);m.view(r);await m.idle()
 const x=m.view(r)
 assert.equal(x.phase,'verified')
 assert.equal(x.state,state);assert.equal(x.mode,'fixture')
 assert.equal(x.escrow,['settled','refunded'].includes(state)?'0':price)
 assert.equal(x.receipts.at(-1).fee[0].amount,'771')
 assert(!JSON.stringify(x).includes('salt'))
 assert.equal(m.view({...r,wallet:c.author}).phase,'mismatch')
 assert.equal(m.view({...r,ticket:'0'.repeat(64)}),null)
}
async function mirror(i,record){
 if(!alternate)return
 const name=['buyA','buyB','claim','deliver','accept','refund'][i],idx=[1,5].includes(i)?1:0
 if(i<2)store.bind(c,idx)
 const {txHash,...plan}=record
 store.save(name+'.intent.json',plan)
 if(i<2)assert.equal(m.view(row(idx)).phase,'uncertain')
 store.save(name+'.tx.json',record)
 await project(idx,['escrow','escrow','running','review','settled','refunded'][i])
}
async function submit(i,a){
 const out=await b.submit(c,i,a||await b.prepare(c,i,null,read),wallet([2,3].includes(i)?'runner':'buyer'),journal,read)
 records.push(out.record);await mirror(i,out.record)
 return out.record
}
;(async()=>{
 try{
 const pass='NOT A REAL PASSWORD'
 class MockSDK{constructor(){this.wallet={createPrivateKeyWallet:()=>({address:c.author})}}async initialize(){}}
 await v.create(temp,'author',pass,MockSDK)
 assert.equal((await v.unlock(temp,'author',pass,c.author,MockSDK)).address,c.author)
 await assert.rejects(v.unlock(temp,'author',pass+'x',c.author,MockSDK))
 assert.throws(()=>v.open(v.seal(secret,pass,'a'),pass,'b'))
 console.log('PASS temporary synthetic wallet isolation and encrypted storage')
 await release('publish','author')
 assert.throws(()=>f.review(c,secret,[],String(ns())))
 const limit=ns()+86400n*sec
 const rev=f.review(c,secret,['CHECK','CHECK','CHECK','STOP','RETRY1','RETRY2'],c.link?.expires&&BigInt(c.link.expires)<limit?c.link.expires:String(limit))
 c.evidence=rev.evidence;c.expires=rev.expires
 await release('attest','reviewer')
 assert.equal(f.quote(c).recommend,c.version)
 store.create()
 await submit(0);if(!single)await submit(1)
 if(alternate){
  drop=true
  const offline=feed.monitor(store,{read});offline.view(row(0));await offline.idle()
  assert.equal(offline.view(row(0)).phase,'unconfirmed')
  drop=false
  const old=store.active()
  store.create();await project(0,'escrow');store.select(old)
 }
 await assert.rejects(f.work(c,secret,records[0],read))
 await assert.rejects(b.prepare(c,5,null,read))
 const claim=await submit(2)
 const bad=structuredClone(secret);bad.tasks[0].task.dedupe=!secret.tasks[0].task.dedupe
 await assert.rejects(f.work(c,bad,claim,read))
 let executions=0
 const once=()=>{store.save('execute.started.json',{id:c.orders[0].id});executions++}
 const results=await Promise.allSettled([f.work(c,secret,claim,read,once),f.work(c,secret,claim,read,once)])
 assert.equal(executions,1)
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
 assert.equal(results.find(r=>r.status==='rejected').reason.code,'EEXIST')
 const saved=results.find(r=>r.status==='fulfilled').value
 console.log('PASS two claim replays, only one seller execution')
 if(alternate)assert.equal(saved.receipt.report.advice.action,'CHECK')
 const delivery=await submit(3,await b.prepare(c,3,saved.reportHash,read))
 if(alternate){
  const back=require('../buyer-return'),r=row(0),code=r.id+'-'+crypto.randomBytes(32).toString('hex')
  const item={...secret.tasks[0],terms:f.terms(c),receipt:saved.receipt,reportSalt:saved.reportSalt}
  const key=await back.derive(code)
  store.save('delivery.json',{hash:saved.reportHash,returnBox:await back.seal(r.id,key,item)})
  const chain=m.view(r),packet=m.packet(r)
  assert.deepEqual((await back.inspect(code,{...r,chain},packet)).task,secret.tasks[0].task)
  await assert.rejects(back.inspect(code,{...r,chain:{...chain,reportHash:'0'.repeat(64)}},packet))
  await assert.rejects(back.inspect(code,{...r,chain:{...chain,paused:true}},packet))
  await assert.rejects(back.inspect(code,{...r,chain},await back.seal(r.id,key,{...item,receipt:wrongCopy(item.receipt)})))
  function wrongCopy(x){const copy=structuredClone(x);copy.report.advice.reason+='!';return copy}
  console.log('PASS independent encrypted report replay; tamper, wrong hash and pause blocked')
 }
 const wrong=structuredClone(saved);wrong.receipt.report.advice.next='tampered'
 await assert.rejects(f.accept(c,secret,claim,delivery,wrong,read))
 await assert.rejects(f.accept(c,bad,claim,delivery,saved,read))
 const extra=require('./refund.cjs')
 const reject=await extra.refund(c,0,read)
 assert.equal(reject.reason,'reject')
 await assert.rejects(extra.refund(c,1,read))
 offer.paused=true
 if(!single)assert.equal((await extra.refund(c,1,read)).reason,'paused')
 await assert.rejects(extra.send(c,0,reject,wallet('buyer'),journal,read))
 offer.paused=false
 const ok=await f.accept(c,secret,claim,delivery,saved,read)
 tick=599;await submit(4,ok)
 await assert.rejects(b.prepare(c,4,saved.reportHash,read))
 if(single){
  const check=await b.reconcile(c,records,read)
  assert.deepEqual(check.steps.map(x=>x.action),['buy','claim','deliver','accept'])
  assert.equal(check.price,price);assert.equal(check.steps.at(-1).derivedOrderEscrow,'0')
  assert.equal(orders.size,1)
  console.log('PASS single request, four records, no additional charge or timeout order')
  return
 }
 tick=899;await assert.rejects(b.prepare(c,5,null,read))
 tick=900
 await assert.rejects(extra.refund(c,0,read))
 const back=await extra.refund(c,1,read)
 assert.equal(back.reason,'expired')
 const capture={reserve:journal.reserve,record:(key,value)=>{journal.record(key,value);records.push(value)}}
 assert.equal((await extra.send(c,1,back,wallet('buyer'),capture,read)).state,'refunded')
 await mirror(5,records.at(-1))
 if(alternate){
  const restarted=feed.monitor(store,{read})
  restarted.view(row(0));restarted.view(row(1));await restarted.idle()
  assert.equal(restarted.view(row(0)).state,'settled')
  assert.equal(restarted.view(row(1)).state,'refunded')
  console.log('PASS order monitor: cold restart, paid/refunded, missing index, foreign wallet and group isolation')
 }
 await assert.rejects(extra.send(c,1,back,wallet('buyer'),capture,read))
 console.log('PASS refund on rejection/pause, stale approval, buyer-only timeout and double refund guard')
 const result=await b.reconcile(c,records,read)
 assert.equal(result.mode,'fixture');assert.deepEqual(result.steps.map(x=>x.derivedOrderEscrow),[price,...Array(3).fill(String(BigInt(price)*2n)),price,'0'])
 if(alternate){
  assert.deepEqual(result.steps[0].fee,[{amount:'771',denom:'umec'}])
  const one={...c,orders:c.orders.slice(0,1)},tx=records.filter((_,i)=>i!==1&&i!==5)
  assert.throws(()=>b.plan(one,1,'1900000000000000000'))
  assert.deepEqual((await b.reconcile(one,tx,read)).steps.map(x=>x.derivedOrderEscrow),[price,price,price,'0'])
  await assert.rejects(b.reconcile(one,tx.map((p,i)=>i?{...p,price:'1000000'}:p),read))
  console.log('PASS 735001 umec, linked CHECK, single-order reconciliation and price substitution')
 }
 await release('retire','author');await assert.rejects(b.prepare(c,0,null,read))
 await release('pause','reviewer')
 console.log('PASS fixture publish, attest, buyer quote, buy A/B, claim, seller execution, verify, accept, refund, reconcile, retire, pause')
 console.log('PASS denied mismatched role, preclaim, tampered task/report, terminal replay, refund 899/900')
 }finally{Date.now=clock;assert.equal(path.dirname(temp),path.resolve(os.tmpdir()));assert(/^praxis-live-[a-z0-9]{6}$/i.test(path.basename(temp)));fs.rmSync(temp,{recursive:true,force:true,maxRetries:5})}
})()
