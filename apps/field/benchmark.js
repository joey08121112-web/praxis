'use strict'
const el=id=>document.getElementById(id),D=Domains
const graph=orbit(el('net'),note=>el('note').textContent=note)
const samples={
 returns:[[true,80,'进入快速复核'],[true,150,'进入快速复核'],[true,199,'主管复核'],[true,280,'主管复核'],[false,90,'补齐凭证'],[null,5,'补问条件']],
 qa:[[true,0,'常规复核'],[true,2,'加严复检'],[true,3,'加严复检'],[false,2,'重新拍摄'],[null,1,'补问条件'],[true,null,'补问条件']],
 write:[[true,0,'停止补试'],[true,1,'补试 1 次'],[true,2,'补试 2 次'],[false,1,'回查原状态'],[null,2,'补问条件'],[true,null,'补问条件']]
}
let pair,items,locked,score,example,epoch=0
const hex=x=>Array.from(new Uint8Array(x),b=>b.toString(16).padStart(2,'0')).join('')
async function digest(x){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x))))}
function table(id,rows){
 const t=document.createElement('table')
 rows.forEach((row,i)=>{
  const tr=t.insertRow()
  if(i&&row[3]!==row[4])tr.className='changed'
  row.forEach(value=>{
   const c=document.createElement(i?'td':'th')
   c.textContent=value??'未知';tr.append(c)
  })
 })
 el(id).replaceChildren(t)
}
function showRows(id,rows,graded=false){
 const s=D.specs[el('domain').value]
 table(id,[['编号',s.gate,s.field+' / '+s.unit,'V1','V2',...(graded?['参考动作','变化']:[])],...rows.map((r,i)=>[r.id||i+1,r.gate===null?'未知':r.gate?'是':'否',r.value,r.before,r.after,...(graded?[r.target,r.oldOK===r.newOK?r.newOK?'均正确':'均不符':r.newOK?'改进':'退步']:[])])])
}
function clear(){
 epoch++;locked=score=null
 for(const id of ['commit','scores','result','errors'])el(id).replaceChildren()
 for(const id of ['answers','export','reveal'])el(id).disabled=true
 el('answers').value=''
 el('lock').disabled=!pair||!items
}
function invalidate(){
 pair=null;clear();el('bounds').replaceChildren();el('net').hidden=true;el('net').style.visibility='hidden'
 el('summary').textContent='请重新对比版本';el('note').textContent='规则已更改，原预测已清除'
}
function apply(){
 invalidate()
 const id=el('domain').value
 pair=['v1','v2'].map(k=>D.parse(id,el(k).value))
 const rows=D.compare(...pair)
 el('net').hidden=false;el('net').style.visibility='visible'
 graph.update(...pair,rows);graph.zoom(0)
 el('note').textContent='上层为领域与版本，中间为输入组合，下层为决策结果。'
 el('summary').textContent=rows.length+' 组边界条件 · '+rows.filter(x=>x.before!==x.after).length+' 处改判'
 showRows('bounds',rows);clear()
}
function demo(){
 example=true;el('cases').value=''
 items=samples[el('domain').value].map(([gate,value],i)=>({id:'Q'+(i+1),gate,value}))
 clear();el('commit').textContent='已选择 6 道虚构示例题'
}
function reset(){
 const id=el('domain').value,s=D.specs[id]
 el('v1').value=s.sample;el('v2').value=s.alt
 el('guide').textContent='阈值范围 '+s.range.join(' – ')+' '+s.unit+'。保留原句格式，修改数值即可。'
 el('format').textContent='案例 [{"id":"x","gate":false,"value":1}]　答案 [{"id":"x","action":"'+s.block+'"}]。gate 表示'+s.gate+'，value 表示'+s.field+'。未知填 null。'
 apply();demo()
}
async function loadFile(field){
 const file=el(field).files[0]
 if(!file||file.size>131072)throw Error('请选择不超过 128 KiB 的文件')
 return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(await file.arrayBuffer()))
}
function grade(answers){
 if(!locked||score)throw Error('请重新锁定预测')
 score=D.grade(locked.payload.rows,answers)
 el('answers').disabled=el('reveal').disabled=true
 el('result').textContent=(example?'虚构样例':'外部答案')+'　V1 '+score.old+'/'+score.total+'　V2 '+score.current+'/'+score.total+'　改进 '+score.fixed+'　退步 '+score.regressed
 showRows('scores',score.results,true)
}
const guard=fn=>async()=>{el('errors').textContent='';try{await fn()}catch(e){el('errors').textContent=e.message}}
el('cases').onchange=guard(async()=>{
 items=null;example=false;clear();const ticket=epoch
 const rows=await loadFile('cases')
 if(ticket!==epoch)return
 if(!pair)throw Error('先对比版本')
 D.predict(...pair,rows);items=rows;clear()
 el('commit').textContent='外部案例 '+rows.length+' 条 · 尚未锁定'
})
el('lock').onclick=guard(async()=>{
 if(!pair||!items||locked)return
 el('lock').disabled=true
 const ticket=++epoch
 const payload={format:'praxis-eval-1',sample:example,domain:pair[0].id,versions:pair.map(v=>v.limit),salt:hex(crypto.getRandomValues(new Uint8Array(16))),rows:D.predict(...pair,items)}
 const sha256=await digest(payload)
 if(ticket!==epoch)return
 locked={payload,sha256}
 el('commit').textContent='已锁定 '+items.length+' 条预测 · SHA-256 '+sha256
 el('export').disabled=false;el('reveal').disabled=!example;el('answers').disabled=example
})
el('answers').onchange=guard(async()=>{
 const ticket=epoch,answers=await loadFile('answers')
 if(ticket===epoch&&!example)grade(answers)
})
el('reveal').onclick=guard(()=>{if(example)grade(samples[el('domain').value].map((x,i)=>({id:items[i].id,action:x[2]})))})
el('export').onclick=()=>{
 if(!locked)return
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify({...locked,score},null,2)],{type:'application/json'}))
 a.download='Praxis-'+locked.sha256.slice(0,12)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
el('demo').onclick=demo;el('apply').onclick=guard(apply)
el('v1').oninput=el('v2').oninput=invalidate
el('reset').onclick=el('domain').onchange=reset
for(const [k,v] of [['less',-.2],['more',.2],['home',0]])el(k).onclick=()=>graph.zoom(v)
reset()