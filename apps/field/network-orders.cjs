'use strict'
const assert=require('node:assert/strict')
const {must,ns}=require('./service')
const {digest}=require('./core')
const box=require('./envelope')
const idOK=x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x)
const ticket=x=>digest('network-request',x,x.grant)
function submit(db,s,session,b,t){
 must(session.role==='buyer','FORBIDDEN',403)
 must(Object.keys(b).sort().join()==='author,budget,chain,contract,grant,id,iv,mode,owner,price,runner,sealed,version,wallet')
 must(Object.values(b).every(v=>typeof v==='string')&&idOK(b.id)&&b.owner===session.account&&['A','B'].includes(b.mode))
 must(/^me1[023456789acdefghjklmnpqrstuvwxyz]{38,58}$/.test(b.wallet)&&![b.author,b.runner,b.contract].includes(b.wallet))
 must(/^[1-9]\d{0,38}$/.test(b.budget)&&BigInt(b.budget)<2n**128n&&/^[a-f0-9]{24}$/.test(b.iv)&&/^(?:[a-f0-9]{2}){80,400}$/.test(b.sealed))
 const q=s.quotes[b.id],r=s.releases[b.version],ref=r?.testnet
 must(q&&q.buyer===b.owner&&q.offer.version===b.version&&BigInt(q.validUntilNs)>BigInt(ns(t))&&ref&&ref.nonce===b.grant&&r.stage==='active'&&!r.blocked&&BigInt(ref.expires)>BigInt(ns(t)),'STALE_OFFER',409)
 must(['chain','contract','runner','author','price','version'].every(k=>ref[k]===b[k])&&r.terms.price===b.price&&q.offer.terms.price===b.price&&BigInt(b.price)<=BigInt(b.budget),'ORDER_MISMATCH',409)
 must(!Object.values(db.books).some(book=>book.orders[b.id]||book.network?.[b.id]),'ORDER_MISMATCH',409)
 const orders=s.network??={}
 must(Object.keys(orders).length<100,'RATE_LIMITED',429)
 const row={...b,approval:digest('grant',ref,ref.nonce),until:Math.min(t+3600,Number(BigInt(ref.expires)/1000000000n)),created:t}
 row.ticket=ticket(row)
 orders[b.id]=row
 delete s.quotes[b.id]
 return {id:b.id,version:b.version,until:row.until,ticket:row.ticket}
}
function cancel(s,session,b,t,monitor){
 must(session.role==='buyer','FORBIDDEN',403)
 must(Object.keys(b).join()==='id'&&idOK(b.id))
 const r=s.network?.[b.id]
 must(r&&r.owner===session.account,'NOT_FOUND',404)
 must(!monitor?.view(r),'ORDER_MISMATCH',409)
 r.revoked=t;delete r.sealed
 return {id:b.id,version:r.version,revoked:t}
}
function summary({id,mode,wallet,price,version,grant,until,revoked,created},r,t,receipt){
 return {id,mode,wallet,price,version,until,created,status:revoked?'revoked':until<=t?'expired':r?.stage!=='active'||r.blocked||r.testnet?.nonce!==grant?'invalid':'pending',...(receipt?{chain:receipt}:{})}
}
function list(s,t,monitor){
 return Object.values(s.network||{}).map(row=>summary(row,s.releases[row.version],t,monitor?.view(row)))
}
function sweep(s,t){
 for(const [id,row] of Object.entries(s.network||{})){
  if(t>=row.until)delete row.sealed
  if(t>=row.until+86400)delete s.network[id]
 }
}
function check(db,ref,c,now,inflight){
 if(!c.requestIds&&!c.orders)return
 const ids=c.orders?.map(o=>o.id)||c.requestIds
 assert([1,2].includes(ids.length)&&new Set(ids).size===ids.length&&ids.every(idOK))
 assert.equal(ref.runner,c.runner);assert.equal(c.price,ref.price)
 if(c.orders)assert.deepEqual(c.requestIds,ids)
 const records=ids.map((id,i)=>{
  const found=Object.entries(db.books||{}).filter(([,book])=>book.network?.[id])
  assert.equal(found.length,1)
  const [owner,book]=found[0],row=book.network[id]
  const {ticket:stamp,...data}=row
  assert.equal(owner,row.owner);assert.equal(row.id,id)
  assert.equal(row.mode,i?'B':'A');assert.equal(row.wallet,c.buyer)
  assert.equal(row.grant,ref.nonce);assert.equal(row.version,ref.version)
  if(row.approval)assert.equal(row.approval,digest('grant',ref,ref.nonce))
  for(const k of ['chain','contract','author','runner','price'])assert.equal(row[k],ref[k])
  if(c.orders)assert.equal(c.orders[i].ticket,stamp)
  if(!inflight||i===0){
   assert(!row.revoked)
   if(!inflight){assert(now<row.until*1000);assert(row.sealed)}
   if(row.sealed)assert.equal(ticket(data),stamp)
  }
  return row
 })
 assert(records.every(x=>x.owner===records[0].owner))
 return records
}
async function open(c,records,codes){
 assert.equal(records.length,codes.length)
 const inputs=await Promise.all(records.map((r,i)=>box.unpack(r,codes[i])))
 verifyInputs(c,inputs)
 return inputs
}
function verifyInputs(c,inputs){
 assert(Array.isArray(inputs)&&[1,2].includes(inputs.length))
 assert.deepEqual(c.requestIds,inputs.map(x=>x.id))
 assert.equal(new Set(c.requestIds).size,inputs.length)
 assert.equal(c.link.runner,c.runner);assert.equal(c.link.price,c.price)
 for(const [i,x] of inputs.entries()){
  assert(idOK(x.id)&&/^[a-f0-9]{64}$/.test(x.ticket));assert.equal(x.mode,i?'B':'A')
  box.valid(x.task)
 }
}
module.exports={summary,submit,cancel,list,sweep,check,open,verifyInputs}
