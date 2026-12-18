'use strict'
// No answer key is shipped to the evaluator. Freeze expected outcomes before visiting the application.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const sha=x=>crypto.createHash('sha256').update(x).digest('hex')
const file=f=>path.resolve(f)
const read=f=>require('./strict-json')(fs.readFileSync(file(f),'utf8'))
const write=(f,v)=>fs.writeFileSync(file(f),JSON.stringify(v,null,2),{flag:'wx',mode:0o600})
const build=()=>sha(fs.readFileSync(path.join(__dirname,'MANIFEST.sha256')))
function validate(v){
 assert.equal(v.build,build());assert.match(v.reviewer,/^[a-zA-Z0-9_-]{3,32}$/)
 assert.match(v.version,/^[a-f0-9]{64}$/)
 assert(Array.isArray(v.samples)&&v.samples.length>=6&&v.samples.length<=60)
 const ids=new Set(),cells=new Set(),expected=new Map()
 for(const t of v.samples){
  assert.match(t.id,/^[A-Za-z0-9_-]{3,40}$/);assert(!ids.has(t.id));ids.add(t.id)
  assert.strictEqual(typeof t.dedupe,'boolean');assert([0,1,2].includes(t.limit))
  assert(['STOP','CHECK','RETRY1','RETRY2'].includes(t.answer))
  cells.add(String(t.dedupe)+t.limit)
  assert.match(t.caseHash,/^[0-9a-f]{64}$/);assert(!expected.has(t.caseHash));expected.set(t.caseHash,true)
 }
 assert.equal(cells.size,6)
}
function freeze(input,target){
 const r=read(input);validate(r)
 const rows=r.samples.map(({id,dedupe,limit,caseHash,answer})=>({id,dedupe,limit,caseHash,answer}))
 const body={format:1,reviewer:r.reviewer,build:r.build,version:r.version,samples:rows}
 write(target,body)
 return sha(fs.readFileSync(file(target)))
}
async function score(locked,pin,observations,issuer){
 assert.match(issuer,/^[a-f0-9]{64}$/)
 assert.equal(sha(fs.readFileSync(file(locked))),pin)
 const ref=read(locked),out=read(observations)
 validate(ref)
 assert.equal(out.version,ref.version);assert.equal(out.build,ref.build)
 assert(Array.isArray(out.samples)&&out.samples.length===ref.samples.length)
 const seen=new Set(),diff=[];let buyer
 for(const t of ref.samples){
  const got=out.samples.find(x=>x.id===t.id)
  assert(got&&got.caseHash===t.caseHash&&typeof got.file==='string')
  const name=path.resolve(path.dirname(file(observations)),got.file)
  assert.equal(path.dirname(name),path.dirname(file(observations)))
  const stat=fs.lstatSync(name);assert(stat.isFile()&&stat.size<=131072)
  const pack=read(name)
  await require('./verify')(pack,issuer)
  const {order,task,delivery}=pack
  assert.equal(order.version,ref.version)
  assert.equal(order.buyer,buyer??=order.buyer)
  assert(!seen.has(order.orderId));seen.add(order.orderId)
  assert.equal(task.retryLimit,t.limit);assert.equal(task.dedupe,t.dedupe)
  const a=delivery.receipt.report.advice
  const actual=a.action==='RETRY'?'RETRY'+a.maxExtra:a.action
  if(actual!==t.answer)diff.push({id:t.id,expected:t.answer,actual})
 }
 return {kind:'signed-local-orders',issuer,reviewer:ref.reviewer,build:ref.build,version:ref.version,pin,matched:seen.size-diff.length,total:seen.size,diff}
}
if(require.main===module)(async()=>{
 const [op,...args]=process.argv.slice(2)
 try{
  if(op==='freeze')console.log(freeze(...args))
  else if(op==='score'){const r=await score(...args);console.log(JSON.stringify(r,null,2));if(r.diff.length)process.exitCode=1}
  else if(op==='build')console.log(build())
  else throw Error()
 }catch{console.error('Invalid input, digest, coverage or duplicate identifiers');process.exitCode=2}
})()
module.exports={build,score,freeze}