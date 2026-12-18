'use strict'
const m=require('./contract/me-messages.json'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const {contract,buyer,author,runner,chainId:chain}=m.context
function event(type,obj){return {type,attributes:Object.entries(obj).map(([key,value])=>({key,value}))}}
const steps=[m.success[2],m.timeout[0],m.success[3],m.success[4],m.success[5],m.timeout[1]]
const plans=steps.map((x,i)=>{
 const o=m.queries[[2,6,3,4,5,6][i]].response
 const {task,version}=o.rows[0].pick
 return {chain,contract,buyer,author,runner,id:o.id,task,version,report:o.rows[0].report,txHash:crypto.createHash('sha256').update('tx'+i).digest('hex').toUpperCase(),msg:x.msg,sender:x.sender,funds:x.funds}
})
const read=async url=>{
 if(url.endsWith('/status'))return {result:{node_info:{network:chain},sync_info:{catching_up:false}}}
 if(url.endsWith('/latest'))return {block:{header:{chain_id:chain,height:'106'}}}
 if(url.includes('/blocks/')){
  const height=url.split('/').pop()
  return {block:{header:{chain_id:chain,height,time:new Date(Number(BigInt(steps[+height-100].blockTimeNs)/1000000n)).toISOString()}}}
 }
 if(url.includes('/smart/')){
  const q=JSON.parse(Buffer.from(decodeURIComponent(url.split('/smart/')[1]),'base64').toString())
  return {data:m.queries[q.order.id===plans[0].id?5:6].response}
 }
 const i=plans.findIndex(p=>url.endsWith(p.txHash)),p=plans[i],height=String(100+i),hash=p.txHash
 if(url.includes('/tx?'))return {result:{height,hash,tx_result:{code:0},tx:Buffer.from('tx'+i).toString('base64')}}
 const action=Object.keys(p.msg)[0]
 const events=[event('wasm',{_contract_address:contract,id:p.id,action}),event('transfer',{sender:action==='buy'?buyer:contract,recipient:action==='buy'?contract:action==='accept'?author:buyer,amount:'1000000umec'})]
 return {tx_response:{txhash:hash,height,code:0,events},tx:{auth_info:{fee:{amount:[]}},body:{messages:[{'@type':'/cosmwasm.wasm.v1.MsgExecuteContract',sender:p.sender,msg:p.msg,funds:p.funds,contract}]}}}
}
module.exports=async()=>{
 const reconcile=require('./dual')
 const report=await reconcile(plans,contract,read)
 assert.equal(report.mode,'fixture')
 assert.equal(report.steps.at(-1).derivedOrderEscrow,'0')
 for(const mutate of [p=>p[3].report='0'.repeat(64),p=>p[1].txHash=p[0].txHash,p=>p[5].buyer=author,p=>p.reverse(),p=>p[0].msg.buy.valid_until='1797300140000000001',p=>p[0].msg.buy.valid_until='1797300020000000000']){
  const bad=structuredClone(plans);mutate(bad)
  await assert.rejects(reconcile(bad,contract,read))
 }
 await assert.rejects(reconcile(plans,contract,async u=>{const r=await read(u);if(u.endsWith('/blocks/105'))r.block.header.time=new Date(Number(BigInt(steps[1].blockTimeNs)/1000000n)+899000).toISOString();return r}))
 await assert.rejects(reconcile(plans,contract,async u=>{const r=await read(u);if(u.endsWith('/status'))r.result.sync_info.catching_up=true;return r}))
 console.log('PASS six-step fixture reconciliation, tamper, duplicate, wrong signer, order and early refund')
}
if(require.main===module)module.exports().catch(e=>{console.error(e);process.exitCode=1})
