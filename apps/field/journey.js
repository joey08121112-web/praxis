'use strict'
// Browser and CLI drive exactly the same HTTP endpoints. No wallet and no external model.
const Journey=(()=>{
 const node=typeof module!=='undefined'
 const {approvedSource,fragments}=node?require('./source'):globalThis
 const parse=node?require('./extract'):globalThis.extract
 const guard=node?require('./handoff'):Handoff
 const check=node?require('./audit'):globalThis.inspectPackage
 const verify=node?require('./verify'):globalThis.verifyProof
 const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
 const rand=(n=32)=>hex(crypto.getRandomValues(new Uint8Array(n)))
 const encode=x=>new TextEncoder().encode(x)
 function json(v){
  if(Array.isArray(v))return '['+v.map(json).join(',')+']'
  if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+json(v[k])).join(',')+'}'
  return JSON.stringify(v)
 }
 async function digest(tag,v,salt=''){
  const bytes=new Uint8Array([...encode('praxis.v1/'+tag+'\n'),...(salt.match(/../g)||[]).map(x=>parseInt(x,16)),...encode(json(v))])
  return hex(await crypto.subtle.digest('SHA-256',bytes))
 }
 const must=(x,m)=>{if(!x)throw Error(m)}
 const task=(dedupe,retryLimit)=>({operation:'WRITE',error:'TRANSIENT',outcome:'UNKNOWN',dedupe,retryLimit})
 async function create(root,seed){
  const roles={},run={mode:'LOCAL_ONLY',expert:'林澈（虚构）',started:new Date().toISOString(),events:[],pin:seed.pin}
  const started=Date.now()
  async function api(role,path,body,expected=200){
   const options={method:body?(path.endsWith('/input')?'PUT':'POST'):'GET',headers:{'Content-Type':'application/json','Idempotency-Key':rand(16),Authorization:'Bearer '+(roles[role]?.accessToken||'')},body:JSON.stringify(body)}
   const res=await fetch(root+path,options).catch(()=>fetch(root+path,options))
   const x=await res.json()
   must(res.status===expected,path+' · '+(x.code||res.status))
   return x
  }
  for(const role of ['author','reviewer','buyer'])roles[role]=await api('', '/v1/sessions',{code:seed.codes[role]})
  const buyer=roles.buyer.address,{terms}=await api('author','/lab/home')
  const {author,runner,chainId,contract}=terms
  must(chainId==='praxis-local-02','禁止真实网络')
  const termsHash=await digest('terms',terms)
  const ledger=()=>api('buyer','/lab/ledger')
  let trial,version,A,B,delivery,proofPack
  async function hold(input){
   const id=rand(16),taskSalt=rand(),path='/v1/orders/'+id,lab='/lab/orders/'+id
   const q=await api('buyer','/v1/quotes',{orderId:id,author,version})
   must(guard.eligible(q.offer,terms)&&q.offer.version===version&&q.offer.termsHash===termsHash&&q.buyer===buyer&&q.orderId===id&&BigInt(q.nowNs)<BigInt(q.validUntilNs),'报价核对失败')
   const taskHash=await digest('input',{chainId,contract,buyer,orderId:id,line:0,author,runner,version,task:input},taskSalt)
   const params={version,taskHash},args=[id,version,taskHash,buyer,terms]
   const o=await api('buyer',lab+'/hold',params)
   guard.match(o,...args)
   must(o.state==='escrow','未托管')
   return {id,path,lab,params,args,task:input,taskSalt}
  }
  async function bundle(){
   const order=await api('buyer',A.path),d=await api('buyer',A.path+'/delivery')
   const events=(await ledger()).events.filter(x=>Object.values(x.msg)[0].id===A.id)
   const p={format:'praxis-local-1',order,delivery:d,events,terms,task:A.task,taskSalt:A.taskSalt}
   await check(p)
   return p
  }
  async function step(n,choice='no'){
   must(n===run.events.length,'步骤已执行或次序错误')
   let detail
   if(n===0){
    const lines=fragments(seed.text).filter(x=>x.startsWith('不能可靠去重')||x.startsWith('只有服务端')||x.startsWith('没有查询接口'))
    const input=approvedSource(seed.text,lines,'LIN-DEMO',1),skill=parse(input.text)
    must(skill.cap===1&&lines.length===3,'样例与规则不符')
    const sourceHash=await digest('source',{author,...input},rand())
    trial=await api('author','/v1/trials',{sourceHash,sourceRev:1,method:{template:'write-timeout-1',withoutDedupe:'CHECK',dedupeCap:skill.cap},scope:'trial_only',confirmed:true},201)
    must(trial.passed&&trial.results.length===3,'试跑失败')
    detail='从 3 段原句提炼出 1 条规则。无可靠去重先回查，可靠去重最多补试 1 次。3 道试跑题通过。'
   }else if(n===1){
    const {trialId,method,sourceHash,sourceRev}=trial,versionSalt=rand()
    version=await digest('version',{method,sourceHash,sourceRev,termsHash},versionSalt)
    await api('author','/v1/releases',{trialId,terms,versionSalt,version,scope:'prepare_sale'},201)
    await api('author','/lab/releases/'+version+'/publish',{})
    must(!(await api('buyer','/v1/offers')).offers.length,'评审前不应可售')
    const probe={task:task(false,1),faults:['lost','done'],lookup:'timeout',expectedAction:'CHECK',expectedMaxExtra:0,expected:{submits:1,writes:1,lookups:1,outcome:'unknown'}}
    const x=await api('reviewer','/v1/releases/'+version+'/checks',{probes:[probe],expiresNs:String(BigInt(Date.now()+86400000)*1000000n)})
    const offers=(await api('buyer','/v1/offers')).offers
    must(x.evidence.passed&&offers.some(y=>y.version===version&&guard.eligible(y,terms)),'评审失败')
    run.version=version
    detail='先验证未评审不可购买，再由评审账号加测回查超时。买方找到了已通过的版本 '+version.slice(0,12)+'。'
   }else if(n===2){
    must(['yes','no'].includes(choice),'未确认去重能力，停止下单')
    A=await hold(task(choice==='yes',2));B=await hold(task(false,1))
    run.orders=[A.id,B.id]
    detail='两单各托管 0.01 模拟 MEC。A 等待领取，B 故意不交付。'
   }else if(n===3){
    const ack=await api('buyer',A.path+'/jobs',A.params,202)
    guard.claimed(ack,...A.args)
    const read=await api('buyer',A.path)
    guard.claimed(read,...A.args)
    must(read.claimTx===ack.claimTx,'领取记录不匹配')
    await api('buyer',A.path+'/input',{task:A.task,taskSalt:A.taskSalt},202)
    delivery=await bundle()
    const altered=structuredClone(delivery)
    altered.delivery.receipt.report.advice.reason+='!'
    let blocked=false
    try{await check(altered)}catch{blocked=true}
    must(blocked,'篡改未拦截')
    run.report=delivery.delivery.receipt.report
    detail='领取后发送 A 的任务。两组故障复验通过，改动报告一个字符后核验被拒绝。请查看下方结果再决定放款。'
   }else if(n===4){
    const latest=await bundle()
    must(latest.order.reportHash===delivery.order.reportHash,'报告发生变化')
    await api('buyer',A.lab+'/accept',{reportHash:latest.order.reportHash})
    const proof=await api('buyer','/lab/proof/'+A.id)
    proofPack={...proof.snapshot,task:A.task,taskSalt:A.taskSalt,proof}
    await verify(proofPack,seed.pin)
    detail='A 已结算，作者收到 0.01 模拟 MEC。本地签名与报告核验通过。'
   }else if(n===5){
    const early=await api('buyer',B.lab+'/refund',{},409)
    must(early.code==='NOT_READY','应当拒绝过早退款')
    await api('buyer','/lab/advance',{})
    await api('buyer',B.lab+'/refund',{})
    const b=await api('buyer',B.path)
    must(b.state==='refunded','退款未确认')
    detail='B 提前退款被拒绝。将模拟时钟快进 900 秒，再申请退款，买家收回 0.01 模拟 MEC。'
   }else throw Error('本轮已结束')
   const state=await ledger()
   must(state.balances.held===['0','0','2000000','2000000','1000000','0'][n],'托管余额异常')
   if(n===5)must(state.balances.paid==='1000000'&&state.balances.returned==='1000000','收支核对失败')
   run.events.push({step:n+1,detail,balances:state.balances,elapsedMs:Date.now()-started})
   run.ledger=state.events
   return run
  }
  return {step,run,receipt:()=>proofPack}
 }
 return {create}
})()
if(typeof module!=='undefined')module.exports=Journey