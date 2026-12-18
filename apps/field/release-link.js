'use strict'
// Local release authority. The operator reopens this same deployment read-only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {must,ns}=require('./service'),{random}=require('./core'),{DatabaseSync}=require('node:sqlite')
const dir=()=>path.join(process.env.LOCALAPPDATA||require('os').homedir(),'Praxis','Gate4')
function authorize(s,session,b,t){
 must(session.role==='author','FORBIDDEN',403)
 must(Object.keys(b).sort().join()==='author,chain,contract,runner,version'&&b.chain==='mechain_400-1')
 for(const a of [b.author,b.contract,b.runner])must(typeof a==='string'&&/^me1[023456789acdefghjklmnpqrstuvwxyz]{38,58}$/.test(a))
 must(new Set([b.author,b.contract,b.runner]).size===3&&typeof b.version==='string'&&/^[a-f0-9]{64}$/.test(b.version))
 const r=s.releases[b.version]
 must(r?.terms.author===session.account,'NOT_FOUND',404)
 must(r.stage==='active'&&!r.blocked&&r.review?.matched===6&&r.review.count===6&&BigInt(r.expiresNs)>BigInt(ns(t)),'STALE_OFFER',409)
 const ref={...b,price:require('./amount.cjs')(r.terms),nonce:random(),review:r.evidenceHash,expires:r.expiresNs}
 r.testnet=ref
 return {version:r.version,ref}
}
function resolve(ref,c,file=path.join(dir(),'hub.sqlite'),now=Date.now(),inflight=false){
 assert(ref&&ref.chain==='mechain_400-1'&&c.chain===ref.chain)
 assert.equal(ref.author,c.author);assert.equal(ref.runner,c.runner);assert.equal(ref.contract,c.contract)
 assert(fs.existsSync(file)&&fs.existsSync(file+'.key'))
 const db=new DatabaseSync(file,{readOnly:true})
 try{
  const s=require('./vault')(file).open(db.prepare('SELECT state FROM lab WHERE id=1').get().state)
  require('./audit-guard').guard(s)
  const r=s.releases[ref.version]
  assert(r&&!r.blocked&&r.method&&r.terms.price===require('./amount.cjs')(ref)&&(!c.price||c.price===ref.price)&&r.evidenceHash===ref.review)
  const activeOrder=inflight&&Array.isArray(c.orders)&&c.orders.length>0
  if(!activeOrder)assert.deepEqual(r.testnet,ref)
  assert(r.stage==='active'||inflight&&['retired','expired'].includes(r.stage))
  if(!inflight)assert(BigInt(ref.expires)>BigInt(now)*1000000n)
  assert.equal(r.review.matched,6);assert.equal(r.review.count,6)
  assert([1,2].includes(r.method.dedupeCap))
  const inputs=require('./network-orders.cjs').check(s,ref,c,now,inflight)
  if(activeOrder&&inputs.some(row=>!row.approval))assert.deepEqual(r.testnet,ref)
  return {inputs,cap:r.method.dedupeCap,origin:{source:'linked',version:r.version,revision:r.sourceRev,review:r.evidenceHash}}
 }finally{db.close()}
}
module.exports={dir,resolve,authorize}