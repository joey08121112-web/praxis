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
// Praxis 桥接：加载时读取地址栏的一次性交接编号（协议见 handoff-protocol.js）。
const handoff=window.PraxisHandoff?PraxisHandoff.consumeHandoffId():false
const note=(s='',error=false)=>{$('note').textContent=s;$('note').className=error?'error':''}
async function api(path,b,key=rand(16),family=null){
 const o={method:b?path.endsWith('/input')?'PUT':'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(b)}
 if(family)o.headers['X-Praxis-Family']=family
 const send=()=>fetch(path,{...o,signal:AbortSignal.timeout(path==='/lab/draft'?55000:15000)})
 let r
 try{r=await send()}catch(e){
  if(['/v1/sessions','/lab/draft','/hub/enroll','/hub/recover','/hub/login','/hub/password'].includes(path))throw Error('响应丢失，请核对配对或模型调用状态')
  try{r=await send()}catch{throw Error('连接中断，请刷新核对状态，避免重复下单')}
 }
 const x=await r.json()
 if(r.status===401&&token&&o.headers.Authorization==='Bearer '+token){clear();throw Error('会话已结束，请重新登录')}
 if(!r.ok)throw Error(({UNAUTHORIZED:'账号或密码不正确，或会话已过期',INVITE_INVALID:'邀请码无效、过期或已使用',ACCOUNT_EXISTS:'账号或评审席位已被使用',INVALID_PASSWORD:'密码须为 12 至 128 位',RATE_LIMITED:'请求过于频繁，请稍后再试',STALE_OFFER:'报价已失效，请重新搜索',NEEDS_REVIEW:'规则有歧义，请核对原句',MODEL_DISABLED:'请在服务端配置百炼密钥',PAUSED:'该版本已暂停',ORDER_MISMATCH:'订单内容不一致或已进入签名流程，请先查单',NOT_READY:'暂未取得有效回执，请刷新订单并核对原交易。'})[x.code]||x.code)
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
 if(window.PraxisHandoff)PraxisHandoff.resetHandoff()
}
function button(parent,label,fn,style=''){
 const el=document.createElement('button');el.textContent=label;el.className=style
 el.onclick=()=>act(fn);parent.append(el);return el
}
function box(html,parent=view){
 const el=document.createElement('article');el.innerHTML=html;parent.append(el);return el
}
function mode(register,recover=false){
 $('resetRow').hidden=!recover;$('resetCode').required=recover;$('resetCode').value=''
 $('recover').className=recover?'active':'light'
 $('inv').hidden=!register;$('code').required=register;$('code').value=''
 $('password').autocomplete=register||recover?'new-password':'current-password'
 $('signup').className=register?'active':'light';$('signin').className=register||recover?'light':'active'
 $('enter').textContent=recover?'设置新密码':register?'注册并进入':'进入工作区 →'
}
$('recover').onclick=()=>mode(false,true)
$('signin').onclick=()=>mode(false);$('signup').onclick=()=>mode(true)
$('pair').onsubmit=e=>{e.preventDefault();act(async()=>{
 const data={name:$('name').value.trim(),password:$('password').value}
 if(!$('resetRow').hidden)data.reset=$('resetCode').value.trim()
 if(!$('inv').hidden)data.invite=$('code').value.trim()
 $('password').value=''
 const ticket=await api(data.reset?'/hub/recover':data.invite?'/hub/enroll':'/hub/login',data)
 mode(false)
 const x=await api('/v1/sessions',ticket)
 $('code').value='';token=x.accessToken
 await show()
})}
$('exit').onclick=()=>act(async()=>{try{await api('/lab/logout',{})}finally{clear()}})
$('refresh').onclick=()=>act(()=>show(tab))
async function show(next){
 rev++;me=await api('/hub/account')
 if(me.role==='author')for(const item of me.versions.filter(v=>v.withdrawn))await buyerStore(me.address,'source-'+item.version,null,me.terms).catch(()=>{})
 const tabs={author:['经验提炼','技能版本','销售订单'],buyer:['技能市场','我的订单'],reviewer:['独立评审']}[me.role].concat('用户中心')
 tab=next||tabs[0];assert(tabs.includes(tab))
 $('desk').hidden=false;$('login').hidden=true
 $('who').textContent=me.username+'   /   '+names[me.role]+'   /   '+short(me.address)
 $('title').textContent=tab
 $('nav').replaceChildren();view.replaceChildren()
 for(const t of tabs)button($('nav'),t,()=>show(t),t===tab?'active':'light')
 if(tab==='用户中心'){
  box('<h2>'+names[me.role]+'</h2><p>'+me.address+'</p>会话有效至 '+new Date(me.expires*1000).toLocaleString()+' · 余额只统计模拟订单。测试网状态在订单页单列。')
  if(me.balances)box('累计托管 '+me.balances.inflow+' · 待处理 '+me.balances.held+' · 已付 '+me.balances.paid+' · 已退 '+me.balances.returned+' umec')
  else box('可查看版本 '+me.versions.length+' · 在售 '+me.versions.filter(x=>x.stage==='active').length+' · 待评审 '+me.versions.filter(x=>x.stage==='published').length)
  const pwd=box('<h3>更改密码</h3><p>成功后所有已登录设备退出。</p><input type="password" autocomplete="current-password" id="old" placeholder="当前密码"> <input type="password" autocomplete="new-password" id="next" placeholder="新密码，至少 12 位"> ')
  button(pwd,'更新密码',async()=>{await api('/hub/password',{password:$('old').value,next:$('next').value});clear();return '密码已更改，请重新登录'})
  box('<h3>近期操作</h3>'+me.events.map(e=>'<p>'+new Date(e.time*1000).toLocaleString()+'　'+safe(({trials:'试跑',releases:'准备发布',checks:'评审',blocks:'撤回',publish:'提交评审',retire:'停售',quotes:'询价',hold:'托管',jobs:'领取',input:'交付',accept:'签收',refund:'退款',feedback:'反馈'})[e.event]||e.event)+'　'+short(e.order||e.version)+'</p>').join(''))
 }else if(tab==='经验提炼')author()
 else if(tab==='技能市场')market()
 else if(tab==='独立评审'||tab==='技能版本')versions()
 else orders()
}
function author(){
 const a=box('<small>01 / 选择本人经验</small><h2>报名提交超时，你会怎么处理？</h2><p>请分句说明无法去重时的处理方式、能去重时的补试上限。发布后勾选的原句会加密保存在当前浏览器，只有明确授权的模型请求会发送所选片段。</p><textarea rows="4" id="raw" placeholder="输入脱敏后的经验或使用示例"></textarea><div id="choose"></div>')
 const raw=$('raw'),choose=$('choose')
 const picker=document.createElement('select')
 picker.add(new Option('新来源 · 确认与已有经历无关',''))
 const families=new Map()
 for(const v of me.versions)if(v.family&&!v.blocked&&(!families.has(v.family)||families.get(v.family).sourceRev<v.sourceRev))families.set(v.family,v)
 for(const v of families.values())picker.add(new Option('修订来源 '+short(v.family)+' · 当前第 '+v.sourceRev+' 版',v.family))
 const label=document.createElement('label');label.textContent='同一经历改写或调价，请选择原来源。';label.append(picker);raw.before(label)
 picker.onchange=()=>reset()
 const hints=document.createElement('div');raw.after(hints)
 const reset=()=>{rev++;choose.replaceChildren();hints.replaceChildren()}
 raw.oninput=reset
 const upload=document.createElement('div')
 upload.innerHTML='<label>从文件选择 · .md / .txt<input type="file" id="sourceFile" accept=".md,.txt,text/markdown,text/plain"></label><p id="fileHint">文件只在本机读取。请删除姓名、联系方式、客户资料和未授权内容。</p><details><summary>手动填写单次案例</summary><label>无法可靠去重时<textarea id="manualCheck" rows="2"></textarea></label><label>确认可靠去重后的补试上限<textarea id="manualLimit" rows="2"></textarea></label><label>查询失败和买方禁止补试的例外<textarea id="manualStop" rows="2"></textarea></label></details>'
 raw.before(upload)
 if(handoff)PraxisHandoff.mountReceiveButton(upload,{
  button,api,assert,$,readSource,reset,raw,
  snapshot:()=>({rev,role:me?.role,address:me?.address,tab})
 })
 button(upload.querySelector('details'),'采用本人填写的判断',()=>{
  const values=['manualCheck','manualLimit','manualStop'].map(id=>$(id).value.trim())
  assert(values.every(Boolean),'请补全判断与例外')
  fragments(values.join('。'))
  if(raw.value.trim())assert(confirm('用本人填写的判断替换当前草稿并清空勾选？'))
  raw.value=values.join('。');reset();$('fileHint').textContent='手动草稿 · 尚未授权'
 },'light')
 $('sourceFile').onchange=()=>{
  const file=$('sourceFile').files[0]
  $('sourceFile').value=''
  if(!file)return
  act(async()=>{
   reset();const n=rev
   const result=await readSource(file)
   assert(n===rev)
   if(raw.value.trim())assert(confirm('用本地文件替换当前草稿？'))
   raw.value=result.text
   $('fileHint').textContent='已本地导入 · 可选 '+result.parts.length+' 段 · 尚未授权。请核对后逐句选择，未选片段不参与提炼。'
   return '已在浏览器读取，未上传文件。'
  })
 }
 button(a,'检查并追问',()=>{
  reset()
  const lines=fragments(raw.value),scan=inspectEvidence(lines.join('。')),local=extract(lines.join('。'))
  if(scan.conflicts.length){hints.textContent='判断相互矛盾，请修正第 '+scan.conflicts.map(c=>c[0]).join('、')+' 句，再重新选择。';return}
  const q=[...scan.prompts,...local.questions][0]
  if(!q){hints.textContent='四类判断均有依据，请选择授权原句。';return}
  const row=box('<h3>'+safe(q)+'</h3><textarea id="reply" placeholder="用一句完整的判断补充条件和动作"></textarea>',hints)
  button(row,'追加回答并继续',()=>{const reply=$('reply').value.trim();assert(reply,'请补充回答');raw.value+='\n'+reply;reset();questions()})
  function questions(){const btn=[...a.querySelectorAll('button')].find(x=>x.textContent==='检查并追问'||x.textContent==='Find missing facts');setTimeout(()=>btn.click(),10)}
 },'light')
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
   const parent=families.get(picker.value)
   const previous=parent?await sourceCopy(parent):null
   const family=previous?.family||rand()
   const input=approvedSource(raw.value,rows.filter((_,i)=>checks[i].checked),previous?.input.eventId||'event-'+rand(8),(parent?.sourceRev||0)+1)
   await findSource(input.text,families,picker.value);assert(n===rev,'选择已经变更')
   const scan=inspectEvidence(input.text)
   assert(!scan.conflicts.length,'原句存在冲突，请核对条件和动作')
   assert(!/回查超时.{0,8}(?:继续|仍然|直接)(?:重发|补试)|买家.{0,8}(?:禁止|不允许).{0,8}(?:仍|照样)(?:重发|补试)/.test(input.text),'例外条件与模板冲突，请修正')
   let skill=extract(input.text)
   if(cloud){
    assert(confirm('授权把以下原句发送至百炼 Qwen Plus，可能计费？\n'+input.text),'已取消，未发送')
    skill=await api('/lab/draft',{excerpt:input.text,consent:true,provider:'dashscope'})
   }
   assert(rev===n,'原句已变更，请重新提炼')
   if(!skill.cap){box('<h3>请补充后再试</h3>'+skill.questions.map(x=>'<p>'+safe(x)+'</p>').join(''),out);return}
   const cap=skill.cap
   assert([1,2].includes(cap))
   const preview=box('<small>02 / 规则确认</small><p class="original">'+skill.quotes.map(safe).join('。')+'</p><h3>无法去重先回查 · 可靠去重最多补试 '+cap+' 次</h3>',out)
   const basis=scan.claims.map(c=>({CHECK:'先回查',BOUND:'补试上限',ESCALATE:'转人工',BUYER_STOP:'买家限制'})[c.type]+' · '+c.quote)
   preview.insertAdjacentHTML('beforeend','<p class="original">'+basis.map(safe).join('<br>')+'</p><p>模板固定规则包括回查失败转人工、可靠去重且买家上限为零时停止补试。确认时一并采纳。</p>')
   const method={template:'write-timeout-1',withoutDedupe:'CHECK',dedupeCap:cap}
   button(preview,'确认规则并试跑',async()=>{
    assert(n===rev)
    assert(confirm('仅供试跑。向本地执行方提交规则上限 '+cap+'、来源摘要和修订号。原文留在浏览器，出售需要另行授权。'))
    const sourceSalt=rand(),sourceHash=await hash('source',{...input,author:me.address},sourceSalt)
    const t=await api('/v1/trials',{sourceHash,sourceRev:input.rev,method,scope:'trial_only',confirmed:true},rand(16),family)
    assert(t.passed&&rev===n&&t.sourceHash===sourceHash&&json(t.method)===json(method))
    preview.querySelector('button').remove()
    const old=parent?.cap?parent:null
    if(old)box('<h3>与可比较版本 '+short(old.version)+' 的差异</h3>'+[false,true].flatMap(d=>[0,1,2].map(k=>{
      const x=decide(task(d,k),old.cap),y=decide(task(d,k),cap)
      return '<p>'+(d?'可靠去重':'不可去重')+' / 买家上限 '+k+'　'+x.action+' × '+x.maxExtra+' → '+y.action+' × '+y.maxExtra+'</p>'
    })).join(''),out)
    const sale=box('<small>03 / 试跑通过</small><p>'+t.results.map(x=>x.result.action+' × '+x.result.maxExtra).join('　')+'</p>'+info(t.results)+'<label>单次价格（umec）<input id="price" inputmode="numeric" value="1000000"></label>',out)
    sale.insertAdjacentHTML('beforeend','<div class="terms"><h3>核对发布授权</h3><p>作者 '+safe(me.address)+'<br>本地执行方 '+safe(me.terms.runner)+'</p><p>仅限买家自用一次。不可组合、转售或训练。买家可见条款、评测摘要与自己的报告。所选原句保存在本机浏览器，规则交给本地服务执行。</p><p>本页面评审通过后在售约 24 小时，以实际到期时间为准。停售停止接单，撤回停用关联版本。已另行登记至测试网的版本需单独暂停。</p><p>交付期限 15 分钟 · 验收期 10 分钟。拒收或超时可申请退款。价格不含链上网络费。</p></div>')
    button(sale,'授权登记并提交评审',async()=>{
     const terms={...me.terms,price:$('price').value.trim() }
     assert(/^[1-9][0-9]{0,38}$/.test(terms.price)&&BigInt(terms.price)<2n**128n,'请填写有效整数价格')
     assert(rev===n&&confirm('授权单次使用，价格 '+terms.price+' umec，评审通过后上架？'),'未授权')
     const versionSalt=rand(),termsHash=await hash('terms',terms)
     const version=await hash('version',{termsHash,sourceHash,sourceRev:t.sourceRev,method},versionSalt)
     assert(rev===n)
     await buyerStore(me.address,'source-'+version,{terms,sourceSalt,input,versionSalt,family,method,version,sourceHash,provider:cloud?'dashscope':'local'})
     await api('/v1/releases',{trialId:t.trialId,terms,versionSalt,version,scope:'prepare_sale'})
     await api('/lab/releases/'+version+'/publish',{})
     await show('技能版本');return '已提交，等待独立评审'
    })
   })
  }
  button(choose,'本地提炼',()=>trial(false));button(choose,'授权 Qwen 提炼',()=>trial(true),'light');choose.append(out)
 })
 button(a,'填入虚构案例',()=>{reset();raw.value='不能可靠去重时先查原报名状态。能可靠去重时最多补试1次。回查超时停止并转人工。买家禁止补试就停止。'},'light')
}
const task=(dedupe,retryLimit)=>({operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe,retryLimit})
async function sourceCopy(v){
 const x=await buyerStore(me.address,'source-'+v.version,undefined,me.terms)
 assert(x.input.rev===v.sourceRev&&x.version===v.version&&json(x.terms)===json(v.terms))
 const sourceHash=await hash('source',{...x.input,author:me.address},x.sourceSalt)
 const termsHash=await hash('terms',x.terms)
 assert(x.sourceHash===sourceHash&&termsHash===v.termsHash&&await hash('version',{termsHash,sourceHash,sourceRev:x.input.rev,method:x.method},x.versionSalt)===v.version,'来源或版本摘要不一致')
 return x
}
function versions(){
 const owner=me.role==='author'
 if(!me.versions.length)box('尚无版本，请先由专家完成试跑和授权登记。')
 for(const v of [...me.versions].reverse()){
  const p='/v1/releases/'+v.version,l='/lab/releases/'+v.version
  const a=box('<small>'+state[v.stage]+' · '+short(v.version)+'</small><h3>'+v.terms.title+' · '+v.terms.price+' umec</h3><p>作者 '+short(v.terms.author)+(v.cap?' · 补试上限 '+v.cap:'')+'</p>'+info(v))
  if(owner&&v.stage==='active'){
   const section=document.createElement('details')
   section.innerHTML='<summary>ME 测试网授权</summary><p>仅限同机操作员。此操作创建授权记录，部署和签名在独立终端完成。撤回后还需要在链上暂停。</p><label>作者测试地址<input class="addr" autocomplete="off"></label><label>执行方测试地址<input class="runner" autocomplete="off"></label><label>合约地址<input class="contract" autocomplete="off"></label>'
   a.append(section)
   button(section,'生成测试网授权',async()=>{
    await sourceCopy(v)
    const author=section.querySelector('.addr').value.trim(),contract=section.querySelector('.contract').value.trim(),runner=section.querySelector('.runner').value.trim()
    assert(confirm('限定 mechain_400-1，单次 '+v.terms.price+' umec。确认目标地址并替换此版本的旧授权？'))
    const {ref}=await api('/hub/testnet',{author,runner,contract,chain:'mechain_400-1',version:v.version})
    section.querySelector('textarea')?.remove()
    const area=document.createElement('textarea');area.readOnly=true;area.rows=6;area.value=JSON.stringify(ref);section.append(area);area.select()
    return '复制到本机操作员的 import 命令。尚未签名或上链。'
   },'light')
  }
  if(owner&&v.stage==='prepared')button(a,'继续登记',async()=>{assert(confirm('确认授权登记该版本？'));await api(l+'/publish',{});await show(tab)})
  if(owner&&v.family){
   a.insertAdjacentHTML('beforeend','<p>来源 '+short(v.family)+' · 修订 '+v.sourceRev+'</p>')
   if(!v.blocked)button(a,'本机复算来源与版本',async()=>{const x=await sourceCopy(v);return '两项摘要一致 · 事件 '+x.input.eventId+' · 修订 '+x.input.rev},'light')
  }
  if(owner&&v.family&&!v.withdrawn)button(a,'清除本机来源副本',async()=>{
   assert(confirm('删除后本机无法复算该版本，若为最新修订也无法继续修订。此操作不会撤回销售授权。'))
   await buyerStore(me.address,'source-'+v.version,null,me.terms)
   return '已清除当前浏览器保存的该版本来源'
  },'light')
  if(v.review){
   const rr=v.review
   a.insertAdjacentHTML('beforeend','<p>独立预期与实际一致 '+rr.matched+' / '+rr.count+' · '+new Date(rr.at*1000).toLocaleString()+'</p>'+rr.errors.map(x=>'<p class="warn">'+(x.dedupe?'可靠去重':'无法去重')+' · 买家上限 '+x.retryLimit+' · '+x.lookup+'　预期 '+x.expected.slice(0,2).join(' × ')+'　实际 '+x.actual.slice(0,2).join(' × ')+'</p>').join(''))
  }
  if(v.feedback)a.insertAdjacentHTML('beforeend','<p>成交反馈 · '+v.feedback.positive+' / '+v.feedback.votes+' 次认为有帮助</p>')
  if(!owner&&v.stage==='published'){
   const questions=[]
   for(const d of [false,true])for(const limit of [0,1,2]){
    const faults=limit===2?['lost','lost','done']:['lost','done']
    const lookup=d?'hidden':['timeout','unavailable','hidden'][limit]
    questions.push({task:task(d,limit),faults,lookup})
   }
   for(let i=questions.length-1;i>0;i--){const j=crypto.getRandomValues(new Uint8Array(1))[0]%(i+1);[questions[i],questions[j]]=[questions[j],questions[i]]}
   a.insertAdjacentHTML('beforeend','<h3>提交前独立填写六种判断</h3><p>不展示作者规则。请先根据本次案例的独立参照答案选择动作，再提交对照。每次写入可能已成功，前几次响应丢失。</p>')
   const picks=questions.map(({task:t,faults,lookup})=>{
    const label=document.createElement('label')
    label.textContent=(t.dedupe?'可可靠去重':'无法保证去重')+'　买家上限 '+t.retryLimit+'　丢失 '+(faults.length-1)+' 次响应　'+({timeout:'回查超时',unavailable:'无查询接口',hidden:'查不到记录'})[lookup]
    const select=document.createElement('select')
    for(const [k,v] of Object.entries({none:'独立选择',CHECK:'先回查',STOP:'停止',RETRY1:'最多补试一次',RETRY2:'最多补试两次'}))select.add(new Option(v,k))
    label.append(select);a.append(label);return select
   })
   button(a,'提交评审',async()=>{
    const probes=questions.map((q,i)=>{
     const v=picks[i].value;assert(v!=='none','请先完成全部判断')
     const action=v.startsWith('RETRY')?'RETRY':v,maxExtra=action==='RETRY'?Number(v.at(-1)):0
     return {...q,expectedAction:action,expectedMaxExtra:maxExtra,expected:replay(q.task,{action,maxExtra},q.faults,q.lookup)}
    })
    assert(confirm('锁定六项预期。通过则上架 24 小时，不通过会记录差异并停止销售。'))
    const fresh=await api(p);assert(fresh.termsHash===await hash('terms',v.terms)&&fresh.stage==='published')
    const r=await api(p+'/checks',{probes,expiresNs:String(BigInt(me.now+86400)*1000000000n)})
    assert(await hash('review',r.evidence,r.evidenceSalt)===r.evidenceHash&&json(r.evidence.results.slice(3).map(x=>x.probe))===json(probes))
    await show(tab);return r.evidence.passed?'通过，已上架':'不一致，已停售。请查看版本差异。'
   })
  }
  if(owner&&v.stage==='active')button(a,'停售',async()=>{await api(l+'/retire',{});await show(tab)},'light')
  if((!v.blocked||owner&&!v.withdrawn)&&v.stage!=='prepared')button(a,'紧急撤回',async()=>{assert(confirm('撤回将停止交付，未结订单可退款。作者撤回将同时停用该来源的全部关联版本。'));await api(p+'/blocks',{reason:owner?'source_withdrawn':'security'});if(owner)for(const item of me.versions.filter(z=>z.family===v.family))await buyerStore(me.address,'source-'+item.version,null,me.terms);await show(tab)},'warn')
 }
}
function comparison(r){
 const stat=x=>'<b>'+x.writes+' 次写入</b>　'+x.submits+' 次提交 · '+x.lookups+' 次回查 · '+({done:'完成',stopped:'已停止',unknown:'待人工核实'})[x.outcome]
 return '<div class="comparison"><h3>同一故障下的两种处理</h3><p>以下为本机故障重放，没有向报名系统写入数据。</p>'+r.cases.map((x,i)=>'<div class="case"><small>案例 '+(i+1)+' · '+x.faults.filter(y=>y==='lost').length+' 次响应丢失 · '+(x.lookup==='found'?'可查到原记录':'回查超时')+'</small><div class="grid"><div>直接补发一次<br>'+stat(x.baseline)+'</div><div>采用专家建议<br>'+stat(x.applied)+'</div></div></div>').join('')+'</div>'
}
function addRequest(parent,ref,orderId,input,budget,valid){
 const panel=document.createElement('details')
 panel.innerHTML='<summary>ME 测试网 · 创建待签请求</summary><p>测试网与模拟订单分开。任务条件在浏览器加密，导入码只交给可信的本机买方操作员。该操作员可见任务。请勿发送至群聊。</p><p>'+safe(ref.chain)+' · '+ref.price+' umec / 单，网络费另计。<br>合约 '+safe(ref.contract)+'<br>作者 '+safe(ref.author)+'<br>执行方 '+safe(ref.runner)+'</p><label>买方测试地址<input autocomplete="off" class="wallet" placeholder="me1…"></label><label>用途<select class="purpose"><option value="A">A · 正常成交</option><option value="B">B · 仅测试超时退款</option></select></label>'
 parent.append(panel)
 button(panel,'生成加密请求',async()=>{
  const wallet=panel.querySelector('.wallet').value.trim(),mode=panel.querySelector('.purpose').value
  assert(/^me1[023456789acdefghjklmnpqrstuvwxyz]{38,58}$/.test(wallet)&&![ref.author,ref.runner,ref.contract].includes(wallet),'请核对买方测试地址')
  assert(valid(),'请先核对适用条件与报价')
  assert(confirm((mode==='B'?'B 单专门用于测试超时，须另付一笔托管款并主动退款。':'A 单用于正常执行。')+'生成 '+ref.price+' umec 的请求？签名和网络费在终端另行确认。'))
  const {body,code}=await NetworkTask.pack(ref,orderId,me.address,wallet,mode,budget,input)
  assert(valid())
  if(mode==='A')await buyerStore(me.address,'chain-'+orderId,{terms:me.terms,task:input,wallet,version:ref.version,contract:ref.contract,price:ref.price,author:ref.author,runner:ref.runner})
  const receipt=await api('/hub/request',body,orderId)
  assert(receipt.id===orderId)
  parent.replaceChildren()
  const title=document.createElement('p');title.textContent='待签请求 '+mode+' · '+short(orderId)+' · 有效至 '+new Date(receipt.until*1000).toLocaleString()+'。当前未支付。请私密保留导入码，复验报告还会用到，离开后无法再次显示。'
  const codeBox=document.createElement('input');codeBox.className='importKey';codeBox.type='password';codeBox.autocomplete='off';codeBox.readOnly=true;codeBox.value=code
  parent.append(title,codeBox)
  button(parent,'显示或隐藏导入码',()=>{codeBox.type=codeBox.type==='password'?'text':'password';codeBox.select()},'light')
  button(parent,'复制私密导入码',async()=>{await navigator.clipboard.writeText(code);return '已复制，请使用后清除剪贴板。'})
  return '请求已保存，可在我的订单中撤销。尚未签名。'
 },'light deadline-action')
}
function chainSummary(x){
 const mode=x.mode==='fixture'?'模拟节点 · 测试数据':'ME · mechain_400-1'
 const label={mismatch:'本机记录不一致，暂停操作',uncertain:'签名或广播结果待核实，请勿重发',checking:'正在向节点核对',unconfirmed:'本次查链未确认，请勿重发',verified:'交易及合约状态已核对'}[x.phase]
 let html='<div class="chain" data-phase="'+safe(x.phase)+'"><small>'+mode+'</small><h3>'+safe(label)+'</h3>'
 if(x.phase!=='verified')return html+'<p>请在操作端用原订单号查询。页面不会自动签名或重试付款。</p></div>'
 html+='<p>'+safe(state[x.state])+' · 剩余托管 <b>'+safe(x.escrow)+' umec</b></p><p>合约 '+safe(x.contract)+'<br>链上版本 '+safe(x.version)+'<br>核对时间 '+new Date(x.checked).toLocaleString()+'</p>'
 const names={buy:'买入',claim:'领取',deliver:'交付',accept:'签收',refund:'退款'}
 for(const tx of x.receipts){
  const fee=tx.fee.map(f=>f.amount+' '+f.denom).join(' + ')||'未列出金额'
  html+='<div class="tx"><b>'+safe(names[tx.action])+'</b>　区块 '+safe(tx.height)+' · '+new Date(tx.blockTime).toLocaleString()+'<br>交易记录所列网络费 '+safe(fee)+'<code>'+safe(tx.hash)+'</code></div>'
 }
 return html+'</div>'
}
function requestRows(){
 for(const r of [...(me.requests||[])].reverse()){
  const status={revoked:'本机已撤销',invalid:'授权已失效',pending:'本机请求有效',expired:'请求已到期'}[r.status]
  const el=box('<small>ME · '+r.mode+' · '+status+'</small><h3>'+r.price+' umec · '+short(r.id)+'</h3><p>买方 '+short(r.wallet)+' · 本地版本 '+short(r.version)+' · 请求到期 '+new Date(r.until*1000).toLocaleString()+'</p>'+(r.chain?chainSummary(r.chain):'<p>尚无关联的交易记录。请先在可信买方终端导入并核对。</p>')+info(r))
  if(me.role==='buyer'&&r.mode==='A'&&r.status!=='revoked'&&r.chain?.phase==='verified'&&!r.chain.paused&&['review','settled'].includes(r.chain.state)){
   const input=document.createElement('input')
   input.type='password';input.autocomplete='off';input.placeholder='A 单私密导入码 · 仅在本机解密';input.className='importKey'
   el.append(input)
   button(el,'本机复验 ME 报告',async()=>{
    const code=input.value.trim();input.value=''
    el.querySelector('.chain-report')?.remove()
    const local=await buyerStore(me.address,'chain-'+r.id,undefined,me.terms)
    assert(local.version===r.version&&local.wallet===r.wallet&&local.price===r.price&&['contract','author','runner'].every(k=>local[k]===r.chain[k]),'与买方原始订单不符，已停止。')
    const packet=await api('/hub/chain-proof/'+r.id)
    let result
    try{result=await BuyerReturn.inspect(code,r,packet)}catch{throw Error('复验失败，请核对导入码与交易记录。不要签收。')}
    assert(json(local.task)===json(result.task),'交付任务与买方原始输入不一致，已停止。')
    const a=result.report.advice
    const report=box('<small>任务、条款、领取和交付摘要一致</small><h3>'+safe(a.action)+' · 最多补试 '+a.maxExtra+' 次</h3><p>'+safe(a.reason+' '+a.next+' '+a.stop)+'</p>'+comparison(result.report),el)
    report.className='chain-report'
    return '报告已在当前浏览器复验。签收与退款仍由买家在终端独立确认。'
   })
  }
  if(me.role==='buyer'&&!r.chain&&r.status==='pending')button(el,'撤销本机请求',async()=>{
   assert(confirm('停止本机继续使用此请求？这不会撤销已广播的交易。已托管的款项仍需在操作端核对和处理。'))
   await api('/hub/cancel-request',{id:r.id})
   if(r.mode==='A')await buyerStore(me.address,'chain-'+r.id,null,me.terms)
   await show(tab)
  },'warn')
 }
}
let checkAt=0,refreshing=false
const snapshot=x=>json([x.orders.map(o=>[o.orderId,o.state,o.job,!!o.paused,!!o.downloadUntilNs,!!o.helpful,BigInt(o.nowNs)>=BigInt(o.deadlineNs)]),x.sales,(x.requests||[]).map(r=>({...r,chain:r.chain&&{...r.chain,checked:0}}))])
function countdown(){
 for(const el of view.querySelectorAll('[data-clock]')){
  const left=Math.max(0,Math.ceil((Number(el.dataset.clock)-performance.now())/1000))
  const t=left?Math.floor(left/60)+' 分 '+String(left%60).padStart(2,'0')+' 秒':'已到期'
  if(el.dataset.time!==String(left)){el.textContent=t;el.dataset.time=String(left)}
  if(!left){
   const host=el.closest('.quote')||el.closest('article')
   for(const b of host.querySelectorAll('.deadline-action'))b.disabled=true
   if(el.closest('article')&&!el.closest('.quote')&&!el.dataset.synced){el.dataset.synced='1';checkAt=0}
  }
 }
}
function clock(end,now){
 return '<strong class="clock" data-clock="'+(performance.now()+Number((BigInt(end)-BigInt(now))/1000000n))+'"></strong>'
}
setInterval(async()=>{
 countdown()
 if(!token||pending||refreshing||document.hidden||!['我的订单','销售订单'].includes(tab)||performance.now()<checkAt)return
 const original=me,section=tab,auth=token
 checkAt=performance.now()+((me.requests||[]).some(x=>x.chain?.phase==='checking')?2000:12000);refreshing=true
 try{
  const current=await api('/hub/account')
  if(token!==auth||section!==tab||me!==original||pending||current.address!==original.address)return
  if(snapshot(original)!==snapshot(current)){
   me=current;view.replaceChildren();orders();note('订单状态已更新')
  }
 }catch(e){if(token===auth)note('暂时无法同步，请刷新核对订单状态。',true)}
 finally{refreshing=false}
},500)
async function findSource(text,all,chosen){
 const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'')
 const target=norm(text),similar=new Set()
 for(const old of me.versions.filter(v=>v.family&&!v.withdrawn&&v.family!==chosen)){
  let raw
  try{raw=norm((await sourceCopy(old)).input.text)}catch{continue}
  if(!raw)continue
  if(raw===target)throw Error('与旧来源 '+short(old.family)+' 的原句相同，请选择该来源再修订。')
  if(raw.length>=12&&target.length>=12){
   const grams=s=>new Set(Array.from({length:s.length-2},(_,i)=>s.slice(i,i+3)))
   const a=grams(raw),b=grams(target)
   const overlap=[...a].filter(g=>b.has(g)).length
   if(overlap/(a.size+b.size-overlap)>=0.65&&all.has(old.family))similar.add(short(old.family))
  }
 }
 if(similar.size)assert(confirm('与已有来源 '+[...similar].join('、')+' 高度相似。确认为不同经历？同一经历请取消并选择旧来源。'),'请核对来源')
}
function market(){
 const a=box('<small>BUYER AGENT</small><h2>为这次超时选择处理方法</h2><div class="grid"><label>搜索技能或作者<input id="query" value="报名" maxlength="60"></label><label>预算上限 · umec<input id="budget" value="1000000"></label><label>优先级<select id="sort"><option value="evidence">评测证据优先</option><option value="price">价格优先</option></select></label><label>可靠去重<select id="dedupe"><option value="">尚不清楚</option><option value="yes">是</option><option value="no">否</option></select></label><label>允许补试<select id="limit"><option>2</option><option>1</option><option>0</option></select></label></div>')
  a.insertAdjacentHTML('beforeend','<label class="scope"><input type="checkbox" id="scope"> 本次是报名写入遇到暂时性超时，最终是否成功仍未知。已知失败、查询超时或其他业务请勿下单。</label>')
 a.insertAdjacentHTML('afterbegin','<label>可选 · 描述需求，系统将在本机提取条件<textarea id="intent" rows="2" placeholder="报名写入超时，可靠去重，最多补试2次，预算800000 umec，价格优先"></textarea></label>')
 button(a,'解析需求',()=>{
  const p=$('intent').value.normalize('NFKC')
  $('scope').checked=false
  $('dedupe').value='';list.replaceChildren()
  const plan=parseIntent(p)
  $('dedupe').value=plan.dedupe?'yes':'no';$('limit').value=String(plan.limit)
  $('budget').value=plan.budget;$('query').value='timeout';$('sort').value=plan.sort
  return '已解析，请核对以上条件。搜索只提交所需判断分支、关键词和预算。'
 },'light')
 const list=document.createElement('div');view.append(list)
 a.oninput=(e)=>{list.replaceChildren();rev++
   if(e.target===$('intent')){$('dedupe').value='';$('scope').checked=false}
 }
 button(a,'搜索并自动询价',async()=>{
  list.replaceChildren();const n=++rev
  assert($('scope').checked,'请确认这次任务适用写入超时模板')
  assert($('dedupe').value,'请先确认是否能可靠去重，未知条件不可下单')
  const input=task($('dedupe').value==='yes',Number($('limit').value))
  const branch=!input.dedupe?'CHECK':input.retryLimit?'RETRY':'STOP'
  const budget=$('budget').value.trim()
  const {matches}=await api('/hub/search',{budget,query:$('query').value,sort:$('sort').value,branch})
  assert(n===rev)
  if(!matches.length){box ('没有匹配且在预算内的有效技能。',list);return}
  const rows=matches.map(({offer:o,stats,feedback,score},i)=>{
   const el=box('<small>'+(i?'备选 '+i:'推荐')+' · '+short(o.version)+'</small><div class="row"><h2>'+o.terms.title+'</h2><span class="price">'+o.terms.price+' umec</span></div><p>作者 '+short(o.terms.author)+' · '+branch+' 评测通过 '+stats.ok+'/'+stats.n+' · 95% Wilson 下限 '+stats.lower+'%（样本有限）</p><p>成交反馈 '+feedback.positive+'/'+feedback.votes+' · 排序分 '+score+'（评测下限占 80%，平滑后的好评率占 20%）</p>'+info(o),list)
   el.insertAdjacentHTML('beforeend','<div class="terms"><p>适用至 '+stamp(o.expiresNs)+' · 仅自用一次，不可组合、转售或训练。</p><p>15 分钟交付，10 分钟验收。拒收、撤回或到期由买方申请退款。模拟订单无网络费。</p><details><summary>报告示例与执行条件</summary><p>示例 · 若不能可靠去重，先查询原记录。查不到结果时停止自动补发，交给人工核对。购买后可对比两组重放的写入次数。</p><p>版本 '+safe(o.version)+'<br>本地执行方 '+safe(o.terms.runner)+'</p></details></div>')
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
   const valid=()=>rev===n&&$('scope').checked&&quoteRow.isConnected&&quoteRow.querySelector('.clock')!==null&&performance.now()<Number(quoteRow.querySelector('.clock')?.dataset.clock)
   quoteRow.innerHTML='<p><strong>本次条件</strong> · '+(input.dedupe?'可靠去重':'无法可靠去重')+' · 最多补试 '+input.retryLimit+' 次 · 预算 '+budget+' umec</p><p>剩余报价时间 '+clock(q.validUntilNs,q.nowNs)+'</p>'
   rows[i].append(quoteRow);countdown()
   button(quoteRow,'确认购买并执行',async()=>{
    assert(valid()&&confirm('订单 '+short(orderId)+' · '+terms.price+' umec 模拟托管。任务恢复仅限原浏览器，清除数据会导致无法复验。允许领取后提交任务并执行？'),'未确认')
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
   },'deadline-action')
   if(matches[i].network)addRequest(quoteRow,matches[i].network,orderId,input,budget,valid)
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
 requestRows()
 if(me.requests?.length){
  button(view,'刷新订单记录',async()=>{await show(tab)},'light')
  if(items.length)box('<small>本地模拟订单 · 与 ME 交易分开统计</small>')
 }
 if(!items.length&&!me.requests?.length)box('暂无订单。订单确认后可在这里查看进度。')
 for(const o of [...items].reverse()){
  const id=o.orderId,p='/v1/orders/'+id,l='/lab/orders/'+id
  const el=box('<small>'+state[o.state]+' · '+short(id)+'</small><h3>'+o.amount+' umec</h3><p>技能 '+short(o.version)+' · 买家 '+short(o.buyer)+'</p>'+info(o))
  if(!buyer)continue
  const expired=BigInt(o.nowNs)>=BigInt(o.deadlineNs)
  const closed=['settled','refunded'].includes(o.state)
  if(!closed)el.insertAdjacentHTML('beforeend','<p>本阶段截止 '+stamp(o.deadlineNs)+'　'+clock(o.deadlineNs,o.nowNs)+(o.paused?' · 已撤回':'')+'</p>')
  const recover=()=>buyerStore(me.address,id,undefined,me.terms)
  if(o.job==='uncertain')el.insertAdjacentHTML('beforeend','<p>执行结果待核实，已阻止重复执行。到期后可退款。</p>')
  if(o.job!=='uncertain'&&!closed&&!expired&&!o.paused&&o.state!=='review')button(el,'恢复原订单',async()=>{await resume(await api(p),await recover());await show(tab)},'deadline-action')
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
   panel.insertAdjacentHTML('beforeend',comparison(r))
   if(order.state==='review'&&!order.paused&&BigInt(order.nowNs)<BigInt(order.deadlineNs))button(panel,'签收并模拟放款',async()=>{
    assert(confirm('确认签收订单 '+short(id)+' 并放款 '+order.amount+' umec？'))
    await api(l+'/accept',{reportHash:order.reportHash});await show(tab);return '已结算'
   },'deadline-action')
  })
  if(o.state==='settled'&&!o.paused){
   if(o.downloadUntilNs)button(el,'导出已签名凭证',async()=>{
    const local=await recover()
    const proof=await api('/lab/proof/'+id)
    const pack={...proof.snapshot,proof,task:local.task,taskSalt:local.taskSalt}
    assert(pack.order.orderId===id&&pack.order.buyer===me.address&&pack.order.version===o.version&&pack.order.taskHash===local.taskHash)
    const pin=prompt('请输入服务端控制台的 Ed25519 公钥指纹。导出的文件包含买家任务和报告，请妥善保管。')?.trim()
    assert(pin,'已取消导出')
    await verifyProof(pack,pin)
    const url=URL.createObjectURL(new Blob([JSON.stringify(pack,null,2)],{type:'application/json'}))
    const link=document.createElement('a');link.href=url;link.download='Praxis-'+id+'.json';document.body.append(link);link.click();link.remove()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
    return '本机签名和执行记录核验通过。此凭证仅证明模拟订单。'
   },'light')
   if(o.helpful===undefined)for(const helpful of [true,false])button(el,helpful?'有帮助':'没有帮助',async()=>{
    assert(confirm('反馈每单一次，提交后计入排名？'))
    await api('/hub/orders/'+id+'/feedback',{helpful});await show(tab);return '已记录成交反馈'
   },'light')
   else el.insertAdjacentHTML('beforeend','<p>已评价 · '+(o.helpful?'有帮助':'没有帮助')+'</p>')
  }
  if(!closed&&(o.paused||expired||o.state==='review'))button(el,'拒收并退款',async()=>{
   assert(confirm('确认退回本单托管金额？'))
   await api(l+'/refund',{});await buyerStore(me.address,id,null,me.terms);await show(tab)
  },'warn')
 }
 countdown()
}
})()
