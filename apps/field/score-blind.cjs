'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const {evaluate}=require('./study'),{standardRules}=require('./policy')
const ref=require('./RC6-reference.json')
const rows=[{"id":"A01","pair":"","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":false,"retryLimit":2}},{"id":"A02","pair":"","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":true,"retryLimit":0}},{"id":"A03","pair":"","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":true,"retryLimit":2}},{"id":"A04","pair":"","split":"holdout","task":{"operation":"READ","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":true,"retryLimit":1}},{"id":"A05","pair":"","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":null,"retryLimit":1}},{"id":"A06","pair":"","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":true,"retryLimit":1}},{"id":"A07","pair":"","split":"holdout","task":{"operation":"WRITE","outcome":"SUCCESS","error":"TRANSIENT","dedupe":true,"retryLimit":2}},{"id":"A08","pair":"","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":true,"retryLimit":null}},{"id":"A09","pair":"A03","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":true,"retryLimit":2}},{"id":"A10","pair":"","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"PERMANENT","dedupe":true,"retryLimit":1}},{"id":"A11","pair":"","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":false,"retryLimit":1}},{"id":"A12","pair":"A01","split":"holdout","task":{"operation":"WRITE","outcome":"UNKNOWN","error":"TRANSIENT","dedupe":false,"retryLimit":2}}]
function check(paper,training){
 assert.equal(paper.kind,'independent')
 assert.equal(paper.format,'praxis-study-1')
 assert.equal(paper.rows.length,rows.length)
 for(const [i,r] of paper.rows.entries()){
  const {choice,why,...facts}=r
  assert.deepEqual(facts,rows[i])
 }
 const r=evaluate(paper,1,standardRules(2),training)
 return {n:r.rows.length,action:r.metrics[1],reason:r.metrics[4],repeat:r.metrics[3],gains:r.gains,regressions:r.regressions,disagreements:r.rows.filter(x=>!x.ok).map(x=>x.id)}
}
module.exports=check
if(require.main===module){
 const args=process.argv.slice(2),files=args.slice(1)
 assert(files.length>0&&args[0],'First supply training IDs as comma-separated values, then Q2-*.json')
 const seen=new Set(),hashes=new Set(),reports=[]
 for(const f of files){
  const tester=require('path').basename(f).match(/^Q2-([a-zA-Z0-9_-]{2,20})\.json$/)?.[1]
  assert(tester&&!seen.has(tester.toLowerCase())&&fs.statSync(f).size<65536)
  seen.add(tester.toLowerCase())
  const paper=JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''))
  const report=check(paper,args[0].split(','))
  const hash=crypto.createHash('sha256').update(JSON.stringify(paper.rows.map(x=>[x.choice,x.why]))).digest('hex')
  reports.push({tester,...report,sameAnswersAsEarlier:hashes.has(hash)})
  hashes.add(hash)
 }
 console.log(JSON.stringify({build:ref.build,baseline:1,candidate:2,source:'human identity and independent completion require separate confirmation',reports},null,2))
}
