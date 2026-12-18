'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs')
async function test(choice){
 const s=require('./team')()
 await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve))
 try{
  const url=new URL(s.link()),root=url.origin
  const seed=()=>fetch(root+'/team-seed',{method:'POST',headers:{Authorization:'Bearer '+url.hash.slice(1)}})
  const session=await (await seed()).json()
  assert.equal((await seed()).status,403)
  const x=await require('./journey').create(root,session)
  for(let i=0;i<6;i++){
   if(i===2)await assert.rejects(x.step(i,'unknown'))
   await x.step(i,choice)
   await assert.rejects(x.step(i,choice))
  }
  assert.equal(x.run.report.advice.action,choice==='no'?'CHECK':'RETRY')
  assert.deepEqual(x.run.ledger.map(e=>Object.keys(e.msg)[0]),['publish','attest','buy','buy','claim','deliver','accept','refund'])
  assert(!JSON.stringify(x.run).includes('accessToken'))
  if(process.argv.includes('--record')){
   fs.writeFileSync('run-'+choice+'.json',JSON.stringify(x.run,null,2))
   fs.writeFileSync('receipt-'+choice+'.json',JSON.stringify(x.receipt(),null,2))
  }
  console.log('PASS LOCAL',choice,x.run.orders.join(' '),x.run.events.map(x=>x.balances.held).join(' > '),x.run.report.advice.action)
 }finally{await new Promise(resolve=>s.close(resolve))}
}
test('no').then(()=>test('yes')).catch(e=>{console.error(e);process.exitCode=1})