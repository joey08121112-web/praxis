'use strict'
const assert=require('node:assert/strict')
const {assess,decide}=require('./policy')
const {center,verify,record,evidence}=require('./insights')
const task={operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe:true,retryLimit:2}
for(const cap of [1,2])for(const dedupe of [false,true])for(const retryLimit of [0,1,2]){
 const t={...task,dedupe,retryLimit}
 assert.deepEqual(decide(t,cap),{action:!dedupe?'CHECK':retryLimit?'RETRY':'STOP',maxExtra:dedupe?Math.min(cap,retryLimit):0})
}
for(const t of [null,{},[],{...task,private:'noise'},...Object.keys(task).map(k=>({...task,[k]:null})),{...task,retryLimit:3}]){
 assert.equal(assess(t,1).action,'REFUSE')
 assert.throws(()=>decide(t,1))
}
const scores=evidence(require('./service').base(1))
assert(scores.CHECK&&scores.RETRY&&Object.values(scores).every(x=>x.lower>=0&&x.lower<100))
const v='a'.repeat(64),s={orders:{},releases:{[v]:{version:v,stage:'active',created:42,expiresNs:'900000000000',method:{dedupeCap:1},metrics:scores}}}
record(s,'author','POST /v1/releases',{version:v},43)
record(s,'buyer','POST /v1/quotes',{orderId:'1',offer:{version:v}},45)
assert(verify(s.trail))
assert.equal(center(s,'author',50).versions[0].cap,1)
let b=center(s,'buyer',50)
assert.equal(b.count,1)
assert(!('metrics' in b.versions[0])&&!('cap' in b.versions[0]))
assert.equal(center(s,'buyer',901).versions.length,0)
s.trail[0].event='forged'
assert(!verify(s.trail))
async function run(){
 const server=require('./server')()
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 try{
 const base='http://127.0.0.1:'+server.address().port
 assert.equal((await fetch(base+'/lab/center')).status,401)
 assert.equal((await fetch(base+'/insights.js')).status,401)
 assert((await (await fetch(base)).text()).includes('/center.js'))
 for(const role of ['author','reviewer','buyer','buyer2']){
  const {accessToken}=await (await fetch(base+'/v1/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:server.pair(role)})})).json()
  const res=await fetch(base+'/lab/center',{headers:{Authorization:'Bearer '+accessToken}})
  assert.equal(res.status,200)
  const d=await res.json()
  assert(d.integrity&&d.count===0&&d.orders.length===0)
 }
 console.log('PASS RC4 branches, refusal, confidence, history, audit mutation, hidden data and four authenticated sessions')
 }finally{server.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
