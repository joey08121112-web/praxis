'use strict'
const {candidate}=require('./model.cjs'),assert=require('node:assert/strict'),flow=require('./flow.cjs')
const {context}=require('../contract/me-messages.json')
process.env.DASHSCOPE_API_KEY='test-only'
let count=0
const send=cap=>async(url,opts)=>{
 count++
 assert.equal(url,'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
 const request=JSON.parse(opts.body)
 assert(request.messages[0].content.includes('lookupIndex'))
 assert.equal(request.messages.length,2)
 return {ok:true,status:200,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({lookupIndex:1,retryIndex:2,cap})}}]})}
}
;(async()=>{
 for(const n of [1,2]){
  const result=await candidate(n,send(n))
  const {secret,c}=flow.fixture({...context,chain:context.chainId},result.cap,result)
  assert.equal(secret.origin.source,'dashscope/qwen-plus')
  assert(!JSON.stringify(c).includes(result.text))
  if(n===1)assert(result.text.includes('查询无果就转人工'))
  assert.equal(flow.quote(c).recommend,c.version)
 }
 await assert.rejects(candidate(1,send(2)))
 await assert.rejects(candidate(3,send(2)))
 assert.equal(count,3)
 console.log('PASS mock extraction to version, quote, no plaintext and no fallback on inconsistent cap')
})()
