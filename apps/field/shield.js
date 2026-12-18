'use strict'
const {createHash}=require('node:crypto')
const {must}=require('./service')
const stamp=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
// Each account has a separate encrypted state. Only fresh operations reach this function.
function consume(s,kind,t,task){
 const recent=(s.quota||[]).filter(x=>x.at>t-86400)
 const same=recent.filter(e=>e.kind===kind)
 const cap=kind==='input'?60:180
 must(same.length<cap,'DAILY_LIMIT',429)
 must(same.filter(e=>e.at>t-60).length<(kind==='input'?12:60),'ACCOUNT_LIMIT',429)
 const event={at:t,kind}
 if(kind==='input'){
  event.family=stamp([task.operation,task.outcome,task.error,task.dedupe])
  must(same.filter(e=>e.at>t-300&&e.family===event.family).length<8,'SIMILAR_LIMIT',429)
 }
 recent.push(event);s.quota=recent
}
module.exports={consume}
