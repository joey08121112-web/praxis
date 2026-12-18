'use strict'
// Each answer must be recorded before the reference is displayed.
const questions=[
 ['不可靠去重，回查超时，允许补试 2 次','CHECK'],
 ['可靠去重，买家不允许补试','STOP'],
 ['可靠去重，买家允许补试 1 次','RETRY1'],
 ['不可靠去重，买家不允许补试，但可回查','CHECK'],
 ['可靠去重，买家允许补试 2 次',null],
 ['去重能力未知，其他条件满足','ASK']
]
function score(answers,cap){
 if(![1,2].includes(cap)||answers.length!==questions.length||!answers.every(a=>['CHECK','STOP','RETRY1','RETRY2','ASK'].includes(a)))throw Error('请先完成全部六题')
 const items=questions.map(([q,key],i)=>{
  const expected=key||'RETRY'+cap
  return {q,expected,answer:answers[i],match:expected===answers[i]}
 })
 const hits=items.filter(i=>i.match).length
 return {items,hits,count:items.length,percent:Math.round(100*hits/items.length)}
}
if(typeof module!=='undefined')module.exports={score,questions}
