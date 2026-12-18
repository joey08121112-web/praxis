'use strict'
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os')
const b=require('./me.cjs'),v=require('../contract/me-messages.json'),q=require('./qwen.cjs')
const [pub,att,buy,claim,deliver,accept]=v.success,[buy2,refund]=v.timeout
const txs=[buy,buy2,claim,deliver,accept,refund],report=deliver.msg.deliver.report
const c={chain:b.chain,...v.context,...pub.msg.publish,evidence:att.msg.attest.evidence,wasm:'d'.repeat(64),orders:[buy,buy2].map(t=>({id:t.msg.buy.id,task:t.msg.buy.items[0].task}))}
const ns=()=>BigInt(Date.now())*1000000n
let step=0,wrongNetwork=false,expired=false,price='1000000',sent=0
async function read(url){
 if(url.endsWith('/status'))return {result:{node_info:{network:wrongNetwork?'other':b.chain},sync_info:{catching_up:false}}}
 if(url.endsWith('/latest'))return {block:{header:{chain_id:b.chain,time:new Date().toISOString()}}}
 if(url.endsWith(c.contract))return {contract_info:{code_id:'42'}}
 if(url.endsWith('/code/42'))return {code_info:{data_hash:c.wasm}}
 if(url.includes('/smart/')){
  const m=JSON.parse(Buffer.from(decodeURIComponent(url.split('/smart/')[1]),'base64'))
  if(m.config)return {data:v.queries[0].response}
  if(m.offer)return {data:{...v.queries[1].response,price,expires:String(ns()+180000000000n)}}
  const o=structuredClone(v.queries[step===5?2:step].response)
  if(step===5){o.id=c.orders[1].id;o.rows[0].pick.task=c.orders[1].task}
  o.deadline=String(ns()+(expired?-1n:1n)*20000000000n)
  return {data:o}
 }
 throw Error('index unavailable')
}
;(async()=>{
 for(const [i,t] of txs.entries()){
  step=i;expired=i===5
  const p=b.plan(c,i,t.msg.buy?.valid_until,report)
  for(const k of ['sender','msg','funds'])assert.deepEqual(p[k],t[k])
  const live=await b.prepare(c,i,report,read)
  if(i>1)assert.deepEqual(live.plan,p)
 }
 console.log('PASS 6 contract messages and order state gates')
 expired=false;await assert.rejects(b.prepare(c,5,report,read))
 step=0;wrongNetwork=true;await assert.rejects(b.prepare(c,0,null,read));wrongNetwork=false
 price='2';await assert.rejects(b.prepare(c,0,null,read));price='1000000'
 await assert.rejects(b.prepare({...c,wasm:'e'.repeat(64)},0,null,read))
 await assert.rejects(b.prepare({...c,runner:c.buyer},0,null,read))
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'praxis-me-'))
 try{
  const j=b.journal(dir),wallet={chainId:b.chain,address:c.buyer,sdk:{contract:{executeContract:async args=>{
   assert.equal(args.layer,'wasm');assert.equal(args.contractAddress,c.contract);sent++;return buy.txHash
  }}}}
  const approved=await b.prepare(c,0,null,read)
  const bad=structuredClone(approved);bad.plan.funds[0].amount='2'
  await assert.rejects(b.submit(c,0,bad,wallet,j,read))
  await assert.rejects(b.submit(c,0,approved,{...wallet,chainId:'other'},j,read))
  assert.equal(sent,0)
  await assert.rejects(b.submit(c,0,approved,wallet,j,read),/index unavailable/)
  assert.equal(fs.readdirSync(dir).length,2)
  await assert.rejects(b.submit(c,0,approved,wallet,j,read),/EEXIST/)
  assert.equal(sent,1)
  const bytes=Buffer.from('synthetic-transaction'),hash=require('crypto').createHash('sha256').update(bytes).digest('hex').toUpperCase()
  let broadcast=false
  const second=await b.prepare(c,1,null,read)
  const {sender,msg,funds,contract,id}=second.plan
  const indexed=async url=>{
   if(!broadcast)return read(url)
   if(url.endsWith('/latest'))return {block:{header:{chain_id:b.chain,height:'9'}}}
   if(url.includes('/tx?'))return {result:{hash,tx:bytes.toString('base64'),height:'9',tx_result:{code:0}}}
   if(url.includes('/txs/')){
    const ev=(type,data)=>({type,attributes:Object.entries(data).map(([key,value])=>({key,value}))})
    return {tx_response:{txhash:hash,height:'9',code:0,events:[ev('wasm',{_contract_address:contract,id,action:'buy'}),ev('transfer',{sender,recipient:contract,amount:'1000000umec'})]},
      tx:{body:{messages:[{'@type':'/cosmwasm.wasm.v1.MsgExecuteContract',sender,contract,msg,funds}]}}}
   }
   if(url.includes('/smart/'))return {data:{id,buyer:c.buyer,total:'1000000',state:'escrow',closed_at:null,rows:[{pick:msg.buy.items[0],runner:c.runner,claimed:false,report:null}]}}
   return read(url)
  }
  wallet.sdk.contract.executeContract=async()=>{broadcast=true;return hash}
  assert.equal((await b.submit(c,1,second,wallet,j,indexed)).state.state,'escrow')
  console.log('PASS mock SDK to RPC + REST escrow confirmation')
 }finally{for(const f of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,f));fs.rmdirSync(dir)}
 console.log('PASS wrong chain/price/hash/roles, early refund, replay and uncertain receipt')
 process.env.DASHSCOPE_API_KEY='synthetic-only'
 let n=0
 const out=await q.run(async()=>{n++;return {clone(){return this},status:200,ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(n===3?{}:{lookupIndex:1,retryIndex:2,cap:n})},finish_reason:'stop'}]})}})
 assert.deepEqual(out.slice(0,2).map(x=>x.reason),['PASS','PASS'])
 assert.equal(out[2].reason,'PASS')
 assert.equal((await q.run(async()=>({status:401,ok:false}))).length,1)
 console.log('PASS synthetic Qwen 1/2, conflict blocked, auth fail-stop')
})()
