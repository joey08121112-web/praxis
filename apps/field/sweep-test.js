'use strict'
const assert=require('node:assert/strict')
const policy=require('./policy'),{sweep,verifyPolicy}=require('./sweep')
for(const cap of [1,2]){
 const rows=sweep(cap)
 assert(verifyPolicy(cap))
 assert.equal(new Set(rows.map(r=>[r.dedupe,r.retryLimit,r.lost,r.lookup].join())).size,48)
 assert.equal(rows.filter(r=>r.baseline.writes>1).length,24)
 assert.equal(rows.filter(r=>r.actual.writes>1).length,0)
 const mutations={
  blind:{decide:()=>({action:'RETRY',maxExtra:1})},
  over:{decide:(t,c)=>policy.decide({...t,retryLimit:2},c)},
  confirmed:{replay:(...a)=>({...policy.replay(...a),outcome:'done'})},
  phantom:{replay:(...a)=>({...policy.replay(...a),lookups:1})},
  duplicated:{replay:(...a)=>({...policy.replay(...a),writes:2})}
 }
 for(const [name,m] of Object.entries(mutations)){
  const engine={...policy,...m}
  assert.equal(verifyPolicy(cap,engine),false)
  const broken=sweep(cap,engine).filter(x=>x.failed.length)
  console.log('REJECT',cap,name,broken.length,'of 48',broken[0].failed.join(','))
 }
}
console.log('PASS 96 bounded cases, 5 mutants rejected under both caps')