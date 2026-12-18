'use strict'
const fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawnSync}=require('child_process')
const root=path.join(__dirname,'..','contract'),out=path.join(root,'build-'+Date.now())
fs.mkdirSync(out)
const env={...process.env}
for(const k of Object.keys(env))if(/DASHSCOPE|TOKEN|SECRET|PASSWORD|WALLET|PRAXIS_|PRIVATE_KEY/i.test(k))delete env[k]
const results={passed:false,steps:[]}
function run(name,exe,args){
 const r=spawnSync(exe,args,{env,cwd:root,encoding:'utf8',timeout:600000,windowsHide:true,maxBuffer:12*1024*1024})
 const ok=!r.error&&r.status===0
 results.steps.push({name,ok,code:r.error?.code||r.status})
 fs.writeFileSync(path.join(out,name+'.log'),(r.stdout||'')+(r.stderr||''))
 if(!ok)throw Error(name+' failed: '+(r.error?.code||r.status))
 return r.stdout
}
try{
 run('rustc','rustc',['-Vv'])
 run('cargo','cargo',['-V'])
 if(!fs.existsSync(path.join(root,'Cargo.lock')))run('lock','cargo',['generate-lockfile'])
 run('test','cargo',['test','--locked'])
 const target='wasm32-unknown-unknown'
 run('build','cargo',['build','--locked','--release','--target',target,'--target-dir',path.join(root,'target')])
 const wasm=path.join(root,'target',target,'release','praxis_escrow.wasm')
 run('abi',process.execPath,[path.join(root,'..','validate-wasm.js'),wasm])
 run('vm','cosmwasm-check',[wasm])
 for(const f of [wasm,path.join(root,'Cargo.lock')]){
  const bytes=fs.readFileSync(f)
  fs.writeFileSync(path.join(out,path.basename(f)),bytes)
  results[path.basename(f)]=crypto.createHash('sha256').update(bytes).digest('hex')
 }
 results.passed=true
}catch(e){console.error(e.message);process.exitCode=1}
finally{fs.writeFileSync(path.join(out,'build.json'),JSON.stringify(results,null,2));console.log(out,results.passed?'PASS':'UNVERIFIED')}
