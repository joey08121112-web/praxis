'use strict'
const assert=require('node:assert/strict')
const {random,digest,report,trial}=require('./core')
const {terms,validate,ns,binding}=require('./service')
const {vectors:v}=require('./vectors.json')
const extract=require('./extract')
const app=require('./server')
const source='无法可靠去重时先查原报名状态。若能可靠去重最多补试两次。'
assert.equal(extract(v[0].payload.text).cap,1)
assert.equal(extract('报名没收到回复。我先查状态。只有能用同一编号保证只写一次，我才愿意再试，最多一次。').cap,1)
assert.equal(extract(source).cap,2)
assert.equal(extract(source+'若能可靠去重最多补试一次。').cap,null)
assert.equal(extract('AI建议：'+source.split('。')[1]).cap,null)
assert.throws(()=>extract('0'.repeat(32769)))
for(const x of v)assert.equal(digest(x.domain,x.payload,x.saltHex),x.expectedHex)
const task=v[4].payload.task
assert.deepEqual(report(task,1),v.find(x=>x.domain==='report').payload.report)
for(const cap of [1,2])for(const row of trial(cap))assert.equal(row.submits,1+(row.dedupe?Math.min(cap,row.retryLimit):0))
console.log('PASS extraction, ambiguity, size, 7 digests, sample report, 12 cap combinations')
async function main(){
 let t=1800000000
 const fs=require('node:fs'),path=require('node:path')
 const file=path.join(require('node:os').tmpdir(),'praxis-test-'+random(16)+'.sqlite')
 let server=app(file,()=>t)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 let root='http://127.0.0.1:'+server.address().port
 const tokens={}
 let requests=0
 async function api(role,path,b,status=200,key=random(16),schema){
  const method=b?path.endsWith('/input')?'PUT':'POST':'GET'
  const r=await fetch(root+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+tokens[role],'Idempotency-Key':key},body:JSON.stringify(b)})
  const x=await r.json()
  assert.equal(r.status,status,path+' '+r.status+' '+x.code)
  if(schema)validate(schema,x)
  requests++;return x
 }
 try{
 for(const role of ['author','reviewer','buyer']){
  const code=server.pair(role)
  tokens[role]=(await api('', '/v1/sessions',{code},200,undefined,'Session')).accessToken
  await api('','/v1/sessions',{code},401)
 }
 const create={sourceHash:random(),sourceRev:1,method:v[2].payload.method,scope:'trial_only',confirmed:true}
 await api('buyer','/v1/trials',create,403)
 await api('author','/v1/trials',{...create,raw:'deny'},400)
 const key=random(16)
 const r=await api('author','/v1/trials',create,201,key,'Trial')
 assert.deepEqual(r.results,v[3].payload.results.slice(0,3))
 assert.equal((await api('author','/v1/trials',create,201,key)).trialId,r.trialId)
 await api('author','/v1/trials',{...create,sourceRev:2},409,key)
 const termsHash=digest('terms',terms)
 async function register(pass){
  const versionSalt=random(),{sourceHash,sourceRev,method}=r
  const version=digest('version',{termsHash,sourceHash,sourceRev,method},versionSalt)
  const msg={trialId:r.trialId,terms,version,versionSalt,scope:'prepare_sale'}
  await api('author','/v1/releases',{...msg,terms:{...terms,mix:true}},400)
  for(const x of [{runner:terms.author},{price:'1'},{chainId:'wrong'}])await api('author','/v1/releases',{...msg,terms:{...terms,...x}},409)
  await api('author','/v1/releases',{...msg,version:random()},400)
  await api('author','/v1/releases',msg,201,undefined,'Release')
  await api('author','/lab/releases/'+version+'/publish',{})
  const path='/v1/releases/'+version
  await api('reviewer',path,undefined,200,undefined,'Release')
  assert.equal((await api('','/v1/offers')).offers.length,0)
  const probes=structuredClone(v[3].payload.results.slice(3).map(x=>x.probe))
  if(!pass)probes[0].expected.outcome='done'
  const check={probes,expiresNs:ns(t+86400)}
  await api('author',path+'/checks',check,403)
  const x=await api('reviewer',path+'/checks',check,200,undefined,'CheckResponse')
  assert.equal(x.evidence.passed,pass)
  assert.equal((await api('','/v1/offers',undefined,200,undefined,'Catalog')).offers.length,Number(pass))
  return version
 }
 await register(false)
 const version=await register(true)
 console.log('PASS single-use pairing, role checks, trial idempotency, failed review excluded, approval')
 async function buy(){
  const orderId=random(16),input={task,taskSalt:random()}
  const taskHash=digest('input',{...binding({version,orderId}),task},input.taskSalt)
  const path='/v1/orders/'+orderId,local='/lab/orders/'+orderId,params={version,taskHash}
  await api('buyer','/v1/quotes',{orderId,version,author:terms.author},200,undefined,'Quote')
  await api('buyer',local+'/hold',params)
  await api('buyer',path+'/input',input,409)
  const jobKey=random(16)
  const responses=await Promise.all([1,2].map(()=>api('buyer',path+'/jobs',params,202,jobKey,'OrderView')))
  assert.equal(responses[0].claimTx,responses[1].claimTx)
  await api('buyer',path+'/jobs',params,409)
  await api('buyer',path+'/input',{...input,taskSalt:random()},400)
  return {path,local,input}
 }
 const a=await buy(),b=await buy()
 const orderId=a.path.split('/').pop(),url='/lab/proof/'+orderId,firstPin=server.pin
 const second=await api('','/v1/sessions',{code:server.pair('buyer2')})
 tokens.other=second.accessToken
 await api('other',a.path,undefined,404)
 await api('other','/v1/quotes',{orderId,version,author:terms.author})
 const secondParams={version,taskHash:random()}
 await api('other',a.local+'/hold',secondParams)
 assert.equal((await api('other',a.path)).state,'escrow')
 assert.equal((await api('buyer',a.path)).state,'running')
 await api('buyer',a.local+'/hold',secondParams,409)
 const held=await api('buyer','/lab/ledger')
 assert.equal(held.balances.held,'2000000')
 console.log('T09 PASS two buyers reuse an ID without reading each other')
 
 t+=899
 await api('buyer',b.local+'/refund',{},409)
 server.testAfterSave=()=>{throw Object.assign(Error('TX_UNKNOWN'),{status:503})}
 await api('buyer',a.path+'/input',a.input,503)
 assert.equal((await api('buyer',a.path)).job,'saved')
 await api('buyer',a.path+'/delivery',undefined,409)
 await api('buyer',url,undefined,409)
 await new Promise(done=>server.close(done))
 const checkpoint=()=>{const db=new (require('node:sqlite').DatabaseSync)(file);try{
 const blob=db.prepare('SELECT state FROM lab WHERE id=1').get().state
 assert(!blob.includes(orderId))
 return require('./vault')(file).open(blob).orders[orderId].delivery
 }finally{db.close()}}
 const saved=checkpoint()
 server=app(file,()=>t)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 root='http://127.0.0.1:'+server.address().port
 tokens.buyer=(await api('','/v1/sessions',{code:server.pair('buyer')})).accessToken
 const o=await api('buyer',a.path+'/input',a.input,202,undefined,'OrderView')
 assert.deepEqual(saved,await api('buyer',a.path+'/delivery'))
 console.log('T05 PASS encrypted checkpoint before delivery, interruption, restart and exact reuse')
 const original=await api('buyer',a.path+'/delivery')
 await new Promise(done=>server.close(done))
 server=app(file,()=>t)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 root='http://127.0.0.1:'+server.address().port
 await api('buyer',a.path,undefined,401)
 for(const role of ['buyer','author','buyer2']){
  const code=server.pair(role)
  tokens[role==='buyer2'?'other':role]=(await api('','/v1/sessions',{code})).accessToken
 }
 const d=await api('buyer',a.path+'/delivery',undefined,200,undefined,'Delivery')
 assert.deepEqual(d,original)
 console.log('T05 PASS concurrent retry and SQLite restart with identical receipt')
 assert.equal(digest('report',d.receipt,d.reportSalt),o.reportHash)
 await api('other',a.path+'/delivery',undefined,409)
 const {handle}=require('./agents')
 for(const edit of [x=>x.receipt.report.advice.reason+='x',x=>x.receipt.orderId=random(16),x=>x.receipt.runner='wrong',x=>delete x.reportSalt,x=>delete x.receipt.report,x=>delete x.receipt.claimTx]){
  const copy=structuredClone(d); edit(copy)
  assert.throws(()=>handle('buyer',{mode:'verify',order:o,delivery:copy,terms}))
 }
 assert(handle('buyer',{mode:'verify',order:o,delivery:d,terms}).verified)
 console.log('T06 PASS six altered deliveries rejected, original accepted')
 await api('author',a.path+'/delivery',undefined,403)
 await api('buyer',a.local+'/accept',{reportHash:random()},409)
 t++
 await api('buyer',b.local+'/refund',{})
 assert.equal((await api('buyer','/lab/ledger')).balances.held,'1000000')
 await api('buyer',b.local+'/refund',{},409)
 t+=598
 await api('buyer',a.local+'/accept',{reportHash:o.reportHash})
 assert.equal((await api('buyer',a.path)).state,'settled')
 assert.equal((await api('buyer','/lab/ledger')).balances.held,'0')
 const snapshot={format:'praxis-local-1',order:await api('buyer',a.path),delivery:d,terms,...a.input,events:(await api('buyer','/lab/ledger')).events.filter(x=>Object.values(x.msg)[0].id===orderId)}
 assert.equal(server.pin,firstPin)
 await api('other',url,undefined,409)
 await api('author',url,undefined,403)
 const proof=await api('buyer',url)
 const signed={...proof.snapshot,...a.input,proof}
 const verify=require('./verify')
 await verify(signed,server.pin)
 await assert.rejects(verify(signed,'0'.repeat(64)))
 const modified=structuredClone(signed)
 modified.order.version=modified.proof.snapshot.order.version=random()
 await assert.rejects(verify(modified,server.pin))
 if(process.env.PRAXIS_SAMPLE==='1'){
  fs.writeFileSync('signed-sample.json',JSON.stringify(signed,null,2))
  fs.writeFileSync('sample-pin.txt',server.pin)
 }
 console.log('PASS signed settled order, wrong issuer and version rejected, other role and buyer excluded')
 const inspect=require('./audit')
 await inspect(snapshot)
 for(const edit of [x=>x.events.pop(),x=>x.taskSalt=random(),x=>x.delivery.receipt.report.advice.reason+='x',x=>x.events[0].funds[0].amount='0']){
  const modified=structuredClone(snapshot)
  edit(modified)
  await assert.rejects(inspect(modified))
 }
 if(process.env.PRAXIS_SAMPLE==='1')require('node:fs').writeFileSync('sample.json',JSON.stringify(snapshot,null,2))
 console.log('T06 PASS standalone replay, four corrupted snapshots rejected')
 console.log('T08 PASS 2000000 -> 1000000 -> 0')
 const first=await buy(),secondOrder=await buy()
 const locked=async()=> (await api('buyer','/lab/ledger')).balances.held
 assert.equal(await locked(),'2000000')
 const ready=await api('buyer',first.path+'/input',first.input,202)
 await api('buyer',first.local+'/accept',{reportHash:ready.reportHash})
 assert.equal(await locked(),'1000000')
 t+=899
 await api('buyer',secondOrder.local+'/refund',{},409)
 t++
 await api('buyer',secondOrder.local+'/refund',{})
 assert.equal(await locked(),'0')
 console.log('T08 PASS settle then timeout refund; 2000000 -> 1000000 -> 0')
 const c=await buy()
 const z=await api('buyer',c.path+'/input',c.input,202)
 t+=600
 await api('buyer',c.local+'/accept',{reportHash:z.reportHash},410)
 await api('buyer',c.local+'/refund',{})
 const e=await buy()
 const q=await api('buyer',e.path+'/input',e.input,202)
 const race=await Promise.allSettled(['accept','refund'].map(k=>api('buyer',e.local+'/'+k,{reportHash:q.reportHash})))
 assert.equal(race.filter(x=>x.status==='fulfilled').length,1)
 assert.match(race.find(x=>x.status==='rejected').reason.message,/409 ALREADY_FINAL/)
 const f=await buy()
 await api('author','/v1/releases/'+version+'/blocks',{reason:'source_withdrawn'})
 await api('buyer',f.path+'/input',f.input,409)
 await api('buyer',f.local+'/refund',{})
 await api('buyer',a.path+'/delivery',undefined,409)
 await api('buyer',url,undefined,409)
 assert.equal((await api('buyer',a.path)).state,'settled')
 const ledger=await api('buyer','/lab/ledger')
 assert.deepEqual(ledger.balances.inflow,'7000000')
 assert.equal(ledger.balances.held,'0')
 assert.equal(ledger.events.filter(x=>x.msg.buy).length,7)
 console.log('PASS journal: 7 orders, 7000000 simulated umec, no locked funds')
 t+=3600;await api('buyer',a.path,undefined,401)
 // Take a cold copy after withdrawal. Old tokens must never be valid on it.
 await new Promise(done=>server.close(done))
 const snapshotFile=file+'.restore'
 const files=['','.key','.signing-key']
 try{
  for(const ext of files)fs.copyFileSync(file+ext,snapshotFile+ext,fs.constants.COPYFILE_EXCL)
  const dbCopy=new (require('node:sqlite').DatabaseSync)(snapshotFile)
  const blob=dbCopy.prepare('SELECT state FROM lab WHERE id=1').get().state
  dbCopy.close()
  const state=require('./vault')(snapshotFile).open(blob)
  assert(!state.releases[version].method&&!state.trials[r.trialId])
  assert(!Object.values(state.keys).some(x=>x.result?.trialId===r.trialId))
  for(const account of [state,state.secondary]){
   assert(!Object.values(account.orders).some(o=>o.version===version&&o.delivery))
   assert(require('./audit-guard').intact(account))
  }
  const restored=app(snapshotFile,()=>t)
  await new Promise(done=>restored.listen(0,'127.0.0.1',done))
  try{
   root='http://127.0.0.1:'+restored.address().port
   assert.equal(restored.pin,firstPin)
   await api('buyer',a.path,undefined,401)
   tokens.buyer=(await api('','/v1/sessions',{code:restored.pair('buyer')})).accessToken
   assert.equal((await api('buyer',a.path)).state,'settled')
   await api('buyer',a.path+'/delivery',undefined,409)
   tokens.author=(await api('','/v1/sessions',{code:restored.pair('author')})).accessToken
   await api('author','/v1/trials',create,409,key)
  }finally{await new Promise(done=>restored.close(done))}
  console.log('T09 PASS closed backup restored: signer, session revocation, withdrawn delivery, method and trial cache removal')
 }finally{for(const ext of files)if(fs.existsSync(snapshotFile+ext))fs.unlinkSync(snapshotFile+ext)}

 console.log('PASS 12 API routes, input binding, receipt, 899/900, 599/600, concurrent settlement/refund, pause, expiration')
 console.log(requests,'expected HTTP statuses + one competing request rejected')
 }finally{if(server.listening)await new Promise(done=>server.close(done));fs.unlinkSync(file);fs.unlinkSync(file+'.key');fs.unlinkSync(file+'.signing-key')}
}
main().catch(e=>{console.error(e);process.exitCode=1})

