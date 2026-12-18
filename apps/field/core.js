'use strict'
const crypto=require('node:crypto')
const random=(n=32)=>crypto.randomBytes(n).toString('hex')
function check(ok,msg='参数无效'){if(!ok)throw Error(msg)}
// Restricted JCS subset for the team's JSON objects, integers and strings.
function canonical(x){
 if(Array.isArray(x))return '['+x.map(canonical).join(',')+']'
 if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>canonical(k)+':'+canonical(x[k])).join(',')+'}'
 check(x===null||typeof x==='boolean'||typeof x==='string'||Number.isSafeInteger(x))
 return JSON.stringify(x)
}
function digest(domain,data,salt){
 check(domain==='terms'?salt==null:/^[a-f0-9]{64}$/.test(salt))
 return crypto.createHash('sha256').update('praxis.v1/'+domain+'\n').update(Buffer.from(salt||'','hex')).update(canonical(data)).digest('hex')
}
const {decide,replay}=require('./policy')
function report(task,cap){
 const p=decide(task,cap)
 const [reason,next,stop]={
 CHECK:['可能已写入，无法可靠去重。','先查原报名状态，已成功则取回原结果。','无法确认时停止自动重发，转人工核查。'],
 RETRY:['同一编号与内容可可靠去重。','沿用原编号与内容补试。','确认成功或达到上限即停。'],
 STOP:['买家禁止补发。','人工核对原记录。','禁止自动重发。']
 }[p.action]
 return {advice:{...p,reason,next,stop},checkerVersion:'replay-1',cases:['found',task.dedupe?'found':'timeout'].map((lookup,i)=>{
 const faults=i&&task.dedupe?['lost','lost','done']:['lost','done']
 return {faults,lookup,baseline:replay(task,{action:'RETRY',maxExtra:1},faults,lookup),applied:replay(task,p,faults,lookup)}
 })}
}
function trial(cap){
 return [false,true].flatMap(dedupe=>[0,1,2].map(retryLimit=>{
 const task={operation:'WRITE',error:'TRANSIENT',outcome:'UNKNOWN',dedupe,retryLimit}
 const policy=decide(task,cap)
 return {dedupe,retryLimit,...policy,...replay(task,policy,['lost','lost','done'],'hidden')}
 }))
}
module.exports={trial,report,replay,decide,digest,random,check,canonical}
