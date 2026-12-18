'use strict'
const assert=require('node:assert/strict')
const {chain}=require('../ops/me.cjs'),l=require('./release.cjs'),watch=require('../me-watch'),p=require('../provision.cjs')
async function refund(c,index,read=l.get){
 assert(index===0||index===1)
 await p.verifyContract(c,read)
 const price=require('../amount.cjs')(c)
 const {contract,buyer,author,runner,version}=c
 const {id,task}=c.orders[index]
 assert.match(id,/^[a-f0-9]{32}$/);l.hex(task)
 const [offer,o,now]=await Promise.all([l.query(c,{offer:{author,version}},read),l.query(c,{order:{buyer,id}},read),l.head(read)])
 l.verifyOffer(c,offer)
 assert.equal(o.buyer,buyer);assert.equal(o.id,id);assert.equal(o.total,price)
 assert.equal(o.closed_at,null);assert(['escrow','running','review'].includes(o.state))
 assert.equal(o.rows.length,1);assert.equal(o.rows[0].runner,runner)
 assert.deepEqual(o.rows[0].pick,{author,version,task,amount:price})
 const reason=offer.paused===true?'paused':now>=BigInt(o.deadline)?'expired':o.state==='review'?'reject':null
 assert(reason)
 return {reason,plan:{chain,price,contract,buyer,author,runner,version,task,id,sender:buyer,msg:{refund:{id}},funds:[]}}
}
async function send(c,index,approved,wallet,j,read=l.get){
 const fresh=await refund(c,index,read)
 assert.deepEqual(approved,fresh)
 const req=fresh.plan
 assert.equal(wallet.chainId,chain);assert.equal(wallet.address,c.buyer)
 const key=l.key([chain,c.contract,c.buyer,req.id,'refund'])
 await j.reserve(key,req)
 const hash=await wallet.sdk.contract.executeContract({sender:c.buyer,contractAddress:c.contract,msg:structuredClone(req.msg),funds:[],layer:'wasm'})
 assert.match(hash,/^[A-Fa-f0-9]{64}$/)
 const record={...req,txHash:hash.toUpperCase()}
 await j.record(key,record)
 return watch(record,c.contract,read)
}
module.exports={refund,send}
