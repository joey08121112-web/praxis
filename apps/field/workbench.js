'use strict'
;(()=>{
 const panel=document.createElement('div')
 panel.hidden=true;panel.id='evidence6'
 $('quotes').after(panel)
 const style=document.createElement('style')
 style.textContent=`
 body{background:#eef3f3;color:#132e32}
 #hub{box-shadow:0 16px 35px #09263716} #hub .listing{border-left:4px solid #7ce2ca}
 #evidence6{padding:20px;border-radius:14px;margin:16px 0;background:#0c2b35;color:#ecfffb}
 #evidence6 b{color:#6ee6ca}#evidence6 p{color:#daeeee;margin:8px 0;font-size:15px}
 #evidence6 .issue{color:#ffbf94;border-left:3px solid;padding-left:12px}
 #evidence6 .claim{border-top:1px solid #29505b;padding-top:9px}
 #evidence6 a{color:#82f2d7}
 #steps6{display:flex;gap:7px;flex-wrap:wrap;margin:12px 0}
 #steps6 a{background:#d9e9e5;color:#103f40;border-radius:9px;padding:9px 14px;text-decoration:none}
 @media(max-width:600px){body{padding:12px}header{flex-wrap:wrap}article{padding:14px}#hub .line{flex-wrap:wrap} input,textarea,select{max-width:100%}code{overflow-wrap:anywhere}}
 `
 document.head.append(style)
 const nav=document.createElement('nav');nav.id='steps6'
 $('bar').after(nav)
 window.prxRole=role=>{
  const links=role==='author'?[['#author','01 经验提炼'],['/interview.html','访谈与修订'],['#quiz','02 校准'],['/review6.html','03 版本对比']]:role==='reviewer'?[['#reviewer','独立评审'],['/review6.html','能力对比']]:[['#buyer','01 条件与预算'],['#records','02 订单与凭证']]
  nav.replaceChildren()
  for(const [href,label] of links){
   const a=document.createElement('a');a.href=href;a.textContent=label
   if(href.startsWith('/')){a.target='_blank';a.rel='noopener'}
   nav.append(a)
  }
 }
 window.hideEvidence=()=>{panel.hidden=true;panel.replaceChildren()}
 window.renderEvidence=text=>{
  const info=inspectEvidence(text)
  panel.hidden=false;panel.replaceChildren()
  function line(t,c='',tag='p'){const e=document.createElement(tag);e.className=c;e.textContent=t;panel.append(e)}
  line('已授权原句 · 判断依据','','b')
  const cues={CHECK:'无法去重 → 先回查',BOUND:'可靠去重 → 补试上限',BUYER_STOP:'买家限制 → 停止',ESCALATE:'回查不明 → 人工确认'}
  for(const c of info.claims)line('第 '+c.id+' 句 · '+cues[c.type]+(c.type==='BOUND'?' '+c.value+' 次':'')+' ｜ '+c.quote,'claim')
  const fixes={NO_CHECK:'请核实是否应查原报名状态',UNSAFE_RETRY:'无法可靠去重时不应直接重发',INVALID_CAP:'仅允许 1 或 2 次',CONFLICT_CAP:'请选择唯一上限并说明例外'}
  for(const [n,k] of info.conflicts)line('第 '+n+' 句 · '+fixes[k]+'。请由作者修订原句并重新选择。','issue')
  if(info.prompts.length)line('可继续追问 · 未提供的例外不视为本人经验','','b')
  for(const p of info.prompts)line(p)
 }
})()
