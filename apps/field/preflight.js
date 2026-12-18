'use strict'
// Read-only unless explicitly invoked with --qwen (one synthetic generation).
const {spawnSync}=require('node:child_process')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const rpc='https://beta-hub-26657.explorer-testnet.me'
const rest='https://beta-hub-1317.explorer-testnet.me'
const chain='mechain_400-1'
async function get(url){
 const r=await fetch(url,{signal:AbortSignal.timeout(9000),redirect:'error'})
 if(!r.ok)throw Error('HTTP '+r.status)
 return r.json()
}
async function probe(){
 const output={time:new Date().toISOString(),network:chain}
 for(const binary of ['rustc','cargo','rustup']){
  const p=spawnSync(binary,['--version'],{encoding:'utf8',windowsHide:true})
  output[binary]=p.status===0?p.stdout.trim():'unavailable'
 }
 async function run(name,fn){
  try{output[name]=await fn()}catch(e){output[name]={error:e.cause?.code||e.code||'failed'}}
 }
 await Promise.all([run('ME',async()=>{
  const r=(await get(rpc+'/status')).result
  assert.equal(r.node_info.network,chain)
  assert.equal(r.sync_info.catching_up,false)
  const h=r.sync_info.latest_block_height
  assert(BigInt(h)>0n)
  const latest=await get(rest+'/cosmos/base/tendermint/v1beta1/blocks/latest')
  assert.equal(latest.block.header.chain_id,chain)
  const params=await get(rest+'/cosmwasm/wasm/v1/codes/params')
  const addr=process.env.PRAXIS_ME_CONTRACT
  const info={height:h,wasm:!!params.params}
  if(addr){
   assert(/^me1[023456789acdefghjklmnpqrstuvwxyz]{6,87}$/.test(addr))
   const url=rest+'/cosmwasm/wasm/v1/contract/'+addr
   const data=(await get(url+'/smart/'+encodeURIComponent(Buffer.from('{"config":{}}').toString('base64')))).data
   assert.equal(data.denom,'umec');assert.equal(data.deliver_seconds,900);assert.equal(data.review_seconds,600)
   assert.equal(data.reviewer,process.env.PRAXIS_REVIEWER)
   info.configMatches=true
  }
  return info
 }),run('ollama',async()=>({models:(await get('http://127.0.0.1:11434/api/tags')).models.map(m=>m.name)}))])
 output.dashscopeConfigured=!!process.env.DASHSCOPE_API_KEY
 if(process.argv.includes('--qwen'))await run('qwen',async()=>{
  const d=await require('./draft')({consent:true,provider:'dashscope',excerpt:'无法可靠去重时先查状态。若能可靠去重最多补试两次。'})
  assert.equal(d.cap,2);return {verifiedExample:true}
 })
 console.log(JSON.stringify(output,null,2))
 if(output.ME.error||output.cargo==='unavailable'||output.qwen?.error)process.exitCode=1
}
probe()
