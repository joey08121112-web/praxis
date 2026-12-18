'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const cases=[
 ['无法可靠去重时，先查原报名状态，查询无果就转人工','若同编号同内容能可靠去重，最多补试一次',1],
 ['不能可靠去重时先查原报名状态','能可靠去重时最多补试2次',2],
 ['无法可靠去重时先查原报名状态','若能可靠去重最多补试一次。若能可靠去重最多补试两次',null]
]
async function run(send){
 const draft=require('../draft'),results=[]
 for(const [q,r,cap] of cases){
  let modelAbstained=false,status,reason='UNCONFIRMED'
  try{
   const answer=await draft({excerpt:q+'。'+r,provider:'dashscope',consent:true},async(url,opts)=>{
    assert.equal(url,'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
    try{
     const resp=await send(url,opts)
     status=resp.status
     if(cap===null&&resp.ok){
      try{
       const choice=(await resp.clone().json()).choices[0]
       const raw=JSON.parse(choice.message.content)
       modelAbstained=choice.finish_reason==='stop'&&raw!==null&&typeof raw==='object'&&!Array.isArray(raw)&&Object.keys(raw).length===0
      }catch{}
     }
     return resp
    }catch(e){reason=e.cause?.code==='EACCES'?'EACCES':'NETWORK';throw e}
   })
   if(cap===null)assert(modelAbstained&&answer.questions?.length&&!answer.cap)
   else {assert.equal(answer.cap,cap);assert.deepEqual(answer.quotes,[q,r])}
   reason='PASS'
  }catch(e){
   if(e.message==='NEEDS_REVIEW'&&status===200)reason=cap===null?(modelAbstained?'PASS':'BLOCKED_UNCLASSIFIED'):'REVIEW'
   else if([401,403].includes(status))reason='AUTH'
   else if(status===429)reason='QUOTA'
   else if(status===200)reason='MISMATCH'
  }
  results.push({case:results.length+1,http:status||null,reason})
  if(status!==200)break
 }
 return results
}
module.exports={run,cases}
if(require.main===module)(async()=>{
 if(process.argv[2]!=='--live')throw Error('opt-in')
 const root=path.resolve(__dirname,'..')
 for(const line of fs.readFileSync(path.join(root,'MANIFEST.sha256'),'utf8').trim().split(/\r?\n/)){
  const [hash,file]=line.split('  ')
  if(file.endsWith('.js')||file.endsWith('.cjs'))assert.equal(require('crypto').createHash('sha256').update(fs.readFileSync(path.resolve(root,file))).digest('hex'),hash)
 }
 const file=path.join(process.env.LOCALAPPDATA,'Praxis','qwen-key.txt')
 assert(!fs.lstatSync(file).isSymbolicLink()&&fs.statSync(file).size<=1024)
 const k=fs.readFileSync(file,'utf8').trim()
 assert(/^sk-(?=.{16,}$)[\w-]+(?:\.[\w-]+)*$/.test(k))
 process.env.DASHSCOPE_API_KEY=k
 const results=await run(fetch)
 delete process.env.DASHSCOPE_API_KEY
 const report={at:new Date().toISOString(),model:'qwen-plus',mode:'live',results}
 console.log(report)
 fs.writeFileSync(path.join(root,'qwen-result-'+Date.now()+'.json'),JSON.stringify(report,null,2),{flag:'wx'})
 if(results.length!==3||results.some(x=>x.reason!=='PASS'))process.exitCode=1
})().catch(()=>{console.error('Check installation integrity, local key file or output path.');process.exitCode=1})
