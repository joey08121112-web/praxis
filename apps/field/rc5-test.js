'use strict'
const assert=require('node:assert/strict')
const {guard,checkpoint,intact}=require('./audit-guard')
const {record}=require('./insights')
const s={orders:{}}
guard(s)
for(let i=0;i<3;i++){
 record(s,'buyer','POST /v1/quotes',{orderId:String(i)},i)
 checkpoint(s)
 guard(s)
}
for(const change of [x=>x.trail.pop(),x=>x.trail.splice(0),x=>x.trail.reverse(),x=>x.trail[0].role='author',x=>delete x.auditHead]){
 const copy=structuredClone(s);change(copy)
 assert(!intact(copy))
 assert.throws(()=>guard(copy),/AUDIT_MISMATCH/)
}
async function mockCloud(){
 const before=process.env.DASHSCOPE_API_KEY
 try{
  process.env.DASHSCOPE_API_KEY='fake-local-only'
  const draft=require('./draft')
  const x={lookupQuote:'要是没法排除重复占位，我会查原报名',retryQuote:'同一编号只记一笔，我才敢再点，顶多一回',cap:1}
  const body={provider:'dashscope',consent:true,excerpt:x.lookupQuote+'。'+x.retryQuote+'。'}
  let calls=0
  const send=async(url,o)=>{
   calls++
   assert.equal(url,'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
   assert.equal(o.redirect,'error')
   assert.equal(JSON.parse(o.body).messages[1].content,body.excerpt)
   assert(!o.body.includes('fake-local-only'))
   return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(x)}}]})}
  }
  for(const excerpt of ['test@example.org','手机号１３８００１３８０００','密码：abc','Bearer abc','验证码:123456','api_key = abc','密钥：xx']){
   await assert.rejects(draft({...body,excerpt},send),/REDACT_REQUIRED/)
  }
  await assert.rejects(draft({...body,consent:false},send))
  assert.equal(calls,0)
  assert((await draft(body,send)).requiresConfirmation)
  assert.equal(calls,1)
  const mock=(obj,finish_reason='stop')=>async()=>({ok:true,json:async()=>({choices:[{finish_reason,message:{content:JSON.stringify(obj)}}]})})
  const positive='可靠去重时先查状态',negative='无法可靠去重时先查状态',retry='可靠去重时最多补试一次'
  for(const [sentence,lookupQuote] of [[positive+'。'+retry,positive],[negative+'。无法'+retry,negative],[negative+'。'+retry,positive]]){
   await assert.rejects(draft({...body,excerpt:sentence},mock({lookupQuote,retryQuote:retry,cap:1})),/NEEDS_REVIEW/)
  }
  await assert.rejects(draft(body,mock(x,'length')),/NEEDS_REVIEW/)
  const probeExample={lookupQuote:negative,retryQuote:'若能可靠去重最多补试两次',cap:2}
  assert.equal((await draft({...body,excerpt:negative+'。'+probeExample.retryQuote+'。'},mock(probeExample))).cap,2)
  console.log('PASS complete source conditions, negative qualifiers, truncated response, preflight fixture')
  for(const status of [401,403,429])await assert.rejects(draft(body,async()=>({ok:false,status})),status===429?/MODEL_THROTTLED/:/MODEL_AUTH/)
  console.log('PASS mocked Qwen consent, redaction, endpoint, status isolation, auth and quota errors')
 }finally{if(before===undefined)delete process.env.DASHSCOPE_API_KEY;else process.env.DASHSCOPE_API_KEY=before}
}
async function run(){
 let now=1760000000
 const app=require('./server')(':memory:',()=>now)
 await new Promise(ok=>app.listen(0,'127.0.0.1',ok))
 const url='http://127.0.0.1:'+app.address().port
 async function login(role){
  const r=await fetch(url+'/v1/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:app.pair(role)})})
  assert.equal(r.status,200)
  return (await r.json()).accessToken
 }
 const request=(token,path='/lab/center')=>fetch(url+path,{method:path==='/lab/logout'?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:path==='/lab/logout'?'{}':undefined})
 try{
  const one=await login('buyer'),two=await login('buyer2')
  assert.equal((await request(one,'/lab/model-status')).status,403)
  const author=await login('author')
  const info=await (await request(author,'/lab/model-status')).json()
  assert.deepEqual(Object.keys(info).sort(),['configured','verified'])
  assert.equal(info.verified,false)
  await mockCloud()
  assert.equal((await request(one)).status,200)
  assert.equal((await request(one,'/lab/logout')).status,200)
  assert.equal((await request(one)).status,401)
  assert.equal((await request(two)).status,200)
  assert.equal((await request(two,'/audit-guard.js')).status,404)
  now+=3601
  assert.equal((await request(two)).status,401)
  console.log('PASS RC5 log truncation, mutation, reordering, logout revocation, account isolation, expiration')
 }finally{app.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
