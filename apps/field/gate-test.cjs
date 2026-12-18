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
 s=app(file,()=>now,{hub:true,product:true,recovery:true,sweepMs:80})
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
 const parse=require('./intent')
 for(const d of [true,false])for(const limit of [0,1,2]){
  const cn=parse('报名提交超时，'+(d?'系统可靠去重':'无法保证去重')+'，最多重试'+limit+'次，预算80万 umec，价格优先')
  const en=parse('write timeout, '+(d?'reliable deduplication':'no deduplication')+', '+limit+' retries, budget 800000 umec, price first')
  assert.deepEqual(cn,en);assert.equal(cn.limit,limit);assert.equal(cn.dedupe,d)
 }
 for(const tail of ['去重不清楚','可靠去重,无法去重','不确定可靠去重','可靠去重,预算1','可靠去重,重试2次','可靠去重,代我付款'])assert.throws(()=>parse('报名超时,重试1次,预算80万,'+tail))
 console.log('PASS bilingual task matrix and ambiguous or contradictory intent refusal')
 await start()
 for(const role of ['author','author2','buyer','reviewer']){
  await req('','/hub/enroll',{name:role,invite:s.invite(role.replace(/2$/,'')),password:'unittest-000000'})
  await login(role)
 }
 const key=s.resetMember('buyer')
 const previous=accounts.buyer
 const reset={name:'buyer',password:'replacement-password',reset:key}
 await req('','/hub/recover',{...reset,reset:'stale'},401)
 const ticket=await req('','/hub/recover',reset)
 await req('','/hub/recover',reset,401)
 await req('buyer','/hub/account',undefined,401)
 const login2=await req('','/v1/sessions',ticket)
 tokens.buyer=login2.accessToken;assert.equal(login2.address,previous)
 console.log('PASS account recovery, old session invalidation and code replay denial')
 const a=await publish('author',2,'735001')
 const {context}=require('./contract/me-messages.json')
 const c={...context,chain:'mechain_400-1',codeId:42,wasm:'b'.repeat(64)}
 const b={version:a.version,author:c.author,contract:c.contract,chain:c.chain,runner:c.runner}
 await req('buyer','/hub/testnet',b,403)
 await req('author2','/hub/testnet',b,404)
 await req('author','/hub/testnet',{...b,chain:'mainnet'},400)
 const r=await req('author','/hub/testnet',b)
 const resolve=(ref,ctx=c)=>require('./release-link').resolve(ref,ctx,file,now*1000)
 const link=resolve(r.ref)
 assert.equal(link.cap,2);assert.equal(link.origin.version,a.version)
 assert.throws(()=>resolve(r.ref,{...c,author:c.buyer}))
 const flow=require('./live/flow.cjs')
 const net=require('./network-orders.cjs'),box=require('./envelope')
 const listed=(await req('buyer','/hub/search',search)).matches.find(m=>m.offer.version===a.version)
 assert.deepEqual(listed.network,r.ref)
 const cfg={...c,link:r.ref,price:r.ref.price,requestIds:[]},codes=[]
 const sample={operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe:false,retryLimit:1}
 for(const mode of ['A','B']){
  const id=random(16),offer={orderId:id,author:accounts.author,version:a.version}
  await req('buyer','/v1/quotes',offer)
  const {body,code}=await box.pack(r.ref,id,accounts.buyer,c.buyer,mode,'1500000',{...sample,dedupe:mode==='B'})
  await req('author','/hub/request',body,403)
  await req('buyer','/hub/request',{...body,price:'9'},409)
  await req('buyer','/hub/request',{...body,budget:'9'},409)
  const receipt=await req('buyer','/hub/request',body)
  assert.equal(receipt.id,id)
  await req('buyer','/hub/request',body,409)
  await req('buyer','/v1/quotes',offer,409)
  cfg.requestIds.push(id);codes.push(code)
 }
 await req('author','/hub/chain-proof/'+cfg.requestIds[0],undefined,403)
 await req('buyer','/hub/chain-proof/'+cfg.requestIds[1],undefined,404)
 await req('buyer','/hub/chain-proof/'+cfg.requestIds[0],undefined,409)
 const rows=resolve(r.ref,cfg).inputs
 assert(!JSON.stringify(rows).includes('retryLimit'))
 assert.throws(()=>resolve(r.ref,{...cfg,requestIds:[...cfg.requestIds].reverse()}))
 assert.throws(()=>resolve(r.ref,{...cfg,buyer:c.runner}))
 assert.throws(()=>resolve(r.ref,{...cfg,price:'12345'}))
 assert.throws(()=>require('./release-link').resolve(r.ref,cfg,file,(now+3601)*1000))
 await assert.rejects(net.open(cfg,rows,[codes[0].slice(0,33)+random(),codes[1]]))
 await assert.rejects(net.open(cfg,[{...rows[0],budget:'2000000'},rows[1]],codes))
 const inputs=await net.open(cfg,rows,codes)
 assert.throws(()=>flow.fixture(cfg,link.cap,link.origin))
 const stage=flow.fixture(cfg,link.cap,link.origin,inputs)
 assert.deepEqual(stage.secret.tasks[0].task,sample)
 assert.deepEqual(stage.c.orders.map(x=>x.id),cfg.requestIds)
 assert(!JSON.stringify(stage.c).includes('retryLimit'))
 resolve(r.ref,stage.c)
 const one=flow.fixture({...cfg,requestIds:cfg.requestIds.slice(0,1)},link.cap,link.origin,inputs.slice(0,1))
 assert.equal(one.c.orders.length,1);resolve(r.ref,one.c)
 for(const actual of [one,stage]){
  const child=await new Promise((resolve,reject)=>{
   const proc=require('node:child_process').execFile(process.execPath,[require.resolve('./live/test.cjs'),'--from-stage'],{encoding:'utf8',timeout:75000,windowsHide:true},(err,stdout,stderr)=>err?reject(err):resolve({stdout,stderr}))
   proc.stdin.end(JSON.stringify(actual))
  })
  assert(child.stdout.includes(actual===one?'PASS single request':'PASS 735001'))
 }
 console.log('PASS same staged HTTP buyer requests to simulated contract: A only, then A+B, 735001 each')
 await req('buyer','/hub/cancel-request',{id:cfg.requestIds[1]})
 assert.throws(()=>resolve(r.ref,stage.c));resolve(r.ref,one.c)
 const account=await req('buyer','/hub/account')
 assert.equal(account.requests[1].status,'revoked')
 assert(!JSON.stringify(account).includes(rows[0].sealed))
 console.log('PASS encrypted buyer input to single/dual staging, no sample fallback, nonce, account, price, budget, expiry, cancel, substitution')
 assert.notEqual(stage.c.version,a.version);assert.equal(stage.secret.origin.revision,1)
 assert.equal(JSON.stringify(r).includes('dedupeCap'),false)
 const latest=await req('author','/hub/testnet',b)
 assert.throws(()=>resolve(r.ref))
 const inFlight=()=>require('./release-link').resolve(r.ref,one.c,file,now*1000,true)
 assert.equal(inFlight().cap,2)
 console.log('PASS approved local source to testnet staging, author/chain restrictions and replaced grants')
 const gate=require('./independent.cjs')
 const draft={reviewer:'test-reviewer',build:gate.build(),version:a.version,samples:[]}
 for(const dedupe of [false,true])for(const limit of [0,1,2]){
  draft.samples.push({id:'case'+draft.samples.length,dedupe,limit,caseHash:random(),answer:!dedupe?'CHECK':limit?'RETRY'+limit:'STOP'})
 }
 const f=x=>path.join(tmp,x),write=(name,x)=>fs.writeFileSync(f(name),JSON.stringify(x))
 write('source.json',draft)
 const pin=gate.freeze(f('source.json'),f('locked.json'))
 const observed={build:draft.build,version:a.version,samples:[]}
 for(const row of draft.samples){
  Object.assign(task,{dedupe:row.dedupe,retryLimit:row.limit})
  const o=await order('buyer',a)
  const delivered=await req('buyer',o.p+'/input',o.input,202,random(16),'PUT')
  await req('buyer',o.l+'/accept',{reportHash:delivered.reportHash})
  const proof=await req('buyer','/lab/proof/'+o.id)
  const filename=o.id+'.json'
  write(filename,{...proof.snapshot,proof,...o.input})
  observed.samples.push({id:row.id,caseHash:row.caseHash,file:filename})
 }
 write('actual.json',observed)
 const score=()=>gate.score(f('locked.json'),pin,f('actual.json'),s.pin)
 assert.equal((await score()).matched,6)
 await assert.rejects(gate.score(f('locked.json'),random(),f('actual.json'),s.pin))
 await assert.rejects(gate.score(f('locked.json'),pin,f('actual.json'),random()))
 const first=observed.samples[0],fileName=first.file
 first.file=observed.samples[1].file;write('actual.json',observed);await assert.rejects(score())
 first.file=fileName;write('actual.json',observed)
 const pack=JSON.parse(fs.readFileSync(f(fileName)))
 pack.task.retryLimit=1;write(fileName,pack);await assert.rejects(score())
 console.log('PASS 6 signed orders independently scored; bad commitments, issuer, reused orders and changed tasks rejected')
 await req('author','/lab/releases/'+a.version+'/retire',{})
 assert.throws(()=>resolve(latest.ref))
 assert.equal(inFlight().cap,2)
 await req('author','/v1/releases/'+a.version+'/blocks',{reason:'source_withdrawn'})
 assert.throws(inFlight)
 await req('buyer','/hub/chain-proof/'+cfg.requestIds[0],undefined,404)
 console.log('PASS prior order after replacement and ordinary retirement, withdrawal blocks further release')
 assert.throws(()=>resolve(latest.ref))
 console.log('PASS local withdrawal blocks linked operator checks')
 const recovery=require('./recovery.cjs')
 const backup=recovery.mirror(file)
 assert(fs.existsSync(backup))
 await stop()
 assert.throws(()=>recovery.recover(file,()=>now))
 const bytes=fs.readFileSync(backup)
 assert(!bytes.includes('replacement-password')&&!bytes.includes(a.version))
 fs.unlinkSync(file)
 fs.writeFileSync(backup,'AAAAAAAA'+bytes.toString().slice(8))
 assert.throws(()=>recovery.recover(file,()=>now))
 fs.writeFileSync(backup,bytes)
 recovery.recover(file,()=>now)
 await start()
 await req('buyer','/hub/account',undefined,401)
 const after=await req('','/hub/login',{name:'buyer',password:reset.password})
 tokens.buyer=(await req('','/v1/sessions',after)).accessToken
 const home=await req('buyer','/hub/account')
 assert.equal(home.orders.length,6);assert(home.orders.every(x=>x.blocked&&!x.downloadUntilNs))
 const expectedTotal=BigInt(a.t.price)*BigInt(draft.samples.length)
 assert.equal(expectedTotal,4410006n)
 assert(home.orders.every(order=>order.amount===a.t.price))
 assert.equal(home.balances.paid,String(expectedTotal))
 assert.equal(home.balances.held,'0')
 assert.equal(home.balances.returned,'0')
 assert.equal(home.balances.inflow,String(expectedTotal))
 assert.equal((await req('buyer','/hub/search',search)).matches.length,0)
 console.log('PASS encrypted mirror, corruption, no overwrite, clean restart with 6 orders and withdrawal intact')
}
test().finally(async()=>{if(s?.listening)await stop();fs.rmSync(tmp,{recursive:true,force:true})})
