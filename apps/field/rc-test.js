'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto')
const watch=require('./me-watch'),m=require('./contract/me-messages.json')
const {fragments,approvedSource}=require('./source'),extract=require('./extract')
const {terms}=require('./service'),{runAgent}=require('./agents'),handoff=require('./handoff')
function event(type,map){return {type,attributes:Object.entries(map).map(([key,value])=>({key,value}))}}
async function run(){
 const text=fs.readFileSync('SKILL.md','utf8')+'\nAI建议：可靠去重时最多重试两次。\n未授权：可靠去重时最多重试两次。\n不能可靠去重时，只查原请求。'
 const all=fragments(text)
 const chosen=all.filter(x=>x.includes('只查原请求')||x.includes('最多一次'))
 assert.equal(chosen.length,2);assert(!all.some(x=>x.includes('两次')))
 assert.equal(extract(approvedSource(text,chosen,'one-event',2).text).cap,1)
 assert.throws(()=>approvedSource(text,[],'one-event',2))
 assert.throws(()=>approvedSource(text,['fake'],'one-event',2))
 console.log('T01 PASS team SKILL.md, single event, duplicate sentences, excluded sources, explicit selection')
 const o={...require('./sample.json').order,state:'escrow',job:'not_started',closedAtNs:null}
 const data={mode:'claim',order:o,terms,termsHash:require('./core').digest('terms',terms),version:o.version}
 const agent=runAgent('seller',data)
 assert.equal(agent.taskHash,o.taskHash)
 for(const patch of [{runner:'bad'},{state:'running'},{amount:'1'},{paused:true},{deadlineNs:'0'}])
  assert.throws(()=>runAgent('seller',{...data,order:{...o,...patch}}))
 const args=[o.orderId,o.version,o.taskHash,o.buyer,terms]
 const claimed={...o,state:'running',job:'awaiting_input'}
 handoff.claimed(claimed,...args)
 for(const patch of [{runner:'bad'},{taskHash:'bad'},{claimTx:''},{buyer:'bad'},{orderId:'bad'}])assert.throws(()=>handoff.claimed({...claimed,...patch},...args))
 console.log('T05 PASS separate seller process and buyer release gate, ten invalid handoffs blocked')
 const {contract,buyer,runner,author,chainId:chain}=m.context
 for(const [i,action] of ['buy','claim','deliver','accept','refund'].entries()){
  const tx=action==='refund'?m.timeout[1]:m.success[i+2]
  const order=m.queries[i+2].response
  const {id}=order,{task,version}=order.rows[0].pick
  const bytes=Buffer.from('fixture-'+action),hash=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase()
  const plan={chain,contract,buyer,author,runner,id,task,version,txHash:hash,msg:tx.msg,sender:tx.sender,funds:tx.funds,report:order.rows[0].report}
  const events=[event('wasm',{_contract_address:contract,id,action}),event('transfer',{sender:action==='buy'?buyer:contract,recipient:action==='buy'?contract:action==='accept'?author:buyer,amount:'1000000umec'})]
  const index={tx_response:{code:0,height:'11',txhash:hash,events},tx:{body:{messages:[{'@type':'/cosmwasm.wasm.v1.MsgExecuteContract',contract,sender:tx.sender,msg:tx.msg,funds:tx.funds}]}}}
  const read=async url=>url.endsWith('/status')?{result:{node_info:{network:chain},sync_info:{catching_up:false}}}:url.endsWith('/latest')?{block:{header:{chain_id:chain,height:'12'}}}:url.includes('/tx?')?{result:{hash,tx:bytes.toString('base64'),height:'11',tx_result:{code:0}}}:url.includes('/smart/')?{data:order}:index
  assert.equal((await watch(plan,contract,read)).action,action)
  await assert.rejects(watch(plan,contract,async()=>{throw Error('unavailable')}))
  for(const edit of [x=>x.tx_response.code=5,x=>x.tx_response.height='12',x=>x.tx_response.events=[],x=>x.tx.body.messages[0].sender='wrong',x=>x.tx.body.messages[0].funds=[{amount:'123'}]]){
   const bad=structuredClone(index);edit(bad)
   await assert.rejects(watch(plan,contract,u=>u.includes('/txs/')?bad:read(u)))
  }
 }
 console.log('T04-T08 PASS five simulated RPC/REST pairs and 30 mismatch or unavailable checks. No blockchain transaction.')
}
run().catch(e=>{console.error(e);process.exitCode=1})