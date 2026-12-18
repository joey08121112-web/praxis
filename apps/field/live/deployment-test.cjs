'use strict'
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const {verifyDeployment}=require('./deployment.cjs')
const {context}=require('../contract/me-messages.json')
const data=Buffer.from('fixture module bytes, not a wasm build')
const sha=v=>crypto.createHash('sha256').update(v).digest('hex')
const c={...context,chain:context.chainId,wasm:sha(data),codeId:13}
const verify=async(stage,change={})=>{
 const store=stage==='store',expected=store?c.codeId:c.contract
 const msg={sender:c.author,...(store?{'@type':'/cosmwasm.wasm.v1.MsgStoreCode',wasm_byte_code:require('node:zlib').gzipSync(data).toString('base64')}:
  {'@type':'/cosmwasm.wasm.v1.MsgInstantiateContract',code_id:'13',label:'unit',funds:[],msg:{reviewer:c.reviewer}}),...change}
 const bytes=Buffer.from(JSON.stringify(msg)),h=sha(bytes).toUpperCase()
 const ev={type:store?'store_code':'instantiate',attributes:[{key:store?'code_id':'_contract_address',value:String(expected)}]}
 const read=async url=>{
  if(url.endsWith('/latest'))return {block:{header:{chain_id:c.chain,height:'4',time:new Date().toISOString()}}}
  if(url.endsWith('/status'))return {result:{node_info:{network:c.chain},sync_info:{catching_up:false}}}
  if(url.includes('tx?'))return {result:{tx:bytes.toString('base64'),hash:h,height:'2',tx_result:{code:0}}}
  if(url.includes('/txs/'))return {tx_response:{txhash:h,code:0,height:'2',events:[ev]},tx:{body:{messages:[msg]}}}
  throw Error()
 }
 const r={stage,sender:c.author,chain:c.chain,wasm:c.wasm,codeId:13,label:'unit',txHash:h}
 await assert.rejects(verifyDeployment(r,c,stage,store?77:c.author,read))
 return verifyDeployment(r,c,stage,expected,read)
}
;(async()=>{
 await verify('store');await verify('instantiate')
 await assert.rejects(verify('store',{sender:c.buyer}))
 await assert.rejects(verify('store',{wasm_byte_code:'AA=='}))
 await assert.rejects(verify('instantiate',{admin:c.author}))
 await assert.rejects(verify('instantiate',{code_id:'12'}))
 await assert.rejects(verify('instantiate',{msg:{reviewer:c.author}}))
 console.log('PASS synthetic store/instantiate receipt, gzip checksum, wrong creator, address, code ID, admin, reviewer')
})()
