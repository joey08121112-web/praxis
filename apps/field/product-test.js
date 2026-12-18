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
 s=app(file,()=>now,{hub:true,product:true})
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
 return {version,t}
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
 assert.throws(()=>config({PRAXIS_HOST:'192.168.1.50'}))
 await start()
 const roles=['author','author2','reviewer','buyer','buyer2','buyer3']
 assert.throws(()=>s.pair('author'))
 const expired=s.invite('author');now+=1800
 await req('','/hub/enroll',{name:'wrong',invite:expired,password:'unittest-000000'},403)
 for(const role of roles){
  const data={name:role,invite:s.invite(role.replace(/[23]$/,'')),password:'unittest-000000'}
  await req('','/hub/enroll',data)
  await req('','/hub/enroll',data,403)
  await login(role)
 }
 assert.throws(()=>s.invite('reviewer'))
 await req('','/hub/login',{name:'buyer',password:'unittest-wrong'},401)
 const original=tokens.buyer3
 const ticket=await req('','/hub/login',{name:'buyer3',password:'unittest-000000'})
 await req('buyer3','/hub/password',{password:'unittest-000000',next:'personal-new-1234'})
 await req('buyer3','/hub/account',undefined,401)
 await req('','/v1/sessions',ticket,401)
 await req('','/hub/login',{name:'buyer3',password:'unittest-000000'},401)
 const newTicket=await req('','/hub/login',{name:'buyer3',password:'personal-new-1234'})
 tokens.buyer3=(await req('','/v1/sessions',newTicket)).accessToken
 assert.notEqual(original,tokens.buyer3)
 roles.pop()
 assert.equal(new Set(Object.values(accounts)).size,6)
 assert.deepEqual((await call('','listOffers')).offers,[])
 await publish('author',2,'456000')
 assert.equal((await req('buyer','/hub/search',search)).matches.length,0)
 const a=await publish('author',1,'1000000'),b=await publish('author2',2,'500000')
 assert.equal((await call('','listOffers')).offers.length,1)
 await req('author','/hub/search',search,403)
 await req('buyer','/hub/search',{...search,task},400)
 for(const patch of [{query:'missing'},{budget:'499999'}])assert.equal((await req('buyer','/hub/search',{...search,...patch})).matches.length,0)
 const hits=(await req('buyer','/hub/search',search)).matches
 assert.deepEqual(hits.map(x=>x.offer.version),[b.version,a.version])
 assert(!JSON.stringify(hits).includes('dedupeCap'))
 const one=await order('buyer',b,undefined,true)
 await req('buyer2',one.p+'/delivery',undefined,404)
 await req('buyer3',one.p,undefined,404)
 const two=await order('buyer2',a,one.id)
 const three=await order('buyer',a)
 const d=await req('buyer',one.p+'/delivery')
 assert.equal(d.receipt.report.advice.maxExtra,2)
 s.testAfterSave=()=>{throw Object.assign(Error('TX_UNKNOWN'),{status:503})}
 await req('buyer2',two.p+'/input',two.input,503,random(16),'PUT')
 await stop();await start()
 await req('buyer',one.p,undefined,401)
 for(const r of roles)await login(r)
 assert.equal((await req('buyer2',two.p)).job,'saved')
 const key=random(16)
 const recovered=await Promise.all(Array.from({length:5},()=>req('buyer2',two.p+'/input',two.input,202,key,'PUT')))
 assert(recovered.every(x=>x.reportHash===recovered[0].reportHash))
 const oneOrder=await req('buyer',one.p)
 const payKey=random(16)
 await Promise.all(Array.from({length:6},()=>req('buyer',one.l+'/accept',{reportHash:oneOrder.reportHash},200,payKey)))
 await req('buyer2','/hub/orders/'+one.id+'/feedback',{helpful:true},409)
 await req('buyer','/hub/orders/'+one.id+'/feedback',{helpful:true})
 await req('buyer','/hub/orders/'+one.id+'/feedback',{helpful:false},409)
 assert.equal((await req('buyer','/hub/search',search)).matches[0].feedback.positive,1)
 assert.equal((await req('buyer','/hub/account')).balances.paid,'500000')
 assert.equal((await req('author2','/hub/account')).sales.length,1)
 await call('author','blockRelease',{reason:'source_withdrawn'},a.version)
 await req('buyer2',two.p+'/delivery',undefined,409)
 await Promise.all([req('buyer2',two.l+'/refund',{}),req('buyer',three.l+'/refund',{})])
 assert.deepEqual((await req('buyer','/hub/account')).balances,{inflow:'1500000',held:'0',paid:'500000',returned:'1000000'})
 assert.equal((await req('buyer2','/hub/account')).balances.returned,'1000000')
 assert.equal(covered.size,11)
 now+=3601
 for(const [op,run] of covered)if(!['listOffers','createSession'].includes(op))await run()
 console.log('PASS Team 2 accounts, expiry, revocation, 6-case review, ratings and recovery / OpenAPI operations / '+total+' HTTP checks including access, replay, invalid bodies, expiry')
 console.log('PASS two sellers, two buyers, concurrent holds, restart after save, recovery, payouts and withdrawals')
}
test().finally(async()=>{if(s?.listening)await stop();fs.rmSync(tmp,{recursive:true,force:true})})
