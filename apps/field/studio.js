'use strict'
const by=id=>document.getElementById(id),E=Experts
let picked=40
function action(d){return {CHECK:'只回查，不补发',STOP:'停止补发',ASK:'补问去重条件',RETRY:'最多补试 '+d.maxExtra+' 次'}[d.action]}
function graph(skill,d){
 const nodes={root:[204,23,'可靠去重？'],lookup:[72,116,'先回查'],limit:[327,116,'允许补试？'],stop:[236,206,'停止'],retry:[409,206,'最多 '+skill.cap+' 次'],ask:[80,206,'补问']}
 const edge=[['root','lookup','否'],['root','limit','是'],['limit','stop','否'],['limit','retry','是']]
 if(d.action==='ASK')return '<section>可靠去重？　→　条件未知　→　补问</section>'
 let svg='<svg viewBox="0 0 480 240" aria-label="判断路径" role="img">'
 for(const [a,b,s] of edge){
  const [x,y]=nodes[a],[u,v]=nodes[b],lit=d.path.includes(b)
  svg+='<path d="M'+x+' '+(y+19)+' L'+u+' '+(v-19)+'" stroke="'+(lit?'#168371':'#c7d8ce')+'" stroke-width="3"/><text x="'+((x+u)/2+8)+'" y="'+((y+v)/2)+'">'+s+'</text>'
 }
 for(const [k,[x,y,label]] of Object.entries(nodes))if(k!=='ask')svg+='<g class="'+(d.path.includes(k)?'lit':'')+'"><rect x="'+(x-63)+'" y="'+(y-19)+'" rx="9" width="126" height="38" fill="#edf4f2"/><text text-anchor="middle" x="'+x+'" y="'+(y+5)+'">'+label+'</text></g>'
 return svg+'</svg>'
}
function choose(i){
 const r=sweep(1)[i]
 by('ded').value=r.dedupe?'yes':'no';by('limit').value=r.retryLimit;picked=i;render()
}
function blank(msg){
 by('err').textContent=msg
 for(const id of ['graph','source','stats','cells','sample','votes','decision'])by(id).replaceChildren()
 by('contrast').disabled=true
}
function render(){
 try{
 const members=['a','b'].map(id=>({text:by(id).value,consent:by('ok').checked,scope:'local-research'}))
 const task=E.task({yes:true,no:false,unknown:null}[by('ded').value],+by('limit').value)
 const council=E.council(members,task)
 const skills=members.map(m=>E.compile(m.text)),profiles=skills.map(E.profile)
 const diff=E.compare(...profiles),n=+by('who').value,v=council.votes[n]
 blank('')
 by('graph').innerHTML=graph(skills[n],v)
 by('source').textContent=action(v)+'　·　依据　'+v.evidence.join(' / ')
 by('stats').innerHTML='<div class="row"><em>'+diff.same+' / 48 一致</em><b>'+diff.diffs.length+' 处分歧</b></div>'+profiles.map((p,i)=>'<div>'+('AB'[i])+'　确认 '+p.confirmed+'　待核 '+p.manual+'　累计补试 '+p.retries+' 次</div>').join('')
 const matrix=sweep(1)
 matrix.forEach((r,i)=>{
  const b=document.createElement('button')
  b.title='场景 '+(i+1)+(diff.diffs.includes(i)?' 分歧':' 一致')
  b.setAttribute('aria-label',b.title)
  if(diff.diffs.includes(i))b.className='diff'
  b.onclick=()=>choose(i);by('cells').append(b)
 })
 by('contrast').disabled=!diff.diffs.length
 by('contrast').onclick=()=>choose(diff.diffs[0])
 const r=matrix[picked]
 by('sample').textContent=r&&r.dedupe===task.dedupe&&r.retryLimit===task.retryLimit?
 '场景 '+(picked+1)+' · 丢包 '+r.lost+' 次 · 回查'+({found:'查到',hidden:'隐藏',timeout:'超时',unavailable:'禁用'}[r.lookup])+'。'+skills.map((s,i)=>'AB'[i]+' 提交 '+sweep(s.cap)[picked].actual.submits+' 次').join('，'):'选择格子可查看单次提交计数。'
 by('votes').textContent=council.votes.map((x,i)=>'AB'[i]+'　'+action(x)).join('　 /　')
 by('decision').textContent=(council.conflict?'存在分歧，取共同上限':'两方一致')+'　·　'+action(council)
 }catch(e){blank(e.message)}
}
for(const id of ['a','b'])by(id).oninput=()=>{by('ok').checked=false;blank('材料已变更，请重新确认使用范围')}
for(const id of ['ded','limit','who','ok'])by(id).onchange=render
by('apply').onclick=render
let rev=0
async function example(tamper){
 const r=++rev
 const pack=structuredClone(demoProof)
 if(tamper)pack.order.version=pack.proof.snapshot.order.version='0'.repeat(64)
 try{
  const result=await verifyProof(pack,demoPin)
  if(r===rev)by('status').textContent='内置样例签名通过 · 同包公钥仅供演示\n版本 '+pack.order.version+'\n报告 '+result.reportHash
 }catch(e){if(r===rev)by('status').textContent='虚构样例未通过 · '+e.message}
}
by('demo').onclick=()=>example(false)
by('mutate').onclick=()=>example(true)
by('pin').oninput=by('file').onchange=()=>{rev++;by('status').textContent='请重新验签'}
by('verify').onclick=async()=>{
 const r=++rev
 try{
  const f=by('file').files[0]
  if(!f||f.size>131072)throw Error('请选择 128 KiB 内的签名包')
  const pack=JSON.parse(await f.text())
  const result=await verifyProof(pack,by('pin').value.trim())
  if(rev===r)by('status').textContent='本地签名通过 · 已结算\n版本 '+pack.order.version+'\n订单 '+result.orderId+'\n报告 '+result.reportHash
 }catch(e){if(rev===r)by('status').textContent='未通过 · '+e.message}
}
render()