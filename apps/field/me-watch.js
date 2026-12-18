'use strict'
// Read only. Match one already signed transaction against its expected order.
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const rest='https://beta-hub-1317.explorer-testnet.me',rpc='https://beta-hub-26657.explorer-testnet.me'
const chain='mechain_400-1'
async function get(url){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(9000)})
 assert(r.ok);return r.json()
}
function hasEvent(events,type,attrs){
 return events.some(e=>e.type===type&&Object.entries(attrs).every(([k,v])=>e.attributes.some(a=>a.key===k&&a.value===v)))
}
async function watch(plan,contract,read=get,terminal){
 const {txHash:hash,sender,msg,funds,buyer,id,version,author,runner,task}=plan
 assert.equal(plan.chain,chain);assert.equal(plan.contract,contract)
 assert.match(contract,/^me1[023456789acdefghjklmnpqrstuvwxyz]{6,87}$/)
 assert.match(hash,/^[A-F0-9]{64}$/);assert.match(id,/^[a-f0-9]{32}$/)
 for(const addr of [buyer,author,runner])assert.match(addr,/^me1[023456789acdefghjklmnpqrstuvwxyz]{6,87}$/)
 assert.equal(new Set([buyer,author,runner]).size,3)
 for(const x of [version,task])assert.match(x,/^[a-f0-9]{64}$/)
 const action=Object.keys(msg).join()
 const states={buy:'escrow',claim:'running',deliver:'review',accept:'settled',refund:'refunded'}
 assert(Object.hasOwn(states,action));assert.equal(msg[action].id,id)
 assert.equal(sender,['claim','deliver'].includes(action)?runner:buyer)
 const price=require('./amount.cjs')(plan),pick={author,version,task,amount:price}
 assert.deepEqual(funds,action==='buy'?[{amount:price,denom:'umec'}]:[])
 if(action==='buy')assert.deepEqual(msg.buy,{id,valid_until:msg.buy.valid_until,items:[pick]})
 if(action==='refund')assert.deepEqual(msg.refund,{id})
 if(action==='claim')assert.deepEqual(msg.claim,{id,buyer,line:0,version,task})
 if(action==='deliver')assert.deepEqual(msg.deliver,{id,buyer,line:0,report:plan.report})
 if(action==='accept')assert.deepEqual(msg.accept,{id,reports:[plan.report]})
 if(['deliver','accept'].includes(action))assert.match(plan.report,/^[a-f0-9]{64}$/)
 const [status,index,raw,latest]=await Promise.all([read(rpc+'/status'),read(rest+'/cosmos/tx/v1beta1/txs/'+hash),read(rpc+'/tx?hash=0x'+hash),read(rest+'/cosmos/base/tendermint/v1beta1/blocks/latest')])
 assert.equal(status.result.node_info.network,chain);assert.equal(status.result.sync_info.catching_up,false);assert.equal(latest.block.header.chain_id,chain)
 const r=raw.result,x=index.tx_response
 assert.equal(x.txhash,hash);assert.equal(r.hash,hash)
 assert.equal(crypto.createHash('sha256').update(Buffer.from(r.tx,'base64')).digest('hex').toUpperCase(),hash)
 assert.equal(r.tx_result.code,0);assert.equal(x.code,0)
 assert.equal(r.height,x.height);assert(BigInt(x.height)>0n&&BigInt(latest.block.header.height)>=BigInt(x.height))
 const messages=index.tx.body.messages
 assert.equal(messages.length,1)
 const m=messages[0]
 assert.equal(m['@type'],'/cosmwasm.wasm.v1.MsgExecuteContract')
 assert.equal(m.contract,contract);assert.equal(m.sender,sender);assert.deepEqual(m.funds,funds)
 assert.deepEqual(typeof m.msg==='string'?JSON.parse(Buffer.from(m.msg,'base64').toString()):m.msg,msg)
 assert(hasEvent(x.events,'wasm',{_contract_address:contract,id,action}))
 if(['buy','accept','refund'].includes(action)){
  const from=action==='buy'?buyer:contract,to=action==='buy'?contract:action==='accept'?author:buyer
  assert(hasEvent(x.events,'transfer',{sender:from,recipient:to,amount:price+'umec'}))
 }
 const q=encodeURIComponent(Buffer.from(JSON.stringify({order:{buyer,id}})).toString('base64'))
 const {data:o}=await read(rest+'/cosmwasm/wasm/v1/contract/'+contract+'/smart/'+q)
 if(terminal){
  assert((terminal.history?['escrow','running','review','settled','refunded']:['settled','refunded']).includes(terminal.final))
  if(terminal.history){
   assert.equal(o.closed_at!==null,['settled','refunded'].includes(terminal.final))
   if(action==='accept')assert.equal(terminal.final,'settled')
   if(action==='refund')assert.equal(terminal.final,'refunded')
   if(['deliver','accept'].includes(action))assert.equal(terminal.report,plan.report)
  }
  assert.equal(o.state,terminal.final);assert.equal(o.buyer,buyer);assert.equal(o.id,id);assert.equal(o.total,price)
  assert.equal(o.rows.length,1);assert.deepEqual(o.rows[0].pick,pick);assert.equal(o.rows[0].runner,runner)
  assert.equal(o.rows[0].claimed,terminal.history?terminal.claimed:terminal.final==='settled')
  assert.equal(o.rows[0].report,terminal.report)
  const block=await read(rest+'/cosmos/base/tendermint/v1beta1/blocks/'+x.height)
  const header=block.block.header
  assert.equal(header.height,x.height);assert.equal(header.chain_id,chain)
  const fee=index.tx.auth_info.fee
  assert(Array.isArray(fee.amount)&&fee.amount.every(v=>typeof v.denom==='string'&&/^[0-9]+$/.test(v.amount)))
  return {id,hash,action,height:x.height,blockTime:header.time,fee:fee.amount,state:o.state,deadline:o.deadline,closed:o.closed_at}
 }

 assert.equal(o.state,states[action]);assert.equal(o.buyer,buyer);assert.equal(o.id,id);assert.equal(o.total,price)
 assert.equal(o.rows.length,1);const row=o.rows[0]
 assert.equal(row.runner,runner);assert.deepEqual(row.pick,pick)
 if(action!=='refund')assert.equal(row.claimed,action!=='buy')
 if(['deliver','accept'].includes(action))assert.equal(row.report,plan.report)
 if(['buy','claim'].includes(action))assert.equal(row.report,null)
 assert.equal(o.closed_at!==null,['accept','refund'].includes(action))
 const coins=index.tx.auth_info?.fee?.amount
 const fee=Array.isArray(coins)&&coins.every(v=>typeof v.denom==='string'&&typeof v.amount==='string'&&/^[0-9]+$/.test(v.amount))?coins.map(({denom,amount})=>({denom,amount})):null
 return {chain,contract,id,hash,action,height:x.height,state:o.state,fee,price}
}
module.exports=watch
if(require.main===module)(async()=>{
 const f=process.argv[2],fs=require('node:fs')
 if(!f||fs.statSync(f).size>32768)throw Error()
 console.log(JSON.stringify(await watch(JSON.parse(fs.readFileSync(f,'utf8')),process.env.PRAXIS_ME_CONTRACT)))
})().catch(e=>{console.error('UNCONFIRMED',e.cause?.code||e.code||'invalid evidence');process.exitCode=1})