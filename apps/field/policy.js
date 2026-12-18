'use strict'
function check(ok,msg='参数无效'){if(!ok)throw Error(msg)}
// A decision table is compiled into a two-level tree. Unknown inputs never enter it.
function compileTree(rules){
 check(Array.isArray(rules)&&rules.length>0&&rules.length<=12,'RULE_COUNT')
 const tree=[[],[]],conflicts=[],missing=[]
 const seen=new Set()
 for(const r of rules){
  check(r&&Object.keys(r).sort().join()==='action,dedupe,id,limits,maxExtra','RULE_FORMAT')
  check(typeof r.id==='string'&&/^[a-zA-Z0-9_-]{1,32}$/.test(r.id)&&!seen.has(r.id),'RULE_ID')
  seen.add(r.id)
  check(typeof r.dedupe==='boolean'&&Array.isArray(r.limits)&&r.limits.length&&new Set(r.limits).size===r.limits.length,'RULE_WHEN')
  for(const limit of r.limits){
   check([0,1,2].includes(limit),'RULE_LIMIT')
   check((r.action==='RETRY'&&r.dedupe&&[1,2].includes(r.maxExtra)&&r.maxExtra<=limit)||
     (r.maxExtra===0&&(r.action==='CHECK'||r.action==='STOP')&&(r.dedupe||r.action==='CHECK')),'UNSAFE_RULE')
   const row=tree[+r.dedupe]
   if(row[limit])conflicts.push([row[limit].id,r.id,limit])
   else row[limit]=Object.freeze({id:r.id,action:r.action,maxExtra:r.maxExtra})
  }
 }
 for(const d of [0,1])for(const k of [0,1,2])if(!tree[d][k])missing.push([!!d,k])
 if(conflicts.length||missing.length)throw Object.assign(Error('INCOMPLETE_OR_OVERLAPPING'),{conflicts,missing})
 for(const row of tree)Object.freeze(row)
 return Object.freeze(tree)
}
function standardRules(cap){
 check([1,2].includes(cap),'INVALID_POLICY')
 return [
 {id:'lookup',dedupe:false,limits:[0,1,2],action:'CHECK',maxExtra:0},
 {id:'stop',dedupe:true,limits:[0],action:'STOP',maxExtra:0},
 {id:'single',dedupe:true,limits:[1],action:'RETRY',maxExtra:1},
 {id:'bounded',dedupe:true,limits:[2],action:'RETRY',maxExtra:cap}]
}
const certifiedTrees=[null,compileTree(standardRules(1)),compileTree(standardRules(2))]
function traceDecision(task,tree){
 const refusal=validateFacts(task)
 if(refusal)return {action:'REFUSE',reason:refusal,confidence:null}
 const node=tree[+task.dedupe][task.retryLimit]
 return {...node,path:['WRITE','UNKNOWN','TRANSIENT',task.dedupe?'DEDUP':'NO_DEDUP',task.retryLimit,node.id]}
}
function validateFacts(task){
 if(!task||typeof task!=='object'||Array.isArray(task))return 'INVALID_TASK'
 const fields=['operation','outcome','error','dedupe','retryLimit']
 if(fields.some(k=>!Object.hasOwn(task,k)))return 'MISSING_FACT'
 if(Object.keys(task).length!==fields.length)return 'UNEXPECTED_FIELD'
 if(task.operation!=='WRITE'||task.outcome!=='UNKNOWN'||task.error!=='TRANSIENT')return 'OUT_OF_SCOPE'
 if(typeof task.dedupe!=='boolean')return 'UNKNOWN_DEDUPE'
 if(![0,1,2].includes(task.retryLimit))return 'INVALID_LIMIT'
}
function assess(task,cap){
 if(![1,2].includes(cap))return {action:'REFUSE',reason:'INVALID_POLICY',confidence:null}
 const r=traceDecision(task,certifiedTrees[cap])
 return r.action==='REFUSE'?r:{action:r.action,maxExtra:r.maxExtra}
}

function decide(task,cap){
 const p=assess(task,cap)
 check(p.action!=='REFUSE','条件不明或超出模板，停止下单')
 return p
}

function replay(task,policy,faults,lookup){
 check(['lost,done','lost,lost,done'].includes(faults.join(','))&&['found','hidden','timeout','unavailable'].includes(lookup))
 const r={submits:0,writes:0,lookups:0,outcome:'stopped'}
 for(let i=0;i<=policy.maxExtra;i++){
  r.submits++
  if(!i||!task.dedupe)r.writes++
  if(faults[i]==='done'){r.outcome='done';break}
  if(policy.action==='CHECK'){
   r.lookups=Number(lookup!=='unavailable')
   r.outcome=lookup==='found'?'done':'unknown'
   break
  }
 }
 return r
}
if(typeof module!=='undefined')module.exports={decide,replay,assess,compileTree,traceDecision,standardRules}
