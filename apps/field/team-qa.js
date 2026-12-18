'use strict'
const fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawnSync}=require('child_process')
process.chdir(__dirname)
const hash=x=>crypto.createHash('sha256').update(x).digest('hex')
const manifest=fs.readFileSync('MANIFEST.sha256','utf8')
function verify(){
 for(const line of manifest.trim().split(/\r?\n/)){
  const [h,file]=line.split('  ')
  if(hash(fs.readFileSync(file))!==h)throw Error('Changed file '+file)
 }
}
verify()
const env={...process.env}
for(const k in env)if(/KEY|TOKEN|SECRET|PASSWORD|WALLET|PRAXIS_|DASHSCOPE/i.test(k))delete env[k]
function run(f){
 const t=Date.now(),x=spawnSync(process.execPath,[f],{env,encoding:'utf8',timeout:240000,windowsHide:true})
 const pass=x.status===0
 console.log(pass?'PASS':'FAIL',f)
 if(!pass)console.error((x.stderr||x.stdout||String(x.error)).slice(-950))
 return {suite:f,pass,ms:Date.now()-t,exit:x.status,summary:(x.stdout||'').split(/\r?\n/).filter(l=>l.startsWith('PASS')).map(l=>l.slice(0,165))}
}
const started=Date.now()
const baseline=run('qa.js')
const fresh=fs.existsSync('RC6-report.json')&&fs.statSync('RC6-report.json').mtimeMs>=started
const tests=fresh?JSON.parse(fs.readFileSync('RC6-report.json')).tests:[baseline]
if(!baseline.pass&&tests.every(t=>t.pass))tests.push(baseline)
for(const name of ['provision-test.cjs','ops/test.cjs','live/model-test.cjs','live/test.cjs','live/deployment-test.cjs','live/browser-test.cjs','hub-test.js','hub-browser-test.js','hub-tls-test.js','product-test.js','product-browser.js','fix-test.js','gate-test.cjs','network-test.cjs','workspace-test.cjs','balance-test.cjs','source-test.cjs'])tests.push(run(name))
verify()
const passed=tests.filter(t=>t.pass).length
const report={version:'Field',manifest:hash(manifest),utc:new Date().toISOString(),node:process.version,mode:'local-simulation',passed,tests,external:{qwen:'not_run',rust:'not_run',testnet:'not_run',independentReview:'pending',physicalDevices:'not_run'}}
fs.writeFileSync('Team-report.json',JSON.stringify(report,null,2))
console.log('Team local',passed+'/'+tests.length)
if(passed!==33||tests.length!==33)process.exitCode=1
