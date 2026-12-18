'use strict'
const Experts=(()=>{
 const node=typeof module!=='undefined'
 const parse=node?require('./extract'):extract
 const scenarios=node?require('./sweep').sweep:sweep
 const policy=node?require('./policy'):{decide,replay}
 function compile(text){
  const x=parse(text)
  if(!x.cap)throw Error(x.questions.join(' / '))
  const graph={
   root:{field:'dedupe',yes:'limit',no:'lookup'},
   limit:{field:'retryLimit',yes:'retry',no:'stop'},
   lookup:{action:'CHECK',evidence:x.quotes.filter(q=>/查/.test(q))},
   stop:{action:'STOP',evidence:['买家禁止补试']},
   retry:{action:'RETRY',cap:x.cap,evidence:x.quotes.filter(q=>/最多|至多|不超过/.test(q))}
  }
  if(!graph.lookup.evidence.length||!graph.retry.evidence.length)throw Error('缺少原句')
  return {graph,cap:x.cap}
 }
 function walk(skill,t){
  if(t.dedupe===null){policy.decide({...t,dedupe:false},skill.cap);return {action:'ASK',maxExtra:0,path:['root','ask'],evidence:['去重能力未知']}}
  const ref=policy.decide(t,skill.cap)
  let key='root',path=[]
  for(let i=0;i<3;i++){
   const n=skill.graph[key];path.push(key)
   if(n.action){
    const maxExtra=key==='retry'?Math.min(n.cap,t.retryLimit):0
    if(n.action!==ref.action||maxExtra!==ref.maxExtra)throw Error('图谱与执行器不一致')
    return {path,action:n.action,maxExtra,evidence:n.evidence}
   }
   key=t[n.field]?n.yes:n.no
  }
  throw Error('图谱路径异常')
 }
 function task(dedupe,retryLimit){
  return {operation:'WRITE',error:'TRANSIENT',outcome:'UNKNOWN',dedupe,retryLimit}
 }
 function profile(skill){
  const rows=scenarios(skill.cap)
  const vector=rows.map(r=>{
   const d=walk(skill,task(r.dedupe,r.retryLimit))
   if(r.failed.length)throw Error('执行器异常')
   return [d.action,d.maxExtra,r.actual.submits,r.actual.lookups,r.actual.outcome].join('/')
  })
  return {vector,confirmed:rows.filter(r=>r.actual.outcome==='done').length,
   manual:rows.filter(r=>r.actual.outcome!=='done').length,
   retries:rows.reduce((n,r)=>n+r.actual.submits-1,0)}
 }
 function compare(a,b){
  const diffs=a.vector.flatMap((x,i)=>x===b.vector[i]?[]:[i])
  return {diffs,same:48-diffs.length}
 }
 function council(members,t){
  if(!Array.isArray(members)||members.length<2||members.some(m=>m.scope!=='local-research'||m.consent!==true||typeof m.text!=='string'))throw Error('仅允许明确授权的本地研究材料')
  const votes=members.map(m=>walk(compile(m.text),t))
  const actions=new Set(votes.map(v=>v.action))
  const conflict=new Set(votes.map(v=>v.action+v.maxExtra)).size>1
  return {votes,conflict,action:actions.size===1?votes[0].action:'ASK',
   maxExtra:actions.size===1?Math.min(...votes.map(v=>v.maxExtra)):0}
 }
 return {compile,walk,profile,compare,council,task}
})()
if(typeof module!=='undefined')module.exports=Experts