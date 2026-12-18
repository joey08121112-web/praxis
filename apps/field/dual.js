'use strict'
// Read-only post-settlement reconciliation. Plans contain public identifiers, never task plaintext.
const assert=require('node:assert/strict'),fs=require('node:fs'),watch=require('./me-watch')
function ns(s){
 const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(s)
 assert(m)
 return BigInt(Date.parse(m[1]+'Z'))*1000000n+BigInt((m[2]||'').padEnd(9,'0'))
}
async function reconcile(plans,contract,read){
 if(Array.isArray(plans)&&plans.length===4)return single(plans,contract,read)
 assert(Array.isArray(plans)&&plans.length===6)
 const [a,b,c,d,e,f]=plans
 const actions=['buy','buy','claim','deliver','accept','refund']
 assert.equal(new Set(plans.map(x=>x.txHash)).size,6)
 assert.notEqual(a.id,b.id);assert.notEqual(a.task,b.task)
 assert.equal(d.report,e.report)
 assert.deepEqual(f.msg.refund,{id:b.id})
 const snapshots=[]
 for(const [i,x] of plans.entries()){
  const success=![1,5].includes(i),origin=success?a:b
  for(const k of ['chain','contract','author','buyer','runner','version'])assert.equal(x[k],a[k])
  assert.equal(x.id,origin.id);assert.equal(x.task,origin.task)
  assert.deepEqual(Object.keys(x.msg),[actions[i]])
  const step=await watch(x,contract,read,{final:success?'settled':'refunded',report:success?d.report:null})
  snapshots.push(step)
 }
 const times=snapshots.map(s=>ns(s.blockTime))
 for(let i=1;i<6;i++){
  assert(BigInt(snapshots[i].height)>=BigInt(snapshots[i-1].height))
  assert(times[i]>=times[i-1])
  if(BigInt(snapshots[i].height)===BigInt(snapshots[i-1].height))assert.equal(times[i],times[i-1])
 }
 for(const i of [0,1]){
  const expiry=plans[i].msg.buy.valid_until
  assert(typeof expiry==='string'&&/^[1-9]\d{0,19}$/.test(expiry))
  const remaining=BigInt(expiry)-times[i]
  assert(remaining>0n&&remaining<=120000000000n)
 }
 const sec=1000000000n
 assert(times[3]<times[0]+900n*sec&&times[4]<times[3]+600n*sec)
 assert(times[5]>=times[1]+900n*sec)
 for(const [i,s] of snapshots.entries()){
  const paid=![1,5].includes(i)
  assert.equal(BigInt(s.deadline),paid?times[3]+600n*sec:times[1]+900n*sec)
  assert.equal(BigInt(s.closed),times[paid?4:5])
 }
 const price=require('./amount.cjs')(a)
 for(const p of plans)assert.equal(require('./amount.cjs')(p),price)
 const both=String(BigInt(price)*2n),locked=[price,both,both,both,price,'0']
 return {mode:read?'fixture':'read-only-rpc',chain:a.chain,contract,denom:'umec',price,version:a.version,buyer:a.buyer,author:a.author,steps:snapshots.map((s,i)=>({...s,derivedOrderEscrow:locked[i]}))}
}
async function single(plans,contract,read){
 const [a,,d,e]=plans,price=require('./amount.cjs')(a),steps=[]
 assert.equal(new Set(plans.map(x=>x.txHash)).size,4)
 assert.equal(d.report,e.report)
 for(const [i,x] of plans.entries()){
  for(const k of ['chain','contract','author','buyer','runner','version','id','task'])assert.equal(x[k],a[k])
  assert.equal(require('./amount.cjs')(x),price)
  assert.deepEqual(Object.keys(x.msg),[['buy','claim','deliver','accept'][i]])
  const s=await watch(x,contract,read,{final:'settled',report:d.report})
  steps.push({...s,derivedOrderEscrow:i===3?'0':price})
 }
 const times=steps.map(s=>ns(s.blockTime))
 for(let i=1;i<4;i++){
  assert(BigInt(steps[i].height)>=BigInt(steps[i-1].height)&&times[i]>=times[i-1])
  if(steps[i].height===steps[i-1].height)assert.equal(times[i],times[i-1])
 }
 const remaining=BigInt(a.msg.buy.valid_until)-times[0]
 assert(remaining>0n&&remaining<=120000000000n&&times[2]<times[0]+900000000000n&&times[3]<times[2]+600000000000n)
 for(const s of steps){assert.equal(BigInt(s.deadline),times[2]+600000000000n);assert.equal(BigInt(s.closed),times[3])}
 return {mode:read?'fixture':'read-only-rpc',chain:a.chain,contract,denom:'umec',price,version:a.version,buyer:a.buyer,author:a.author,steps}
}
module.exports=reconcile
if(require.main===module)(async()=>{
 const path=process.argv[2];assert(path&&fs.statSync(path).size<65536)
 const out=await reconcile(JSON.parse(fs.readFileSync(path,'utf8')),process.env.PRAXIS_ME_CONTRACT)
 console.log(JSON.stringify(out,null,2))
})().catch(()=>{console.error('UNCONFIRMED: verify expected plans, contract, timestamps and node availability');process.exitCode=1})
