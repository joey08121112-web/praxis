'use strict'
const assert=require('node:assert/strict'), server=require('./server')(), real=fetch
process.env.DASHSCOPE_API_KEY='synthetic'
const q='无法可靠去重时，先查原报名状态，查询无果就转人工',r='若同编号同内容能可靠去重，最多补试一次'
const base={lookupIndex:1,retryIndex:2,cap:1}
let model=base
global.fetch=async(url,opts)=>{
 assert.equal(new URL(url).hostname,'dashscope.aliyuncs.com')
 assert(JSON.parse(opts.body).messages[0].content.includes('lookupIndex'))
 return model?{ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(model)},finish_reason:'stop'}]})}:{status:401,ok:false}
}
server.listen(0,'127.0.0.1',async()=>{
 try{
 const api=async(path,body,t)=>real('http://127.0.0.1:'+server.address().port+path,{headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)})
 const login=async()=> (await (await api('/v1/sessions',{code:server.pair('author')})).json()).accessToken
 const a=await login(),status=async t=>(await (await api('/lab/model-status',undefined,t)).json()).verified
 const call=async()=>api('/lab/draft',{excerpt:q+'。'+r,provider:'dashscope',consent:true},a)
 assert.equal(await status(a),false)
 const x=await (await call()).json()
 assert.deepEqual(x.quotes,[q,r]);assert.equal(x.cap,1)
 assert.equal(await status(a),true);assert.equal(await status(await login()),false)
 for(const patch of [{cap:2},{lookupIndex:3},{retryIndex:1}]){
  model={...base,...patch};assert.equal((await call()).status,409)
 }
 model=null;assert.equal((await (await call()).json()).code,'MODEL_AUTH')
 assert.equal(await status(a),false)
 console.log('PASS indexed evidence, cap, session isolation, auth reset (mock cloud)')
 }finally{server.close()}
})
