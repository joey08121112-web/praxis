'use strict'
const assert=require('node:assert/strict'), crypto=require('node:crypto')
const watch=require('../me-watch'),dual=require('../dual')
const chain='mechain_400-1',sec=1000000000n
const rpc='https://beta-hub-26657.explorer-testnet.me'
const rest='https://beta-hub-1317.explorer-testnet.me'
const actions=['buy','buy','claim','deliver','accept','refund']
const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex')
const hex=(v,n=64)=>assert(typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)&&!/^0+$/.test(v))
async function get(url){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(9000)})
 assert(r.ok);return r.json()
}
function validate(c){
 assert.equal(c.chain,chain)
 const roles=[c.contract,c.buyer,c.runner,c.author,c.reviewer]
 for(const v of roles)assert.match(v,/^me1[023456789acdefghjklmnpqrstuvwxyz]{38,58}$/)
 assert.equal(new Set(roles).size,5)
 for(const v of [c.version,c.terms,c.evidence,c.wasm])hex(v)
 assert(c.orders.length===2||c.link&&c.orders.length===1)
 for(const {id,task} of c.orders){hex(id,32);hex(task)}
 if(c.orders.length===1)return
 assert.notEqual(c.orders[0].id,c.orders[1].id)
 assert.notEqual(c.orders[0].task,c.orders[1].task)
}
function plan(c,i,until,report){
 const price=require('../amount.cjs')(c)
 validate(c);assert(Number.isInteger(i)&&actions[i])
 const {buyer,author,runner,version,contract}=c
 assert(i!==1||c.orders.length===2)
 const {id,task}=c.orders[(i===1||i===5)&&c.orders.length===2?1:0],action=actions[i]
 const sender=[2,3].includes(i)?runner:buyer
 if(i<2)assert.match(until,/^[1-9]\d{17,19}$/)
 if(i===3||i===4)hex(report)
 const payload=[
  {id,valid_until:until,items:[{author,version,task,amount:price}]},null,
  {id,buyer,line:0,version,task},{id,buyer,line:0,report},{id,reports:[report]},{id}
 ]
 return {chain,price,contract,buyer,author,runner,version,task,id,sender,msg:{[action]:payload[i===1?0:i]},
  funds:i<2?[{denom:'umec',amount:price}]:[],...([3,4].includes(i)?{report}:{})}
}
async function prepare(c,i,report,read=get){
 validate(c)
 const price=require('../amount.cjs')(c)
 const base=rest+'/cosmwasm/wasm/v1/contract/'+c.contract
 const smart=async msg=>(await read(base+'/smart/'+encodeURIComponent(Buffer.from(JSON.stringify(msg)).toString('base64')))).data
 const [node,latest,config,info]=await Promise.all([read(rpc+'/status'),read(rest+'/cosmos/base/tendermint/v1beta1/blocks/latest'),smart({config:{}}),read(base)])
 assert.equal(node.result.node_info.network,chain);assert.equal(node.result.sync_info.catching_up,false)
 const head=latest.block.header
 assert.equal(head.chain_id,chain)
 const now=Date.parse(head.time)
 assert(Math.abs(Date.now()-now)<30000)
 const ns=BigInt(now)*1000000n
 assert.deepEqual(config,{reviewer:c.reviewer,denom:'umec',deliver_seconds:900,review_seconds:600})
 const code=info.contract_info.code_id
 assert.match(code,/^[1-9]\d*$/)
 const data=(await read(rest+'/cosmwasm/wasm/v1/code/'+code)).code_info.data_hash
 assert.equal(/^[a-fA-F0-9]{64}$/.test(data)?data.toLowerCase():Buffer.from(data,'base64').toString('hex'),c.wasm)
 const p=plan(c,i,String(ns+90n*sec),report)
 const a=await smart({offer:{author:c.author,version:c.version}})
 if(i!==5)assert.equal(a.paused,false)
 if(i<2){
  assert.deepEqual(a,{author:c.author,version:c.version,terms:c.terms,price,runner:c.runner,mix:false,evidence:c.evidence,expires:a.expires,paused:false,retired:false})
  assert(BigInt(a.expires)>=BigInt(p.msg.buy.valid_until))
 }else{
  const o=await smart({order:{buyer:p.buyer,id:p.id}})
  assert.equal(o.id,p.id);assert.equal(o.buyer,p.buyer);assert.equal(o.total,price)
  assert.equal(o.state,[null,null,'escrow','running','review','escrow'][i])
  assert.equal(o.closed_at,null)
  assert.deepEqual(o.rows,[{pick:{author:p.author,version:p.version,task:p.task,amount:price},runner:p.runner,claimed:i===3||i===4,report:i===4?report:null}])
  assert(i===5?ns>=BigInt(o.deadline):ns<BigInt(o.deadline))
 }
 return {plan:p,approval:digest(p)}
}
// The caller owns the testnet-only wallet session and persists the intent before signing.
async function submit(c,i,approved,wallet,journal,read=get){
 c=structuredClone(c)
 const p=structuredClone(approved.plan)
 assert.equal(wallet.chainId,chain);assert.equal(wallet.address,p.sender)
 assert.equal(approved.approval,digest(p))
 const fresh=await prepare(c,i,p.report,read)
 if(i<2){
  const remaining=BigInt(p.msg.buy.valid_until)-BigInt(fresh.plan.msg.buy.valid_until)+90n*sec
  assert(remaining>=10n*sec&&remaining<=90n*sec)
  fresh.plan.msg.buy.valid_until=p.msg.buy.valid_until
 }
 assert.deepEqual(p,fresh.plan)
 const key=digest([chain,p.contract,p.buyer,p.id,actions[i]])
 await journal.reserve(key,p)
 assert.equal(wallet.chainId,chain);assert.equal(wallet.address,p.sender)
 const hash=await wallet.sdk.contract.executeContract({sender:p.sender,contractAddress:p.contract,msg:structuredClone(p.msg),funds:structuredClone(p.funds),layer:'wasm'})
 assert.match(hash,/^[a-fA-F0-9]{64}$/)
 const record={...p,txHash:hash.toUpperCase()}
 await journal.record(key,record)
 return {record,state:await watch(record,p.contract,read)}
}
function journal(dir){
 const fs=require('node:fs'),path=require('node:path')
 fs.mkdirSync(dir,{recursive:true})
 const write=(file,x)=>fs.writeFileSync(path.join(dir,file),JSON.stringify(x,null,2),{flag:'wx',mode:0o600,flush:true})
 return {reserve:(key,p)=>write(key+'.intent.json',p),record:(key,p)=>write(key+'.tx.json',p)}
}
async function reconcile(c,records,read){
 validate(c);const indices=c.orders.length===1?[0,2,3,4]:[0,1,2,3,4,5]
 assert.equal(records.length,indices.length)
 for(const [i,r] of records.entries()){
  const {txHash,...p}=r
  assert.deepEqual(p,plan(c,indices[i],p.msg.buy?.valid_until,p.report))
 }
 return dual(records,c.contract,read)
}
module.exports={plan,prepare,submit,journal,reconcile,chain}
if(require.main===module)(async()=>{
 const [op,file,arg,report]=process.argv.slice(2)
 const load=f=>JSON.parse(require('fs').readFileSync(f,'utf8').replace(/^\uFEFF/,''))
 const c=load(file)
 assert(['prepare','reconcile'].includes(op))
 console.log(JSON.stringify(op==='prepare'?await prepare(c,Number(arg),report):await reconcile(c,load(arg)),null,2))
})().catch(e=>{console.error('UNCONFIRMED',e.cause?.code||e.code||'invalid input or chain state');process.exitCode=1})

