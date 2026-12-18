'use strict'
;(function(api){
 const {compileTree,traceDecision,standardRules}=api
 const facts=(d,n)=>({operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe:d,retryLimit:n})
 function predict(t,tree){
  const p=traceDecision(t,tree)
  return {choice:p.action==='RETRY'?'RETRY'+p.maxExtra:p.action,why:p.reason||p.id,path:p.path||[p.reason]}
 }
 function sample(){
  const rows=[]
  for(const d of [false,true])for(const n of [0,1,2]){
   const task=facts(d,n)
   rows.push({task,choice:!d?'CHECK':n?'RETRY1':'STOP',why:!d?'lookup':!n?'stop':n===1?'single':'bounded'})
  }
  rows.push({task:facts(null,1),choice:'REFUSE',why:'UNKNOWN_DEDUPE'},{task:{...facts(true,1),outcome:'SUCCESS'},choice:'REFUSE',why:'OUT_OF_SCOPE'})
  return {format:'praxis-study-1',kind:'synthetic',rows:rows.map((r,i)=>({...r,id:'CASE-'+(i+1),split:'calibration'}))}
 }
 function evaluate(paper,base,rules,training){
  const assert=(x,m)=>{if(!x)throw Error(m)}
  assert(paper?.format==='praxis-study-1'&&['synthetic','independent'].includes(paper.kind)&&Array.isArray(paper.rows)&&paper.rows.length&&paper.rows.length<=200,'INVALID_PAPER')
  if(paper.kind==='independent')assert(training?.length&&training.every(k=>/^[a-zA-Z0-9_-]{1,40}$/.test(k)),'SPLIT_OVERLAP')
  const a=compileTree(standardRules(base)),b=compileTree(rules)
  const metrics=Array.from({length:6},()=>({n:0,hits:0}))
  function add(i,hit){metrics[i].n++;metrics[i].hits+=Number(hit)}
  const ids=new Set(),rows=[],deltas=[],pairs=new Set()
  for(const r of paper.rows){
   assert(r&&Object.keys(r).every(k=>['id','pair','task','why','choice','split'].includes(k)),'UNEXPECTED_RECORD')
   assert(r&&typeof r.id==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(r.id)&&!ids.has(r.id),'DUPLICATE_ID')
   ids.add(r.id)
   assert(r.task&&Object.keys(r.task).sort().join()==='dedupe,error,operation,outcome,retryLimit'&&
   ['WRITE','READ'].includes(r.task.operation)&&['SUCCESS','UNKNOWN'].includes(r.task.outcome)&&
   ['TRANSIENT','PERMANENT'].includes(r.task.error)&&[true,false,null].includes(r.task.dedupe)&&[0,1,2,null].includes(r.task.retryLimit),'INVALID_FACTS')
   assert(['REFUSE','CHECK','STOP','RETRY1','RETRY2'].includes(r.choice)&&['lookup','single','bounded','stop','UNKNOWN_DEDUPE','OUT_OF_SCOPE','INVALID_LIMIT'].includes(r.why),'INVALID_LABEL')
   assert(['calibration','holdout'].includes(r.split),'INVALID_GROUP')
   if(r.split==='holdout')assert(paper.kind==='independent'&&training?.length&&!training.includes(r.id),'SPLIT_OVERLAP')
   const prev=predict(r.task,a),next=predict(r.task,b),ok=next.choice===r.choice,was=prev.choice===r.choice
   add(0,ok)
   if(r.split==='holdout')add(1,ok)
   if(r.choice==='REFUSE')add(2,ok)
   if(r.pair){
    assert(!pairs.has(r.pair),'DUPLICATE_PAIR');pairs.add(r.pair)
    const partner=rows.find(z=>z.id===r.pair)
    assert(partner&&partner.group===r.split&&Object.keys(r.task).every(k=>r.task[k]===partner.task[k]),'INVALID_PAIR')
    add(3,partner.ok&&ok&&next.choice===partner.next.choice)
   }
   add(4,ok&&next.why===r.why)
   if(was)add(5,ok)
   rows.push({id:r.id,task:r.task,group:r.split,prev,next,expected:r.choice,expectedReason:r.why,pair:r.pair||null,ok,regression:was&&!ok,gain:ok&&!was})
  }
  for(const d of [false,true])for(const n of [0,1,2]){
   const task=facts(d,n),before=predict(task,a),after=predict(task,b)
   deltas.push({d,n,before:before.choice,after:after.choice,rule:after.why})
  }
  return {metrics,rows,deltas,regressions:rows.filter(x=>x.regression).length,gains:rows.filter(x=>x.gain).length}
 }
 const study={sample,evaluate}
 if(typeof module!=='undefined')module.exports=study;else globalThis.Study=study
})(typeof module!=='undefined'?require('./policy'):{compileTree,traceDecision,standardRules})
