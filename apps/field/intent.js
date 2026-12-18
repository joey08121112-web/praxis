'use strict'
function parseIntent(raw){
 if(typeof raw!=='string'||raw.length>500)throw Error('输入过长 / Request too long')
 const fields={},why=[]
 const set=(k,v)=>{if(Object.hasOwn(fields,k))why.push('重复或冲突 / Duplicate '+k);else fields[k]=v}
 for(const p of raw.normalize('NFKC').trim().toLowerCase().split(/[，。；,;.\n]/).map(x=>x.trim()).filter(Boolean)){
  let m
  if(/^(?:报名|提交|写入|报名提交|报名写入)(?:时|发生|请求)?超时(?:了)?$|^(?:registration|write|submission) (?:timeout|timed out)$/.test(p))set('intent','timeout')
  else if(/^(?:系统|服务器|服务端)?(?:能|可以|支持|可)?可靠去重$|^同一编号(?:和内容)?只写一次$|^reliable deduplication$/.test(p))set('dedupe',true)
  else if(/^(?:系统|服务器|服务端)?(?:不能可靠去重|不能去重|不可靠去重|无法保证去重|不支持去重|无法去重)$|^no (?:reliable )?deduplication$/.test(p))set('dedupe',false)
  else if(/^(?:禁止|不要|不允许)(?:重发|重试|补试)$|^no retr(?:y|ies)$/.test(p))set('limit',0)
  else if((m=p.match(/^(?:最多|上限|允许|至多)?(?:再)?(?:补试|重试|重发)\s*([012一二两零])\s*次$/))||(m=p.match(/^(?:(?:max|at most) )?([012]) retr(?:y|ies)$/)))set('limit',({一:1,二:2,两:2,零:0})[m[1]]??Number(m[1]))
  else if((m=p.match(/^(?:预算(?:为|上限|不超过)?|budget(?: up to)?)\s*([1-9][0-9]{0,38})\s*(万)?\s*(?:umec)?$/))){
   const amount=BigInt(m[1])*(m[2]?10000n:1n)
   if(amount>=2n**128n)why.push('预算超限 / Budget overflow')
   else set('budget',String(amount))
  }
  else if(/^(价格优先|低价优先|最低价|price first|lowest price)$/.test(p))set('sort','price')
  else if(/^(评测优先|证据优先|evidence first)$/.test(p))set('sort','evidence')
  else why.push('含未识别条件 / Unsupported condition')
 }
 for(const [k,msg] of Object.entries({intent:'请确认写入超时 / Confirm write timeout',dedupe:'是否可靠去重？ / Reliable deduplication?',limit:'允许重试几次？ / Retry limit?',budget:'预算多少 umec？ / Budget in umec?'}))if(!Object.hasOwn(fields,k))why.push(msg)
 if(why.length)throw Error([...new Set(why)].join(' · '))
 return {sort:'evidence',...fields}
}
if(typeof module!=='undefined')module.exports=parseIntent
