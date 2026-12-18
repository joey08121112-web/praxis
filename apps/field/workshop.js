'use strict'
const $=k=>document.getElementById(k),I=Interview,D=Domains
let id,rows=[],changes=[],versions=[],exam=null,ready=false
const spec=()=>D.specs[id],key=()=>'praxis.interview.v1.'+id
const el=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e}
const desc=r=>spec().gate+'为'+(r.gate===null?'未知':r.gate?'是':'否')+'，'+spec().field+(r.value===null?'未知':r.value+spec().unit)
function run(fn){return async()=>{
 if(document.body.inert)return
 document.body.inert=true
 $('alert').textContent=''
 try{await fn()}catch(e){$('alert').textContent=e.message}
 finally{document.body.inert=false}
}}
function download(name,data){
 const a=el('a','')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 a.download=id+'-'+name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
async function file(k){
 const input=$(k),f=input.files[0];input.value=''
 if(!f||f.size>8000000)throw Error('请选择 8 MB 内的 JSON')
 return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(await f.arrayBuffer()))
}
function sample(test=false,clash=false){
 const n={returns:100,qa:2,write:1}[id],x=id==='write'?2:n+4
 const pairs=test?[[true,n],[true,n+1],[false,1],[null,1],[true,0],[true,null]]:[[false,1],[true,n],[true,x]]
 return pairs.map(([gate,value],i)=>({event:(test?'TEST-':'DEMO-')+(i+1),gate,value,action:D.decide({id,limit:n},{gate,value}),why:['核对输入条件','参照常规上限','控制额外复核成本'][i%3]})).concat(clash?[{event:'CHECK-4',gate:true,value:id==='write'?2:n,action:id==='write'?'补试 2 次':spec().high,why:'另一份记录使用了不同标准'}]:[])
}
function options(select,values){
 select.replaceChildren()
 for(const v of values)select.append(new Option(v,v))
}
function changed(){
 $('confirm').checked=false
 $('why').value=''
 render()
}
function draft(next,log=[]){
 I.check(id,next)
 rows=structuredClone(next);changes=structuredClone(log);$('note').value=''
 changed()
}
function replace(next){
 if(rows.length&&!confirm('替换当前未保存的访谈草稿？已保存版本将保留。'))return
 draft(next)
}
function revise(r,node){
 const box=el('div',''),action=el('select',''),reason=el('input',''),save=el('button','确认修订'),cancel=el('button','取消')
 const omit='排除该例并记录原因'
 options(action,['请选择修订方式',...I.choices(id,r).filter(x=>x!==r.action),omit])
 reason.placeholder='核实后的修订原因';reason.maxLength=300
 save.onclick=run(()=>{
  const why=reason.value.trim()
  if(!why||!action.selectedIndex||action.value===r.action)throw Error('请选择不同动作，或明确排除原因')
  changes.push({event:r.event,prior:{...r},decision:action.value,why})
  if(action.value===omit)rows=rows.filter(x=>x!==r)
  else Object.assign(r,{why,action:action.value})
  changed()
 })
 cancel.onclick=render
 box.append(action,reason,save,cancel);node.append(box)
}
function render(){
 const a=I.analyze(id,rows),s=spec()
 $('turn').textContent=rows.length+' 条依据'
 $('range').textContent=a.conflicts.length?'存在冲突':(a.lo===a.hi?a.lo:a.lo+' – '+a.hi)+' '+s.unit
 $('fill').style.width=(a.conflicts.length?0:100*(1-Math.log2(a.hi-a.lo+1)/Math.log2(s.range[1]-s.range[0]+1)))+'%'
 $('question').textContent=a.ready?'边界和前提已核对，请审阅候选规则。':a.next?'如果'+desc(a.next)+'，你会怎么做？为什么？':'请先核对下方冲突案例。'
 $('respond').hidden=!a.next
 if(a.next)options($('action'),['请选择',...I.choices(id,a.next),'其他情况，需额外前提'])
 $('conflicts').textContent=a.conflicts.map(x=>x.events.join(' ↔ ')+'　'+x.message).join(' / ')
 $('list').replaceChildren()
 const trace=new Map(a.trace)
 for(const r of rows.slice().reverse()){
  const node=el('aside',''),edit=el('button','核实')
  edit.onclick=()=>{edit.disabled=true;revise(r,node)}
  node.append(edit,el('b',r.event+' · '+(trace.get(r.event)||'需核实')),el('div',desc(r)+' → '+r.action),el('small',r.why))
  $('list').append(node)
 }
 $('rule').textContent=a.ready?(id==='write'?'不能可靠去重时先回查。可靠去重时最多重试'+a.lo+'次。':s.sample.replace(/\d+/,String(a.lo)))+' 条件未知时先补问。':'完成追问后生成候选规则。修订记录 '+changes.length+' 条。'
 $('save').disabled=!ready||!a.ready
 $('archive').disabled=!versions.length
 $('versions').replaceChildren()
 versions.forEach((v,i)=>{
  const node=el('aside',''),load=el('button','载入草稿')
  load.onclick=()=>{if(!rows.length||confirm('将此版本复制到当前草稿？'))draft(v.rows,v.changes)}
  node.append(load,el('b','V'+(i+1)+'　上限 '+v.limit+s.unit+' · '+v.rows.length+' 条依据'),el('div',v.note),el('small',v.at.slice(0,10)+' · '+v.hash.slice(0,16)+' · 修订 '+v.changes.length+' 次'))
  $('versions').prepend(node)
 })
 for(const k of ['cases','answers','grade'])$(k).disabled=!exam
 $('examples').disabled=$('hold').disabled=!versions.length
}
function invalidate(){exam=null;$('paper').disabled=true;$('preview').textContent='';$('metric').textContent=''}
async function init(){
 id=$('domain').value;ready=false;versions=[];invalidate();draft([])
 $('status').textContent='正在检查本地历史'
 let raw
 try{raw=localStorage.getItem(key())}catch{throw Error('请在允许站点存储的浏览器中打开')}
 versions=await I.verify(JSON.parse(raw||'[]'),id)
 ready=true;$('status').textContent=versions.length+' 个已校验版本';render()
}
async function persist(next){
 if(!ready)throw Error('本地历史未通过检查')
 await I.verify(next,id)
 const raw=JSON.stringify(next)
 if(new TextEncoder().encode(raw).length>7500000)throw Error('历史过大，未保存')
 const commit=()=>{
  if((localStorage.getItem(key())||'[]')!==JSON.stringify(versions))throw Error('其他页面已更新历史，刷新后再保存')
  localStorage.setItem(key(),raw)
 }
 if(navigator.locks)await navigator.locks.request(key(),commit);else commit()
 versions=next;invalidate();$('status').textContent=next.length+' 个已校验版本 · 请定期导出备份';changed()
}
$('domain').onchange=run(async()=>{
 if(rows.length&&!confirm('切换领域会清除未保存的草稿，是否继续？')){$('domain').value=id;return}
 await init()
})
$('reply').onclick=run(()=>{
 const x=I.analyze(id,rows).next,why=$('why').value.trim()
 if(!x||!why||!$('action').selectedIndex)throw Error('请选择动作并填写依据')
 const r={...x,event:'INT-'+crypto.randomUUID(),action:$('action').value,why}
 I.check(id,rows.concat(r));rows.push(r);changed()
})
$('save').onclick=run(async()=>{
 if(!$('confirm').checked)throw Error('请先核对并确认保存')
 await persist(await I.append(versions,id,rows,$('note').value.trim(),changes))
})
$('archive').onclick=()=>download('history',versions)
$('restore').onchange=run(async()=>{
 const next=await I.verify(await file('restore'),id)
 if(next.length<=versions.length||versions.some((v,i)=>v.hash!==next[i].hash))throw Error('不允许覆盖、分叉或回退现有历史')
 await persist(next)
})
$('train').onchange=run(async()=>{
 const data=await file('train')
 if(rows.length)throw Error('请先保存并清空草稿')
 draft(data)
})
$('demo').onclick=()=>replace(sample())
$('clash').onclick=()=>replace(sample(false,true))
$('new').onclick=()=>replace([])
$('format').onclick=()=>download('example',sample())
async function make(load){
 invalidate();render()
 exam=await I.exam(id,versions,await load())
 $('preview').textContent=questions().split('\n')[0]
 $('paper').disabled=false
 $('metric').textContent=exam.cases.length+' 道题已生成，所用版本已冻结';render()
}
$('examples').onclick=run(()=>make(()=>sample(true)))
$('hold').onchange=run(()=>make(()=>file('hold')))
function questions(){
 return exam.cases.map((r,i)=>(i+1)+'　'+r.id+'　'+spec().name+'。'+desc(r)+'。你的下一步动作是什么？请说明理由。').join('\n')
}
$('paper').onclick=()=>{
 const a=el('a','')
 a.href=URL.createObjectURL(new Blob(['\uFEFF'+questions()],{type:'text/plain;charset=utf-8'}))
 a.download=id+'-paper.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
$('cases').onclick=()=>download('cases',exam.cases)
$('answers').onclick=()=>download('answers',exam.answers)
$('grade').onclick=run(()=>{
 $('metric').textContent=I.evolution(versions,exam.cases,exam.answers).map((r,i)=>'V'+(i+1)+'　命中 '+r.current+'/'+r.total+'　改进 '+r.fixed+'　退步 '+r.regressed).join('\n')
})
run(init)()