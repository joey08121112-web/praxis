'use strict'
// The authenticated account endpoint supplies the stored request, never a browser-supplied transaction.
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const watch=require('../me-watch')
const stages=[['buyA','claim','deliver','accept','refundA'],['buyB','refund']]
const verbs={buyA:'buy',buyB:'buy',claim:'claim',deliver:'deliver',accept:'accept',refund:'refund',refundA:'refund'}
const states={buy:'escrow',claim:'running',deliver:'review',accept:'settled',refund:'refunded'}
const sequences=new Set(['buy','buy,claim','buy,claim,deliver','buy,claim,deliver,accept','buy,refund','buy,claim,refund','buy,claim,deliver,refund'])
function collect(store,row){
 const index=store.link(row.ticket)
 if(!index)return null
 const i=row.mode==='A'?0:1
 assert(index.ticket===row.ticket&&index.local===row.version&&index.i===i&&index.id===row.id&&index.price===row.price)
 return store.use(index.group,()=>{
  const records=[]
  let pending=null
  for(const stage of stages[i]){
   const file=stage+'.tx.json'
   if(!store.has(file)){
    if(store.has(stage+'.intent.json'))pending=verbs[stage]
    continue
   }
   const tx=store.load(file)
   assert.equal(Object.keys(tx.msg).join(),verbs[stage])
   assert.equal(tx.chain,'mechain_400-1')
   for(const key of ['contract','price','id','runner','author','chain'])assert.equal(tx[key],row[key])
   assert.equal(tx.buyer,row.wallet)
   assert.equal(tx.task,index.task);assert.equal(tx.version,index.version)
   if(store.has(stage+'.intent.json')){
    const {txHash,...plan}=tx
    assert.deepEqual(plan,store.load(stage+'.intent.json'))
   }
   records.push(tx)
  }
  const key=crypto.createHash('sha256').update(JSON.stringify({index,records,pending})).digest('hex')
  return {key,records,pending}
 })
}
async function verify(batch,read){
 const records=batch.records
 const actions=records.map(x=>Object.keys(x.msg)[0])
 assert(sequences.has(actions.join()))
 assert.equal(new Set(records.map(x=>x.txHash)).size,records.length)
 const delivered=records.find(x=>x.msg.deliver)
 const last=records.at(-1),state=states[actions.at(-1)]
 if(last.msg.accept)assert.equal(last.report,delivered.report)
 const cache=new Map()
 const get=url=>{
  if(!cache.has(url))cache.set(url,Promise.resolve().then(()=>read(url)))
  return cache.get(url)
 }
 const receipts=[]
 let height=0n
 const expected={final:state,history:true,claimed:actions.includes('claim'),report:delivered?.report||null}
 for(const record of records){
  const step=await watch(record,record.contract,get,expected)
  assert(/^[1-9][0-9]{0,19}$/.test(step.height)&&BigInt(step.height)>=height)
  height=BigInt(step.height)
  assert(Number.isFinite(Date.parse(step.blockTime)))
  const fee=step.fee.map(x=>{
   assert(/^[a-zA-Z0-9._/-]{1,160}$/.test(x.denom)&&/^[0-9]{1,78}$/.test(x.amount))
   return {amount:x.amount,denom:x.denom}
  })
  receipts.push({action:step.action,hash:step.hash,height:step.height,blockTime:new Date(step.blockTime).toISOString(),fee})
 }
 const {author,runner,buyer,id,version,price,task:taskHash,contract}=last
 const offer=await require('./release.cjs').query({contract},{offer:{author,version}},get)
 assert(offer.author===author&&offer.version===version&&offer.runner===runner&&offer.price===price&&offer.mix===false&&typeof offer.paused==='boolean')
 assert(/^[a-f0-9]{64}$/.test(offer.terms))
 return {id,author,runner,buyer,price,taskHash,termsHash:offer.terms,reportHash:delivered?.report||null,paused:offer.paused,state,escrow:['settled','refunded'].includes(state)?'0':last.price,contract:last.contract,version:last.version,receipts}
}
function monitor(store,{read,clock=Date.now,interval=20000}={}){
 const mode=read?'fixture':'read-only-rpc'
 const net=read||require('./release.cjs').get
 const cache=new Map(),queue=[],waiting=new Set()
 let running=0
 function drain(){
  while(running<2&&queue.length){
   const {row,batch,old}=queue.shift()
   running++
   verify(batch,net).then(result=>{
    cache.set(row.ticket,{key:batch.key,time:clock(),value:{mode,phase:batch.pending?'uncertain':'verified',checked:clock(),...result}})
   },()=>{
    cache.set(row.ticket,{key:batch.key,time:clock(),value:{mode,phase:'unconfirmed',...(old?.value.checked?{previous:old.value.checked}:{})}})
   }).finally(()=>{waiting.delete(row.ticket);running--;drain()})
  }
 }
 function view(row){
  let batch
  try{batch=collect(store,row)}catch{return {mode,phase:'mismatch'}}
  if(!batch)return null
  if(!batch.records.length)return {mode,phase:'uncertain'}
  const old=cache.get(row.ticket),same=old?.key===batch.key
  if(same&&clock()-old.time<interval)return old.value
  if(same&&old.value.phase==='verified'&&old.value.state==='refunded')return old.value
  if(!waiting.has(row.ticket)&&queue.length<100){
   if(cache.size>1000)cache.delete(cache.keys().next().value)
   waiting.add(row.ticket)
   queue.push({row:{ticket:row.ticket},batch,old})
   drain()
  }
  return same&&old.value.phase==='verified'&&clock()-old.time<2*interval?old.value:{mode,phase:batch.pending?'uncertain':'checking'}
 }
 async function idle(){while(queue.length||running)await new Promise(r=>setTimeout(r,4))}
 function packet(row){
  const chain=view(row)
  assert(chain?.phase==='verified'&&!chain.paused&&clock()-chain.checked<interval&&['review','settled'].includes(chain.state))
  const index=store.link(row.ticket)
  assert(index?.i===0)
  return store.use(index.group,()=>{
   const file=store.load('delivery.json')
   assert(file.hash===chain.reportHash)
   const {iv,cipher}=file.returnBox
   assert(/^[0-9a-f]{24}$/.test(iv)&&/^[0-9a-f]+$/.test(cipher)&&cipher.length<=65536)
   return {iv,cipher}
  })
 }
 return {view,idle,packet}
}
module.exports={collect,verify,monitor}
