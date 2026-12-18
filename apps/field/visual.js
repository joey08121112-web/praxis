'use strict'
const el=id=>document.getElementById(id)
const labels={found:'查到',hidden:'隐藏',timeout:'超时',unavailable:'禁用'}
const names={action:'动作',maxExtra:'补试上限',submits:'提交次数',writes:'写入次数',lookups:'回查次数',outcome:'最终状态'}
let data,index=16
el('cap').value=location.hash==='#2'?'2':'1'
function draw(){
 const cap=+el('cap').value,mode=el('mode').value
 const choice={standard:decide,blind:()=>({action:'RETRY',maxExtra:1}),over:(t,c)=>decide({...t,retryLimit:2},c)}
 const rows=sweep(cap,{decide:choice[mode],replay})
 data={template:'write-timeout-1',cap,mode,rows}
 el('pass').textContent=rows.filter(r=>!r.failed.length).length+' / 48'
 el('dup').textContent=rows.filter(r=>r.actual.writes>1).length+' / 48'
 el('manual').textContent=rows.filter(r=>r.actual.outcome!=='done').length+' / 48'
 const grid=el('grid')
 grid.innerHTML='<span></span><b style="grid-column:span 4">丢失 1 次</b><b style="grid-column:span 4">丢失 2 次</b><span>去重</span>'+Object.values(labels).map(x=>'<span>'+x+'</span>').join('').repeat(2)
 rows.forEach((r,i)=>{
  if(i%8===0){
   const label=document.createElement('span')
   label.textContent=(r.dedupe?'有':'无')+' / '+r.retryLimit
   grid.append(label)
  }
  const b=document.createElement('button')
  b.className=r.failed.length?'bad':r.actual.outcome==='done'?'':'hold'
  b.textContent=b.className==='bad'?'×':b.className?'—':'✓'
  b.title=describe(r)
  b.setAttribute('aria-label',b.title+' '+b.textContent)
  b.onclick=()=>select(i)
  grid.append(b)
 })
 const first=rows.findIndex(r=>r.failed.length)
 el('jump').disabled=first<0
 select(first<0?index:first)
}
function describe(r){return (r.dedupe?'可靠去重':'无可靠去重')+' · 上限 '+r.retryLimit+' · 丢包 '+r.lost+' · 回查'+labels[r.lookup]}
function select(i){
 index=i
 const r=data.rows[i]
 document.querySelectorAll('#grid button').forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
 el('scenario').textContent='场景 '+String(i+1).padStart(2,'0')+'　'+(r.failed.length?'发现反例':'符合规则')
 el('condition').textContent=describe(r)
 function track(id,name,v){
  const steps=['首次写入','未收回执']
  for(let n=1;n<v.submits;n++)steps.push(r.dedupe?'同号去重':'重复写入',n<r.lost?'未收回执':'收到回执')
  if(v.lookups)steps.push('回查'+labels[r.lookup])
  steps.push(v.outcome==='done'?'确认成功':'转人工核查')
  el(id).innerHTML='<b>'+name+'</b><div class="track">'+steps.map(x=>'<span class="'+(x==='重复写入'?'warn':x==='确认成功'?'good':'')+'">'+x+'</span>').join(' › ')+'</div>提交 '+v.submits+' 次　写入 '+v.writes+' 次　回查 '+v.lookups+' 次'
 }
 track('base','直接重发一次',r.baseline)
 track('live',el('mode').selectedOptions[0].textContent,r.actual)
 el('detail').textContent=r.failed.length?'与预期不符的字段有 '+r.failed.map(k=>names[k]).join('、'):!r.dedupe?'无法保证只写一次，停止补发。'+(r.lookup==='found'?'回查已确认成功。':'状态待人工确认。'):'允许补试 '+r.actual.maxExtra+' 次，取专家与买家上限的较小值。'
}
el('jump').onclick=()=>{for(let n=1;n<=48;n++){const i=(index+n)%48;if(data.rows[i].failed.length)return select(i)}}
el('mode').onchange=el('cap').onchange=draw
el('save').onclick=()=>{
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 a.download='praxis-'+data.mode+'-'+data.cap+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}
draw()
