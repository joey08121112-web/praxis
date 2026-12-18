'use strict'
const assert=require('node:assert/strict')
const {digest,random,report,trial}=require('../core')
const {runAgent}=require('../agents')
const {terms:base}=require('../service')
const b=require('../ops/me.cjs'),life=require('./release.cjs')
const watch=require('../me-watch')
const terms=c=>({...base,price:require('../amount.cjs')(c),chainId:b.chain,contract:c.contract,author:c.author,runner:c.runner})
function binding(c,i){
 return {chainId:c.chain,contract:c.contract,author:c.author,runner:c.runner,buyer:c.buyer,orderId:c.orders[i].id,line:0,version:c.version}
}
const sample=cap=>'不能可靠去重时先查原报名状态。能可靠去重时最多补试'+cap+'次。'
function source(c,origin,salt){
 const object=origin.source==='linked'?{author:c.author,sourceId:origin.version,rev:origin.revision,eventId:origin.review,text:'approved local version '+origin.version}:{author:c.author,eventId:'LIVE-SYNTH',text:origin.text,provider:origin.source,rev:1}
 return digest('source',object,salt)
}
function fixture(cfg,cap,origin={text:sample(cap),source:'local'},inputs){
 assert.equal(cfg.chain,b.chain);assert([1,2].includes(cap))
 if(origin.source!=='linked')assert.equal(require('../extract')(origin.text).cap,cap)
 else {require('../network-orders.cjs').verifyInputs(cfg,inputs);assert.equal(cfg.link.version,origin.version);assert.equal(cfg.link.review,origin.review)}
 assert(require('../sweep').verifyPolicy(cap))
 const c={...cfg,terms:digest('terms',terms(cfg)),orders:[]}
 const secret={sourceSalt:random(),versionSalt:random(),tasks:[],cap,origin}
 const method={template:'write-timeout-1',withoutDedupe:'CHECK',dedupeCap:cap}
 const sourceHash=source(c,origin,secret.sourceSalt)
 c.version=digest('version',{termsHash:c.terms,sourceHash,sourceRev:origin.revision||1,method},secret.versionSalt)
 for(let i=0;i<(origin.source==='linked'?inputs.length:2);i++){
  const task=origin.source==='linked'?inputs[i].task:{operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe:i===0,retryLimit:2}
  const taskSalt=random()
  c.orders.push(origin.source==='linked'?{id:inputs[i].id,ticket:inputs[i].ticket}:{id:random(16)})
  c.orders[i].task=digest('input',{...binding(c,i),task},taskSalt)
  secret.tasks.push({task,taskSalt})
 }
 return {c,secret}
}
function review(c,secret,answers,expires,evidenceSalt=random()){
 const results=trial(secret.cap)
 assert.deepEqual(answers,results.map(x=>x.action==='RETRY'?x.action+x.maxExtra:x.action))
 assert.equal(c.terms,digest('terms',terms(c)))

 const evidence=digest('review',{version:c.version,termsHash:c.terms,reviewer:c.reviewer,expiresNs:expires,suite:'timeout-1',results,passed:true},evidenceSalt)
 return {evidence,expires,evidenceSalt}
}
function quote(c){
 assert.equal(c.terms,digest('terms',terms(c)))
 return runAgent('buyer',{mode:'quote',budget:require('../amount.cjs')(c),offer:{terms:terms(c),termsHash:c.terms,version:c.version}})
}
async function work(c,x,claim,read=life.get,beforeExecute=()=>{}){
 quote(c)
 assert.deepEqual(claim,{...b.plan(c,2),txHash:claim.txHash})
 await watch(claim,c.contract,read)
 const {id,task:taskHash}=c.orders[0]
 const data=await life.query(c,{order:{buyer:c.buyer,id}},read)
 const a=await life.query(c,{offer:{author:c.author,version:c.version}},read)
 life.verifyOffer(c,a);assert.equal(a.paused,false)
 assert.equal(data.state,'running');assert.equal(data.rows[0].claimed,true)
 assert.equal(data.rows[0].pick.task,taskHash)
 const nowNs=String(await life.head(read))
 const order={orderId:id,taskHash,claimTx:claim.txHash,buyer:c.buyer,version:c.version,author:c.author,runner:c.runner,
  amount:data.total,denom:'umec',nowNs,deadlineNs:data.deadline,paused:a.paused,blocked:false,state:data.state,job:'awaiting_input'}
 assert.equal(digest('input',{...binding(c,0),task:x.tasks[0].task},x.tasks[0].taskSalt),taskHash)
 assert(BigInt(nowNs)<BigInt(order.deadlineNs))
 beforeExecute()
 const {report:r}=runAgent('seller',{mode:'execute',order,terms:terms(c),version:c.version,cap:x.cap,...x.tasks[0]})
 const receipt={...binding(c,0),taskHash,claimTx:claim.txHash,termsHash:c.terms,templateHash:base.templateHash,report:r}
 const reportSalt=random()
 return {receipt,reportSalt,reportHash:digest('report',receipt,reportSalt)}
}
function validate(c,x,claim,delivery,saved){
 quote(c)
 const {task,taskSalt}=x.tasks[0],{receipt,reportSalt,reportHash}=saved
 assert.equal(digest('input',{...binding(c,0),task},taskSalt),c.orders[0].task)
 const sourceHash=source(c,x.origin,x.sourceSalt)
 assert.equal(digest('version',{termsHash:c.terms,sourceHash,sourceRev:x.origin.revision||1,method:{template:'write-timeout-1',withoutDedupe:'CHECK',dedupeCap:x.cap}},x.versionSalt),c.version)
 assert.deepEqual(receipt.report,report(task,x.cap))
 assert.deepEqual(claim,{...b.plan(c,2),txHash:claim.txHash})
 assert.deepEqual(delivery,{...b.plan(c,3,null,reportHash),txHash:delivery.txHash})
 for(const tx of [claim,delivery])assert.match(tx.txHash,/^[0-9A-F]{64}$/)
 const order={...binding(c,0),claimTx:claim.txHash,taskHash:c.orders[0].task,reportHash}
 return runAgent('buyer',{order,delivery:{receipt,reportSalt,deliveryTx:delivery.txHash},terms:terms(c)})
}
async function accept(c,x,claim,delivery,saved,read=life.get){
 const ok=validate(c,x,claim,delivery,saved)
 assert(ok.verified)
 await watch(delivery,c.contract,read)
 return b.prepare(c,4,saved.reportHash,read)
}
module.exports={fixture,review,quote,work,accept,validate,terms,binding,sample}

