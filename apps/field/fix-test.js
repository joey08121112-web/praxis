'use strict'
const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path')
const {random,digest}=require('./core'),{terms,validate,ns}=require('./service')
const app=require('./server'),config=require('./hub-server')
const yaml=fs.readFileSync(__dirname+'/openapi.yaml','utf8').split('\ncomponents:')[0]
const contract=new Map()
for(const block of yaml.split(/^  \/v1\//m).slice(1)){
 const endpoint='/v1/'+block.split(':')[0]
 const op=block.match(/operationId: (\w+)/)[1]
 const method=block.match(/^    (post|get|put):/m)[1].toUpperCase()
 const req=block.split('      responses:')[0].match(/schemas\/(\w+)/)?.[1]
 const response=block.match(/'(\d{3})':[\s\S]*?schemas\/(\w+)/)
 contract.set(op,{endpoint,method,req,status:+response[1],schema:response[2]})
}
assert.equal(contract.size,12)
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'praxis-api-'))
const file=path.join(tmp,'db'),accounts={},covered=new Map(),tokens={}
let s,root,now=1800000000,total=0
async function start(){
 s=app(file,()=>now,{hub:true,product:true,sweepMs:80})
 await new Promise(r=>s.listen(0,'127.0.0.1',r))
 root='http://127.0.0.1:'+s.address().port
}
const stop=()=>new Promise(r=>{s.close(r);s.closeAllConnections()})
async function req(role,url,b,status=200,key=random(16),method=b?'POST':'GET'){
 const res=await fetch(root+url,{method,headers:{authorization:'Bearer '+(tokens[role]||''),'content-type':'application/json','idempotency-key':key},body:b&&JSON.stringify(b)})
 const x=await res.json();total++
 assert.equal(res.status,status,method+' '+url+' expected '+status+' got '+res.status+' '+(x.code||''))
 if(status>=400&&url.startsWith('/v1/'))validate('Problem',x)
 return x
}
async function login(role){
 const {code}=await req('','/hub/login',{name:role,password:'unittest-000000'})
 const x=await req('','/v1/sessions',{code})
 validate('Session',x);tokens[role]=x.accessToken;accounts[role]=x.address
}
async function call(role,op,b,id){
 const {endpoint,method,req:schema,status,schema:out}=contract.get(op)
 const url=endpoint.replace(/\{\w+\}/,id),key=random(16)
 const run=(r=role,body=b,expected=status,k=key)=>req(r,url,body,expected,k,method)
 if(schema)validate(schema,b)
 if(op!=='listOffers'&&op!=='createSession'){
  await run('',b,401);await run(role==='buyer'?'author':'buyer',b,403)
 }
 if(b){
  await run(role,{...b,unexpected:true},400,random(16))
  await run(role,{...b,extra:'a'.repeat(66000)},413,random(16))
 }
 const x=await run();validate(out,x)
 if(b&&op!=='createSession'){
  const again=await run();assert.deepEqual(x,again)
  const changed=await run(role,{...b,invalid:true},409);assert.equal(changed.code,'IDEMPOTENCY_CONFLICT')
 }
 covered.set(op,()=>run(role,b,401))
 return x
}
const task={operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe:true,retryLimit:2}
const search={query:'报名',sort:'price',budget:'1000000',branch:'RETRY'}
async function publish(role,cap,price){
 const t={...terms,author:accounts[role],price},sourceHash=random(),method={template:'write-timeout-1',withoutDedupe:'CHECK',dedupeCap:cap}
 const trial=await call(role,'createTrial',{sourceHash,sourceRev:1,method,scope:'trial_only',confirmed:true})
 const versionSalt=random(),termsHash=digest('terms',t)
 const version=digest('version',{termsHash,sourceHash,sourceRev:1,method},versionSalt)
 const prepare={trialId:trial.trialId,terms:t,versionSalt,version,scope:'prepare_sale'}
 await req(role==='author'?'author2':'author','/v1/releases',prepare,409)
 await call(role,'prepareRelease',prepare)
 await call(role,'getRelease',undefined,version)
 await req(role==='author'?'author2':'author','/v1/releases/'+version,undefined,404)
 await req(role,'/lab/releases/'+version+'/publish',{})
 const probe={task:{...task,dedupe:false,retryLimit:1},faults:['lost','done'],lookup:'timeout',expectedAction:'CHECK',expectedMaxExtra:0,expected:{submits:1,writes:1,lookups:1,outcome:'unknown'}}
 const probes=makeProbes(price==='456000'?1:cap)
 await req('reviewer','/v1/releases/'+version+'/checks',{probes:[probe],expiresNs:ns(now+1000)},409)
 const r=await call('reviewer','checkRelease',{probes,expiresNs:ns(now+8000)},version)
 if(price==='456000'){
  assert(!r.evidence.passed)
  const versionInfo=(await req(role,'/hub/account')).versions.find(x=>x.version===version)
  assert.equal(versionInfo.stage,'retired');assert.equal(versionInfo.review.matched,5);assert.equal(versionInfo.review.errors.length,1)
 }else assert(r.evidence.passed)
 return {version,t,prepare,sourceHash,method}
}
async function order(role,{version,t},id=random(16),matrix=false){
 const {author,runner,chainId,contract}=t
 const b={orderId:id,author,version}
 if(matrix)await call(role,'getQuote',b)
 else await req(role,'/v1/quotes',b)
 const taskSalt=random()
 const taskHash=digest('input',{chainId,contract,author,runner,buyer:accounts[role],orderId:id,line:0,version,task},taskSalt)
 const args={version,taskHash},p='/v1/orders/'+id,l='/lab/orders/'+id
 const key=random(16)
 const holds=await Promise.all(Array.from({length:4},()=>req(role,l+'/hold',args,200,key)))
 for(const h of holds)assert.deepEqual(h,holds[0])
 if(matrix){
  await call(role,'getOrder',undefined,id)
  await call(role,'startJob',args,id)
  await call(role,'putInput',{task,taskSalt},id)
  await call(role,'getDelivery',undefined,id)
 }else await req(role,p+'/jobs',args,202)
 return {id,p,l,input:{task,taskSalt}}
}
function makeProbes(cap){
 const qs=[]
 for(const dedupe of [false,true])for(const retryLimit of [0,1,2]){
  const t={...task,dedupe,retryLimit},faults=['lost','done'],lookup=dedupe?'hidden':['timeout','unavailable','hidden'][retryLimit]
  const action=!dedupe?'CHECK':retryLimit?'RETRY':'STOP',maxExtra=dedupe?Math.min(cap,retryLimit):0
  qs.push({task:t,lookup,faults,expectedAction:action,expectedMaxExtra:maxExtra,expected:require('./core').replay(t,{action,maxExtra},faults,lookup)})
 }
 return qs
}
async function test(){
 const strict=require('./strict-json')
 for(const raw of ['{"a":{"k":0,"k":1}}','{"x":1,"\\u0078":1}','{"v":2.0}','{"v":"\\ud800"}'])assert.throws(()=>strict(raw))
 await start()
 for(const role of ['author','author2','buyer','reviewer']){
  await req('','/hub/enroll',{name:role,invite:s.invite(role.replace(/2$/,'')),password:'unittest-000000'})
  await login(role)
 }
 const a=await publish('author',1,'1000000')
 const duplicate=await fetch(root+'/v1/quotes',{method:'POST',headers:{authorization:'Bearer '+tokens.buyer,'content-type':'application/json','idempotency-key':random(16)},body:'{"orderId":"'+random(16)+'","orderId":"'+random(16)+'","author":"'+a.t.author+'","version":"'+a.version+'"}'})
 assert.equal(duplicate.status,400)
 const salt=random(),version=digest('version',{termsHash:digest('terms',a.t),sourceHash:a.sourceHash,sourceRev:1,method:a.method},salt)
 await req('author','/v1/releases',{...a.prepare,versionSalt:salt,version},409)
 console.log('PASS duplicate JSON and duplicate use of one trial denied')
 const extra=await req('author','/v1/trials',{sourceHash:a.sourceHash,sourceRev:1,method:a.method,scope:'trial_only',confirmed:true},201)
 await req('author','/v1/releases',{...a.prepare,trialId:extra.trialId,versionSalt:salt,version},201)
 await req('author','/lab/releases/'+version+'/publish',{})
 const revised=random(),revSalt=random()
 const makeRevision=()=>fetch(root+'/v1/trials',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+tokens.author,'x-praxis-family':a.sourceHash,'idempotency-key':random(16)},body:JSON.stringify({sourceRev:2,sourceHash:revised,method:a.method,scope:'trial_only',confirmed:true})})
 const rev=await makeRevision();assert.equal(rev.status,201)
 const v2=digest('version',{termsHash:digest('terms',a.t),sourceHash:revised,sourceRev:2,method:a.method},revSalt)
 await req('author','/v1/releases',{...a.prepare,trialId:(await rev.json()).trialId,version:v2,versionSalt:revSalt},201)
 await req('author','/lab/releases/'+v2+'/publish',{})
 const other=await publish('author2',2,'900000')
 const o=await order('buyer',a),state=await req('buyer',o.p)
 const again=await req('buyer',o.p+'/jobs',{version:a.version,taskHash:state.taskHash},202)
 assert.equal(again.claimTx,state.claimTx)
 assert.equal((await req('buyer','/lab/ledger')).events.filter(e=>e.msg.claim).length,1)
 console.log('PASS new request key returns same claim, one ledger entry')
 s.testBeforeExecute=()=>{throw Object.assign(Error('TX_UNKNOWN'),{status:503})}
 await req('buyer',o.p+'/input',o.input,503,random(16),'PUT')
 await stop();await start()
 for(const role of ['author','buyer','reviewer'])await login(role)
 assert.equal((await req('buyer',o.p)).job,'uncertain')
 assert.equal((await req('buyer',o.p+'/input',o.input,409,random(16),'PUT')).code,'TX_UNKNOWN')
 console.log('PASS durable uncertain state after interruption and restart; no automatic re-execution')
 await req('author','/v1/releases/'+a.version+'/blocks',{reason:'source_withdrawn'})
 assert.equal((await makeRevision()).status,409)
 assert.equal((await req('author','/v1/releases/'+v2)).stage,'paused')
 console.log('PASS distinct revision paused; withdrawn family cannot be reused')
 await req('reviewer','/v1/releases/'+version+'/checks',{expiresNs:ns(now+1000),probes:makeProbes(1)},409)
 await req('author','/v1/trials',{sourceHash:a.sourceHash,sourceRev:1,method:a.method,scope:'trial_only',confirmed:true},409)
 assert.deepEqual((await req('buyer','/hub/search',search)).matches.map(x=>x.offer.version),[other.version])
 await req('buyer',o.l+'/refund',{})
 console.log('PASS source withdrawal cascades, preserves unrelated author and enables refund')
 const d=new (require('node:sqlite').DatabaseSync)(file,{readOnly:true})
 try{
  const read=()=>require('./vault')(file).open(d.prepare('SELECT state FROM lab WHERE id=1').get().state)
  assert(!read().releases[version].method);assert(read().releases[other.version].method)
  now+=90000
  for(let n=0;n<60&&read().releases[other.version].method;n++)await new Promise(r=>setTimeout(r,50))
  assert(!read().releases[other.version].method)
  assert.equal(Object.keys(read().trials).length,0)
  console.log('PASS idle cleanup after simulated clock +25h, without HTTP requests')
 }finally{d.close()}
}
test().finally(async()=>{if(s?.listening)await stop();fs.rmSync(tmp,{recursive:true,force:true})})