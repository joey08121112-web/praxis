'use strict'
const assert=require('node:assert/strict'),draft=require('./draft'),{rank}=require('./handoff'),{terms,addresses}=require('./service')
async function run(){
 const quote={lookupQuote:'要是没法排除重复占位，我会查原报名',retryQuote:'同一编号只记一笔，我才敢再点，顶多一回',cap:1}
 const body={excerpt:quote.lookupQuote+'。'+quote.retryQuote+'。',consent:true}
 const mock=x=>async()=>({ok:true,json:async()=>({message:{content:JSON.stringify(x)}})})
 const x=await draft(body,mock(quote))
 assert(x.requiresConfirmation)
 assert.equal(require('./extract')(x.candidate).cap,1)
 assert.equal(require('./extract')(body.excerpt+x.candidate).cap,1)
 assert((await draft(body,mock({...quote,lookupQuote:null}))).questions.length)
 for(const fields of [{...quote,cap:2},{...quote,lookupQuote:'没有可靠去重先查状态'},{...quote,retryQuote:quote.lookupQuote}]){
  await assert.rejects(draft(body,mock(fields)))
 }
 await assert.rejects(draft({...body,excerpt:body.excerpt+'最多补试两次'},mock(quote)))
 await assert.rejects(draft({...body,consent:false},mock(quote)))
 const offer={version:'a'.repeat(64),terms,evidenceHash:'1'.repeat(64),reviewer:addresses.reviewer,expiresNs:'200'}
 const better={...offer,version:'b'.repeat(64),expiresNs:'300'}
 assert.deepEqual(rank([offer,better,{...offer,expiresNs:'100'},{...offer,reviewer:terms.runner}],terms,'1000000',100n),[better,offer])
 assert.equal(rank([offer],terms,'999999',100n).length,0)
 const app=require('./server')()
 await new Promise(ok=>app.listen(0,'127.0.0.1',ok))
 try{
  const post=async(url,data,token)=>fetch('http://127.0.0.1:'+app.address().port+url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)})
  const t=await (await post('/v1/sessions',{code:app.pair('author')})).json()
  for(let i=0;i<6;i++)assert.equal((await post('/lab/draft',{consent:false,excerpt:'test'},t.accessToken)).status,i===5?429:403)
 }finally{app.close()}
 console.log('PASS RC3 colloquial draft and missing evidence (stub), conflicting limits, session throttle, budget and ranking')
}
run().catch(e=>{console.error(e);process.exitCode=1})