'use strict'
const assert=require('node:assert/strict')
const amount=require('./amount.cjs'),box=require('./envelope'),net=require('./network-orders.cjs')
const {random}=require('./core')
const address=require('./contract/me-messages.json').context
;(async()=>{
 for(const price of ['0',0,1,{},'0001','0.5',' 1','-1',null,String(2n**128n)])assert.throws(()=>amount({price}))
 for(const price of ['1','735001',String(2n**128n-1n)])assert.equal(amount({price}),price)
 assert.throws(()=>amount({link:{price:'735001'}}))
 console.log('PASS umec boundaries and missing linked amount blocked')
 const ref={...address,chain:address.chainId,price:'735001',version:random(),nonce:random()}
 const good={operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',retryLimit:1,dedupe:true}
 const pack=t=>box.pack(ref,random(16),'buyer',address.buyer,'A','800000',t)
 for(const t of [{dedupe:null},{operation:'READ'},{retryLimit:3},{error:'OTHER'},{outcome:'FAILED'},{text:'extra'}])await assert.rejects(pack({...good,...t}))
 const {body,code}=await pack(good)
 assert.deepEqual((await box.unpack(body,code)).task,good)
 for(const k of Object.keys(body)){
  const changed={...body,[k]:(body[k].startsWith('a')?'b':'a')+body[k].slice(1)}
  await assert.rejects(box.unpack(changed,code))
 }
 const state={network:{[body.id]:{...body,until:1000}}}
 net.sweep(state,999);assert(state.network[body.id].sealed)
 net.sweep(state,1000);assert(!state.network[body.id].sealed)
 net.sweep(state,87400);assert.deepEqual(state.network,{})
 console.log('PASS all encrypted fields bound, unsupported tasks rejected, active-store expiry and purge')
})()
