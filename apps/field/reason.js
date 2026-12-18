'use strict'
function inspectEvidence(text){
 const items=text.normalize('NFKC').split(/[。；;！!\n]/).map(x=>x.trim()).filter(Boolean)
 const claims=[],conflicts=[],prompts=[],limits=new Set()
 for(const [i,line] of items.entries()){
  if(/^(?:模型|AI|机器人|助手)\s*(?:建议|说|:)|https?:|<[^>]+>/i.test(line))continue
  const fact=(type,value)=>claims.push({id:i+1,type,value,quote:line})
  const unsafe=/(无法|没有|不能|不支持|不可靠|未确认|不保证|缺乏|不确定|无|不可|没法)[^。]{0,10}(去重|幂等|重复)/.test(line)
  const retry=/(重试|重发|补发|补试|再试|再点|再提交)/.test(line)
  if(unsafe){
   if(/不查|不用查|不要查|无需查|禁止查|跳过回查/.test(line))conflicts.push([i+1,'NO_CHECK'])
   else if(/核对|回查|查.{0,12}(状态|原报名|原请求)/.test(line))fact('CHECK',0)
   if(retry&&/(直接|继续|仍|照样|也要|可以|必须|允许|就|立刻|马上|先|应当|再)(?:再)?(?:补发|重试|重发|补试|再点|再提交)/.test(line)&&!/(不要|不能|不允许|禁止|不得|不可|不应)(直接|继续|再|先|立刻|马上)?(重试|补发|重发|补试|再点)/.test(line))conflicts.push([i+1,'UNSAFE_RETRY'])
  }
  if(/(买家|用户).{0,8}(上限.{0,2}0|不允许|禁止)/.test(line))fact('BUYER_STOP',0)
  if(/(查不到|查询超时|回查超时|没有查询接口)/.test(line)&&/人工|停止|不再/.test(line))fact('ESCALATE',0)
  if(!unsafe&&retry&&/去重|幂等|只记一笔|只写一次|不会重复/.test(line)){
   for(const m of line.matchAll(/(?:最多|至多|不超过|顶多|只能|只敢|仅允许|只会|只肯|只允许)[^。；]{0,8}?([一二两三四五六七八九十]+|[0-9]+)\s*(?:次|回|遍)/g)){
    const n=({一:1,二:2,两:2})[m[1]]||Number(m[1])
    if(![1,2].includes(n))conflicts.push([i+1,'INVALID_CAP'])
    else{limits.add(n);fact('BOUND',n)}
   }
  }
 }
 if(limits.size>1)for(const c of claims.filter(c=>c.type==='BOUND'))conflicts.push([c.id,'CONFLICT_CAP'])
 if(!claims.some(x=>x.type==='CHECK'))prompts.push('不能排除重复占位时，你会先查哪一笔记录？')
 if(!limits.size)prompts.push('相同编号与内容保证只写一次时，最多再提交几次？')
 if(!claims.some(x=>x.type==='ESCALATE'))prompts.push('回查超时或没有查单接口时，何时转人工？')
 if(!claims.some(x=>x.type==='BUYER_STOP'))prompts.push('买家设置零次补试时，你会如何处理？')
 return {claims,conflicts,prompts}
}
if(typeof module!=='undefined')module.exports=inspectEvidence
