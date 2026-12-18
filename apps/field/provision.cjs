'use strict'
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
const bridge=require('./ops/me.cjs')
const base='https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1'
const sum=x=>crypto.createHash('sha256').update(x).digest('hex')
async function read(url){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(9000)})
 assert(r.ok);return r.json()
}
function artifact(dir){
 const log=JSON.parse(fs.readFileSync(path.join(dir,'build.json'),'utf8'))
 const bytes=fs.readFileSync(path.join(dir,'praxis_escrow.wasm'))
 assert(log.passed===true&&['test','build','abi','vm'].every(name=>log.steps.some(s=>s.name===name&&s.ok===true)))
 assert.equal(sum(bytes),log['praxis_escrow.wasm'])
 assert.equal(sum(fs.readFileSync(path.join(dir,'Cargo.lock'))),log['Cargo.lock'])
 assert(WebAssembly.validate(bytes))
 const api=WebAssembly.Module.exports(new WebAssembly.Module(bytes))
 for(const name of ['instantiate','execute','query'])assert(api.some(x=>x.name===name&&x.kind==='function'))
 return bytes
}
async function connect(openWallet,SDK=require('meta-earth-js-sdk').MetaEarthSDK){
 const sdk=new SDK({config:{network:'testnet',debug:false}})
 await sdk.initialize()
 const address=await openWallet(sdk.wallet)
 assert.match(address,/^me1[023456789acdefghjklmnpqrstuvwxyz]{38}$/)
 return {address,chainId:bridge.chain,sdk}
}
async function intent(cfg,stage,get=read){
 const c=structuredClone(cfg)
 assert.equal(c.chain,bridge.chain)
 for(const k of ['author','reviewer','runner','buyer'])assert.match(c[k],/^me1[023456789acdefghjklmnpqrstuvwxyz]{38}$/)
 assert.equal(new Set([c.author,c.reviewer,c.runner,c.buyer]).size,4)
 assert.match(c.wasm,/^[0-9a-f]{64}$/)
 const [status,params]=await Promise.all([get('https://beta-hub-26657.explorer-testnet.me/status'),get(base+'/codes/params')])
 assert.equal(status.result.node_info.network,bridge.chain)
 assert.equal(status.result.sync_info.catching_up,false)
 assert(Math.abs(Date.now()-Date.parse(status.result.sync_info.latest_block_time))<30000)
 const common={chain:bridge.chain,stage,sender:c.author,wasm:c.wasm}
 if(stage==='store'){
  assert.equal(params.params.code_upload_access.permission,'Everybody')
  return common
 }
 assert.equal(stage,'instantiate')
 assert.equal(params.params.instantiate_default_permission,'Everybody')
 assert(Number.isSafeInteger(c.codeId)&&c.codeId>0)
 const code=(await get(base+'/code/'+c.codeId)).code_info
 assert.equal(String(code.code_id),String(c.codeId))
 const hash=code.data_hash
 assert.equal(/^[a-fA-F0-9]{64}$/.test(hash)?hash.toLowerCase():Buffer.from(hash,'base64').toString('hex'),c.wasm)
 return {...common,codeId:c.codeId,initMsg:{reviewer:c.reviewer},label:'Praxis-'+c.wasm.slice(0,12),funds:[]}
}
async function send(cfg,approved,wallet,dir,records,get=read,customJournal){
 const stage=approved.stage
 const args=await intent(cfg,stage,get)
 assert.deepEqual(args,approved)
 assert.equal(wallet.chainId,bridge.chain);assert.equal(wallet.address,args.sender)
 const wasm=artifact(dir);assert.equal(sum(wasm),args.wasm)
 const key=sum(JSON.stringify(args))
 const journal=customJournal||bridge.journal(records)
 journal.reserve(key,args)
 const sdk=wallet.sdk.contract
 const {sender,codeId,initMsg,label,funds}=args
 const result=stage==='store'?await sdk.storeCode({sender,wasmByteCode:wasm,layer:'wasm'}):
  await sdk.deployContract({sender,codeId,initMsg,label,funds,layer:'wasm'})
 assert.match(result,/^[0-9a-fA-F]{64}$/)
 const record={...args,txHash:result.toUpperCase(),status:'AWAIT_CHAIN_CONFIRMATION'}
 journal.record(key,record)
 return record
}
async function verifyContract(c,get=read){
 await intent(c,'instantiate',get)
 assert.match(c.contract,/^me1[023456789acdefghjklmnpqrstuvwxyz]{38,58}$/)
 const url=base+'/contract/'+c.contract
 const info=(await get(url)).contract_info
 assert.equal(String(info.code_id),String(c.codeId));assert.equal(info.creator,c.author)
 assert(!info.admin)
 const result=(await get(url+'/smart/'+encodeURIComponent(Buffer.from('{"config":{}}').toString('base64')))).data
 assert.deepEqual(result,{reviewer:c.reviewer,denom:'umec',deliver_seconds:900,review_seconds:600})
 return {chain:c.chain,contract:c.contract,config:result,codeId:c.codeId,wasm:c.wasm}
}
module.exports={artifact,connect,intent,send,verifyContract}

