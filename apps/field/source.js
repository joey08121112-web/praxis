'use strict'
async function readSource(file){
 if(!file||!/\.(md|txt)$/i.test(file.name)||file.size<1||file.size>32768)throw Error('仅接受一份 UTF-8 的 .md 或 .txt 文件，最大 32 KiB')
 const bytes=await file.arrayBuffer()
 let text
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 catch{throw Error('文件不是有效的 UTF-8 文本')}
 const parts=fragments(text)
 return {text,parts}
}
function fragments(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>32768||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/.test(text))throw Error('来源必须为有效 UTF-8 文本，最大 32 KiB')
 const rows=new Set()
 let fence=false,meta=false,blocked=false,html=false
 for(const [i,original] of text.split(/\r\n?|\n/).entries()){
  const line=original.replace(/<(script|style|iframe|object|svg)\b[^>]*>.*?<\/\1\s*>|<!--.*?-->/gi,'<excluded>')
  if(i===0&&/^(?:---|\+\+\+)\s*$/.test(line)){meta=true;continue}
  if(meta){if(/^(?:---|\+\+\+|\.\.\.)\s*$/.test(line))meta=false;continue}
  if(html||/<(?:script|style|iframe|object|svg)\b|<!--/i.test(line)){
   html=!/<\/(?:script|style|iframe|object|svg)>|-->/i.test(line)
   continue
  }
  if(/^\s*(?:```|~~~)/.test(line)){fence=!fence;continue}
  if(fence)continue
  if(/^\s*#/.test(line)){blocked=/(?:AI\b|模型|助手|机器人|系统提示|未授权|工具配置)/i.test(line);continue}
  if(blocked||/^\s*(?:>|[-*+]?\s*(?:AI|模型|助手|机器人|未授权|系统提示)|(?:tools?|allowed-tools|run|command|exec|url)\s*:)/i.test(line))continue
  for(const x of line.split(/[。！；]/).map(s=>s.trim())){
   if(!x||/(?:AI|模型|助手|机器人|未授权)\s*(?:建议|说|[:：])/i.test(x))continue
   if(/javascript:|data:|https?:|www\.|[<>]|\]\(|(?:客户姓名|客户资料|身份证|地址|联系方式|电子邮箱|姓名|电话)\s*[:：]|\b1[3-9]\d{9}\b|@|sk-[a-z0-9]{12}/i.test(x))continue
   rows.add(x)
  }
 }
 if(!rows.size||rows.size>128)throw Error('无可选片段或超过 128 段，请先脱敏并精简')
 return [...rows]
}
function approvedSource(text,selected,eventId,rev){
 const all=fragments(text)
 if(!/^[A-Za-z0-9_-]{1,40}$/.test(eventId)||!Number.isInteger(rev)||rev<1||rev>2147483647)throw Error('请填写匿名事件号和有效修订号')
 if(!selected.length||selected.some(x=>!all.includes(x)))throw Error('请逐条勾选本人已授权片段')
 return {sourceId:eventId,rev,eventId,text:all.filter(x=>selected.includes(x)).join('。')}
}
if(typeof module!=='undefined')module.exports={fragments,approvedSource,readSource}