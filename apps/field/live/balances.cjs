'use strict'
// Read-only evidence. Never use the whole contract balance as the balance of one order.
const assert=require('node:assert/strict'),life=require('./release.cjs')
const rest='https://beta-hub-1317.explorer-testnet.me',rpc='https://beta-hub-26657.explorer-testnet.me'
const roles=['buyer','runner','author','contract']
const digits=n=>typeof n==='string'&&/^(0|[1-9]\d{0,77})$/.test(n)
async function snapshot(c,read=life.get){
 assert.equal(c.chain,'mechain_400-1')
 const addresses=Object.fromEntries(roles.map(k=>[k,c[k]]))
 for(const a of Object.values(addresses))assert.match(a,/^me1[023456789acdefghjklmnpqrstuvwxyz]{38,58}$/)
 assert.equal(new Set(Object.values(addresses)).size,roles.length)
 const head=async()=>{
  const [{block:{header:h}},{result:node}]=await Promise.all([read(rest+'/cosmos/base/tendermint/v1beta1/blocks/latest'),read(rpc+'/status')])
  assert(h.chain_id===c.chain&&node.node_info.network===c.chain&&node.sync_info.catching_up===false)
  assert(digits(h.height)&&BigInt(h.height)>0n&&Math.abs(Date.now()-Date.parse(h.time))<30000)
  return h
 }
 for(let i=0;i<3;i++){
  const h=await head()
  const balances=Object.fromEntries(await Promise.all(roles.map(async role=>{
   const data=await read(rest+'/cosmos/bank/v1beta1/balances/'+addresses[role]+'/by_denom?denom=umec')
   assert(data.balance?.denom==='umec'&&digits(data.balance.amount))
   return [role,data.balance.amount]
  })))
  const after=await head()
  if(h.height===after.height&&h.time===after.time)return {chain:c.chain,version:c.version,addresses,denom:'umec',height:h.height,at:h.time,balances}
 }
 throw Error('No stable balance snapshot')
}
function compare(before,after,result){
 assert(before.chain===result.chain&&after.chain===result.chain&&result.chain==='mechain_400-1')
 assert(before.version===result.version&&after.version===result.version)
 assert(before.denom==='umec'&&after.denom==='umec'&&result.denom==='umec')
 assert.deepEqual(before.addresses,after.addresses)
 for(const role of ['buyer','author','contract'])assert.equal(before.addresses[role],result[role])
 const {steps}=result
 assert(['buy,claim,deliver,accept','buy,buy,claim,deliver,accept,refund'].includes(steps.map(s=>s.action).join()))
 assert(BigInt(before.height)<BigInt(steps[0].height)&&BigInt(after.height)>=BigInt(steps.at(-1).height))
 const p=BigInt(result.price)
 const fees={buyer:0n,runner:0n,author:0n,contract:0n}
 for(const step of steps){
  const role=['deliver','claim'].includes(step.action)?'runner':'buyer'
  for(const fee of step.fee)if(fee.denom==='umec'){
   assert(digits(fee.amount));fees[role]+=BigInt(fee.amount)
  }
 }
 const changes={buyer:-p,runner:0n,author:p,contract:0n}
 const deltas=roles.map(role=>{
  assert(digits(before.balances[role])&&digits(after.balances[role]))
  const actual=BigInt(after.balances[role])-BigInt(before.balances[role])
  const expected=changes[role]-fees[role]
  return {role,serviceDelta:String(changes[role]),assumedSignerFee:String(fees[role]),expected:String(expected),observed:String(actual),matches:actual===expected}
 })
 return {mode:result.mode,denom:'umec',start:before.height,end:after.height,consistent:deltas.every(x=>x.matches),deltas}
}
module.exports={snapshot,compare}
