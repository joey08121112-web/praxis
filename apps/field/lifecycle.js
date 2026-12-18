'use strict'
const {must,ns}=require('./service')
const {createHash}=require('crypto')
const sha=x=>createHash('sha256').update(x).digest('hex')
function bind(s,url,b,r,owner,header){
 if(url==='POST /v1/trials'){
  const h=sha(owner+':'+r.sourceHash)
  const links=s.sources??={}
  const family=links[h]||sha(owner+':'+(header||r.sourceHash))
  must(!s.banned?.[family],'PAUSED',409)
  if(header)must(family===sha(owner+':'+header),'STALE_OFFER',409)
  links[h]=family
  const refs=s.refs??={}
  const v=(s.revisions??={})[family]
  must(!v||b.sourceRev>v.rev||b.sourceRev===v.rev&&v.hash===h,'STALE_OFFER',409)
  refs[r.trialId]={family,rev:b.sourceRev,hash:h}
 }
 if(url==='POST /v1/releases'){
  const ref=s.refs?.[b.trialId]
  must(ref&&!ref.used&&!s.banned?.[ref.family],'STALE_OFFER',409)
  const prior=s.revisions[ref.family]
  must(!prior||ref.rev>prior.rev||ref.rev===prior.rev&&ref.hash===prior.hash,'STALE_OFFER',409)
  s.revisions[ref.family]={rev:ref.rev,hash:ref.hash}
  ref.used=true
  Object.assign(s.releases[r.version],{family:ref.family,sourceRev:ref.rev})
 }
 if(url.endsWith('/blocks')&&b.reason==='source_withdrawn'){
  const family=s.releases[r.version].family
  must(family,'STALE_OFFER',409)
  ;(s.banned??={})[family]=true
  for(const x of Object.values(s.releases))if(x.family===family){
   x.blocked=true;x.withdrawn=true;x.stage='paused'
  }
  for(const [id,x] of Object.entries(s.refs))if(x.family===family)delete s.trials[id]
 }
}
function sweep(db,t){
 for(const r of Object.values(db.releases)){
  if(r.stage==='active'&&BigInt(r.expiresNs)<=BigInt(ns(t)))r.stage='expired'
  if(['published','prepared'].includes(r.stage)&&t>=r.created+86400)r.stage='expired'
 }
 for(const a of [db,db.secondary,...Object.values(db.books||{})].filter(Boolean)){
  require('./network-orders.cjs').sweep(a,t+a.offset)
  for(const [id,k] of Object.entries(a.keys))if(k.end<=t+a.offset)delete a.keys[id]
  for(const [id,q] of Object.entries(a.quotes))if(BigInt(q.validUntilNs)<=BigInt(ns(t+a.offset)))delete a.quotes[id]
 }
 require('./purge')(db,t)
 for(const id of Object.keys(db.refs||{}))if(!db.trials[id]){delete db.refs[id];delete db.owners[id]}
}
module.exports={bind,sweep}
