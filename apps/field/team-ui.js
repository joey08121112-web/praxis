'use strict'
const el=k=>document.getElementById(k)
const offline=typeof recordings!=='undefined',begin=Date.now()
const titles=['提炼规则并试跑','发布并独立评审','确认双单托管','领取 A 并复验交付','确认 A 放款','验证 B 到期退款']
const hints=['从虚构案例中选取三段依据。作者只允许使用这一份样例试跑。','检查评审前能否购买，再用回查超时的新题测试。评审为本机模拟角色。','A 和 B 各 0.01 模拟 MEC，总计 0.02。只有 A 会发送任务。','先核对执行地址和领取记录。再复演两组故障，并尝试修改回执。','请先查看下方结果。确认后模拟结算 A，检查本地签名。','先尝试提前退款，再快进 15 分钟。核对 B 的退款与两单余额。']
let session,run,pack,n=0,busy=false,choice
const line=(k,t)=>{el(k).textContent=t}
function display(){
 const list=el('steps');list.replaceChildren()
 titles.forEach((name,i)=>{
  const li=document.createElement('li'),num=document.createElement('b')
  li.className=i<n?'done':i===n?'active':''
  num.textContent=i<n?'✓':('0'+(i+1))
  li.append(num,name);list.append(li)
 })
 line('heading',n===6?'双单复核完成':titles[n])
 line('help',n===6?'A 已结算，B 已退款。托管余额为零。可在下方填写测试反馈。':hints[n])
 line('next',n===6?'完成':(offline?'回放 · ':'')+titles[n]+' →')
 el('feedback').hidden=n!==6
 el('choice').disabled=busy||n>=3
 el('next').disabled=el('auto').disabled=busy||n===6
 el('auto').hidden=n>=5
 if(n>=3)line('orders','A　'+run.orders[0].slice(0,8)+' · '+(n===3?'已托管':n===4?'待验收':'已结算')+'　　 B　'+run.orders[1].slice(0,8)+' · '+(n<6?'未交付':'已退款'))
 if(n>=4){
  const {advice:a,cases}=run.report
  const div=el('report');div.replaceChildren()
  const box=document.createElement('aside')
  box.textContent=a.reason+a.next+a.stop
  div.append(box)
  for(const [i,c] of cases.entries()){
   const title=document.createElement('b')
   title.textContent='故障 '+(i+1)+' · '+(choice==='no'?(i?'回查超时':'回查成功'):(i?'连续丢失两次回执':'丢失一次回执'))
   div.append(title)
   for(const [name,r] of [['直接补发',c.baseline],['专家规则',c.applied]]){
    const bar=document.createElement('div'),inner=document.createElement('i')
    bar.className='track';inner.style.width=50*r.writes+'%';if(r.writes>1)inner.style.background='#e09746'
    bar.append(inner)
    div.append(document.createElement('br'),name+'　提交 '+r.submits+' 次　写入 '+r.writes+' 条　回查 '+r.lookups+' 次',bar)
   }
  }
 }
 if(n>=5)line('pin','本轮本地签发方公钥指纹 '+run.pin)
}
async function advance(){
 if(n===0||n===2)choice=el('choice').value
 if(choice==='unknown')throw Error('请先向服务端确认能否在整个重试窗口按相同编号和内容去重。没有下单。')
 if(offline){
  const record=recordings[choice]
  run=record.run;pack=record.pack
 }else{
  run=await session.step(n,choice);pack=session.receipt()
 }
 if(n===4){
  const result=await verifyProof(pack,run.pin)
  if(result.orderId!==run.orders[0]||JSON.stringify(run.report)!==JSON.stringify(pack.delivery.receipt.report))throw Error('签名核对失败')
 }
 if(n===5){
  const b=run.ledger[3],r=run.ledger[7],id=run.orders[1]
  if(run.ledger.length!==8||id===run.orders[0]||b.msg.buy.id!==id||r.msg.refund.id!==id||b.sender!==r.sender||r.sender!==pack.order.buyer||b.funds[0].amount!=='1000000'||b.funds[0].denom!=='umec'||BigInt(r.blockTimeNs)-BigInt(b.blockTimeNs)<900000000000n)throw Error('退款流水异常')
 }
 const event=run.events[n++]
 for(const k of ['held','paid','returned'])line(k,(Number(event.balances[k])/1e8).toFixed(2))
 const p=document.createElement('p')
 p.textContent='0'+n+'　'+event.detail;el('log').prepend(p)
 display()
}
async function go(auto){
 if(busy||n>=6)return
 busy=true;display();line('error','')
 try{
  do{await advance();if(auto)await new Promise(ok=>setTimeout(ok,230))}while(auto&&n<6)
 }catch(e){line('error',e.message);if(choice==='unknown')choice=null}
 finally{busy=false;display()}
}
function save(name,obj){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));a.download=name+'.json';a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
el('next').onclick=()=>go(false)
el('auto').onclick=()=>go(true)
el('download').onclick=()=>save('Praxis-feedback-'+run.orders[0].slice(0,8),{mode:offline?'OFFLINE_REPLAY':'LOCAL_HTTP',expert:run.expert,version:run.version,orders:run.orders,events:run.events,choice,elapsedSeconds:Math.round((Date.now()-begin)/1000),before:el('before').value,change:el('change').value,again:el('again').value})
el('receipt').onclick=()=>save('Praxis-receipt-'+run.orders[0].slice(0,8),pack)
async function initTeam(){
 if(offline){
  line('mode','离线回放 · 已录制的两组本地测试')
  line('auto','自动回放本轮')
  line('intro','选择条件，查看此前实跑记录。浏览器会重新验签 A 并核对 B 的退款时间。此页不创建新订单。')
  line('footer','合成数据 · A 的公钥与示例同包，仅验证内部一致性。B 为未签名的模拟流水。刷新可切换另一场景。')
 }else{
  const key=location.hash.slice(1)
  history.replaceState(null,'',location.pathname)
  const res=await fetch('/team-seed',{method:'POST',headers:{Authorization:'Bearer '+key}})
  if(!res.ok)throw Error('启动链接已失效，请关闭测试窗口并重新运行 TEAM-START.cmd')
  session=await Journey.create('',await res.json())
 }
 display()
}
initTeam().catch(e=>{line('error',e.message);el('auto').disabled=true})