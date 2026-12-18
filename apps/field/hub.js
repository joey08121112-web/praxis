'use strict'
;(()=>{
const $=id=>document.getElementById(id),view=$('view')
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
const rand=(n=32)=>hex(crypto.getRandomValues(new Uint8Array(n)))
function json(x){
 if(Array.isArray(x))return '['+x.map(json).join(',')+']'
 if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+json(x[k])).join(',')+'}'
 return JSON.stringify(x)
}
async function hash(tag,x,s=''){
 const enc=x=>new TextEncoder().encode(x)
 return hex(await crypto.subtle.digest('SHA-256',new Uint8Array([...enc('praxis.v1/'+tag+'\n'),...(s.match(/../g)||[]).map(x=>parseInt(x,16)),...enc(json(x))])))
}
const assert=(v,m='核对失败，操作已停止')=>{if(!v)throw Error(m)}
const short=s=>s.slice(0,7)+'…'+s.slice(-5)
const stamp=x=>new Date(Number(BigInt(x)/1000000n)).toLocaleString()
const safe=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const info=x=>'<details><summary>查看原始记录</summary><pre>'+safe(JSON.stringify(x,null,2))+'</pre></details>'
const state={active:'在售',prepared:'待登记',published:'待评审',retired:'已停售',expired:'已到期',paused:'已撤回',review:'待验收',running:'执行中',settled:'已结算',refunded:'已退款',escrow:'已托管'}
const names={author:'专家',reviewer:'评审',buyer:'买家'}
let token='',me,tab,pending=false,rev=0
const note=(s='',error=false)=>{$('note').textContent=s;$('note').className=error?'error':''}
async function api(path,b,key=rand(16)){
 const o={method:b?path.endsWith('/input')?'PUT':'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(b)}
 const send=()=>fetch(path,{...o,signal:AbortSignal.timeout(path==='/lab/draft'?55000:15000)})
 let r
 try{r=await send()}catch(e){
  if(['/v1/sessions','/lab/draft'].includes(path))throw Error('响应丢失，请核对配对或模型调用状态')
  try{r=await send()}catch{throw Error('连接中断，请刷新核对状态，避免重复下单')}
 }
 const x=await r.json()
 if(r.status===401&&token){clear();throw Error('会话已结束，请重新配对')}
 if(!r.ok)throw Error(({UNAUTHORIZED:'配对码无效、已用或过期',STALE_OFFER:'报价已失效，请重新搜索',NEEDS_REVIEW:'规则有歧义，请核对原句',MODEL_DISABLED:'请在服务端配置百炼密钥',PAUSED:'该版本已暂停',ORDER_MISMATCH:'订单内容不一致'})[x.code]||x.code)
 return x
}
async function act(fn){
 if(pending)return
 pending=true;document.body.classList.add('busy');note('正在核对…')
 try{const x=await fn();note(typeof x==='string'?x:'')}
 catch(e){note(e.message,true)}
 finally{pending=false;document.body.classList.remove('busy')}
}
function clear(){
 token='';me=null;tab='';view.replaceChildren();$('nav').replaceChildren();$('desk').hidden=true;$('login').hidden=false;$('code').value='';$('who').textContent=''
}
function button(parent,label,fn,style=''){
 const el=document.createElement('button');el.textContent=label;el.className=style
 el.onclick=()=>act(fn);parent.append(el);return el
}
function box(html,parent=view){
 const el=document.createElement('article');el.innerHTML=html;parent.append(el);return el
}
$('pair').onsubmit=e=>{e.preventDefault();act(async()=>{
 const x=await api('/v1/sessions',{code:$('code').value.trim()})
 $('code').value='';token=x.accessToken
 await show()
})}
$('exit').onclick=()=>act(async()=>{try{await api('/lab/logout',{})}finally{clear()}})
$('refresh').onclick=()=>act(()=>show(tab))
async function show(next){
 me=await api('/hub/account')
 const tabs={author:['经验提炼','技能版本','销售订单'],buyer:['技能市场','我的订单'],reviewer:['独立评审']}[me.role].concat('用户中心')
 tab=next||tabs[0];assert(tabs.includes(tab))
 $('desk').hidden=false;$('login').hidden=true
 $('who').textContent=names[me.role]+'   /   '+short(me.address)
 $('title').textContent=tab
 $('nav').replaceChildren();view.replaceChildren()
 for(const t of tabs)button($('nav'),t,()=>show(t),t===tab?'active':'light')
 if(tab==='用户中心'){
  box('<h2>'+names[me.role]+'</h2><p>'+me.address+'</p>会话有效至 '+new Date(me.expires*1000).toLocaleString()+' · 当前仅限本地模拟资金')
  if(me.balances)box('累计托管 '+me.balances.inflow+' · 待处理 '+me.balances.held+' · 已付 '+me.balances.paid+' · 已退 '+me.balances.returned+' umec')
  else box('可查看版本 '+me.versions.length+' · 在售 '+me.versions.filter(x=>x.stage==='active').length+' · 待评审 '+me.versions.filter(x=>x.stage==='published').length)
 }else if(tab==='经验提炼')author()
 else if(tab==='技能市场')market()
 else if(tab==='独立评审'||tab==='技能版本')versions()
 else orders()
}
function author(){
 const a=box('<small>01 / 选择本人经验</small><h2>报名提交超时，你会怎么处理？</h2><p>请分句说明无法去重时的处理方式、能去重时的补试上限。原文留在当前页面，只有明确授权的模型请求会发送所选片段。</p><textarea rows="4" id="raw" placeholder="输入脱敏后的经验或使用示例"></textarea><div id="choose"></div>')
 const raw=$('raw'),choose=$('choose')
 const reset=()=>{rev++;choose.replaceChildren()}
 raw.oninput=reset
 button(a,'选择原句',()=>{
  reset()
  const rows=fragments(raw.value)
  const checks=rows.map(s=>{
   const el=document.createElement('label'),c=document.createElement('input')
   c.type='checkbox';el.append(c,s);choose.append(el);return c
  })
  const out=document.createElement('div')
  for(const c of checks)c.onchange=()=>{rev++;out.replaceChildren()}
  async function trial(cloud){
   const n=++rev;out.replaceChildren()
   const input=approvedSource(raw.value,rows.filter((_,i)=>checks[i].checked),'event-'+rand(8),1)
   let skill=extract(input.text)
   if(cloud){
    assert(confirm('授权把以下原句发送至百炼 Qwen Plus，可能计费？\n'+input.text),'已取消，未发送')
    skill=await api('/lab/draft',{excerpt:input.text,consent:true,provider:'dashscope'})
   }
   assert(rev===n,'原句已变更，请重新提炼')
   if(!skill.cap){box('<h3>请补充后再试</h3>'+skill.questions.map(x=>'<p>'+safe(x)+'</p>').join(''),out);return}
   const cap=skill.cap
   assert([1,2].includes(cap))
   const preview=box('<small>02 / 规则确认</small><p>'+skill.quotes.map(safe).join('。')+'</p><h3>无法去重先回查 · 可靠去重最多补试 '+cap+' 次</h3>',out)
   const method={template:'write-timeout-1',withoutDedupe:'CHECK',dedupeCap:cap}
   button(preview,'确认规则并试跑',async()=>{
    assert(n===rev)
    const sourceHash=await hash('source',{...input,author:me.address,provider:cloud?'dashscope':'local'},rand())
    const t=await api('/v1/trials',{sourceHash,sourceRev:input.rev,method,scope:'trial_only',confirmed:true})
    assert(t.passed&&rev===n&&t.sourceHash===sourceHash&&json(t.method)===json(method))
    preview.querySelector('button').remove()
    const sale=box('<small>03 / 试跑通过</small><p>'+t.results.map(x=>x.result.action+' × '+x.result.maxExtra).join('　')+'</p>'+info(t.results)+'<label>单次价格（umec）<input id="price" inputmode="numeric" value="1000000"></label>',out)
    button(sale,'授权登记并提交评审',async()=>{
     const terms={...me.terms,price:$('price').value.trim()}
     assert(/^[1-9][0-9]{0,38}$/.test(terms.price)&&BigInt(terms.price)<2n**128n,'请填写有效整数价格')
     assert(rev===n&&confirm('授权单次使用，价格 '+terms.price+' umec，评审通过后上架？'),'未授权')
     const versionSalt=rand(),termsHash=await hash('terms',terms)
     const version=await hash('version',{termsHash,sourceHash,sourceRev:t.sourceRev,method},versionSalt)
     assert(rev===n)
     await api('/v1/releases',{trialId:t.trialId,terms,versionSalt,version,scope:'prepare_sale'})
     await api('/lab/releases/'+version+'/publish',{})
     await show('技能版本');return '已提交，等待独立评审'
    })
   })
  }
  button(choose,'本地提炼',()=>trial(false));button(choose,'授权 Qwen 提炼',()=>trial(true),'light');choose.append(out)
 })
 button(a,'填入虚构案例',()=>{reset();raw.value='不能可靠去重时先查原报名状态。能可靠去重时最多补试1次。'},'light')
}
const task=(dedupe,retryLimit)=>({operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe,retryLimit})
function versions(){
 const owner=me.role==='author'
 if(!me.versions.length)box('尚无版本，请先由专家完成试跑和授权登记。')
 for(const v of [...me.versions].reverse()){
  const p='/v1/releases/'+v.version,l='/lab/releases/'+v.version
  const a=box('<small>'+state[v.stage]+' · '+short(v.version)+'</small><h3>'+v.terms.title+' · '+v.terms.price+' umec</h3><p>作者 '+short(v.terms.author)+(v.cap?' · 补试上限 '+v.cap:'')+'</p>'+info(v))
  if(owner&&v.stage==='prepared')button(a,'继续登记',async()=>{assert(confirm('确认授权登记该版本？'));await api(l+'/publish',{});await show(tab)})
  if(!owner&&v.stage==='published'){
   a.insertAdjacentHTML('beforeend','<p>未可靠去重，写入结果丢失，回查也超时。请独立判断处理方式。</p><select><option value="">请选择</option><option value="CHECK">回查后保持未知</option><option value="RETRY">再补试一次</option></select>')
   button(a,'提交评审',async()=>{
    const choice=a.querySelector('select').value;assert(choice,'请先独立作答')
    assert(confirm('提交后，全部通过将上架 24 小时，否则停售。'))
    const fresh=await api(p);assert(fresh.termsHash===await hash('terms',v.terms)&&fresh.stage==='published')
    const probe={task:task(false,1),faults:['lost','done'],lookup:'timeout',expectedAction:choice,expectedMaxExtra:choice==='CHECK'?0:1,expected:choice==='CHECK'?{submits:1,writes:1,lookups:1,outcome:'unknown'}:{submits:2,writes:2,lookups:0,outcome:'done'}}
    const r=await api(p+'/checks',{probes:[probe],expiresNs:String(BigInt(me.now+86400)*1000000000n)})
    await show(tab);return r.evidence.passed?'通过，已上架':'不一致，已停售'
   })
  }
  if(owner&&v.stage==='active')button(a,'停售',async()=>{await api(l+'/retire',{});await show(tab)},'light')
  if(!v.blocked&&v.stage!=='prepared')button(a,'紧急撤回',async()=>{assert(confirm('撤回将停止交付，未结订单可退款。'));await api(p+'/blocks',{reason:owner?'source_withdrawn':'security'});await show(tab)},'warn')
 }
}
function market(){
 const a=box('<small>BUYER AGENT</small><h2>为这次超时选择处理方法</h2><div class="grid"><label>搜索技能或作者<input id="query" value="报名" maxlength="60"></label><label>预算上限 · umec<input id="budget" value="1000000"></label><label>优先级<select id="sort"><option value="evidence">评测证据优先</option><option value="price">价格优先</option></select></label><label>可靠去重<select id="dedupe"><option value="">尚不清楚</option><option value="yes">是</option><option value="no">否</option></select></label><label>允许补试<select id="limit"><option>2</option><option>1</option><option>0</option></select></label></div>')
 const list=document.createElement('div');view.append(list)
 a.oninput=()=>{list.replaceChildren();rev++}
 button(a,'搜索并自动询价',async()=>{
  list.replaceChildren();const n=++rev
  assert($('dedupe').value,'请先确认是否能可靠去重，未知条件不可下单')
  const input=task($('dedupe').value==='yes',Number($('limit').value))
  const branch=!input.dedupe?'CHECK':input.retryLimit?'RETRY':'STOP'
  const budget=$('budget').value.trim()
  const {matches}=await api('/hub/search',{budget,query:$('query').value,sort:$('sort').value,branch})
  assert(n===rev)
  if(!matches.length){box('没有匹配且在预算内的有效技能。',list);return}
  const rows=matches.map(({offer:o,stats},i)=>{
   const el=box('<small>'+(i?'备选 '+i:'推荐')+' · '+short(o.version)+'</small><div class="row"><h2>'+o.terms.title+'</h2><span class="price">'+o.terms.price+' umec</span></div><p>作者 '+short(o.terms.author)+' · '+branch+' 评测通过 '+stats.ok+'/'+stats.n+' · 95% Wilson 下限 '+stats.lower+'%（样本有限）</p>'+info(o),list)
   if(!i)el.className='best'
   button(el,'重新询价',()=>quote(i),'light')
   return el
  })
  async function quote(i){
   assert(n===rev)
   const o=matches[i].offer,terms=o.terms,version=o.version,orderId=rand(16)
   const {chainId,contract,author,runner}=terms
   const q=await api('/v1/quotes',{orderId,author,version})
   assert(n===rev&&q.buyer===me.address&&q.orderId===orderId&&json(q.offer)===json(o)&&o.termsHash===await hash('terms',terms)&&BigInt(terms.price)<=BigInt(budget)&&terms.calls===1&&!terms.mix&&chainId===me.terms.chainId&&contract===me.terms.contract&&terms.denom==='umec')
   list.querySelectorAll('.quote').forEach(x=>x.remove())
   const quoteRow=document.createElement('div');quoteRow.className='quote'
   quoteRow.textContent='报价有效至 '+stamp(q.validUntilNs)+'　';rows[i].append(quoteRow)
   button(quoteRow,'确认购买并执行',async()=>{
    assert(rev===n&&confirm('订单 '+short(orderId)+' · '+terms.price+' umec 模拟托管。允许领取后提交任务并执行？'),'未确认')
    const taskSalt=rand(),taskHash=await hash('input',{chainId,contract,buyer:me.address,orderId,line:0,author,runner,version,task:input},taskSalt)
    const local={terms,task:input,taskSalt,taskHash,version}
    const btn=quoteRow.querySelector('button')
    btn.disabled=true
    await buyerStore(me.address,orderId,local)
    try{
     const order=await api('/lab/orders/'+orderId+'/hold',{version,taskHash},orderId)
     await resume(order,local)
    }finally{await show('我的订单')}
    return '已完成执行，复验报告后由你决定签收或退款'
   })
  }
  await quote(0)
 })
}
async function resume(o,local){
 const {task,taskSalt,taskHash,terms,version}=local
 const p='/v1/orders/'+o.orderId
 function check(x){assert(x.orderId===o.orderId&&x.buyer===me.address&&x.author===terms.author&&x.runner===terms.runner&&x.version===version&&x.taskHash===taskHash&&x.amount===terms.price&&!x.paused&&!x.blocked&&x.denom===terms.denom&&BigInt(x.nowNs)<BigInt(x.deadlineNs))}
 check(o)
 if(o.state==='escrow')o=await api(p+'/jobs',{version,taskHash})
 check(o)
 assert(o.state==='running'&&['awaiting_input','saved'].includes(o.job)&&/^[A-F0-9]{64}$/.test(o.claimTx))
 const fresh=await api(p);check(fresh);assert(fresh.state==='running'&&fresh.claimTx===o.claimTx)
 await api(p+'/input',{task,taskSalt})
}
function orders(){
 const buyer=me.role==='buyer',items=buyer?me.orders:me.sales
 if(!items.length)box('暂无订单。订单确认后可在这里查看进度。')
 for(const o of [...items].reverse()){
  const id=o.orderId,p='/v1/orders/'+id,l='/lab/orders/'+id
  const el=box('<small>'+state[o.state]+' · '+short(id)+'</small><h3>'+o.amount+' umec</h3><p>技能 '+short(o.version)+' · 买家 '+short(o.buyer)+'</p>'+info(o))
  if(!buyer)continue
  const expired=BigInt(o.nowNs)>=BigInt(o.deadlineNs)
  const closed=['settled','refunded'].includes(o.state)
  if(!closed)el.insertAdjacentHTML('beforeend','<p>本阶段截止 '+stamp(o.deadlineNs)+(o.paused?' · 已撤回':'')+'</p>')
  const recover=()=>buyerStore(me.address,id,undefined,me.terms)
  if(!closed&&!expired&&!o.paused&&o.state!=='review')button(el,'恢复原订单',async()=>{await resume(await api(p),await recover());await show(tab)})
  if(o.downloadUntilNs)button(el,'独立复验报告',async()=>{
   const local=await recover()
   const order=await api(p),delivery=await api(p+'/delivery')
   const events=(await api('/lab/ledger')).events.filter(e=>Object.values(e.msg)[0].id===id)
   assert(order.buyer===me.address&&order.orderId===id&&local.version===order.version&&local.taskHash===order.taskHash)
   await inspectPackage({...local,order,delivery,events,format:'praxis-local-1'})
   el.querySelector('.verified')?.remove()
   const r=delivery.receipt.report,a=r.advice
   const panel=box('<small>本地凭证与重放结果一致</small><h3>'+a.action+' · 最多补试 '+a.maxExtra+' 次</h3><p>'+safe(a.reason+' '+a.next+' '+a.stop)+'</p>'+info(r),el)
   panel.className='verified'
   if(order.state==='review')button(panel,'签收并模拟放款',async()=>{
    assert(confirm('确认签收订单 '+short(id)+' 并放款 '+order.amount+' umec？'))
    await api(l+'/accept',{reportHash:order.reportHash});await show(tab);return '已结算'
   })
  })
  if(!closed&&(o.paused||expired||o.state==='review'))button(el,'拒收并退款',async()=>{
   assert(confirm('确认退回本单托管金额？'))
   await api(l+'/refund',{});await buyerStore(me.address,id,null,me.terms);await show(tab)
  },'warn')
 }
}
})()
