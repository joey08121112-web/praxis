'use strict'
;(()=>{
 const box=document.createElement('section')
 box.id='hub'
 $('login').before(box)
 let timer;let lang=localStorage.getItem('praxis-lang')||'zh',tab='market',query='',filter='',state,serial=0
 const t=(cn,en)=>lang==='en'?en:cn
 const short=s=>s?.slice(0,12)||'—'
 const date=n=>new Date(n*1000).toLocaleString(lang==='en'?'en-GB':'zh-CN')
 const status=k=>lang==='en'?k:(label[k]||({hold:'托管',jobs:'领取',input:'调用',accept:'验收',refund:'退款',quotes:'询价',trials:'试跑',releases:'建版',publish:'登记',retire:'停售',blocks:'撤回',checks:'评审',advance:'快进'})[k]||k)
 const score=b=>b?b.ok+'/'+b.n+' · '+t('下界 ','lower bound ')+b.lower+'%':t('样本不足','Insufficient evidence')
 const btn=(k,v,active=false)=>'<button type="button" data-hub="'+k+'" aria-pressed="'+active+'">'+v+'</button>'
 const empty=m=>'<p class="quiet">'+m+'</p>'
 const css=document.createElement('style')
 css.textContent=`
 #hub{background:#091f29;color:#e2f2ef;padding:clamp(16px,4vw,36px);border-radius:22px;margin:18px auto;box-shadow:0 12px 36px #05172122;font:15px/1.55 system-ui;max-width:1080px}
 #hub *{box-sizing:border-box;overflow-wrap:anywhere}
 #hub h2{font-size:clamp(22px,4vw,38px);line-height:1.23;margin:16px 0;color:white;letter-spacing:-.03em}
 #hub small,#hub a{color:#7be3cc}#hub .quiet{color:#bfd2d7}
 #hub nav,#hub .line{display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:space-between}
 #hub nav{justify-content:flex-start;margin:14px 0}
 #hub button,#hub input,#hub select,#hub a{display:inline-block;background:#173845;border:1px solid #355465;border-radius:10px;color:#eaf7fa;padding:9px 13px;font:inherit;margin:0;width:auto;max-width:100%;cursor:pointer;text-decoration:none}
 #hub button[aria-pressed=true],#hub button:hover,#hub a:hover{color:#073036;background:#7ae7cb}
 #hub .cell{padding:15px;border:1px solid #305360;background:linear-gradient(120deg,#173846,#102b35);border-radius:14px;margin:10px 0}
 #hub .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(175px,100%),1fr));gap:10px}
 #hub b{color:#fff}#hub strong{display:block;font-size:24px;color:#7ae7cb}#hub .log{max-height:340px;overflow:auto}
 #hub .log div{border-bottom:1px solid #315061;padding:9px 0}
 @media(max-width:540px){#hub button{font-size:13px;padding:8px}#hub nav{gap:5px}}`
 document.head.append(css)
 function draw(){
  document.documentElement.lang=lang==='en'?'en':'zh-CN'
  const signed=!!session.accessToken,buyer=session.role==='buyer'
  const tabs={market:t('技能市场','Market'),profile:t('用户中心','Account'),orders:t('订单中心','Orders'),history:t('版本演化','Versions'),audit:t('调用审计','Audit')}
  const rows=state?.orders||[],versions=state?.versions||[],retained=versions.filter(v=>v.cap)
  let body=''
  if(!signed)body=empty(t('在下方用一次性配对码登录。首次演示可直接进入六题挑战。','Enter a one-time pairing code below or try the six-case demo.'))
  else if(!state)body=empty(t('正在同步…','Syncing…'))
  else if(tab==='market'){
   const live=versions.filter(r=>r.stage==='active')
   body='<div class="line"><input id="hquery" maxlength="64" aria-label="Search" placeholder="'+t('搜索技能或版本号','Search skill or version')+'"><small>'+live.length+' '+t('在售','active')+'</small></div>'
   body+=live.map(r=>'<div class="cell listing" data-key="'+r.version+'"><small>PRX · '+short(r.version)+'</small><h2>'+t('报名超时后，还要再提交吗？','Retry a timed-out registration?')+'</h2>'+t('临时写入故障 · 结果未知 · 单次判断','Transient write failure · Unknown result · One use')+'<p>'+terms.price+' '+t('模拟','simulated')+' umec · '+t('评审到期 ','Review expires ')+date(Number(BigInt(r.expires)/1000000000n))+'</p>'+(buyer?btn('select',t('设置条件并询价','Configure & request quote')):'')+'</div>').join('')+ '<p id="hzero" '+(live.length?'hidden':'')+'>'+t('无匹配版本。作者登记并通过评审后可见。','No match. A published release needs reviewer approval.')+'</p>'
  }else if(tab==='profile'){
   body='<small>'+session.role+' · '+session.address+'</small><div class="grid">'+[[t('本账号订单','My orders'),rows.length],[t('已结算','Settled'),rows.filter(o=>o.state==='settled').length],[t('操作记录','Operations'),state.count]].map(([k,v])=>'<div class="cell">'+k+'<strong>'+v+'</strong></div>').join('')+'</div>'+t('会话到期 ','Session expiry ')+date(Number(BigInt(session.expiresNs)/1000000000n))
  }else if(tab==='orders'){
   body=buyer?'<nav>'+['','escrow','running','review','settled','refunded'].map(k=>btn('f:'+k,k?status(k):t('全部','All'),k===filter)).join('')+'</nav>'+ (rows.slice().reverse().filter(o=>!filter||o.state===filter).map(o=>'<div class="cell"><div class="line"><b>'+status(o.state)+'</b>'+btn('o:'+o.id,t('订单详情','Details'))+'</div>'+o.id+'<br>v · '+short(o.version)+(o.blocked?' · '+t('已暂停','Paused'):'')+(o.branch?'<p>'+o.branch+' · '+score(o.confidence)+'</p>':'')+(!['settled','refunded'].includes(o.state)?'<p>'+t('期限 ','Deadline ')+date(o.until)+'</p>':'')+'</div>').join('')||empty(t('暂无对应订单','No matching orders'))):empty(t('仅买方可查看自己的订单。','Only buyers can access their own orders.'))
  }else if(tab==='history'){
   body=versions.map((r,i)=>'<div class="cell"><small>'+date(r.created)+' · '+status(r.stage)+'</small><p>'+r.version+'</p>'+(r.cap?t('补试上限 ','Retry cap ')+(i&&versions[i-1].cap?versions[i-1].cap+' → ':'')+r.cap:'')+Object.entries(r.metrics||{}).map(([k,m])=>'<div>'+k+' · '+score(m)+'</div>').join('')+'</div>').reverse().join('')||empty(t('暂无版本','No versions'))
   if(session.role==='author'&&retained.length>1){
    const options=retained.map((v,i)=>'<option value="'+i+'">'+short(v.version)+' · '+status(v.stage)+'</option>').join('')
    body='<div class="cell"><b>'+t('对比已登记的两个版本','Compare two registered versions')+'</b><nav><select aria-label="From" id="before6">'+options+'</select> → <select aria-label="To" id="after6">'+options+'</select></nav><div id="changes6"></div></div>'+body
   }
  }else{
   body='<small>'+t('本地日志链 · ','Local log chain · ')+(state.integrity?t('一致','Consistent'):t('异常','Mismatch'))+' · '+state.events.length+'/'+state.count+'</small><div class="log">'+state.events.map(e=>'<div>'+date(e.time)+' · '+status(e.event)+' · '+short(e.order||e.version)+'<br><small>#'+e.seq+' · '+short(e.hash)+'</small></div>').join('')+'</div>'+btn('export',t('导出当前审计记录','Export visible audit'))
  }
  if(['orders','history'].includes(tab))body+=empty(t('分支通过数 / 评审样本数 · Wilson 95% 下界。仅作样本覆盖参考，不代表真实成功概率。','Passes / review cases · Wilson 95% lower bound. Coverage indicator only, not real-world accuracy.'))
  box.innerHTML='<div class="line"><small>PRAXIS / 06　● '+t('本地模拟','LOCAL SIMULATION')+'</small>'+btn('lang',t('English','中文'))+'</div><h2>'+t('专家技能工作台','Expert skill workspace')+'</h2><nav>'+(signed?Object.entries(tabs).map(([k,v])=>btn(k,v,k===tab)).join('')+btn('sync',t('刷新','Refresh'))+btn('logout',t('退出登录','Sign out')):'')+'<a href="/review6.html" target="_blank" rel="noopener">'+t('能力对比 ↗','Compare ↗')+'</a><a href="/field.html" target="_blank" rel="noopener">'+t('比赛演示 ↗','Demo ↗')+'</a></nav>'+body
  if($('before6')){
   const left=$('before6'),right=$('after6')
   right.value=String(retained.length-1);left.value=String(retained.length-2)
   function showDiff(){
    const v1=retained[+left.value],v2=retained[+right.value]
    const differences=[]
    for(const dedupe of [true,false])for(const retryLimit of [0,1,2]){
     const facts={operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe,retryLimit}
     const x=assess(facts,v1.cap),y=assess(facts,v2.cap)
     if(x.action!==y.action||x.maxExtra!==y.maxExtra)differences.push((dedupe?t('可靠去重','Dedup'):t('无法去重','No dedup'))+' · '+t('买方上限 ','Buyer limit ')+retryLimit+' · '+x.action+' '+x.maxExtra+' → '+y.action+' '+y.maxExtra)
    }
    $('changes6').textContent=differences.length+' / 6 '+t('种判断有变化 ','changed ')+differences.join(' | ')
   }
   left.onchange=right.onchange=showDiff;showDiff()
  }
  if($('hquery')){$('hquery').value=query;search()}
 }
 function search(){
  const cards=Array.from(box.querySelectorAll('.listing'))
  for(const c of cards)c.hidden=!(c.dataset.key+' 报名超时 retry registration timeout '+c.textContent).includes(query.toLowerCase().trim())
  $('hzero').hidden=cards.some(c=>!c.hidden)
 }
 box.oninput=e=>{if(e.target.id==='hquery'){query=e.target.value;search()}}
 box.onclick=e=>{
  e.stopPropagation()
  const k=e.target.dataset.hub
  if(!k)return
  if(k==='logout'){
   if(busy)return
   e.target.disabled=true
   api('/lab/logout',{}).then(()=>location.reload()).catch(err=>{
    if(err.message.includes('UNAUTHORIZED'))location.reload()
    else{e.target.disabled=false;e.target.textContent=t('退出失败，请重试','Sign out failed. Retry')}
   })
   return
  }
  if(k==='lang'){lang=lang==='en'?'zh':'en';localStorage.setItem('praxis-lang',lang)}
  else if(k==='sync')return window.syncCenter()
  else if(k==='select')return $('ded').focus()
  else if(k.startsWith('o:'))return ($('list').querySelector('[data-id="'+k.slice(2)+'"]')?.parentElement||$('records')).scrollIntoView({behavior:'smooth'})
  else if(k.startsWith('f:'))filter=k.slice(2)
  else if(k==='export'){
   const a=document.createElement('a');a.download='praxis-audit.json';a.href=URL.createObjectURL(new Blob([JSON.stringify(state.events,null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);return
  }else tab=k
  draw()
 }
 window.syncCenter=async()=>{
  const id=++serial
  try{const next=await api('/lab/center');if(id===serial){state=next;draw()
    clearTimeout(timer)
    const expiry=Number(BigInt(session.expiresNs)/1000000n)
    timer=setTimeout(()=>location.reload(),Math.max(0,expiry-Date.now()+300))}}
  catch{if(id===serial){state=null;box.textContent=t('同步失败，请重新配对或刷新。','Sync failed. Refresh or pair again.')}}
 }
 draw()
})()
