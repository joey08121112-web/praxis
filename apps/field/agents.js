'use strict'
// Short-lived processes: one JSON request on stdin, one response on stdout.
// Neither receives wallet keys, HTTP tokens, model secrets or database paths.
const {spawnSync}=require('node:child_process')
const {canonical,digest,decide,report}=require('./core')
function runAgent(role,data){
 const x=spawnSync(process.execPath,[__filename,role],{
  encoding:'utf8',windowsHide:true,input:JSON.stringify(data),timeout:4500,
  maxBuffer:1024*1024,env:{SystemRoot:process.env.SystemRoot||''}})
 if(x.status!==0)throw Object.assign(Error('SERVICE_UNAVAILABLE'),{status:503})
 return JSON.parse(x.stdout)
}
function handle(role,d){
 if(role==='seller'){
  if(d.mode==='claim'){
   const {order:o,terms:t}=d
   if(o.state!=='escrow'||o.job!=='not_started'||o.paused||o.blocked||o.runner!==t.runner||o.author!==t.author||o.version!==d.version||o.amount!==t.price||o.denom!==t.denom||digest('terms',t)!==d.termsHash||t.mix!==false||BigInt(o.deadlineNs)<=BigInt(o.nowNs)||!(/^[a-f0-9]{64}$/).test(o.taskHash))throw Error('invalid escrow')
   return {pid:process.pid,runner:o.runner,taskHash:o.taskHash}
  }
  if(d.mode==='execute'){
   const {order:o,terms:t,task,taskSalt,version}=d
   const {chainId,contract,author,runner}=t
   const payload={chainId,contract,author,runner,version,orderId:o.orderId,buyer:o.buyer,line:0,task}
   if(o.state!=='running'||o.job!=='awaiting_input'||o.blocked||o.paused||!o.claimTx||o.version!==version||o.runner!==runner||o.author!==author||o.amount!==t.price||o.denom!==t.denom||t.calls!==1||t.mix!==false||BigInt(o.deadlineNs)<=BigInt(o.nowNs)||digest('input',payload,taskSalt)!==o.taskHash)throw Error('refuse handoff')
  }
  const {task,cap}=d
  decide(task,cap)
  return {pid:process.pid,report:report(task,cap)}
 }
 if(role!=='buyer')throw Error('unknown role')
 if(d.mode==='search')return require('./market').rank(d)
 if(d.mode==='quote'){
  const a=d.offer
  if(!a||a.terms.mix!==false||a.terms.calls!==1||a.terms.denom!=='umec'||BigInt(a.terms.price)>BigInt(d.budget)||digest('terms',a.terms)!==a.termsHash)throw Error('terms')
  return {pid:process.pid,recommend:a.version,amount:a.terms.price,requiresConfirmation:true}
 }
 const {order:o,delivery:x,terms}=d
 const r=x.receipt
 if(!o.claimTx||!r.report||!x.reportSalt||!x.deliveryTx||!o.reportHash)throw Error('incomplete')
 const expected={buyer:o.buyer,orderId:o.orderId,version:o.version,author:o.author,runner:o.runner,
  taskHash:o.taskHash,claimTx:o.claimTx,line:0,termsHash:digest('terms',terms),templateHash:terms.templateHash,
  contract:terms.contract,chainId:terms.chainId,report:r.report}
 if(canonical(expected)!==canonical(r)||digest('report',r,x.reportSalt)!==o.reportHash)throw Error('mismatch')
 return {pid:process.pid,verified:true,requiresConfirmation:true}
}
if(require.main===module){
 try{process.stdout.write(JSON.stringify(handle(process.argv[2],JSON.parse(require('node:fs').readFileSync(0,'utf8')))))}
 catch{process.exitCode=2}
}
module.exports={runAgent,handle}
