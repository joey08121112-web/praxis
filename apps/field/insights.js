'use strict'
const {createHash}=require('node:crypto')
const {canonical}=require('./core')
function evidence(results){
 const branches={}
 for(const {result:r} of results){
  const b=branches[r.action]??={n:0,ok:0}
  b.n++;if(r.passed)b.ok++
 }
 for(const b of Object.values(branches)){
  const p=b.ok/b.n,z=1.96,k=z*z/b.n
  b.lower=Math.floor(100*(p+k/2-z*Math.sqrt((p*(1-p)+k/4)/b.n))/(1+k))
 }
 return branches
}
function hash(x){return createHash('sha256').update(canonical(x)).digest('hex')}
function record(s,role,url,result,t){
 const trail=s.trail??=[]
 const id=url.split('/')[3],o=s.orders[id]
 const entry={seq:trail.length+1,prev:trail.at(-1)?.hash||'0'.repeat(64),time:t,role,
  event:url.split('/').at(-1),version:o?.version||result.version||result.evidence?.version||result.offer?.version||'',
  order:o?.orderId||result.orderId||'',state:o?.state||result.stage||''}
 trail.push({...entry,hash:hash(entry)})
}
function verify(trail){
 return trail.every(({hash:h,...entry},i)=>entry.seq===i+1&&entry.prev===(i?trail[i-1].hash:'0'.repeat(64))&&hash(entry)===h)
}
function center(s,role,t){
 const trail=s.trail||[],buyer=role==='buyer'
 const releases=Object.values(s.releases).filter(r=>!buyer||(r.stage==='active'&&!r.blocked&&BigInt(r.expiresNs)>BigInt(t)*1000000000n))
 const versions=releases.sort((a,b)=>a.created-b.created).map(r=>({
  version:r.version,stage:r.stage,created:r.created,expires:r.expiresNs,
  ...(role==='author'&&r.method?{cap:r.method.dedupeCap}:{}),
  ...(buyer?{}:{metrics:r.metrics})
 }))
 const orders=buyer?Object.values(s.orders).map(o=>({
  id:o.orderId,version:o.version,state:o.state,until:o.until,blocked:s.releases[o.version].blocked,
  ...(o.delivery&&!s.releases[o.version].blocked&&((o.state==='review'&&t<o.until)||(o.state==='settled'&&t<o.closed+86400))?
   {branch:o.delivery.receipt.report.advice.action,confidence:s.releases[o.version].metrics?.[o.delivery.receipt.report.advice.action]||null}:{})
 })):[] 
 const visible=trail.filter(e=>e.role===role)
 return {versions,orders,t,integrity:require('./audit-guard').intact(s),events:visible.slice(-60).reverse(),count:visible.length}
}
module.exports={evidence,record,verify,center}
