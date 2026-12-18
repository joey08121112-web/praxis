'use strict'
const assert=require('node:assert/strict')
const bank=require('./live/balances.cjs')
const c={...require('./contract/me-messages.json').context,version:'4'.repeat(64),chain:'mechain_400-1'}
let height=17
const now=new Date().toISOString()
const funds={buyer:'7000000',author:'10000',runner:'13000',contract:'9000'}
const mock=async url=>{
 if(url.endsWith('/latest'))return {block:{header:{height:String(height),time:now,chain_id:c.chain}}}
 if(url.endsWith('/status'))return {result:{node_info:{network:c.chain},sync_info:{catching_up:false}}}
 const role=Object.keys(funds).find(k=>url.endsWith(c[k]+'/by_denom?denom=umec'))
 assert(role)
 return {balance:{amount:funds[role],denom:'umec'}}
}
;(async()=>{
 const start=await bank.snapshot(c,mock)
 const tx={...c,mode:'fixture',price:'1000000',denom:'umec',steps:['buy','buy','claim','deliver','accept','refund'].map((action,i)=>({height:String(18+i),action,fee:[{amount:'313',denom:'umec'}]}))}
 height=24
 Object.assign(funds,{buyer:'5998748',runner:'12374',author:'1010000'})
 const end=await bank.snapshot(c,mock)
 const result=bank.compare(start,end,tx);assert(result.consistent)
 assert.equal(result.deltas.find(d=>d.role==='buyer').assumedSignerFee,'1252')
 assert.equal(result.deltas.find(d=>d.role==='contract').observed,'0')
 end.balances.author='1010001'
 assert.equal(bank.compare(start,end,tx).consistent,false)
 assert.throws(()=>bank.compare(start,{...end,height:'22'},tx))
 await assert.rejects(bank.snapshot(c,async url=>{
  const data=await mock(url)
  if(data.balance)data.balance.denom='not-umec'
  return data
 }))
 await assert.rejects(bank.snapshot(c,async url=>{if(url.endsWith('/latest'))height++;return mock(url)}))
 console.log('PASS umec buyer, author, runner and escrow deltas. Fee split, unrelated transfer, wrong denomination, unstable blocks')
})()
