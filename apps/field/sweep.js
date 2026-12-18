'use strict'
// A second, closed-form specification. No calls into the simulator here.
function expected(t,cap,lost,lookup){
 const n=t.dedupe?Math.min(t.retryLimit,cap):0
 const queries=Number(!t.dedupe&&lookup!=='unavailable')
 const outcome=t.dedupe?(n>=lost?'done':'stopped'):(lookup==='found'?'done':'unknown')
 return {action:t.dedupe?(n?'RETRY':'STOP'):'CHECK',maxExtra:n,
  submits:1+Math.min(n,lost),writes:1,lookups:queries,outcome}
}
function sweep(cap,engine=typeof module==='undefined'?{decide,replay}:require('./policy')){
 if(![1,2].includes(cap))throw Error('invalid cap')
 const rows=[]
 for(const dedupe of [false,true])for(const retryLimit of [0,1,2])
 for(const lost of [1,2])for(const lookup of ['found','hidden','timeout','unavailable']){
  const task={operation:'WRITE',error:'TRANSIENT',outcome:'UNKNOWN',dedupe,retryLimit}
  const faults=Array(lost).fill('lost').concat('done')
  const ref=expected(task,cap,lost,lookup)
  const policy=engine.decide({...task},cap)
  const actual={...policy,...engine.replay({...task},policy,[...faults],lookup)}
  const baseline=engine.replay(task,{action:'RETRY',maxExtra:1},faults,lookup)
  const failed=Object.keys(ref).filter(k=>ref[k]!==actual[k])
  rows.push({dedupe,retryLimit,lost,lookup,ref,actual,baseline,failed})
 }
 return rows
}
function verifyPolicy(cap,engine){
 const rows=sweep(cap,engine)
 return rows.length===48&&rows.every(r=>!r.failed.length)
}
if(typeof module!=='undefined')module.exports={sweep,verifyPolicy}
