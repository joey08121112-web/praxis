'use strict'
const fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawnSync}=require('child_process')
process.chdir(__dirname)
const hash=x=>crypto.createHash('sha256').update(x).digest('hex')
const build=hash(fs.readFileSync('MANIFEST.sha256'))
const report={build,started:new Date().toISOString(),external:{},outstanding:[]}
const env={...process.env}
for(const name in env)if(/KEY|TOKEN|SECRET|PASSWORD|WALLET/i.test(name))delete env[name]
function run(f,args=[],timeout=120000){
 const x=spawnSync(process.execPath,[f,...args],{env,timeout,windowsHide:true,encoding:'utf8',maxBuffer:4000000})
 console.log(f,x.status===0?'PASS':'UNVERIFIED')
 return x
}
const files=(d,p)=>fs.readdirSync(d).filter(x=>p.test(x))
const qa=run('team-qa.js',[],900000)
if(qa.status!==0){console.error((qa.stdout||'').slice(-1500),(qa.stderr||'').slice(-1600));process.exit(1)}
const local=JSON.parse(fs.readFileSync('Team-report.json'))
if(local.manifest!==build||local.passed!==33||local.tests.length!==33||!local.tests.every(t=>t.pass))throw Error('QA mismatch')
report.local=local.tests.map(x=>x.suite)
const e=report.external
const pre=run('preflight.js')
let probe={}
try{probe=JSON.parse(pre.stdout)}catch{}
e.ME=probe.ME||{error:'no response'}
e.rustc=probe.rustc||'unavailable'
e.cargo=probe.cargo||'unavailable'
try{require.resolve('meta-earth-js-sdk');e.sdk='installed, not verified'}catch{e.sdk='missing'}
const old=new Set(files('contract',/^build-\d+$/))
const rust=run('ops/rust.cjs',[],3600000)
e.wasm={verified:false}
const dirs=files('contract',/^build-\d+$/).filter(x=>!old.has(x))
if(dirs.length===1){
 const dir=path.join('contract',dirs[0])
 if(fs.existsSync(path.join(dir,'build.json'))){
  const b=JSON.parse(fs.readFileSync(path.join(dir,'build.json')))
  e.wasm.steps=b.steps
  e.wasm.verified=rust.status===0&&b.passed===true&&['test','build','abi','vm'].every(k=>b.steps.some(s=>s.name===k&&s.ok))&&['Cargo.lock','praxis_escrow.wasm'].every(f=>hash(fs.readFileSync(path.join(dir,f)))===b[f])
  if(e.wasm.verified)e.wasm.sha256=b['praxis_escrow.wasm']
 }
}
e.qwen={verified:false,status:'skipped'}
if(process.argv.includes('--qwen')){
 const prior=new Set(files('.',/^qwen-result-\d+.json$/))
 const x=run('ops/qwen.cjs',['--live'],210000)
 const fresh=files('.',/^qwen-result-\d+.json$/).filter(f=>!prior.has(f))
 e.qwen.status='unverified'
 if(fresh.length===1){
  const r=JSON.parse(fs.readFileSync(fresh[0]))
  e.qwen={verified:x.status===0&&r.mode==='live'&&r.results.length===3&&r.results.every(v=>v.http===200&&v.reason==='PASS'),model:r.model,results:r.results}
 }
}
if(!e.qwen.verified)report.outstanding.push('Qwen live cases')
if(!e.wasm.verified)report.outstanding.push('Rust tests, Wasm ABI and VM')
if(!e.ME.height||!e.ME.wasm)report.outstanding.push('ME RPC and REST')
if(e.sdk==='missing')report.outstanding.push('ME SDK')
report.outstanding.push('Manual confirmation of author consent, registration and review receipts','Real settlement and timed refund with independent balance checks','External reviewer and device test, archive retention and restore')
const tasks=['Source consent','Release and revocation','Expert blind review','Escrow','Job recovery','Signed delivery','Settlement','Timeout refund','Isolation and purge']
report.evidence=tasks.map((task,i)=>({id:'T0'+(i+1),task,localSuites:[['ui-test','q1-test','source-test.cjs'],['fix-test.js','gate-test.cjs'],['sweep-test','product-test.js','gate-test.cjs'],['ops/test.cjs','test','network-test.cjs'],['fix-test.js','product-test.js','workspace-test.cjs','live/test.cjs'],['gate-test.cjs','product-browser.js'],['test','live/test.cjs','balance-test.cjs'],['test','live/test.cjs','balance-test.cjs'],['gate-test.cjs','fix-test.js','workspace-test.cjs','product-browser.js']][i],independent:'pending'}))
if(!report.evidence.every(row=>row.localSuites.every(x=>report.local.includes(x))))throw Error('Evidence mapping missing')
report.finished=new Date().toISOString()
fs.writeFileSync('Check-result.json',JSON.stringify(report,null,2))
console.log('LOCAL 33/33. External evidence pending. See Check-result.json')
console.log(report.outstanding.join('\n'))
process.exitCode=2
