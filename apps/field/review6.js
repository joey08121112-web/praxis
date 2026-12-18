'use strict'
;(()=>{
const el=id=>document.getElementById(id)
let en=false;try{en=localStorage.getItem('praxis-lang')==='en'}catch{};let paper=Study.sample(),report,serial=0
const t=(zh,eng)=>en?eng:zh
const names=[['判断一致','Agreement'],['留出案例','Holdout'],['拒答召回','Refusal recall'],['配对正确','Paired accuracy'],['理由相符','Reason match'],['旧版保持','Retention']]
const texts={heading:['改一条规则，哪些判断会变？','What changes with a new rule?'],back:['工作台','Workspace'],lang:['English','中文'],intro:['对照同一批案例，观察收益与退化。仅本机计算，不影响在售技能。','Compare two configurations on the same cases. Local only, no changes to live offers.'],setup:['01　设置评测','01　Configure'],old:['基准上限','Baseline'],new:['候选上限','Candidate'],guide:['导入独立测试者用 Blind-RC6.html 导出的文件。下方填写训练事件编号，以逗号分隔。','Import answers from Blind-RC6.html. Enter training event IDs below, separated by commas.'],advanced:['编辑实验决策表 · JSON','Edit lab decision table · JSON'],run:['运行对比','Compare'],reset:['合成示例','Sample'],save:['导出结果','Export'],branches:['02　全部有效条件','02　Valid branches'],cases:['03　逐题复核','03　Inspect cases'],onlytext:[' 仅看错误',' Errors only'],desc:['黄色表示决策变化。实验规则必须覆盖全部六种组合，不得重叠或超出买家限制。','Yellow marks a change. Rules must cover all six cases without overlap or excess retries.'],foot:['每项显示命中数与分母。破折号表示缺少样本。配对项衡量同事实复述的共同正确率，理由项同时核对动作与原因，旧版保持只统计基准答对的题。独立性依赖匿名事件编号和测试者声明，不能验证人员身份或语义重复。','Dash means no samples. Pairs require two correct answers on equivalent facts. Reason match requires both action and reason. Retention is conditional on baseline success. Event IDs and tester declarations cannot establish identity or semantic independence.']}
function table(id,headers,values){
 const e=document.createElement('table')
 const head=e.createTHead().insertRow()
 headers.forEach(v=>{const th=document.createElement('th');th.textContent=v;head.append(th)})
 const body=e.createTBody()
 values.forEach(([cls,...v])=>{const tr=body.insertRow();tr.className=cls;v.forEach(x=>tr.insertCell().textContent=x)})
 el(id).replaceChildren(e)
}
function render(){
 document.documentElement.lang=en?'en':'zh-CN'
 for(const [k,v] of Object.entries(texts))el(k).textContent=t(...v)
 el('kind').textContent=paper?.kind==='independent'?t('独立填报 · 未核身份','External · unverified'):paper?t('合成示例 · 非专家证明','Synthetic · not expert evidence'):t('尚未加载','No data')
 el('save').disabled=!report
 for(const k of ['metrics','rows','matrix','impact'])el(k).replaceChildren()
 if(!report)return
 report.metrics.forEach(({n,hits},i)=>{
  const ratio=n?Math.round(100*hits/n):0
  const card=document.createElement('div');card.className='metric'
  card.innerHTML=t(...names[i])+'<b>'+(n?ratio+'%':'—')+'</b><small>'+hits+' / '+n+'</small><div class="track"><div style="width:'+ratio+'%"></div></div>'
  el('metrics').append(card)
 })
 el('impact').textContent=t('改善 ','Gains ')+report.gains+t('　退化 ','　Losses ')+report.regressions
 table('matrix',[t('去重','Dedup'),t('上限','Limit'),t('原版','Base'),t('候选','New'),t('规则','Rule')],report.deltas.map(x=>[x.before===x.after?'':'diff',x.d?t('是','Yes'):t('否','No'),x.n,x.before,x.after,x.rule]))
 table('rows',['ID',t('预期','Label'),t('基准','Base'),t('候选','New'),t('路径','Path'),t('变化','Delta')],report.rows.filter(r=>!el('only').checked||!r.ok).map(x=>[x.ok?'ok':'bad',x.id,x.expected+' · '+x.expectedReason,x.prev.choice,x.next.choice,x.next.path.join(' › '),x.regression?t('退化','Loss'):x.gain?t('改善','Gain'):x.ok?'✓':'×']))
}
function invalidate(){report=null;el('notice').textContent='';render()}
function compare(){
 invalidate()
 try{
 const training=el('train').value.split(/[,，\s]+/).filter(Boolean)
 const rules=JSON.parse(el('rules').value)
 report=Study.evaluate(paper,+el('base').value,rules,training)
 report.config={base:+el('base').value,rules,kind:paper.kind}
 render()
 }catch(e){el('notice').textContent=(e.message==='SPLIT_OVERLAP'?t('请填写训练编号，并排除与留出题重复的事件。','Provide training IDs and remove overlaps.'):e.message)+(e.conflicts?JSON.stringify([e.conflicts,e.missing]):'')}
}
function rules(){el('rules').value=standardRules(+el('next').value).map(x=>JSON.stringify(x)).join(',\n').replace(/^/,'[\n')+'\n]'}
el('next').onchange=()=>{rules();compare()}
el('base').onchange=compare;el('train').oninput=el('rules').oninput=invalidate
el('only').onchange=render
el('run').onclick=compare
el('lang').onclick=()=>{en=!en;try{localStorage.setItem('praxis-lang',en?'en':'zh')}catch{}render()}
el('reset').onclick=()=>{serial++;paper=Study.sample();el('paper').value='';el('train').value='';el('base').value='1';el('next').value='2';rules();compare()}
el('paper').onchange=async()=>{
 const id=++serial;paper=null;invalidate()
 try{const f=el('paper').files[0];if(!f||f.size>131072)throw Error();const x=JSON.parse(await f.text());if(id!==serial)return;paper=x;compare()}catch{if(id===serial)el('notice').textContent=t('请选择 128 KiB 内的 JSON','Select JSON under 128 KiB')}
}
el('save').onclick=()=>{if(!report)return;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));a.download='RC6-comparison.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
rules();compare()
})()
