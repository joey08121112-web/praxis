'use strict'
const assert=require('node:assert/strict'),E=require('./expert'),chain=require('./chain-check'),{digest}=require('./core')
async function run(){
 const members=['一','二'].map(x=>({text:'不能可靠去重时先回查。可靠去重时最多重试'+x+'次。',scope:'local-research',consent:true}))
 const [a,b]=members.map(m=>E.compile(m.text))
 const [x,y]=[a,b].map(E.profile)
 assert.deepEqual(E.compare(x,y).diffs,[40,41,42,43,44,45,46,47])
 assert.deepEqual(E.compare(x,x).diffs,[])
 for(const dedupe of [true,false,null])for(const limit of [0,1,2]){
  const result=E.council(members,E.task(dedupe,limit))
  assert.equal(result.action,dedupe===null?'ASK':!dedupe?'CHECK':limit?'RETRY':'STOP')
  assert.equal(result.maxExtra,dedupe&&limit?1:0)
  assert.equal(result.conflict,dedupe===true&&limit===2)
 }
 for(const change of [{consent:false},{scope:'sale'},{text:''},{text:members[0].text+members[1].text}]){
  assert.throws(()=>E.council([members[0],{...members[1],...change}],E.task(true,2)))
 }
 a.graph.retry.cap=2
 assert.throws(()=>E.walk(a,E.task(true,2)))
 console.log('PASS graph tamper, 8 divergent cases, 9 council inputs, missing consent and invalid sources')
 const p=structuredClone(require('./sample.json'))
 await assert.rejects(chain(p,{},()=>{throw Error('no network')}),/testnet receipt/)
 const {terms:t,order:o,delivery:d}=p
 const env={PRAXIS_ME_CONTRACT:t.contract,PRAXIS_REVIEWER:'me1'+'x'.repeat(38)}
 const r=d.receipt
 t.chainId=r.chainId='mechain_400-1'
 const {chainId,contract,buyer,orderId,line,author,version,runner}=r
 o.taskHash=r.taskHash=digest('input',{chainId,contract,buyer,orderId,line,author,version,runner,task:p.task},p.taskSalt)
 r.termsHash=digest('terms',t);o.reportHash=digest('report',r,d.reportSalt)
 const state={config:{reviewer:env.PRAXIS_REVIEWER,denom:'umec',deliver_seconds:900,review_seconds:600},
 offer:{author,version,terms:r.termsHash,runner,price:o.amount,mix:false,evidence:'b'.repeat(64),paused:false,retired:false},
 order:{state:'settled',id:orderId,buyer,total:o.amount,closed_at:o.closedAtNs,rows:[{pick:{author,version,task:o.taskHash,amount:o.amount},runner,claimed:true,report:o.reportHash}]}}
 function stub(s){return async path=>{
  if(path.endsWith('/latest'))return {block:{header:{chain_id:chainId}}}
  const msg=JSON.parse(Buffer.from(decodeURIComponent(path.split('/').pop()),'base64'))
  const key=Object.keys(msg)[0]
  assert.deepEqual(msg[key],{config:{},order:{buyer,id:orderId},offer:{author,version}}[key])
  return {data:s[key]}
 }}
 await chain(p,env,stub(state))
 for(const change of [s=>s.order.rows[0].report='bad',s=>s.offer.version='wrong',s=>s.config.reviewer=buyer,s=>s.order.rows.push({}),s=>s.order.state='refunded',s=>s.offer.mix=true]){
  const copy=structuredClone(state);change(copy);await assert.rejects(chain(p,env,stub(copy)))
 }
 console.log('PASS simulated CosmWasm responses, six mismatches and local receipts rejected (no network)')
}
run().catch(e=>{console.error(e);process.exitCode=1})