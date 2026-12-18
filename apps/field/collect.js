'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
function collect(reports,build){
 assert(reports.length>0&&/^[a-f0-9]{64}$/.test(build))
 const people=new Set()
 const result=Array.from({length:9},(_,i)=>({id:'T0'+(i+1),local:0,external:0,failures:[],pending:[],refs:[]}))
 for(const r of reports){
  assert(r.version==='RC6Q1'&&/^[a-zA-Z0-9_-]{1,24}$/.test(r.tester)&&!people.has(r.tester),'tester/version mismatch')
  people.add(r.tester)
  assert(r.localReport?.build===build&&r.localReport.passed===16,'wrong build, missing or failed automated QA')
  assert(Array.isArray(r.rows)&&r.rows.length===9)
  for(const [i,x] of r.rows.entries()){
   const y=result[i]
   assert(x.id===y.id&&['本地待测','本地复现','本地失败'].includes(x.local)&&['外部待核','外部已核','外部失败'].includes(x.external))
   assert(typeof x.reference==='string'&&/^[a-zA-Z0-9_.-]{0,32}$/.test(x.reference))
   if(x.local==='本地复现')y.local++
   if(x.external==='外部已核'){assert(x.reference);y.external++}
   if(x.reference)y.refs.push([r.tester,x.reference])
   if(x.external==='外部失败'||x.local==='本地失败')y.failures.push(r.tester)
   if(x.external==='外部待核'||x.local==='本地待测')y.pending.push(r.tester)
  }
 }
 return {source:'self-reported, supporting evidence must be checked manually',build,testers:people.size,result}
}
module.exports=collect
if(require.main===module){
 const reports=process.argv.slice(2).map(f=>{assert(fs.statSync(f).size<65536);return JSON.parse(fs.readFileSync(f,'utf8'))})
 console.log(JSON.stringify(collect(reports,require('./RC6-reference.json').build),null,2))
}
