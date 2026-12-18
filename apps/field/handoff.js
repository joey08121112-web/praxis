'use strict'
const Handoff=(()=>{
 function match(o,id,version,taskHash,buyer,t){
  if(!o||o.orderId!==id||o.version!==version||o.buyer!==buyer||o.runner!==t.runner||o.author!==t.author||o.amount!==t.price||o.denom!==t.denom||o.taskHash!==taskHash||o.blocked||o.paused||o.closedAtNs||BigInt(o.deadlineNs)<=BigInt(o.nowNs))throw Error('订单身份、期限或任务摘要异常，停止交接')
 }
 function claimed(o,...args){
  match(o,...args)
  if(o.state!=='running'||!['awaiting_input','saved'].includes(o.job)||!/^[A-F0-9]{64}$/.test(o.claimTx))throw Error('领取未确认，未发送任务')
 }
 function eligible(a,t){
  return a&&/^[a-f0-9]{64}$/.test(a.version)&&/^[a-f0-9]{64}$/.test(a.evidenceHash)&&a.terms&&Object.keys(t).every(k=>t[k]===a.terms[k])&&t.template==='write-timeout-1'&&t.calls===1&&t.mix===false&&t.training===false&&t.resale===false&&t.price==='1000000'&&t.denom==='umec'
 }
 function rank(items,t,budget,now){
  if(!/^[0-9]{1,15}$/.test(budget))return []
  return items.filter(x=>eligible(x,t)&&x.reviewer!==t.author&&x.reviewer!==t.runner&&/^me1[a-z0-9]{6,87}$/.test(x.reviewer)&&BigInt(t.price)<=BigInt(budget)&&/^[0-9]{1,22}$/.test(x.expiresNs)&&BigInt(x.expiresNs)>BigInt(now))
   .sort((a,b)=>a.expiresNs===b.expiresNs?a.version.localeCompare(b.version):BigInt(a.expiresNs)>BigInt(b.expiresNs)?-1:1)
 }
 return {match,claimed,eligible,rank}
})()
if(typeof module!=='undefined')module.exports=Handoff