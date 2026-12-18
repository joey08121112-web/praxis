'use strict'
const assert=require('node:assert/strict')
const {assess,traceDecision,compileTree,standardRules}=require('./policy')
const extract=require('./extract'),inspect=require('./reason'),study=require('./study'),{consume}=require('./shield')
const template={operation:'WRITE',outcome:'UNKNOWN',error:'TRANSIENT',dedupe:true,retryLimit:2}
let count=0
for(const cap of [1,2])for(const operation of ['READ','WRITE'])for(const outcome of ['SUCCESS','UNKNOWN'])for(const error of ['TRANSIENT','OTHER'])for(const dedupe of [true,false,null])for(const retryLimit of [-1,0,1,2,3]){
 const t={operation,outcome,error,dedupe,retryLimit}
 const a=assess(t,cap)
 const valid=operation==='WRITE'&&outcome==='UNKNOWN'&&error==='TRANSIENT'&&dedupe!==null&&retryLimit>=0&&retryLimit<=2
 assert.equal(a.action,valid?(!dedupe?'CHECK':retryLimit?'RETRY':'STOP'):'REFUSE')
 if(valid)assert.equal(a.maxExtra,dedupe?Math.min(cap,retryLimit):0)
 count++
}
const policy=standardRules(2)
assert.throws(()=>compileTree(policy.slice(1)),/INCOMPLETE/)
assert.throws(()=>compileTree([...policy,{...policy[1],id:'another'}]),/OVERLAPPING/)
assert.throws(()=>compileTree([{...policy[0],action:'RETRY',maxExtra:1},...policy.slice(1)]),/UNSAFE/)
policy[3]={...policy[3],action:'STOP',maxExtra:0}
assert.equal(traceDecision(template,compileTree(policy)).action,'STOP')
assert.equal(assess(template,2).action,'RETRY')
const raw='无法可靠去重时，先查原报名状态。能够可靠去重时最多补试两次。'
assert.equal(extract(raw).cap,2)
for(const bad of ['不能去重时直接重试','可靠去重时最多补试三次','可靠去重时最多重试一次','无法去重时不用查状态']){
 assert(inspect(raw+bad).conflicts.length)
 assert.equal(extract(raw+bad).cap,null)
}
const paper=study.sample()
let evals=study.evaluate(paper,1,standardRules(2),[])
assert.deepEqual(evals.metrics.map(m=>m.n),[8,0,2,0,8,8]);assert.equal(evals.regressions,1)
paper.kind='independent'
paper.rows[0].split='holdout'
paper.rows.push({...paper.rows[0],id:'NEW',pair:'CASE-1'})
assert.throws(()=>study.evaluate(paper,1,policy,['CASE-1']),/OVERLAP/)
assert.throws(()=>study.evaluate(paper,1,policy,[]),/OVERLAP/)
evals=study.evaluate(paper,2,standardRules(1),['TRAIN'])
assert.deepEqual(evals.metrics[1],{hits:2,n:2})
assert.equal(evals.metrics[3].hits,1)
assert.equal(evals.gains,1)
const s={};for(let i=0;i<8;i++)consume(s,'input',100,{...template,retryLimit:i%3})
assert.throws(()=>consume(s,'input',100,template),/SIMILAR_LIMIT/)
consume({},'input',100,template)
consume(s,'input',400,template)
for(let i=0;i<180;i++)consume(s,'quote',500+Math.floor(i/60)*60)
assert.throws(()=>consume(s,'quote',900),/DAILY_LIMIT/)
consume(s,'quote',90000)
assert.equal(s.quota.length,1)
assert(!JSON.stringify(s).includes('WRITE'))
console.log('PASS',count,'matrix cases, compilation, unsafe rules, evidence conflicts, split guard, pair, regression and quota')


require('./pair-test')().catch(e=>{console.error(e);process.exitCode=1})
const collect=require('./collect'),build='a'.repeat(64)
const sheet={version:'RC6Q1',tester:'A',localReport:{build,passed:16},rows:Array.from({length:9},(_,i)=>({id:'T0'+(i+1),local:'本地复现',external:'外部待核',reference:''}))}
assert.equal(collect([sheet,{...sheet,tester:'B'}],build).result[0].pending.length,2)
assert.throws(()=>collect([sheet,sheet],build))
assert.throws(()=>collect([sheet],'b'.repeat(64)))
sheet.rows[0].external='外部已核'
assert.throws(()=>collect([sheet],build))
console.log('PASS independent report schema, duplicate testers, different builds and missing references')


