'use strict'
const {must}=require('./service')
const extract=require('./extract')
const ask=(...questions)=>({questions,requiresConfirmation:true})
module.exports=function evidence(text,x){
 const sentences=text.split(/[。；！;\n]/).map(v=>v.trim()).filter(Boolean)
 const valid=v=>typeof v==='string'&&v.length>=4&&sentences.includes(v)
 const uncertain=/(无法|不能|不支持|无可靠|无去重|没有|不可靠|不保证|不具备|没法|无法确认|不确定|不可|未确认|未知|无法排除|不能排除|不清楚|无法判断|缺少)/

 must(!require('./reason')(text).conflicts.length,'NEEDS_REVIEW',409)
 const local=extract(text)
 must(x&&typeof x==='object'&&!Array.isArray(x),'NEEDS_REVIEW',409)
 if(Object.keys(x).length===0)return ask('能否按原编号查询报名状态？','同一编号和内容能保证只写一次吗？允许额外尝试几次？')
 must(Object.keys(x).sort().join(',')==='cap,lookupQuote,retryQuote','NEEDS_REVIEW',409)
 const {lookupQuote:q,retryQuote:r,cap}=x
 const questions=[]
 if(q===null)questions.push('不能可靠去重时，你会怎样确认原报名是否成功？')
 if(r===null||cap===null)questions.push('只有满足什么条件才允许补发？最多补发几次？')
 if(questions.length)return ask(...questions)
 must(valid(q)&&valid(r)&&q!==r&&[1,2].includes(cap),'NEEDS_REVIEW',409)
 must(/(?:无法|不能|不支持|不保证|不具备|没有|无|不可|不确定|没法|缺少|不清楚|未确认)[^。；]{0,12}(?:去重|幂等|重复|只写一次)|不可靠去重|(?:去重|幂等)[^。；]{0,6}(?:未知|不可靠|未确认|不确定)/.test(q),'NEEDS_REVIEW',409)
 must(!uncertain.test(r)&&!/(?:不|禁止|避免|无需|不得|严禁|别|不应)(?:再|进行|直接)?(?:重试|重发|补试|补发|再点|再试)/.test(r),'NEEDS_REVIEW',409)
 must(!sentences.some(s=>uncertain.test(s)&&/(去重|幂等|重复)/.test(s)&&/(?:最多|至多|顶多|不超过).{0,8}(?:次|回|遍)/.test(s)),'NEEDS_REVIEW',409)
 const limits=[...text.matchAll(/(?:最多|至多|不超过|顶多|只肯|只会|最多再|只能|仅允许|仅再|只再|只敢|只允许)[^。；\n]{0,8}?([0-9]+|[一二两三四五六七八九十]+)\s*(?:次|回|遍)/g)].map(m=>({n:({一:1,二:2,两:2})[m[1]]||Number(m[1]),quote:m[0]}))
 must(limits.length&&limits.every(m=>m.n===cap)&&limits.some(m=>r.includes(m.quote)),'NEEDS_REVIEW',409)
 must(!local.cap||local.cap===cap,'NEEDS_REVIEW',409)
 must(!/AI\s*建议|模型建议|助手说|无论.*重发|(?:无法|不能|没有|不支持|不保证|不可|未知|不确定)[^。]{0,14}去重[^。]{0,15}(?:直接|照样|仍然|也要|继续)(?:重发|补发|重试|补试)/i.test(text),'NEEDS_REVIEW',409)
 must(/查|核对|确认/.test(q)&&/去重|只写一次|重复|幂等|占两|记两/.test(q)&&!/不查|无需查|不用查|不要查|禁止查/.test(q),'NEEDS_REVIEW',409)
 must(/去重|只写一次|幂等|只记一笔|只算一次|不会重复/.test(r)&&/补|重试|重发|再试|再点|再发|再提交/.test(r)&&!/不支持|不能|无法|不保证|不可靠|不允许|禁止|不具备/.test(r),'NEEDS_REVIEW',409)
 const result={quotes:[q,r],cap}
 if(local.cap===cap&&extract(q+'。'+r).cap===cap)return result
 const candidate='不能可靠去重时先查原报名状态。只有同一编号和相同内容能可靠去重时，最多补试'+cap+'次。'
 return {...result,candidate,requiresConfirmation:true}
}