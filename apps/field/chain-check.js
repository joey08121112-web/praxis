'use strict'
// Read-only CosmWasm state comparison. Never sends task contents, salt, or report.
const assert=require('node:assert/strict')
const {digest}=require('./core')
const chain='mechain_400-1',base='https://beta-hub-1317.explorer-testnet.me'
async function get(path){
 const response=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(9000)})
 assert(response.ok)
 return response.json()
}
async function compareChain(pack,env=process.env,read=get){
 const {order:o,terms:t,task,taskSalt,delivery:d}=pack
 const {PRAXIS_ME_CONTRACT:contract,PRAXIS_REVIEWER:reviewer}=env
 assert.equal(t.chainId,chain,'testnet receipt required')
 for(const addr of [contract,reviewer,o.author,o.buyer,o.runner])assert.match(addr,/^me1[023456789acdefghjklmnpqrstuvwxyz]{6,87}$/)
 assert.equal(t.contract,contract)
 assert.equal(t.author,o.author);assert.equal(t.runner,o.runner)
 assert.equal(t.price,o.amount);assert.equal(t.denom,'umec')
 assert(t.calls===1&&t.training===false&&t.resale===false&&t.mix===false)
 assert.match(o.version,/^[0-9a-f]{64}$/);assert.match(o.orderId,/^[0-9a-f]{32}$/)
 const binding={chainId:chain,contract,buyer:o.buyer,orderId:o.orderId,line:0,author:o.author,version:o.version,runner:o.runner}
 const termsHash=digest('terms',t)
 assert.equal(digest('input',{...binding,task},taskSalt),o.taskHash)
 assert.deepEqual(d.receipt,{...binding,taskHash:o.taskHash,claimTx:o.claimTx,templateHash:t.templateHash,termsHash,report:d.receipt.report})
 assert.equal(digest('report',d.receipt,d.reportSalt),o.reportHash)
 const latest=await read('/cosmos/base/tendermint/v1beta1/blocks/latest')
 assert.equal(latest.block.header.chain_id,chain)
 const query=async msg=>(await read('/cosmwasm/wasm/v1/contract/'+contract+'/smart/'+encodeURIComponent(Buffer.from(JSON.stringify(msg)).toString('base64')))).data
 const [config,offer,order]=await Promise.all([query({config:{}}),query({offer:{author:o.author,version:o.version}}),query({order:{buyer:o.buyer,id:o.orderId}})])
 assert.deepEqual(config,{reviewer,denom:'umec',deliver_seconds:900,review_seconds:600})
 assert.equal(offer.author,o.author);assert.equal(offer.version,o.version)
 assert.equal(offer.terms,termsHash);assert.equal(offer.runner,o.runner)
 assert.equal(offer.price,t.price);assert.equal(offer.mix,false)
 assert.match(offer.evidence,/^[a-f0-9]{64}$/)
 assert.equal(order.state,'settled');assert.equal(o.state,'settled')
 assert.equal(order.id,o.orderId);assert.equal(order.buyer,o.buyer)
 assert.equal(order.total,o.amount);assert.equal(order.closed_at,o.closedAtNs)
 assert.deepEqual(order.rows,[{pick:{author:o.author,version:o.version,task:o.taskHash,amount:o.amount},runner:o.runner,claimed:true,report:o.reportHash}])
 return {chain,contract,version:o.version,report:o.reportHash,paused:offer.paused,retired:offer.retired,evidence:offer.evidence}
}
module.exports=compareChain
if(require.main===module)(async()=>{
 const fs=require('node:fs'),file=process.argv[2]
 if(!file||fs.statSync(file).size>131072)throw Error('node chain-check.js receipt.json')
 console.log('REST STATE MATCH ONLY',await compareChain(JSON.parse(fs.readFileSync(file,'utf8'))))
})().catch(e=>{console.error('NO MATCH',e.cause?.code||e.code||'invalid receipt or connection');process.exitCode=1})