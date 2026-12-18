'use strict'
const {spawnSync}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const dir=__dirname
const suites=['test','check','client-test','sweep-test','expert-test','domain-test','interview-test','rc-test','ui-test','team-check','team-browser-test','rc3-test','rc4-test','rc5-test','rc6-test','q1-test']
const report={version:'RC6Q1',mode:'local-simulation',node:process.version,platform:process.platform,utc:new Date().toISOString(),tests:[],external:{qwen:'not_run',rust:'not_run',testnet:'not_run',independentReview:'pending'}}
const env={...process.env}
for(const k of Object.keys(env))if(/KEY|TOKEN|SECRET|PASSWORD|WALLET|PRAXIS_|DASHSCOPE/i.test(k))delete env[k]
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')
report.build=hash(fs.readdirSync(dir).filter(f=>/\.(js|html|css)$/.test(f)).sort().map(f=>f+':'+hash(fs.readFileSync(path.join(dir,f)))).join('\n'))
for(const suite of suites){
 const start=Date.now()
 const r=spawnSync(process.execPath,[suite+'.js'],{cwd:dir,env,encoding:'utf8',windowsHide:true,timeout:120000})
 const pass=r.status===0&&!r.error
 const item={suite,pass,ms:Date.now()-start,exit:r.status,error:r.error?.code||null}
 report.tests.push(item)
 console.log(pass?'PASS':'FAIL',suite,item.ms)
 if(!pass)console.error((r.stderr||r.stdout||String(r.error)).slice(-900))
}
report.passed=report.tests.filter(x=>x.pass).length
fs.writeFileSync(path.join(dir,'RC6-report.json'),JSON.stringify(report,null,2))
console.log('Local only',report.passed+'/'+suites.length,'· RC6-report.json')
if(report.passed!==suites.length)process.exitCode=1
