'use strict'
const Interview=(()=>{
 const D=typeof module==='undefined'?Domains:require('./domains')
 const must=(v,msg)=>{if(!v)throw Error(msg)}
 function check(id,rows){
  must(Object.hasOwn(D.specs,id)&&Array.isArray(rows)&&rows.length<=500,'领域或案例数量无效')
  const ids=new Set()
  for(const r of rows){
   must(r&&typeof r.event==='string'&&/^[A-Za-z0-9_-]{1,50}$/.test(r.event)&&!ids.has(r.event),'事件编号重复或无效，禁止同一事件跨组')
   ids.add(r.event)
   must([true,false,null].includes(r.gate)&&(r.value===null||Number.isSafeInteger(r.value)&&r.value>=0&&r.value<=(id==='write'?2:1000000)),'条件或数值不合法')
   must(typeof r.action==='string'&&r.action.trim()&&r.action.length<=50&&typeof r.why==='string'&&r.why.trim()&&r.why.length<=300,'需要专家动作和简短依据')
  }
 }
 const act=(id,n,x)=>D.decide({id,limit:n},x)
 function choices(id,x){
  const [a,b]=D.specs[id].range
  return [...new Set([act(id,a,x),act(id,b,x)])]
 }
 function analyze(id,rows){
  check(id,rows)
  const [min,max]=D.specs[id].range
  let lo=min,hi=max,left,right
  const conflicts=[],trace=[]
  for(const r of rows){
   const actions=choices(id,r)
   if(!actions.includes(r.action)){
    conflicts.push({events:[r.event],message:'此动作超出模板，核实前提或改用其他规则'})
    continue
   }
   if(actions.length===1){trace.push([r.event,'固定条件']);continue}
   const threshold=id==='write'?2:r.value
   if(r.action===act(id,max,r)){
    if(threshold>lo){lo=threshold;left=r.event}
    trace.push([r.event,'上限 ≥ '+threshold])
   }else{
    if(threshold-1<hi){hi=threshold-1;right=r.event}
    trace.push([r.event,'上限 ≤ '+(threshold-1)])
   }
  }
  if(lo>hi)conflicts.push({events:[left,right],message:'下界 '+lo+' 高于上界 '+hi+'，请核对原始案例，或检查未记录的例外条件'})
  let next=null
  if(!conflicts.length){
   if(!rows.some(x=>x.gate===false))next={gate:false,value:1}
   else if(lo<hi)next={gate:true,value:Math.floor((lo+hi+1)/2)}
   else if(!rows.some(x=>x.gate===null))next={gate:null,value:1}
   else if(!rows.some(x=>x.gate&&x.value===lo))next={gate:true,value:lo}
   else if(id!=='write'&&!rows.some(x=>x.gate&&x.value===lo+1))next={gate:true,value:lo+1}
  }
  return {lo,hi,conflicts,trace,next,ready:!conflicts.length&&!next&&lo===hi}
 }
 async function hash(o){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(o)))
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
 }
 async function append(history,id,rows,note,changes=[]){
  const a=analyze(id,rows)
  must(a.ready&&note.trim()&&note.length<=200,'请先解决冲突、完成追问并填写变更说明')
  must(!history.length||history.at(-1).id===id,'领域不匹配')
  const item=structuredClone({id,limit:a.lo,rows,note,changes,at:new Date().toISOString(),parent:history.at(-1)?.hash||null})
  return [...history,{...item,hash:await hash(item)}]
 }
 async function verify(history,id){
  must(Array.isArray(history)&&history.length<=500,'版本数量无效')
  let parent=null
  for(const v of history){
   const {hash:given,...rest}=v
   const a=analyze(id,v.rows)
   must(v.id===id&&a.ready&&v.limit===a.lo&&parent===v.parent&&given===await hash(rest)&&typeof v.note==='string'&&Array.isArray(v.changes),'版本链校验失败')
   parent=given
  }
  return history
 }
 async function exam(id,history,rows){
  await verify(history,id)
  must(history.length&&rows.length,'请先冻结版本，另选留出案例')
  check(id,rows)
  const used=new Set(history.flatMap(v=>v.rows.map(x=>x.event).concat(v.changes.map(x=>x.event))))
  const cases=[],answers=[]
  for(const r of rows){
   must(!used.has(r.event),'检测到参与过访谈的事件 '+r.event)
   must(choices(id,r).includes(r.action),'留出案例动作超出模板，请独立复核')
   const key='Q'+(await hash([id,r.event])).slice(0,16)
   cases.push({id:key,gate:r.gate,value:r.value})
   answers.push({id:key,action:r.action})
  }
  return {cases,answers}
 }
 function evolution(history,cases,answers){
  return history.map((v,i)=>{
   const rows=D.predict(history[i-1]||v,v,cases)
   const {current,total,fixed,regressed}=D.grade(rows,answers)
   return {current,total,fixed,regressed}
  })
 }
 return {analyze,append,verify,choices,exam,evolution,check,hash}
})()
if(typeof module!=='undefined')module.exports=Interview