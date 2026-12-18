'use strict'
// Delete private material on withdrawal and after a retired version's last job.
// Keep state transitions, public commitments, counters and journal hashes.
module.exports=function purge(db,now){
 const accounts=[db,db.secondary,...Object.values(db.books||{})].filter(Boolean)
 const needed=new Set()
 for(const s of accounts){
  const time=now+s.offset
  for(const row of Object.values(s.network||{})){
   const r=db.releases[row.version]
   // Last possible buy plus 120s quote, 900s delivery, 600s review.
   if(r&&!r.blocked&&!row.revoked&&time<row.until+1620)needed.add(row.version)
   if(!r||r.blocked||r.stage!=='active'||r.testnet?.nonce!==row.grant)delete row.sealed
  }
  for(const o of Object.values(s.orders)){
   const r=db.releases[o.version]
   if(!o.closed&&o.until>time)needed.add(o.version)
   if(r?.blocked||o.state==='refunded'||time>=Math.min(o.closed??o.until,o.until)+86400)delete o.delivery
  }
 }
 const erased=new Set()
 for(const r of Object.values(db.releases)){
  if(!r.blocked&&(!['retired','expired'].includes(r.stage)||needed.has(r.version)))continue
  delete r.method
  if(r.blocked){
   erased.add(r.version)
   if(r.trialId)delete db.trials[r.trialId]
   delete r.metrics;delete r.review;delete r.feedback
  }
 }
 for(const [k,v] of Object.entries(db.trials)){
  if(BigInt(v.purgeAtNs)<=BigInt(now+db.offset)*1000000000n)delete db.trials[k]
 }
 for(const s of accounts){
  for(const [id,q] of Object.entries(s.quotes))if(erased.has(q.offer.version))delete s.quotes[id]
  for(const k of Object.values(s.keys)){
   if((k.result?.trialId&&!db.trials[k.result.trialId])||
     (k.result?.evidence&&erased.has(k.version))){
    delete k.result;k.withdrawn=true
   }
  }
 }
}
