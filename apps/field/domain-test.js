'use strict'
const D=require('./domains'),draft=require('./draft'),assert=require('node:assert/strict'),crypto=require('node:crypto'),verify=require('./eval-check')
async function run(){
 for(const [id,s] of Object.entries(D.specs)){
  const a=D.parse(id,s.sample),b=D.parse(id,s.alt)
  const changes=D.compare(a,b).filter(r=>r.before!==r.after)
  assert(changes.length&&changes.every(r=>r.gate))
  assert.throws(()=>D.parse(id,s.sample+s.alt))
  assert.equal(D.decide(a,{gate:null,value:0}),'补问条件')
  assert.equal(D.decide(a,{gate:false,value:null}),s.block)
  assert.throws(()=>D.predict(a,b,[{id:'q',gate:false,value:1,action:'guess'}]))
  if(id==='write')continue
  const body={domain:id,excerpt:s.alt,consent:true}
  const mock=x=>async()=>({ok:true,json:async()=>({message:{content:JSON.stringify(x)}})})
  assert.equal((await draft(body,mock({quotes:b.quotes,limit:b.limit}))).candidate,s.alt)
  for(const bad of [{quotes:b.quotes,limit:a.limit},{quotes:[...b.quotes.slice(0,2),'伪造'],limit:b.limit},{quotes:b.quotes,limit:b.limit,extra:true}]){
   await assert.rejects(draft(body,mock(bad)))
  }
  await assert.rejects(draft({...body,consent:false},mock({})))
 }
 const s=D.specs.returns,a=D.parse('returns',s.sample),b=D.parse('returns',s.alt)
 const cases=require('./cases.json'),answers=require('./answers.json')
 const rows=D.predict(a,b,cases),score=D.grade(rows,answers)
 assert.deepEqual([score.fixed,score.regressed],[1,1])
 assert.throws(()=>D.grade(rows,answers.slice(1)))
 assert.throws(()=>D.predict(a,b,[...cases,cases[0]]))
 const payload={format:'praxis-eval-1',sample:false,domain:'returns',versions:[100,200],salt:'demo',rows}
 const pin=crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')
 const r={payload,sha256:pin,score}
 verify(r,pin,answers)
 assert.throws(()=>verify(r,'0'.repeat(64),answers))
 score.current++;assert.throws(()=>verify(r,pin,answers));score.current--
 rows[0].after='changed';assert.throws(()=>verify(r,pin,answers))
 console.log('PASS three domains, mock draft evidence, blind input rejection, regression, external digest replay and tamper detection')
}
run().catch(e=>{console.error(e);process.exitCode=1})