'use strict'
const $=k=>document.getElementById(k)
let en=location.hash==='#en',stage=0,branch='no',answers=Array(6).fill(''),result=null,revision=0,memo='',rating='unsure',verified=false,seconds=null
const startTime=Date.now()
const tr=(cn,english)=>en?english:cn
const actions=['CHECK','STOP','RETRY1','RETRY2','ASK']
const action=a=>tr(['只回查','停止补试','最多补试一次','最多补试两次','先补问'][actions.indexOf(a)],['Check status','Stop retries','Retry once','Retry up to twice','Ask first'][actions.indexOf(a)])
const q=i=>tr(questions[i][0],['No deduplication. Lookup times out. Up to two retries allowed.','Reliable deduplication. No retries allowed.','Reliable deduplication. One retry allowed.','No deduplication. No retries allowed. Lookup available.','Reliable deduplication. Up to two retries allowed.','Deduplication unknown. Other conditions met.'][i])
const btn=(id,label)=>'<button class="go" id="'+id+'">'+label+'</button>'
const step=(n,title,text,extra='')=>'<small class="k">PRAXIS　/　0'+n+'</small><h1>'+title+'</h1><p>'+text+'</p>'+extra
function draw(){
 revision++
 document.documentElement.lang=en?'en':'zh-CN'
 $('lang').textContent=en?'中文':'English'
 $('mode').textContent=tr('合成案例 · 本地回放','Synthetic case · Local replay')
 $('foot').textContent=tr('林澈为虚构专家。此页仅在本机评分、复验已有交易记录，无真实资产。答案随页面分发，不适合保密考试。','Lin Che is fictional. Local scoring and replay only. No real funds. The bundled reference answers are for self-testing.')
 $('error').textContent=''
 $('steps').innerHTML=tr(['独立判断','对照结果','交付复验','测试反馈'],['Decide','Compare','Verify','Feedback']).map((v,i)=>'<button class="'+(i===stage?'on':'')+'" '+((!result&&i>0||!verified&&i===3)?'disabled':'')+'>'+(i+1)+'　'+v+'</button>').join('')
 ;[...$('steps').children].forEach((b,i)=>b.onclick=()=>{stage=i;draw()})
 const left=$('context'),right=$('panel')
 if(stage===0){
 left.innerHTML=step(1,tr('报名没有回执。还要再点一次吗？','No reply. Should you submit again?'),tr('一笔报名可能已写入，但网络中断。先独立判断 6 种情况，再与虚构工程师林澈的规则比较。','A registration may already be saved when the connection drops. Make six decisions before seeing the engineer’s policy.'),'<svg viewBox="0 0 390 128"><g fill="#ffffff12" stroke="#7bceae"><rect x="8" y="14" width="88" height="95" rx="14"/><rect x="294" y="14" width="88" height="95" rx="14"/><path d="M96 40H294l-9 -6m9 6l-9 6M294 86H223M169 86H96" fill="none" stroke-width="2"/></g><g fill="#e3fff2" font-size="13" text-anchor="middle"><text x="52" y="65">Client</text><text x="338" y="65">Server</text><text x="195" y="29">Submit</text><text x="195" y="92" fill="#ffc589" font-size="23">×</text><text x="195" y="115">Reply lost</text></g></svg><aside>'+tr('可靠去重指同一编号与内容在整个补试窗口内只写入一次。','Reliable deduplication means the same ID and payload produce only one write throughout the retry window.')+'</aside>')
 right.innerHTML='<h2>'+tr('你会如何处理？','What would you do?')+'</h2>'+answers.map((a,i)=>'<label class="ans">'+(i+1)+'. '+q(i)+'<select '+(result?'disabled':'')+'><option value="">'+tr('请选择','Choose')+'</option>'+actions.map(x=>'<option value="'+x+'" '+(a===x?'selected':'')+'>'+action(x)+'</option>').join('')+'</select></label>').join('')+'<p></p>'+btn('go',tr('锁定回答并比较','Lock answers and compare'))
 ;[...right.querySelectorAll('select')].forEach((s,i)=>s.onchange=()=>answers[i]=s.value)
 $('go').onclick=()=>{
 if(answers.some(a=>!a)){$('error').textContent=tr('请先完成六题','Complete all six questions first.');return}
 result=score(answers,1);seconds??=Math.round((Date.now()-startTime)/1000);stage=1;draw()
 }
 }else if(stage===1){
 const unsafe=result.items.filter((r,i)=>[0,3].includes(i)&&r.answer.startsWith('RETRY')).length
 left.innerHTML=step(2,tr('林澈的判断边界','Lin Che’s retry policy'),tr('不能保证去重时先查原请求。若可以可靠去重，遵守买家限制，最多补试一次。条件未知先补问。','Check the original request when deduplication is unavailable. Otherwise, allow one retry at most, subject to the buyer’s limit. Ask when unsure.'),'<aside><small>'+tr('与样例一致','Agreement with this policy')+'</small><b class="stat">'+result.hits+' / 6</b>'+tr('无去重仍重发的选择','Retries without deduplication')+'　'+unsafe+'</aside><small>'+tr('一致率只描述你与本样例的差异。','Agreement is not a measure of professional competence.')+'</small>')
 right.innerHTML='<h2>'+tr('你的回答 → 样例规则','Your choice → Reference')+'</h2>'+result.items.map((r,i)=>'<div class="ans"><span>'+(i+1)+'. '+q(i)+'</span><b class="'+(r.match?'ok':'bad')+'">'+action(r.answer)+(r.match?' ✓':' → '+action(r.expected))+'</b></div>').join('')+'<p></p>'+btn('go',tr('复验交付与退款','Verify delivery and refund'))
 $('go').onclick=()=>{stage=2;draw()}
 }else if(stage===2){
 const {run,pack}=recordings[branch]
 const c=run.report.cases[0],key=revision
 left.innerHTML=step(3,tr('一笔成交，一笔退款','One settlement. One refund.'),tr('两笔各托管 0.01 模拟 MEC。A 核验后结算。B 未收到交付，模拟时钟快进 900 秒后退款。','Two orders each lock 0.01 simulated MEC. A settles after review. B expires without delivery after 900 simulated seconds.'),'<aside><small>'+tr('托管余额 · 模拟 MEC','Escrow · simulated MEC')+'</small><b class="stat" style="font-size:clamp(18px,2.1vw,28px)">0.02 → 0.01 → 0.00</b></aside><small>'+tr('A 单报告摘要','A · Report digest')+'</small><br><code>'+pack.order.reportHash+'</code>')
 right.innerHTML='<h2>'+tr('回执丢失一次','One lost reply')+'</h2><select id="branch"><option value="no">'+tr('无法可靠去重','No reliable deduplication')+'</option><option value="yes">'+tr('可靠去重','Reliable deduplication')+'</option></select><p></p>'+[c.baseline,c.applied].map((r,i)=>'<div>'+[tr('直接补发','Retry immediately'),tr('专家规则','Expert policy')][i]+' · '+r.submits+tr(' 次请求，',' submissions, ')+r.writes+tr(' 条写入',' write(s)')+'</div><div class="bar"><b style="width:'+r.writes*50+'%;background:'+(r.writes>1?'#da8c49':'#1b9e7a')+'"></b></div>').join('')+'<aside id="verified">'+tr('正在复验…','Verifying…')+'</aside><small>'+tr('A 的签名公钥随包提供，仅查一致性。B 为未签名模拟流水。','A uses a bundled key for consistency checks. B is an unsigned simulation log.')+'</small><p></p>'+btn('go',tr('填写反馈','Give feedback'))
 $('branch').value=branch
 $('branch').onchange=e=>{branch=e.target.value;verified=false;draw()}
 $('go').disabled=true
 $('go').onclick=()=>{stage=3;draw()}
 verifyProof(pack,run.pin).then(v=>{
 if(revision!==key)return
 const b=run.ledger[3],r=run.ledger[7],balances=run.events[5].balances
 if(v.orderId!==run.orders[0]||run.orders[0]===run.orders[1]||b.msg.buy.id!==run.orders[1]||b.msg.buy.id!==r.msg.refund.id||b.sender!==r.sender||b.sender!==pack.order.buyer||b.funds[0].amount!=='1000000'||b.funds[0].denom!=='umec'||BigInt(r.blockTimeNs)-BigInt(b.blockTimeNs)<900000000000n||balances.held!=='0'||balances.paid!=='1000000'||balances.returned!=='1000000'||JSON.stringify(run.report)!==JSON.stringify(pack.delivery.receipt.report))throw Error()
 verified=true;$('go').disabled=false;$('steps').children[3].disabled=false
 $('verified').textContent=tr('✓ A 本地签名及两组故障复验通过。B 退款时间与余额吻合。','✓ A signature and two fault cases verified. B refund timing and balance match.')
 }).catch(()=>{if(revision===key)$('verified').textContent=tr('核验失败，请停止。','Verification failed. Stop here.')})
 }else{
 left.innerHTML=step(4,tr('哪一步改变了你的判断？','What changed your decision?'),tr('你的反馈可以帮助团队改进下一次试测。请勿填写客户或账户信息。','Help improve the next test. Leave out customer and account information.'),'<aside>'+tr('首次作答用时','Initial response time')+'　'+seconds+' s</aside>')
 right.innerHTML='<h2>'+tr('是否愿意再用一次？','Would you try it again?')+'</h2><select id="rating"><option value="unsure">'+tr('不确定','Unsure')+'</option><option value="yes">'+tr('愿意','Yes')+'</option><option value="no">'+tr('不愿意','No')+'</option></select><textarea id="memo" rows="5" maxlength="500"></textarea>'+btn('save',tr('下载反馈 JSON','Download feedback JSON'))+'<p>'+tr('仅下载到本机，自行决定是否分享。','Saved locally. Share only if you choose.')+'</p>'
 $('memo').value=memo;$('memo').oninput=e=>memo=e.target.value
 $('rating').value=rating;$('rating').onchange=e=>rating=e.target.value
 $('save').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({mode:'RC3-OFFLINE',answers,score:result.hits,seconds,branch,verified,memo,rating},null,2)],{type:'application/json'}));a.download='Praxis-feedback.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
 }
}
$('lang').onclick=()=>{en=!en;draw()}
draw()