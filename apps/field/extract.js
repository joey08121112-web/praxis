'use strict'
function extract(text){
 if(!text.trim()||new TextEncoder().encode(text).length>32768||/[\0\uFFFD]/.test(text))throw Error('仅接受非空 UTF-8 文本，最大 32 KiB')
 const lines=text.split(/\n/).filter(l=>!/^\s*(AI|模型|助手|机器人)\s*(建议|说|[:：])/i.test(l)).flatMap(l=>l.split(/[。；！]/)).map(l=>l.trim()).filter(Boolean)
 const own=lines.filter(l=>!/(?:AI|模型|助手|机器人)\s*(?:建议|说|[:：])|https?:|<[^>]+>/i.test(l))
 const questions=[],quotes=[]
 const scan=typeof module!=='undefined'?require('./reason'):globalThis.inspectEvidence
 if(scan){
  const result=scan(own.join('。'))
  if(result.conflicts.length)questions.push('冲突原句 '+result.conflicts.map(c=>c[0]).join(' / ')+'：请核实去重、回查与补试上限，修正后重新授权')
 }
 const unsafe=/无法|不支持|不能|不保证|不可靠|无去重|没有|不具备|未知|不确定|不允许|不再|禁止|不可/
 const caps=new Set()
 let lookup=false
 for(const l of own){
  if(unsafe.test(l)&&/去重/.test(l)){
   if(/回查|查原请求|查[询看]?[^。]{0,12}状态/.test(l)){lookup=true;quotes.push(l)}
   if(/(?:直接|照样|仍然|也要|也|继续)(?:重发|补发|重试|补试)/.test(l))questions.push('存在无去重仍重发的描述，超出首版规则')
  }
  if(/先查状态/.test(l)&&own.some(s=>/同一编号保证只写一次/.test(s))){lookup=true;quotes.push(l)}
  if(!unsafe.test(l)&&/(可靠去重|支持去重|保证去重|有去重|同一编号保证只写一次)/.test(l)&&/重试|补试|补发|重发|再试/.test(l)){
   for(const m of l.matchAll(/(?:最多|至多|不超过)\s*(?:重试|补试|补发|重发)?\s*([一二两12])\s*次/g)){
    caps.add(/[一1]/.test(m[1])?1:2);quotes.push(l)
   }
  }
 }
 if(!lookup)questions.push('不能可靠去重时，是否先查原报名状态？')
 if(caps.size!==1)questions.push('请给出唯一的可靠去重补试上限（1 或 2 次）')
 return {cap:questions.length?null:[...caps][0],quotes:[...new Set(quotes)],questions}
}
if(typeof module!=='undefined')module.exports=extract
