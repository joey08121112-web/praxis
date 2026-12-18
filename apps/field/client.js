'use strict'
const $=id=>document.getElementById(id)
const names={ASK:'补问条件',CHECK:'只回查',STOP:'不再补试',RETRY1:'补试最多 1 次',RETRY2:'补试最多 2 次'}
$('quiz').innerHTML=questions.map(([q],i)=>'<label>'+ (i+1)+' · '+q+'<select id="answer'+i+'"><option value="">选择行动</option>'+Object.entries(names).map(([k,n])=>'<option value="'+k+'">'+n+'</option>').join('')+'</select></label>').join('')
$('quiz').onchange=()=>reset()
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const rand=(n=32)=>hex(crypto.getRandomValues(new Uint8Array(n)))
const enc=x=>new TextEncoder().encode(x)
function canon(x){
 if(Array.isArray(x))return '['+x.map(canon).join(',')+']'
 if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}'
 return JSON.stringify(x)
}
async function hash(tag,x,salt=''){
 const input=new Uint8Array([...enc('praxis.v1/'+tag+'\n'),...(salt.match(/../g)||[]).map(h=>parseInt(h,16)),...enc(canon(x))])
 return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',input)))
}
let session={},terms,trial,offer,quote,busy=false
async function api(path,b,method=b?'POST':'GET'){
 const headers={'Content-Type':'application/json'}
 if(session.accessToken)headers.Authorization='Bearer '+session.accessToken
 if(b)headers['Idempotency-Key']=rand(16)
 const opts={method,headers,body:JSON.stringify(b)}
 const r=await fetch(path,opts).catch(err=>{if(path==='/lab/draft')throw Error('模型请求未确认，未自动重发');return fetch(path,opts)})
 const data=await r.json()
 if(['SIMILAR_LIMIT','DAILY_LIMIT','ACCOUNT_LIMIT'].includes(data.code))throw Error('当前账户触发调用限制。请暂停重试，未交付的托管单到期后可退款。')
 if(data.code==='NEEDS_REVIEW')throw Error('原句条件、引文或补试次数不能相互印证。请保留完整条件，核对后重新授权。')
 if(data.code==='REDACT_REQUIRED')throw Error('检测到疑似个人信息或凭据，请先脱敏。未调用云模型。')
 if(data.code==='MODEL_AUTH'){
  $('providerStatus').textContent='百炼鉴权失败 · 请检查配置'
  throw Error('百炼拒绝鉴权，请在启动端核对北京地域和项目授权。')
 }
 if(data.code==='UNAUTHORIZED')throw Error(path==='/v1/sessions'?'配对码无效、已用或已过期。请在启动窗口按回车，复制同一角色最新的配对码，5 分钟内使用。':'会话已失效。请先保存未提交的原文，再刷新并重新配对。')
 if(data.code==='MODEL_THROTTLED')throw Error('百炼限流或配额不足，请检查项目额度。未自动重发。')
 if(data.code==='MODEL_LIMIT'||data.code==='SESSION_LIMIT')throw Error('请求过于频繁，请等待一分钟再试')
 if(data.code==='SERVICE_UNAVAILABLE')throw Error('服务不可用或未配置，请使用本地提取候选')
 if(!r.ok)throw Error(data.code+' · 请核对权限、版本及时间，刷新查看当前状态')
 return data
}
function show(id,text){$(id).hidden=false;$(id).textContent=text}
function reset(){globalThis.hideEvidence?.(); modelDraft=null;$('adopt').hidden=true; $('proof').hidden=true; $('meter').hidden=true;trial=null;$('sale').hidden=$('result').hidden=true;$('permit').checked=$('confirm').checked=false}
let modelDraft=null,selected=[],sourceSnapshot='',generation=0
function source(){
 if(sourceSnapshot!==$('story').value)throw Error('请先列出并勾选本次授权原句')
 return approvedSource(sourceSnapshot,selected.filter(x=>x.checked).map(x=>x.value),$('eventId').value.trim(),Number($('rev').value))
}
function invalidate(){generation++;reset();$('excerpt').value='';$('consent').checked=false;$('quotes').textContent='请重新核对'}
$('eventId').oninput=$('rev').oninput=invalidate
$('story').oninput=()=>{generation++;selected=[];sourceSnapshot='';$('parts').replaceChildren();reset();$('excerpt').value='';$('consent').checked=false;$('quotes').textContent='已修改，请重新核对'}
$('prediction').onchange=$('cap').onchange=()=>{generation++;reset()}
$('ded').onchange=$('limit').onchange=()=>{quote=null;$('buy').hidden=$('bill').hidden=true}
const label={done:'确认成功',unknown:'未知',stopped:'停止待核',active:'在售',retired:'未在售',published:'待评审',paused:'已暂停',prepared:'未登记',expired:'已到期',settled:'已结算',refunded:'已退款',review:'待验收',escrow:'已托管',running:'已领取'}
const btn=(act,id,text)=>'<button data-act="'+act+'" data-id="'+id+'">'+text+'</button>'
const task=(dedupe,retryLimit)=>({operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe,retryLimit})
const stat=r=>r.submits+' 次提交 · '+r.writes+' 条写入 · '+r.lookups+' 次查询 · '+label[r.outcome]
const order=id=>'/v1/orders/'+id
const lab=id=>'/lab/orders/'+id
const release=id=>'/v1/releases/'+id
const reportCache=new Map()
async function bundle(id){
 const original=await buyerStore(session.address,id,undefined,terms)
 const o=await api(order(id))
 if(o.buyer!==session.address||!o.downloadUntilNs||o.orderId!==id)throw Error('订单不可复验')
 const delivery=await api(order(id)+'/delivery')
 const events=(await api('/lab/ledger')).events.filter(x=>Object.values(x.msg)[0].id===id)
 const pack={format:'praxis-local-1',order:o,delivery,events,terms:original.terms,task:original.task,taskSalt:original.taskSalt}
 await inspectPackage(pack)
 return pack
}
async function resume(id){
 const original=await buyerStore(session.address,id,undefined,terms)
 let o=await api(order(id))
 const {task,taskSalt,terms:t,version}=original
 const {chainId,contract,author,runner}=t
 const taskHash=await hash('input',{chainId,contract,buyer:session.address,orderId:id,line:0,author,runner,version,task},taskSalt)
 const identity=[id,version,taskHash,session.address,t]
 Handoff.match(o,...identity)
 if(o.state==='escrow'){
  const ack=await api(order(id)+'/jobs',{version,taskHash})
  Handoff.claimed(ack,...identity)
  o=await api(order(id))
  if(o.claimTx!==ack.claimTx)throw Error('领取流水不一致，停止交接')
 }
 if(o.state==='running'){
  Handoff.claimed(o,...identity)
  await api(order(id)+'/input',{task,taskSalt},'PUT')
 }
 await refresh();return verify(id)
}
async function signedBundle(id){
 const original=await buyerStore(session.address,id,undefined,terms)
 const proof=await api('/lab/proof/'+id)
 const pack={...proof.snapshot,task:original.task,taskSalt:original.taskSalt,proof}
 await inspectPackage(pack)
 return pack
}
async function download(id){
 const pack=await signedBundle(id)
 if(pack.order.state!=='settled')throw Error('仅结算后可导出')
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(pack,null,2)],{type:'application/json'}))
 a.download='Praxis-'+id+'.json'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
async function refresh(){
 
 const d=await api('/lab/home')
 if(session.role==='author' && $('providerStatus')){
  const info=await api('/lab/model-status')
  $('providerStatus').textContent=info.verified?'百炼已验证 · 本次作者会话调用成功 · 每次发送需授权':info.configured?'百炼密钥已配置 · 尚未验证可用性 · 仅单次授权后发送':'百炼未配置 · 可继续本地规则提炼 · 不会自动调用云端'
 }
 terms=d.terms;globalThis.prxRole?.(session.role); if(globalThis.syncCenter) await globalThis.syncCenter()
 const buyer=session.role==='buyer'
 $('records').hidden=false;$('advance').hidden=!buyer
 $('title').textContent=buyer?'我的订单':'版本记录'
 if(!buyer){
 $('list').innerHTML=d.versions.reverse().map(v=>'<div class="unit"><code>'+v.version.slice(0,18)+'</code>　'+label[v.stage]+
 (v.stage==='published'&&session.role==='reviewer'?btn('review',v.version,'提交评审'):'')+
 (v.stage==='active'&&session.role==='author'?btn('retire',v.version,'普通停售'):'')+(!v.blocked&&v.stage!=='prepared'?btn('block',v.version,'紧急撤回'):'')+'</div>').join('')||'暂无版本'
 return
 }
 const ledger=await api('/lab/ledger')
 const {inflow,held,paid,returned}=ledger.balances
 show('balance','模拟资金核对 · umec　累计托管 '+inflow+'　锁定 '+held+'　已付 '+paid+'　已退 '+returned)
 $('log').textContent=ledger.events.map(e=>Object.keys(e.msg)[0]+'  '+JSON.stringify(e.msg)).join('\n')
 const offers=(await api('/v1/offers')).offers
 function choose(){
  $('ded').onchange()
  const ranked=Handoff.rank(offers,terms,$('budget').value,BigInt(Date.now())*1000000n)
  offer=ranked[0]
  $('catalog').textContent=offer?'买方筛选通过 '+ranked.length+' / '+offers.length+' · 推荐评审剩余有效期最长的版本 '+offer.version.slice(0,12):'暂无符合用途、有效期及预算的版本'
  $('quote').disabled=!offer
 }
 $('budget').oninput=choose
 choose()
 $('quote').disabled=!offer
 reportCache.clear()
 $('list').innerHTML=d.orders.reverse().map(o=>{
 const id=o.orderId,end=BigInt(o.deadlineNs)<=BigInt(o.nowNs)
 const closed=!!o.closedAtNs
 return '<div class="unit"><code>'+id.slice(0,12)+'</code>　<b>'+label[o.state]+'</b>　'+(o.paused?'已撤回':'')+
 (o.downloadUntilNs?btn('verify',id,'复核交付'):'')+
 (o.state==='settled'&&o.downloadUntilNs?btn('export',id,'导出复验包'):'')+
 (!end&&!o.paused&&['running','escrow'].includes(o.state)?btn('resume',id,'恢复原任务'):'')+
 (!closed&&(o.paused||end||o.state==='review')?btn('refund',id,'整单退款'):'')+'<div id="r'+id+'"></div></div>'
 }).join('')||'暂无订单'
}
async function verify(id){
 reportCache.delete(id)
 $('r'+id).replaceChildren()
 const {order:o,delivery:d}=await bundle(id),r=d.receipt
 if(!o.downloadUntilNs||r.orderId!==id||r.version!==o.version||r.claimTx!==o.claimTx||r.buyer!==session.address||r.runner!==o.runner||r.author!==o.author||r.taskHash!==o.taskHash||r.contract!==terms.contract||r.chainId!==terms.chainId||r.termsHash!==await hash('terms',terms)||r.templateHash!==terms.templateHash||r.line!==0||await hash('report',r,d.reportSalt)!==o.reportHash)throw Error('核验失败')
 const node=$('r'+id),a=r.report.advice
 node.replaceChildren()
 const detail=document.createElement('aside')
 detail.textContent=[a.action+' · 最多补试 '+a.maxExtra+' 次',a.reason+a.next+a.stop,...r.report.cases.map((x,i)=>'故障 '+(i+1)+' · 丢响应 '+(x.faults.length-1)+' 次 / '+x.lookup+'\n假设直接补发　'+stat(x.baseline)+'\n使用专家方法　'+stat(x.applied)),'身份与摘要一致 · 两组故障已独立重放 · '+o.reportHash].join('\n')
 node.append(detail)
 const bars=document.createElement('div')
 bars.className='compare'
 for(const [index,x] of r.report.cases.entries()){
  const head=document.createElement('b')
  head.textContent='故障 '+(index+1)+' · 实际写入记录数'
  bars.append(head)
  for(const [name,stats] of [['假设补发',x.baseline],['专家规则',x.applied]]){
   const line=document.createElement('div')
   line.className='bar'
   const meter=document.createElement('meter')
   meter.max=2;meter.min=0;meter.low=0;meter.high=1;meter.optimum=1;meter.value=stats.writes
   line.append(name,meter,String(stats.writes)+' 条')
   bars.append(line)
  }
 }
 node.append(bars)
 reportCache.set(id,o.reportHash)
 if(o.state==='review')node.insertAdjacentHTML('beforeend',btn('accept',id,'确认验收放款'))
}
async function act(op,id){
 switch(op){
 case 'pair':
 session=await api('/v1/sessions',{code:$('code').value.trim()});$('code').value=''
 $('login').hidden=true;$('bar').hidden=$(session.role).hidden=false
 $('identity').textContent={author:'作者',reviewer:'评审',buyer:'买家'}[session.role]+' · 已配对'
 break
 case 'split':{
 invalidate();sourceSnapshot=$('story').value;selected=[];$('parts').replaceChildren()
 for(const line of fragments(sourceSnapshot)){
  const box=document.createElement('input'),label=document.createElement('label')
  box.type='checkbox';box.value=line;box.onchange=invalidate
  label.append(box,line);$('parts').append(label);selected.push(box)
 }
 return
 }
 case 'fillExcerpt':
 $('excerpt').value=source().text;$('excerpt').oninput();return
 case 'adopt':{
 if(!modelDraft||modelDraft.issued!==generation)throw Error('材料已变化')
 const old=source(),next=modelDraft.candidate
 if(old.rev>=2147483647)throw Error('修订号已达上限')
 $('story').value=old.text+'。'+next
 $('rev').value=old.rev+1
 $('story').oninput()
 await act('split')
 show('quotes','已保留授权原句并附加规范句。请复核例外条件，重新勾选本人确认的规则，再进行校准。')
 return
 }
 case 'draft':{
 const issued=generation,permitted=source().text
 const domain=$('domain').value
 const cloud=$('provider').value==='dashscope'
 const excerpt=$('excerpt').value.trim()
 if(!excerpt.replace(/。$/,'')||!('。'+permitted+'。').includes('。'+excerpt.replace(/。$/,'')+'。')||!$('consent').checked)throw Error('请填入已勾选的完整原句并授权一次，勿截断判断条件')
 reset()
 $('consent').checked=false
 const x=await api('/lab/draft',{excerpt,consent:true,...(domain==='write'?{}:{domain}),...(cloud?{provider:'dashscope'}:{})})
 if(cloud)$('providerStatus').textContent='百炼已验证 · 本次作者会话调用成功 · 每次发送需授权'
 if(issued!==generation||source().text!==permitted)throw Error('原文已变化，请重新核对')
 if(x.questions){show('quotes','需要补充原始经历 · '+x.questions.join(' / '));return}
 if(x.candidate&&domain==='write'){
  modelDraft={issued,candidate:x.candidate}
  $('adopt').hidden=false
  show('quotes','原文证据 · '+x.quotes.join(' / ')+String.fromCharCode(10)+'模型候选，须本人确认 · '+x.candidate)
  return
 }
 if(x.candidate){
  show('quotes','模型候选 · 请核对三段原文，确认后自行复制规范句到跨领域盲测页面。仅供研究。'+String.fromCharCode(10)+x.quotes.join(' / ')+String.fromCharCode(10)+x.candidate)
  return
 }
 $('cap').value=x.cap
 show('quotes',(cloud?'百炼':'本地')+'模型候选 · 请人工核对'+String.fromCharCode(10)+x.quotes.join(String.fromCharCode(10)))
 return
 }
 case 'extract':{
 reset()
 const material=source().text;globalThis.renderEvidence?.(material);const x=extract(material)
 if(x.cap)$('cap').value=x.cap
 show('quotes',[...x.quotes,...x.questions].join('\n'));return
 }
 case 'trial':{
 if($('domain').value&&$('domain').value!=='write')throw Error('跨领域研究模板不可出售')
 const input=source(),text=input.text,issued=generation,cap=+$('cap').value
 if(!$('confirm').checked||!$('prediction').value)throw Error('请先预测并确认本人规则')
 globalThis.renderEvidence?.(text);const x=extract(text)
 if(x.cap!==cap)throw Error('规则与原句不一致或不明确。请修正本人说明后再试跑。')
 const sourceHash=await hash('source',{author:session.address,...input},rand())
 if(issued!==generation)throw Error('来源已变化')
 const candidate=await api('/v1/trials',{sourceHash,sourceRev:input.rev,method:{template:'write-timeout-1',withoutDedupe:'CHECK',dedupeCap:cap},scope:'trial_only',confirmed:true})
 if(issued!==generation)return
 trial=candidate
 $('proof').hidden=false;$('proof').href='/lab.html#'+cap
 const assessment=score(questions.map((_,i)=>$('answer'+i).value),cap)
 $('meter').hidden=false;$('meter').value=assessment.hits
 const match=assessment.hits===6&&trial.results[1].result.observed.submits===+$('prediction').value
 show('result','规则一致率 '+assessment.percent+'% · '+assessment.hits+'/6（自评，非独立测试）'+String.fromCharCode(10)+assessment.items.map((x,i)=>(i+1)+' '+(x.match?'✓':'×')+' '+names[x.answer]+(x.match?'':' → 规则为 '+names[x.expected])).join(String.fromCharCode(10))+String.fromCharCode(10)+trial.results.map(x=>x.result.action+'　'+stat(x.result.observed)).join('\n')+'\n'+(match?'本人预测一致':'与本人预测不同，请重新校准'))
 $('sale').hidden=!match||!trial.passed||text!==source().text||!$('confirm').checked;return
 }
 case 'publish':{
 if(!trial||$('sale').hidden||!$('permit').checked||!$('confirm').checked)throw Error('须另行授权出售')
 const {trialId,sourceHash,sourceRev,method}=trial,versionSalt=rand()
 const version=await hash('version',{termsHash:await hash('terms',terms),sourceHash,sourceRev,method},versionSalt)
 await api('/v1/releases',{trialId,terms,versionSalt,version,scope:'prepare_sale'})
 await api('/lab/releases/'+version+'/publish',{})
 reset();break
 }
 case 'review':{
 const pass=$('answer').value==='check'
 if(!$('answer').value)throw Error('请先选预期结果')
 const probe={task:task(false,1),faults:['lost','done'],lookup:'timeout',expectedAction:pass?'CHECK':'RETRY',expectedMaxExtra:pass?0:1,expected:{submits:pass?1:2,writes:pass?1:2,lookups:pass?1:0,outcome:pass?'unknown':'done'}}
 const {evidence:e}=await api(release(id)+'/checks',{probes:[probe],expiresNs:String(BigInt(Date.now()+86400000)*1000000n)})
 show('score','评审题通过率 '+Math.round(100*e.results.filter(x=>x.result.passed).length/e.results.length)+'% · '+e.results.filter(x=>x.result.passed).length+'/'+e.results.length+' 题符合预期 · '+(e.passed?'已进入目录':'未通过，请作者修订后再提交'));break
 }
 case 'retire':await api('/lab/releases/'+id+'/retire',{});break
 case 'block':await api(release(id)+'/blocks',{reason:'source_withdrawn'});break
 case 'quote':
 if(!offer||!Handoff.rank([offer],terms,$('budget').value,BigInt(Date.now())*1000000n).length)throw Error('预算不足或版本已过期')
 if(!['yes','no'].includes($('ded').value))throw Error('去重条件不明，停止下单')
 {
 const id=rand(16)
 const q=await api('/v1/quotes',{orderId:id,author:terms.author,version:offer.version})
 if(q.orderId!==id||q.buyer!==session.address||!Handoff.eligible(q.offer,terms)||q.offer.version!==offer.version||q.offer.termsHash!==await hash('terms',terms)||q.offer.evidenceHash!==offer.evidenceHash||BigInt(q.validUntilNs)<=BigInt(q.nowNs))throw Error('报价变化，已停止交易')
 quote=q
 }
 show('bill','版本 '+quote.offer.version.slice(0,12)+' · 0.01 模拟 MEC · 仅本单使用\n15 分钟交付，10 分钟验收。超时或拒收可全退。')
 $('buy').hidden=false;return
 case 'buy':{
 const {orderId,offer:{version}}=quote
 const input=task($('ded').value==='yes',+$('limit').value),taskSalt=rand()
 const {chainId,contract,author,runner}=terms
 const taskHash=await hash('input',{chainId,contract,buyer:session.address,orderId,line:0,author,runner,version,task:input},taskSalt)
 $('buy').hidden=$('bill').hidden=true
 await buyerStore(session.address,orderId,{task:input,taskSalt,version,terms:quote.offer.terms})
 await api(lab(orderId)+'/hold',{version,taskHash})
 return resume(orderId)
 }
 case 'export':return download(id)
 case 'resume':return resume(id)
 case 'verify':return verify(id)
 case 'accept':{
 const latest=await bundle(id)
 if(latest.order.state!=='review'||latest.order.reportHash!==reportCache.get(id))throw Error('状态已改变，请重新核验')
 await api(lab(id)+'/accept',{reportHash:reportCache.get(id)});break}
 case 'refund':await api(lab(id)+'/refund',{});await buyerStore(session.address,id,null,terms);break
 case 'advance':await api('/lab/advance',{});break
 }
 await refresh()
}
$('domain').onchange=invalidate
$('provider').onchange=$('excerpt').oninput=()=>{generation++;reset();$('consent').checked=false}
$('file').onchange=async()=>{
 try{
 const f=$('file').files[0]
 if(!f||f.size>32768||!/[.](md|txt)$/i.test(f.name))throw Error('请选择不超过 32 KiB 的 md 或 txt')
 const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
 fragments(text);$('story').value=text;$('story').oninput();await act('split')
 }catch(e){show('msg',e.message)}
}
document.onclick=async e=>{
 const b=e.target.closest('button')
 if(!b||busy)return
 busy=true;b.disabled=true;show('msg','')
 try{await act(b.dataset.act||b.id,b.dataset.id)}catch(err){show('msg',err.message)}
 finally{busy=false;b.disabled=false}
}
