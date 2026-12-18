'use strict'
function orbit(canvas,onPick){
 const ctx=canvas.getContext('2d')
 let yaw=-.32,pitch=.19,scale=1,drag,points=[],edges=[],hits=[]
 const project=({x,y,z})=>{
  const u=x*Math.cos(yaw)-z*Math.sin(yaw),v=z*Math.cos(yaw)+x*Math.sin(yaw)
  const d=950/(950+v*Math.cos(pitch)+y*Math.sin(pitch))
  return {x:u*d,y:(y*Math.cos(pitch)-v*Math.sin(pitch))*d,d}
 }
 function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,devicePixelRatio||1)
  canvas.width=w*dpr;canvas.height=h*dpr
  ctx.scale(dpr,dpr);ctx.translate(w/2,h/2)
  const ratio=Math.min(w/790,h/425)*scale
  ctx.scale(ratio,ratio)
  const p=points.map(n=>({...n,...project(n)}))
  for(const [i,j] of edges){
   ctx.beginPath();ctx.moveTo(p[i].x,p[i].y);ctx.lineTo(p[j].x,p[j].y)
   ctx.strokeStyle=p[j].color+'88';ctx.lineWidth=1.6;ctx.stroke()
  }
  hits=[]
  for(const n of p.sort((a,b)=>a.d-b.d)){
   const r=n.size*Math.sqrt(n.d)
   ctx.fillStyle=n.color;ctx.shadowColor=n.color;ctx.shadowBlur=12
   ctx.beginPath();ctx.arc(n.x,n.y,r,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0
   if(n.title){
    ctx.textAlign='center';ctx.font='bold 15px system-ui'
    const y=n.y+(n.side||1)*(r+17)
    const m=ctx.measureText(n.title).width
    ctx.fillStyle='#102b35';ctx.fillRect(n.x-m/2-4,y-13,m+8,24)
    ctx.fillStyle='#f4fffe';ctx.fillText(n.title,n.x,y+5)
   }
   hits.push({x:w/2+n.x*ratio,y:h/2+n.y*ratio,r:Math.max(11,r*ratio),n})
  }
 }
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,yaw,pitch}}
 canvas.onpointermove=e=>{
  if(!drag)return
  yaw=drag.yaw+(e.clientX-drag.x)*.009
  pitch=Math.max(-1,Math.min(1,drag.pitch+(e.clientY-drag.y)*.008));draw()
 }
 canvas.onpointerup=e=>{
  if(drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5){
   const h=hits.slice().reverse().find(p=>Math.hypot(p.x-e.offsetX,p.y-e.offsetY)<p.r)
   if(h)onPick(h.n.note)
  }
  drag=null
 }
 canvas.onpointercancel=()=>drag=null
 new ResizeObserver(draw).observe(canvas)
 return {zoom:n=>{if(!n){scale=1;yaw=-.32;pitch=.19}else scale=Math.max(.6,Math.min(2,scale+n));draw()},
 update(a,b,rows){
  points=[];edges=[]
  const s=Domains.specs[a.id]
  const add=(x,y,z,title,color,size,note,side)=>points.push({x,y,z,title,color,size,note,side})-1
  add(0,-145,0,s.name,'#fff6d6',13,s.gate+' · '+s.field,-1)
  for(const [i,v] of [a,b].entries()){
   const sign=i?1:-1
   const k=add(sign*212,-70,sign*76,'V'+(i+1)+' · '+v.limit+s.unit,i?'#6de8ca':'#99bdff',14,v.quotes.join('。'),-1)
   edges.push([0,k])
  }
  const values=[...new Set(rows.flatMap(r=>[r.before,r.after]))]
  const acts=values.map((act,i)=>add((i-(values.length-1)/2)*135,137,45*Math.cos(i),act,'#b2c9fa',9,'结果 · '+act))
  rows.forEach((r,i)=>{
   const theta=2*Math.PI*i/rows.length
   const k=add(266*Math.cos(theta),38+26*Math.sin(theta),165*Math.sin(theta),'',r.before===r.after?'#68dac5':'#ffb353',r.before===r.after?5:9,'条件 '+(r.gate===null?'未知':r.gate?'具备':'不具备')+' · '+(r.value??'未知')+' · '+r.before+' → '+r.after)
   edges.push([1,k],[2,k])
   for(const v of new Set([r.before,r.after]))edges.push([k,acts[values.indexOf(v)]])
  })
  draw()
 }}
}