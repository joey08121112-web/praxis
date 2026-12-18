'use strict'
const {decide,replay,report,digest,random,canonical}=require('./core')
const schemas=require('./schema.json')
const {vectors:v}=require('./vectors.json')
const terms={...v[1].payload,chainId:'praxis-local-02'}
const {author,contract,runner,chainId,templateHash,price}=terms
const buyer=v[4].payload.buyer,reviewer=v[3].payload.reviewer
const addresses={buyer,author,reviewer}
const ns=t=>String(BigInt(t)*1000000000n)
const same=(a,b)=>canonical(a)===canonical(b)
function must(ok,code='INVALID_FIELDS',status=400){
 if(!ok)throw Object.assign(Error(code),{status})
}
function validate(name,x){
 const s=typeof name==='string'?schemas[name]:name
 if(s.$ref)return validate(s.$ref.split('/').pop(),x)
 if(s.const!==undefined)must(x===s.const)
 if(s.enum)must(s.enum.some(y=>same(x,y)))
 if(s.type==='object'){
  must(x&&typeof x==='object'&&!Array.isArray(x))
  for(const k of s.required||[])must(Object.hasOwn(x,k))
  for(const k of Object.keys(x)){must(Object.hasOwn(s.properties,k));validate(s.properties[k],x[k])}
 }else if(s.type==='array'){
  must(Array.isArray(x)&&x.length>=(s.minItems??0)&&x.length<=(s.maxItems??100))
  if(s.items)x.forEach(y=>validate(s.items,y))
 }else if(s.type==='integer')must(Number.isSafeInteger(x)&&x>=(s.minimum??0)&&x<=(s.maximum??Number.MAX_SAFE_INTEGER))
 else if(s.type){
  must(typeof x===s.type)
  if(s.pattern)must(new RegExp(s.pattern).test(x))
  if(s.type==='string')must(x.length>=(s.minLength||0)&&x.length<=(s.maxLength||8192))
 }
}
function score(probe,cap){
 const d=decide(probe.task,cap)
 const observed=replay(probe.task,d,probe.faults,probe.lookup)
 const passed=d.action===probe.expectedAction&&d.maxExtra===probe.expectedMaxExtra&&same(observed,probe.expected)
 return {probe,result:{...d,observed,passed}}
}
function base(cap){
 const probes=structuredClone(v[3].payload.results.slice(0,3).map(x=>x.probe))
 if(cap===2)Object.assign(probes[1],{expectedMaxExtra:2,expected:{submits:3,writes:1,lookups:0,outcome:'done'}})
 return probes.map(p=>score(p,cap))
}
const publicRelease=r=>({version:r.version,terms:r.terms||terms,termsHash:r.termsHash,stage:r.stage,blocked:r.blocked})
const offer=r=>({version:r.version,terms:r.terms||terms,termsHash:r.termsHash,reviewer,evidenceHash:r.evidenceHash,expiresNs:r.expiresNs})
const binding=o=>({chainId,contract,buyer:o.buyer||buyer,orderId:o.orderId,line:0,author:o.author||author,version:o.version,runner})
function route(s,role,url,body,t,stage=()=>{}){
 const {trials,releases,orders,quotes}=s
 const buyer=s.identity||addresses.buyer
 const [verb,path]=url.split(' ')
 const [,area,type,id,action]=path.split('/')
 const allow=(...roles)=>must(roles.includes(role),'FORBIDDEN',403)
 const owner=s.actor||addresses.author
 const own=r=>role!=='author'||(r.terms||terms).author===owner
 const live=r=>r?.stage==='active'&&!r.blocked&&BigInt(r.expiresNs)>BigInt(ns(t))
 const canRead=o=>!releases[o.version].blocked&&o.delivery&&((o.state==='review'&&t<o.until)||(o.state==='settled'&&t<o.closed+86400))
 function view(o){
  const paused=releases[o.version].blocked
  const {author,price}=releases[o.version].terms||terms
  const x={orderId:o.orderId,buyer,version:o.version,author,runner,taskHash:o.taskHash,amount:price,denom:'umec',state:o.state,job:o.job,deadlineNs:ns(o.until),nowNs:ns(t),height:String(s.height),paused,blocked:paused}
  if(o.claimTx)x.claimTx=o.claimTx
  if(o.closed)x.closedAtNs=ns(o.closed)
  if(o.hash&&o.job!=='saved')x.reportHash=o.hash
  if(canRead(o))x.downloadUntilNs=ns(o.closed?o.closed+86400:o.until)
  return x
 }
 if(url==='GET /lab/home'){
  allow('author','buyer','reviewer')
  return {terms:role==='author'?{...terms,author:owner}:terms,versions:role==='buyer'?[]:Object.values(releases).filter(own).map(publicRelease),orders:role==='buyer'?Object.values(orders).map(view):[]}
 }
 if(url==='POST /v1/trials'){
  allow('author');validate('TrialRequest',body)
  const {sourceHash,sourceRev,method}=body,trialId=random(16)
  const results=base(method.dedupeCap)
  ;(s.owners??={})[trialId]=owner
  return trials[trialId]={trialId,sourceHash,sourceRev,method,passed:results.every(x=>x.result.passed)&&require('./sweep').verifyPolicy(method.dedupeCap),results,purgeAtNs:ns(t+86400)}
 }
 if(url==='POST /v1/releases'){
  allow('author');validate('PrepareRelease',body)
  const trial=trials[body.trialId]
  const proposed={...terms,author:owner,price:s.multi?body.terms.price:price}
  must(BigInt(proposed.price)<(1n<<128n))
  must(s.owners?.[body.trialId]===owner&&trial?.passed&&same(body.terms,proposed)&&!releases[body.version],'STALE_OFFER',409)
  const {sourceHash,sourceRev,method}=trial,termsHash=digest('terms',proposed)
  const version=digest('version',{termsHash,sourceHash,sourceRev,method},body.versionSalt)
  must(version===body.version,'VERSION_MISMATCH')
  releases[version]={terms:proposed,trialId:body.trialId,method,version,termsHash,stage:'prepared',blocked:false,created:t}
  return publicRelease(releases[version])
 }
 if(type==='releases'&&/^[a-f0-9]{64}$/.test(id)){
  const r=releases[id];must(r&&own(r),'NOT_FOUND',404)
  if(url==='GET /v1/releases/'+id){allow('author','reviewer');return publicRelease(r)}
  if(url==='POST /lab/releases/'+id+'/publish'){
   allow('author');must(r.stage==='prepared');r.stage='published';return publicRelease(r)
  }
  if(url==='POST /lab/releases/'+id+'/retire'){
   allow('author');must(r.stage==='active','INACTIVE',409);r.stage='retired';return publicRelease(r)
  }
  if(url==='POST /v1/releases/'+id+'/blocks'){
   must((!r.blocked||s.product&&body.reason==='source_withdrawn'&&!s.banned?.[r.family])&&r.stage!=='prepared','INACTIVE',409)
   allow('author','reviewer');validate('BlockRequest',body)
   r.blocked=true;r.stage='paused'
   for(const o of Object.values(orders))if(o.version===id)delete o.delivery
   return publicRelease(r)
  }
  if(url==='POST /v1/releases/'+id+'/checks'){
   allow('reviewer');validate('CheckRequest',body)
   must(r.stage==='published','INACTIVE',409)
   const {probes,expiresNs}=body
   must(BigInt(expiresNs)>BigInt(ns(t))&&BigInt(expiresNs)<=BigInt(ns(t+604800)))
   if(s.product){
    const cells=new Set(probes.map(p=>Number(p.task.dedupe)+'/'+p.task.retryLimit))
    must(cells.size===6&&probes.some(p=>!p.task.dedupe&&p.lookup==='unavailable')&&probes.some(p=>!p.task.dedupe&&p.lookup==='timeout'),'NEEDS_REVIEW',409)
   }
   const cap=r.method.dedupeCap,results=base(cap)
   const unique=new Set(results.map(({probe:p})=>canonical([p.task,p.lookup,p.faults])))
   for(const p of probes){
    const k=canonical([p.task,p.lookup,p.faults]);must(!unique.has(k));unique.add(k)
    results.push(score(p,cap))
   }
   must(probes.some(p=>!p.task.dedupe&&['hidden','timeout'].includes(p.lookup)),'NEEDS_REVIEW')
   const passed=results.every(x=>x.result.passed)&&require('./sweep').verifyPolicy(cap)
   const evidence={version:id,termsHash:r.termsHash,reviewer,expiresNs,suite:'timeout-1',results,passed}
   const evidenceSalt=random(),evidenceHash=digest('review',evidence,evidenceSalt)
   if(s.product){
    const tested=results.slice(3)
    r.review={at:t,hash:evidenceHash,count:tested.length,matched:tested.filter(x=>x.result.passed).length,
     errors:tested.filter(x=>!x.result.passed).map(({probe:p,result:x})=>({dedupe:p.task.dedupe,retryLimit:p.task.retryLimit,lookup:p.lookup,expected:[p.expectedAction,p.expectedMaxExtra,p.expected],actual:[x.action,x.maxExtra,x.observed]}))}
   }
   r.metrics=require('./insights').evidence(s.product?results.slice(3):results)
   Object.assign(r,{stage:passed?'active':'retired',evidenceHash,expiresNs})
   return {evidence,evidenceSalt,evidenceHash}
  }
 }
 if(url==='GET /v1/offers')return {offers:Object.values(releases).filter(live).map(offer)}
 allow('buyer')
 if(url==='POST /v1/quotes'){
  validate('QuoteRequest',body)
  const r=releases[body.version]
  must(live(r)&&body.author===(r.terms||terms).author&&!orders[body.orderId]&&!s.network?.[body.orderId],'STALE_OFFER',409)
  require('./agents').runAgent('buyer',{mode:'quote',offer:offer(r),budget:(r.terms||terms).price})
  return quotes[body.orderId]={orderId:body.orderId,buyer,offer:offer(r),nowNs:ns(t),validUntilNs:BigInt(ns(t+120))<BigInt(r.expiresNs)?ns(t+120):r.expiresNs}
 }
 if(type!=='orders'||!/^[a-f0-9]{32}$/.test(id)||path!=='/'+area+'/orders/'+id+(action?'/'+action:''))must(false,'NOT_FOUND',404)
 if(area==='lab'&&verb==='POST'&&action==='hold'){
  validate('StartJob',body)
  const q=quotes[id]
  must(q&&live(releases[body.version])&&q.offer.version===body.version&&BigInt(q.validUntilNs)>BigInt(ns(t))&&!orders[id]&&!s.network?.[id],'STALE_OFFER',409)
  return view(orders[id]={author:q.offer.terms.author,buyer,orderId:id,...body,state:'escrow',job:'not_started',until:t+900})
 }
 const o=orders[id];must(o,'NOT_FOUND',404)
 const r=releases[o.version]
 const activeTerms=r.terms||terms
 if(area==='v1'&&verb==='GET'){
  if(!action)return view(o)
  must(action==='delivery'&&canRead(o),'NOT_READY',409);return o.delivery
 }
 if(s.product&&area==='hub'&&verb==='POST'&&action==='feedback'){
  must(Object.keys(body).join()==='helpful'&&typeof body.helpful==='boolean')
  must(o.state==='settled'&&!r.blocked&&o.helpful===undefined,'ALREADY_FINAL',409)
  o.helpful=body.helpful
  const f=r.feedback??={votes:0,positive:0}
  f.votes++;if(body.helpful)f.positive++
  return {orderId:id,version:o.version,helpful:o.helpful}
 }
 must(!o.closed,'ALREADY_FINAL',409)
 if(area==='lab'&&action==='refund'&&verb==='POST'){
  must(r.blocked||t>=o.until||o.state==='review','NOT_READY',409)
  Object.assign(o,{state:'refunded',job:'closed',closed:t});delete o.delivery;return view(o)
 }
 must(!r.blocked,'PAUSED',409);must(t<o.until,'EXPIRED',410)
 if(area==='v1'&&verb==='POST'&&action==='jobs'){
  validate('StartJob',body)
  if(s.product&&o.state==='running'&&body.version===o.version&&body.taskHash===o.taskHash){
   Object.defineProperty(s,'claimReplay',{value:true})
   return view(o)
  }
  must(o.job==='not_started'&&body.version===o.version&&body.taskHash===o.taskHash,'ORDER_MISMATCH',409)
  const claim=require('./agents').runAgent('seller',{mode:'claim',order:view(o),terms:activeTerms,termsHash:r.termsHash,version:r.version})
  must(claim.runner===runner&&claim.taskHash===o.taskHash,'CLAIM_REQUIRED',409)
  Object.assign(o,{job:'awaiting_input',state:'running',claimTx:random().toUpperCase()})
  return view(o)
 }
 if(area==='v1'&&verb==='PUT'&&action==='input'){
  must(o.job!=='uncertain','TX_UNKNOWN',409)
  must(['awaiting_input','saved'].includes(o.job),'CLAIM_REQUIRED',409);validate('TaskInput',body)
  const {task,taskSalt}=body
  must(digest('input',{...binding(o),task},taskSalt)===o.taskHash,'INPUT_MISMATCH')
  if(o.job==='awaiting_input'){
  const execution=view(o)
  if(s.product){o.job='uncertain';stage('before')}
  const receipt={...binding(o),termsHash:r.termsHash,taskHash:o.taskHash,claimTx:o.claimTx,templateHash,report:require('./agents').runAgent('seller',{mode:'execute',order:execution,terms:activeTerms,task,cap:r.method.dedupeCap,taskSalt,version:r.version}).report}
  const reportSalt=random()
  o.hash=digest('report',receipt,reportSalt)
  o.delivery={receipt,reportSalt,deliveryTx:random().toUpperCase()}
  o.job='saved'
  stage()
  }
  must(o.delivery && digest('report',o.delivery.receipt,o.delivery.reportSalt)===o.hash,'TX_UNKNOWN',409)
  Object.assign(o,{job:'ready',state:'review',until:t+600})
  return view(o)
 }
 if(area==='lab'&&action==='accept'&&verb==='POST'){
  must(o.state==='review'&&canRead(o)&&o.hash===body.reportHash&&o.hash===digest('report',o.delivery.receipt,o.delivery.reportSalt),'ORDER_MISMATCH',409)
  require('./agents').runAgent('buyer',{mode:'verify',order:view(o),delivery:o.delivery,terms:activeTerms})
  Object.assign(o,{state:'settled',closed:t});return view(o)
 }
 must(false,'NOT_FOUND',404)
}
module.exports={validate,addresses,terms,route,must,ns,binding,base}
