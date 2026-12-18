'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),rl=require('node:readline/promises')
const b=require('../ops/me.cjs'),life=require('./release.cjs'),f=require('./flow.cjs'),v=require('./vault.cjs'),p=require('../provision.cjs'),watch=require('../me-watch')
const root=path.join(process.env.LOCALAPPDATA||require('os').homedir(),'Praxis','ME-Gate4')
const groups=require('./workspaces.cjs')(root)
const {file,has,load,save}=groups
const list=['store','instantiate','publish','attest','buyA','buyB','claim','deliver','accept','refund','retire','pause']
const actions=list.slice(4,10)
list.push('refundA')
const extra=require('./refund.cjs')
const bridge=require('../release-link')
function fresh(c,inflight=false){
 if(c.link)return bridge.resolve(c.link,c,undefined,Date.now(),inflight)
}
const log=(...args)=>console.log(...args)
async function ask(msg){
 assert(process.stdin.isTTY)
 const q=rl.createInterface({input:process.stdin,output:process.stdout})
 try{return (await q.question(msg+' > ')).trim()}finally{q.close()}
}
function password(label){
 assert(process.stdin.isTTY)
 process.stdout.write(label+' (>11 characters, hidden): ')
 return new Promise((ok,fail)=>{
  let value=''
  const input=process.stdin
  function finish(){
   input.off('data',on);input.setRawMode(false);input.pause();process.stdout.write('\n')
  }
  function on(chunk){
   for(const ch of chunk.toString()){
    if(ch==='\x03'||ch==='\x1b'){finish();fail(Error('cancel'));return}
    if(ch==='\r'||ch==='\n'){finish();value.length>=12?ok(value):fail(Error('short'));return}
    if(ch==='\x7f'||ch==='\b')value=value.slice(0,-1)
    else if(ch>=' '&&value.length<256)value+=ch
   }
  }
  input.setRawMode(true);input.resume();input.on('data',on)
 })
}
function current(){
 const c={chain:b.chain}
 for(const role of v.roles)c[role]=load(role+'.vault').address
 if(has('build.json'))c.wasm=load('build.json').hash
 if(has('code.json'))c.codeId=load('code.json').codeId
 if(has('instance.json'))c.contract=load('instance.json').contract
 if(has('demo.json')){
  const pub=load('demo.json').pub
  for(const k in c)assert.equal(pub[k],c[k])
  Object.assign(c,pub)
 }
 if(has('review.json')){
  const {version,evidence,expires}=load('review.json')
  assert.equal(c.version,version)
  Object.assign(c,{evidence,expires})
 }
 return c
}
function tx(stage){assert(list.includes(stage));return load(stage+'.tx.json')}
const journal=stage=>({reserve:(_,plan)=>{
 if(stage==='buyA'||stage==='buyB')groups.bind(current(),stage==='buyB'?1:0)
 save(stage+'.intent.json',plan)
},record:(_,record)=>save(stage+'.tx.json',record)})
function mark(stage,result){
 assert(list.includes(stage))
 const hash=tx(stage).txHash
 if(!has(stage+'.ok.json'))save(stage+'.ok.json',{hash,height:result.height})
 if(result.hash===hash&&result.id&&result.action&&!has(stage+'.receipt.json')){
  const {id,action,height,price,fee,state}=result
  save(stage+'.receipt.json',{hash,id,action,height,price,fee,state})
 }
 log(result)
}
async function confirm(role,plan,c){
 assert.equal(c[role],plan.sender)
 log('Order group',groups.active())
 log(JSON.stringify(plan,null,2))
 log('TESTNET ONLY. Fee set by SDK, separate from funds. Confirm only on dedicated test accounts.')
 const tag=life.key(plan).slice(0,10)
 assert.equal(await ask('Type SIGN '+tag+' to sign ONCE, Enter cancels'),'SIGN '+tag)
 return v.unlock(root,role,await password(role+' wallet'),plan.sender)
}
async function inspect(stage,c){
 const r=tx(stage),i=actions.indexOf(stage)
 if(stage==='refundA'){
  const {txHash,...plan}=r
  assert.deepEqual(plan,{...b.plan(c,5),id:c.orders[0].id,task:c.orders[0].task,msg:{refund:{id:c.orders[0].id}}})
  return watch(r,c.contract)
 }
 if(i>=0){
  const {txHash,...plan}=r
  assert.deepEqual(plan,b.plan(c,i,r.msg.buy?.valid_until,r.report))
  return watch(r,c.contract)
 }
 if(stage==='store'||stage==='instantiate')return {...r,status:'VERIFY CODE OR INSTANCE SEPARATELY'}
 return life.check(c,r)
}
async function main(argv=process.argv.slice(2),group=groups.active()){
 if(argv[0]==='new')return log('New order group',groups.create())
 if(argv[0]==='select')return log('Current order group',groups.select(argv[1]))
 if(argv[0]==='groups')return log(groups.summary())
 return groups.use(group,async()=>{groups.forget();try{return await execute(argv)}finally{groups.forget()}})
}
async function execute(argv){

 let [op,arg]=argv
 if(!op)op=await ask('init / status / build / code / instance / import / demo / review / execute / reconcile / check / '+list.join(' / '))
 if(op==='init'){
  if(v.roles.some(role=>!has(role+'.vault'))){
   log('Checking meta-earth-js-sdk before creating any test wallet')
   assert.equal(typeof require('meta-earth-js-sdk').MetaEarthSDK,'function')
  }
  fs.mkdirSync(root,{recursive:true,mode:0o700})
  for(const role of v.roles){
   if(has(role+'.vault')){log(role,load(role+'.vault').address);continue}
   const pass=await password('New disposable '+role+' wallet')
   assert.equal(pass===await password('Repeat password'),true)
   log(role,await v.create(root,role,pass))
  }
  return
 }
 if(op==='status'){
  log('Testnet only',b.chain,'Order group',groups.active())
  for(const role of v.roles)log(role,has(role+'.vault')?load(role+'.vault').address:'not configured')
  for(const s of list)log(s,has(s+'.tx.json')?tx(s).txHash:has(s+'.intent.json')?'UNKNOWN - do not resend':'-')
  return
 }
 if(op==='build'){
  assert(!has('build.json'))
  const dir=path.resolve(arg||await ask('Local build directory'))
  const hash=require('crypto').createHash('sha256').update(p.artifact(dir)).digest('hex')
  log(hash);save('build.json',{dir,hash});return
 }
 const c=current()
 if(op==='code'){
  const id=Number(arg||await ask('Code ID from confirmed store transaction'))
  await verifyDeployment(tx('store'),c,'store',id)
  await p.intent({...c,codeId:id},'instantiate')
  save('code.json',{codeId:id});return mark('store',{codeId:id})
 }
 if(op==='instance'){
  const contract=arg||await ask('Contract address from confirmed instantiate transaction')
  await verifyDeployment(tx('instantiate'),c,'instantiate',contract)
  log(await p.verifyContract({...c,contract}))
  save('instance.json',{contract});return mark('instantiate',{contract})
 }
 if(op==='import'){
  assert(!has('demo.json'));await p.verifyContract(c)
  const ref=require('../strict-json')(await ask('Paste the author approval JSON from the product'))
  c.link=ref;c.price=ref.price
  const codes=[await password('Buyer A private import code')]
  if(await ask('Optional timeout test: type B to include another paid order, Enter for A only')==='B')codes.push(await password('Buyer B private import code'))
  c.requestIds=codes.map(x=>x.slice(0,32))
  const {cap,origin,inputs:records}=fresh(c)
  const inputs=await require('../network-orders.cjs').open(c,records,codes)
  const {c:pub,secret}=f.fixture(c,cap,origin,inputs)
  secret.returnKey=await require('../buyer-return').derive(codes[0])
  log('Local version',ref.version,'Testnet version',pub.version,'Orders',c.requestIds,'Total excluding fees',String(BigInt(c.price)*BigInt(inputs.length)),'umec. No submission yet.')
  log('Private case, review and delivery data expire 24h after import or on confirmed pause/A refund. Keep your own approved evidence separately.')
  assert.equal(await ask('Type LINK to stage this approved version'),'LINK')
  const pass=await password('New case password');assert.equal(pass===await password('Repeat case password'),true)
  fresh(c);return save('demo.json',{pub,retention:'private-24h',createdMs:Date.now(),sealed:v.seal(secret,pass,pub.version)})
 }
 if(op==='demo'){
  assert(!has('demo.json'))
  await p.verifyContract(c)
  const mode=arg||await ask('Choose LOCAL1, LOCAL2, QWEN1 or QWEN2')
  assert(/^(LOCAL|QWEN)[12]$/.test(mode))
  const n=Number(mode.slice(-1))
  let origin
  if(mode.startsWith('QWEN')){
   const model=require('./model.cjs')
   log(model.cases[n-1].slice(0,2))
   assert.equal(await ask('One billable request to DashScope Beijing using these two synthetic sentences only. Type SEND'),'SEND')
   origin=await model.live(n)
  }
  const {c:pub,secret}=f.fixture(c,origin?.cap||n,origin)
  log(secret.origin,require('../core').trial(secret.cap),pub)
  assert.equal(await ask('Confirm synthetic rules and approve this version for testnet listing only. Type APPROVE'),'APPROVE')
  const pass=await password('New synthetic case password')
  assert.equal(pass===await password('Repeat case password'),true)
  return save('demo.json',{pub,retention:'private-24h',createdMs:Date.now(),sealed:v.seal(secret,pass,pub.version)})
 }
 if(op==='check'){const s=arg||await ask('Stage');const result=await inspect(s,c);if(['store','instantiate'].includes(s))log(result);else mark(s,result);return}
 if(op==='recover'){
  const s=arg||await ask('Pending stage');assert(list.includes(s)&&!has(s+'.tx.json'))
  const intent=load(s+'.intent.json'),h=(await ask('Confirmed transaction hash')).toUpperCase()
  assert.match(h,/^[A-F0-9]{64}$/)
  const r={...intent,txHash:h}
  if(actions.includes(s)||s==='refundA')await watch(r,c.contract)
  else if(s==='store'||s==='instantiate')await verifyDeployment(r,c,s,s==='store'?Number(await ask('Code ID')):await ask('Contract address'))
  else await life.check(c,r)
  save(s+'.tx.json',r);if(!['store','instantiate'].includes(s))mark(s,await inspect(s,c));return
 }
 if(op==='reconcile'){
  const result=await b.reconcile(c,(c.orders.length===1?['buyA','claim','deliver','accept']:actions).map(tx))
  let comparison
  if(has('balances-before.json')){
   const bank=require('./balances.cjs')
   try{
    const after=await bank.snapshot(c)
    comparison=bank.compare(load('balances-before.json'),after,result)
    save('balances-after-'+Date.now()+'.json',after)
   }catch{log('Balance evidence unavailable. Recheck without re-sending.')}
  }
  const summary={...result,comparison:comparison||{consistent:null}}
  save('reconciled-'+Date.now()+'.json',summary)
  log(summary)
  if(!comparison?.consistent)log('REVIEW REQUIRED: compare the account ledger, fee payers and any unrelated transfers.')
  return
 }
 if(op==='store'||op==='instantiate'){
  const plan=await p.intent(c,op)
  assert(!has(op+'.intent.json'))
  const w=await confirm('author',plan,c)
  log(await p.send(c,plan,w,load('build.json').dir,root,undefined,journal(op)));return
 }
 const unlockCase=async()=>{
  const pass=await password('Case password')
  groups.forget()
  return v.open(load('demo.json').sealed,pass,c.version)
 }
 if(op==='review'){
  assert(!has('review.json'))
  await inspect('publish',c)
  log('WRITE / UNKNOWN / TRANSIENT. For dedupe false then true and buyer limits 0,1,2 enter CHECK,STOP,RETRY1 or RETRY2.')
  const answers=(await ask('Six independent decisions, space separated')).split(/\s+/)
  const x=await unlockCase(),requested=await life.head()+86400n*1000000000n
  const expires=c.link&&BigInt(c.link.expires)<requested?c.link.expires:String(requested)
  const {evidence,evidenceSalt}=f.review(c,x,answers,expires)
  return save('review.json',{version:c.version,evidence,expires,sealed:v.seal({evidenceSalt,answers},await password('Evidence password'),c.version)})
 }
 if(['publish','attest','retire','pause'].includes(op)){
  assert(!has(op+'.intent.json'))
  if(op==='attest'){
   const rev=load('review.json')
   const {evidenceSalt,answers}=v.open(rev.sealed,await password('Evidence password'),c.version)
   const rebuilt=f.review(c,await unlockCase(),answers,rev.expires,evidenceSalt)
   assert.equal(rebuilt.evidence,c.evidence)
  }
  const plan=await life.prepare(c,op)
  const role=plan.sender===c.author?'author':'reviewer'
  const wallet=await confirm(role,plan,c)
  if(['publish','attest'].includes(op))fresh(c)
  mark(op,(await life.submit(c,op,plan,wallet,journal(op))).state);return
 }
 if(op==='execute'){
  if(has('delivery.json')){
   const old=load('delivery.json');assert(old.sealed)
   log('Delivery already saved. Continue with deliver for this order.',c.orders[0].id);return
  }
  assert(!has('execute.started.json'))
  const x=await unlockCase()
  if(x.origin.source==='linked'){const resolved=fresh(c,true);assert.deepEqual(x.origin,resolved.origin);assert.equal(x.cap,resolved.cap)}
  const pass=await password('New delivery password')
  assert.equal(pass===await password('Repeat delivery password'),true)
  const saved=await f.work(c,x,tx('claim'),life.get,()=>{
   fresh(c,true)
   save('execute.started.json',{id:c.orders[0].id,version:c.version,started:Date.now()})
  })
  const id=c.orders[0].id
  const returnBox=x.returnKey?await require('../buyer-return').seal(id,x.returnKey,{...x.tasks[0],terms:f.terms(c),receipt:saved.receipt,reportSalt:saved.reportSalt}):undefined
  fresh(c,true)
  save('delivery.json',{hash:saved.reportHash,returnBox,sealed:v.seal(saved,pass,id)})
  log('Saved report digest',saved.reportHash);return
 }
 if(op==='refundA'||op==='refund'){
  assert(!has(op+'.intent.json'))
   if(op==='refund')assert.equal(c.orders.length,2)
  const index=op==='refundA'?0:1
  const a=await extra.refund(c,index)
  log('Refund reason',a.reason)
  if(index===0){
   assert(!has('accept.intent.json'))
   assert.equal(await ask('A refund ends the successful settlement demo. Type REFUND-A'),'REFUND-A')
  }
  const w=await confirm('buyer',a.plan,c)
  mark(op,await extra.send(c,index,a,w,journal(op)));return
 }
 if(op==='accept')assert(!has('refundA.intent.json'))
 const i=actions.indexOf(op);assert(i>=0&&!has(op+'.intent.json'))
 const role=i===2||i===3?'runner':'buyer'
  if(i<2){
   assert(i<c.orders.length)
   if(c.link){
    fresh(c)
    const x=await unlockCase(),{task,taskSalt}=x.tasks[i]
    assert.equal(require('../core').digest('input',{...f.binding(c,i),task},taskSalt),c.orders[i].task)
    assert.equal(require('../core').digest('terms',f.terms(c)),c.terms)
    log(i?'B: TIMEOUT TEST ONLY':'A: EXECUTION',c.orders[i].id,'Price',c.price,'umec. Buyer input digest verified.')
   }
   await inspect('attest',c);log(f.quote(c))
   if(!has('balances-before.json')){
    try{
     const before=await require('./balances.cjs').snapshot(c)
     save('balances-before.json',before)
     log('Pre-buy balance snapshot, height',before.height)
    }catch{
     log('No pre-buy balance evidence. This run cannot establish the independent net balance changes.')
     assert.equal(await ask('Type CONTINUE to proceed without balance evidence, Enter cancels'),'CONTINUE')
    }
   }
  }
  if(i>=2&&c.link)fresh(c,true)
 if(i===2)await inspect('buyA',c)
 let result
 if(i===3||i===4){
  const saved=v.open(load('delivery.json').sealed,await password('Delivery password'),c.orders[0].id)
  if(i===3){
   await inspect('claim',c)
   assert.equal(require('../core').digest('report',saved.receipt,saved.reportSalt),saved.reportHash)
   result=await b.prepare(c,i,saved.reportHash)
  }else{
   result=await f.accept(c,await unlockCase(),tx('claim'),tx('deliver'),saved)
   log('Buyer verified',saved.receipt.report)
  }
 }else result=await b.prepare(c,i)
 const wallet=await confirm(role,result.plan,c)
 fresh(c,i>=2)
 mark(op,(await b.submit(c,i,result,wallet,journal(op))).state)
}
const {verifyDeployment}=require('./deployment.cjs')
module.exports={main,root,list,has,load,groups}
if(require.main===module)main().catch(e=>{
 const code=e.cause?.code||e.code
 console.error('STOP / UNCONFIRMED', ['EACCES','MODULE_NOT_FOUND','ENOENT','EEXIST','ERR_ASSERTION','ETIMEDOUT'].includes(code)?code:'Check wallet, password, network or chain state.','Never resend a pending transaction.');process.exitCode=1
})

