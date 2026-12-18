'use strict'
const Domains=(()=>{
 const specs={
 write:{name:'软件可靠性',unit:'次',field:'允许补试',gate:'可靠去重',range:[1,2],low:'按限补试',high:'按限补试',block:'回查原状态',sample:'不能可靠去重时先回查。可靠去重时最多重试一次。',alt:'无法可靠去重时先回查。可靠去重时最多重试两次。'},
 returns:{name:'电商售后',unit:'元',field:'商品金额',gate:'凭证齐全',range:[1,9999],low:'进入快速复核',high:'主管复核',block:'补齐凭证',sample:'凭证不全时补齐凭证。凭证齐全且金额不超过100元时进入快速复核。超过上限则主管复核。',alt:'凭证不全时补齐凭证。凭证齐全且金额不超过200元时进入快速复核。超过上限则主管复核。'},
 qa:{name:'外观质检',unit:'处',field:'外观瑕疵',gate:'图像清晰',range:[0,99],low:'常规复核',high:'加严复检',block:'重新拍摄',sample:'图像模糊时重新拍摄。图像清晰且瑕疵不超过2处时常规复核。超过上限则加严复检。',alt:'图像模糊时重新拍摄。图像清晰且瑕疵不超过1处时常规复核。超过上限则加严复检。'}
 }
 function parse(id,text){
  if(!Object.hasOwn(specs,id)||typeof text!=='string'||!text.trim()||text.length>4000)throw Error('请检查领域与材料')
  const s=specs[id]
  if(id==='write'){
   const x=(typeof module==='undefined'?extract:require('./extract'))(text)
   if(!x.cap)throw Error(x.questions.join(' / '))
   return {id,limit:x.cap,quotes:x.quotes}
  }
  const parts=text.trim().split(/[。；\n]/).map(x=>x.trim()).filter(Boolean)
  const required=s.sample.split('。')
  const rule=id==='qa'?/^图像清晰且瑕疵不超过(0|[1-9]\d?)处时常规复核$/:/^凭证齐全且金额不超过([1-9]\d{0,3})元时进入快速复核$/
  const match=parts.find(x=>rule.test(x))
  if(parts.length!==3||!parts.includes(required[0])||!parts.includes(required[2])||!match)throw Error('请保留模板的三个条件句，只调整整数阈值')
  return {id,limit:Number(match.match(rule)[1]),quotes:[required[0],match,required[2]]}
 }
 function decide(skill,x){
  const {id,limit}=skill,s=specs[id]
  if(!Object.hasOwn(specs,id)||!Number.isInteger(limit)||limit<s.range[0]||limit>s.range[1]||![true,false,null].includes(x.gate))throw Error('规则或条件无效')
  if(x.gate===null)return '补问条件'
  if(!x.gate)return s.block
  if(x.value===null)return '补问条件'
  if(!Number.isSafeInteger(x.value)||x.value<0||id==='write'&&x.value>2)throw Error('输入超出范围')
  if(id==='write')return x.value?'补试 '+Math.min(limit,x.value)+' 次':'停止补试'
  return x.value<=limit?s.low:s.high
 }
 function compare(a,b){
  if(a.id!==b.id)throw Error('版本领域不同')
  const xs=new Set([0,1,2,null])
  if(a.id!=='write')for(const n of [a.limit,b.limit])for(const v of [n-1,n,n+1])if(v>=0)xs.add(v)
  return [true,false,null].flatMap(gate=>[...xs].map(value=>{
   const input={gate,value}
   return {...input,before:decide(a,input),after:decide(b,input)}
  }))
 }
 function predict(a,b,items){
  if(!Array.isArray(items)||items.length<1||items.length>500||a.id!==b.id)throw Error('请提供 1 到 500 个同领域案例')
  const seen=new Set()
  return items.map(row=>{
   if(Object.keys(row).sort().join()!=='gate,id,value'||typeof row.id!=='string'||!/^[-a-zA-Z0-9_]{1,40}$/.test(row.id)||seen.has(row.id))throw Error('案例必须无答案、编号唯一')
   seen.add(row.id)
   return {...row,before:decide(a,row),after:decide(b,row)}
  })
 }
 function grade(rows,answers){
  if(!Array.isArray(answers)||answers.length!==rows.length)throw Error('答案数量不匹配')
  const keys=new Map(answers.map(x=>[x.id,x.action]))
  const results=rows.map(r=>{
   const target=keys.get(r.id)
   if(typeof target!=='string'||!target.trim()||target.length>60)throw Error('缺少正确答案或编号重复')
   return {...r,target,oldOK:r.before===target,newOK:r.after===target}
  })
  const count=f=>results.filter(f).length
  return {total:rows.length,old:count(x=>x.oldOK),current:count(x=>x.newOK),regressed:count(x=>x.oldOK&&!x.newOK),fixed:count(x=>!x.oldOK&&x.newOK),results}
 }
 return {specs,parse,decide,compare,predict,grade}
})()
if(typeof module!=='undefined')module.exports=Domains