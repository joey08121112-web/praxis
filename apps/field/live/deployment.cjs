'use strict'
const assert=require('node:assert/strict'),{createHash}=require('node:crypto')
const life=require('./release.cjs'),{chain}=require('../ops/me.cjs')
async function verifyDeployment(r,c,op,expected,read=life.get){
 assert(['store','instantiate'].includes(op));assert.equal(r.stage,op)
 assert.equal(r.chain,chain);assert.equal(c.chain,chain);assert.equal(r.sender,c.author);assert.equal(r.wasm,c.wasm)
 const h=r.txHash;assert.match(h,/^[0-9A-F]{64}$/)
 await life.head(read)
 const [raw,tx]=await Promise.all([read('https://beta-hub-26657.explorer-testnet.me/tx?hash=0x'+h),read('https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/'+h)])
 const a=raw.result,t=tx.tx_response
 assert.equal(a.hash,h);assert.equal(t.txhash,h)
 assert.equal(createHash('sha256').update(Buffer.from(a.tx,'base64')).digest('hex').toUpperCase(),h)
 assert.equal(a.tx_result.code,0);assert.equal(t.code,0);assert.equal(a.height,t.height);assert(BigInt(a.height)>0n)
 const ms=tx.tx.body.messages;assert.equal(ms.length,1)
 const m=ms[0];assert.equal(m.sender,c.author)
 const event=(type,key,value)=>assert(t.events.some(e=>e.type===type&&e.attributes.some(x=>x.key===key&&x.value===value)))
 if(op==='store'){
  assert.equal(m['@type'],'/cosmwasm.wasm.v1.MsgStoreCode')
  assert(Number.isSafeInteger(expected)&&expected>0)
  event('store_code','code_id',String(expected))
  let bytes=Buffer.from(m.wasm_byte_code,'base64')
  if(bytes[0]===31&&bytes[1]===139)bytes=require('node:zlib').gunzipSync(bytes,{maxOutputLength:16*1024*1024})
  assert.equal(createHash('sha256').update(bytes).digest('hex'),c.wasm)
 }else{
  assert.equal(m['@type'],'/cosmwasm.wasm.v1.MsgInstantiateContract')
  assert.equal(String(m.code_id),String(c.codeId));assert.equal(c.codeId,r.codeId)
  assert.equal(r.label,m.label);assert(!m.admin);assert.deepEqual(m.funds,[])
  assert.deepEqual(typeof m.msg==='string'?JSON.parse(Buffer.from(m.msg,'base64').toString()):m.msg,{reviewer:c.reviewer})
  event('instantiate','_contract_address',expected)
 }
 return {height:a.height,hash:h}
}
module.exports={verifyDeployment}
