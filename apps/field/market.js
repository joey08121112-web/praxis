'use strict'
const {must,validate,route,terms,ns,addresses}=require('./service')
const {digest}=require('./core')
function account(db,s,session,t,monitor){
 const {role,account:address}=session
 const home=route(s,role,'GET /lab/home',{},t)
 const versions=home.versions.map(v=>{
  const r=s.releases[v.version]
  const cap=role==='author'?r.method?.dedupeCap:undefined
  return {...v,...(role==='author'?{family:r.family,sourceRev:r.sourceRev,withdrawn:!!r.withdrawn}:{}),cap,review:r.review,feedback:r.feedback,metrics:r.metrics,expires:r.expiresNs}
 })
 const sales=[],network=require('./network-orders.cjs')
 const requests=role==='buyer'?network.list(s,t,monitor):[]
 if(role==='author')for(const a of [db,db.secondary,...Object.values(db.books||{})].filter(Boolean)){
  for(const row of Object.values(a.network||{})){
   if(db.releases[row.version]?.terms.author!==address)continue
   const receipt=monitor?.view(row)
   if(receipt?.receipts?.length)requests.push(network.summary(row,db.releases[row.version],t,receipt))
  }
  for(const o of Object.values(a.orders)){
   if(o.author===address)sales.push({orderId:o.orderId,buyer:o.buyer,version:o.version,state:o.state,amount:db.releases[o.version].terms.price})
  }
 }
 const events=(s.trail||[]).filter(e=>e.role===role&&(role!=='author'||versions.some(v=>v.version===e.version))).slice(-30).reverse()
 const orders=home.orders.map(o=>({...o,helpful:s.orders[o.orderId].helpful}))
 return {role,address,requests:role==='reviewer'?undefined:requests.sort((a,b)=>a.created-b.created),username:session.name,events,versions,terms:home.terms,sales,orders,now:t,
  expires:session.end,balances:role==='buyer'?require('./journal').totals(s):undefined}
}
function search(s,role,b,t){
 must(role==='buyer','FORBIDDEN',403)
 must(Object.keys(b).sort().join()==='branch,budget,query,sort')
 must(['STOP','CHECK','RETRY'].includes(b.branch));validate('Amount',b.budget)
 must(BigInt(b.budget)<(1n<<128n)&&typeof b.query==='string'&&b.query.length<=60&&['price','evidence'].includes(b.sort))
 const offers=route(s,role,'GET /v1/offers',{},t).offers.map(o=>({...o,feedback:s.releases[o.version].feedback||{votes:0,positive:0},metrics:s.releases[o.version].metrics}))
 const result=require('./agents').runAgent('buyer',{mode:'search',...b,offers,now:ns(t)})
 for(const m of result.matches){
  const ref=s.releases[m.offer.version].testnet
  if(ref?.runner&&ref.price===m.offer.terms.price)m.network=ref
 }
 return result
}
function rank({offers,query,branch,budget,sort,now}){
 const matches=[]
 for(const {metrics,feedback,...o} of offers){
  const a=o.terms
  if(a.chainId!==terms.chainId||a.contract!==terms.contract||a.runner!==terms.runner||a.templateHash!==terms.templateHash||a.template!==terms.template||a.mix!==false||a.calls!==1||a.denom!=='umec'||digest('terms',a)!==o.termsHash||o.reviewer!==addresses.reviewer||BigInt(o.expiresNs)<=BigInt(now)||BigInt(a.price)>BigInt(budget))continue
  const keywords=[a.title,a.author,a.template,o.version,'超时 写入 去重 报名 重试 回查 timeout retry write'].join(' ').toLowerCase()
  if(!query.trim().toLowerCase().split(/\s+/).every(x=>keywords.includes(x)))continue
  const stats=metrics?.[branch]
  if(!stats||stats.n<1||stats.n!==stats.ok)continue
  matches.push({offer:o,branch,stats,feedback,score:Math.round(stats.lower*0.8+20*(feedback.positive+1)/(feedback.votes+2))})
 }
 const byPrice=(a,b)=>Number(BigInt(a.offer.terms.price)-BigInt(b.offer.terms.price))
 const byEvidence=(a,b)=>b.score-a.score
 matches.sort((a,b)=>(sort==='price'?byPrice(a,b)||byEvidence(a,b):byEvidence(a,b)||byPrice(a,b))||a.offer.version.localeCompare(b.offer.version))
 return {matches,requiresConfirmation:true}
}
module.exports={account,search,rank}
