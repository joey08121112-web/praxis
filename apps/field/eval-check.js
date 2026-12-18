'use strict'
const assert=require('node:assert/strict'),D=require('./domains'),crypto=require('node:crypto')
function verify(record,pin,answers){
 const {payload:p,sha256,score}=record
 assert.match(pin,/^[0-9a-f]{64}$/)
 assert.equal(pin,sha256)
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(p)).digest('hex'),pin)
 assert.equal(p.format,'praxis-eval-1')
 assert.equal(p.versions.length,2)
 const pair=p.versions.map(limit=>({id:p.domain,limit}))
 const cases=p.rows.map(({id,gate,value})=>({id,gate,value}))
 const predicted=D.predict(...pair,cases)
 assert.deepEqual(p.rows,predicted)
 const grade=D.grade(predicted,answers)
 if(score!==null)assert.deepEqual(score,grade)
 return {domain:p.domain,sample:p.sample,total:grade.total,v1:grade.old,v2:grade.current,fixed:grade.fixed,regressed:grade.regressed}
}
module.exports=verify
if(require.main===module){
 try{
  const [record,pin,key]=process.argv.slice(2),fs=require('node:fs')
  const read=f=>{assert(fs.statSync(f).size<1048576);return JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''))}
  console.log('MATCH',verify(read(record),pin,read(key)))
 }catch{console.error('NO MATCH: node eval-check.js record.json PREVIOUS_HASH answers.json');process.exitCode=1}
}