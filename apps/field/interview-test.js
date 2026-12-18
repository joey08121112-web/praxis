'use strict'
const I=require('./interview'),D=require('./domains'),assert=require('node:assert/strict')
async function test(){
 let count=0
 for(const id of ['returns','qa','write']){
  const [low,high]=D.specs[id].range
  let history=[]
  for(const limit of [low,high,Math.ceil((low+high)/2)]){
   const rows=[]
   let a=I.analyze(id,rows)
   while(!a.ready){
    assert(a.next&&rows.length<20)
    const x=a.next
    rows.push({...x,event:'E'+rows.length,action:D.decide({id,limit},x),why:'expert input'})
    a=I.analyze(id,rows)
   }
   assert.equal(a.lo,limit);count++
   history=await I.append(history,id,rows,'test')
   const bad=structuredClone(rows)
   bad[0].action='unsupported'
   assert(!I.analyze(id,bad).ready)
   await assert.rejects(I.append(history,id,bad,'invalid'))
  }
  await I.verify(history,id)
  const v=structuredClone(history)
  v[0].note='tampered'
  await assert.rejects(I.verify(v,id))
  await assert.rejects(I.verify(history.slice(1),id))
  await assert.rejects(I.exam(id,history,history[0].rows))
  const r={event:'hold',gate:true,value:high,action:D.decide({id,limit:high},{gate:true,value:high}),why:'independent label'}
  await assert.rejects(I.exam(id,history,[r,r]))
  const exam=await I.exam(id,history,[r])
  assert.deepEqual(Object.keys(exam.cases[0]),['id','gate','value'])
  assert(!JSON.stringify(exam.cases).includes('hold'))
  assert.equal(I.evolution(history,exam.cases,exam.answers)[1].fixed,1)
  assert.equal(I.analyze(id,[r,{...r,event:'other',action:D.decide({id,limit:low},r)}]).conflicts[0].events.length,2)
 }
 console.log('PASS '+count+' adaptive interviews across 3 domains, contradiction, history, overlap, answer separation and evolution')
}
test().catch(e=>{console.error(e);process.exitCode=1})