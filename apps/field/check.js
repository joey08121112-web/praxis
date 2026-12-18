'use strict'
const assert=require('node:assert/strict')
const draft=require('./draft')
const {matches,defs,record,totals}=require('./journal')
const m=require('./contract/me-messages.json')
const {route,terms}=require('./service')
const {random}=require('./core')
async function test(){
 const fields={lookupQuote:'无法可靠去重时先查状态',retryQuote:'若能可靠去重最多补试两次',cap:2}
 const body={excerpt:fields.lookupQuote+'。'+fields.retryQuote,consent:true}
 const reply=value=>async()=>({ok:true,json:async()=>({message:{content:JSON.stringify(value)}})})
 assert.equal((await draft(body,reply(fields))).cap,2)
 for(const bad of [{...fields,cap:1},{...fields,lookupQuote:'虚构的句子'},null,{...fields,extra:true}])await assert.rejects(draft(body,reply(bad)))
 await assert.rejects(draft({...body,consent:false},reply(fields)))
 await assert.rejects(draft(body,async()=>{throw Error()}))
 console.log('PASS local model adapter with synthetic replies: consent, mismatch, false quote, extra field, unavailable')
 const core=require('./core')
 const task={operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe:false,retryLimit:2}
 assert.throws(()=>core.decide({...task,dedupe:null},1))
 assert.deepEqual(core.replay(task,core.decide(task,1),['lost','done'],'unavailable'),{submits:1,writes:1,lookups:0,outcome:'unknown'})
 const {score}=require('./score')
 const answers=['CHECK','STOP','RETRY1','CHECK','RETRY1','ASK']
 assert.equal(score(answers,1).hits,6)
 assert.equal(score(answers,2).hits,5)
 const secret=process.env.DASHSCOPE_API_KEY
 process.env.DASHSCOPE_API_KEY='fixture'
 try{
 const r=await draft({...body,provider:'dashscope'},async(url,options)=>{
  assert.equal(url,'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
  assert.equal(JSON.parse(options.body).model,'qwen-plus')
  return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(fields)}}]})}
 })
 assert.equal(r.cap,2)
 }finally{if(secret)process.env.DASHSCOPE_API_KEY=secret;else delete process.env.DASHSCOPE_API_KEY}
 console.log('PASS six-question scoring and Qwen adapter (stub)')
 const events=[...m.success,...m.timeout,...m.independentAlternatives]
 for(const x of events)assert(matches(defs.ExecuteMsg,x.msg))
 for(const q of m.queries){
  assert(matches(defs.QueryMsg,q.request))
  const k=Object.keys(q.request)[0]
  assert(matches(defs[k[0].toUpperCase()+k.slice(1)+'Response'],q.response))
 }
 console.log('PASS fixture shape checks: 9 execute variants, 3 query variants (not Wasm execution)')
 const version=random(),orderId=random(16),taskHash=random()
 const r={stage:'active',termsHash:require('./core').digest('terms',terms),version,expiresNs:'1900000000000000000',method:{dedupeCap:1}}
 const s={height:1,orders:{},quotes:{},releases:{[version]:r}}
 const quote={version,orderId,author:terms.author}
 const call=(role,path,body,t=1800000000)=>route(s,role,'POST '+path,body,t)
 const q=call('buyer','/v1/quotes',quote)
 assert.equal(BigInt(q.validUntilNs)-BigInt(q.nowNs),120000000000n)
 const hold='/lab/orders/'+orderId+'/hold'
 assert.throws(()=>call('buyer',hold,{version,taskHash},1800000120))
 const o=call('buyer',hold,{version,taskHash})
 record(s,'POST '+hold,'buyer',o,1800000000)
 assert.equal(totals(s).held,'1000000')
 const retire='/lab/releases/'+version+'/retire'
 assert.throws(()=>call('buyer',retire,{}))
 record(s,'POST '+retire,'author',call('author',retire,{}),1800000000)
 assert.throws(()=>call('buyer','/v1/quotes',{...quote,orderId:random(16)}))
 assert.equal(call('buyer','/v1/orders/'+orderId+'/jobs',{version,taskHash}).state,'running')
 s.journal[0].funds[0].amount='99'
 assert.throws(()=>totals(s))
 console.log('PASS quote cutoff, author-only retirement, prior order survives, inconsistent funding rejected')
}
test().catch(e=>{console.error(e);process.exitCode=1})
