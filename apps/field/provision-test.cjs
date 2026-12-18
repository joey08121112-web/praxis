'use strict'
const assert=require('node:assert/strict'),p=require('./provision.cjs')
const v=require('./contract/me-messages.json')
const c={...v.context,chain:v.context.chainId,wasm:'a'.repeat(64),codeId:21}
const get=async url=>{
 if(url.endsWith('/status'))return {result:{node_info:{network:c.chain},sync_info:{catching_up:false,latest_block_time:new Date().toISOString()}}}
 if(url.endsWith('/params'))return {params:{code_upload_access:{permission:'Everybody'},instantiate_default_permission:'Everybody'}}
 if(url.endsWith('/code/21'))return {code_info:{code_id:'21',data_hash:Buffer.from(c.wasm,'hex').toString('base64')}}
 if(url.endsWith(c.contract))return {contract_info:{creator:c.author,code_id:'21'}}
 if(url.includes('/smart/'))return {data:v.queries[0].response}
 throw Error()
}
;(async()=>{
 class MockSDK{constructor(o){assert.equal(o.config.network,'testnet')}async initialize(){}}
 const w=await p.connect(()=>c.author,MockSDK)
 assert.equal(w.address,c.author)
 assert.equal((await p.intent(c,'store',get)).sender,c.author)
 const plan=await p.intent(c,'instantiate',get)
 assert.deepEqual(plan.initMsg,v.instantiate)
 await assert.rejects(p.intent({...c,chain:'mainnet'},'store',get))
 await assert.rejects(p.intent({...c,wasm:'b'.repeat(64)},'instantiate',get))
 await assert.rejects(p.intent({...c,runner:c.buyer},'store',get))
 await assert.rejects(p.send(c,{...plan,codeId:22},w,'','',get))
 await assert.rejects(p.send(c,plan,w,'nonexistent-dir','',get))
 assert.equal((await p.verifyContract(c,get)).codeId,21)
 console.log('PASS mock SDK initialization, intent, config query, fail-closed missing artifacts, wrong chain, code, hash and roles')
})()
