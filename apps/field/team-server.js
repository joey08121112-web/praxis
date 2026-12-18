'use strict'
const fs=require('fs'),path=require('path'),os=require('os'),app=require('./server')
function config(env){
 const host=env.PRAXIS_HOST||'127.0.0.1'
 const port=Number(env.PRAXIS_PORT||18761)
 if(!/^[a-zA-Z0-9.-]+$/.test(host)||host==='0.0.0.0'||!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid host/port')
 const tls=env.PRAXIS_CERT||env.PRAXIS_TLS_KEY||host!=='127.0.0.1'
 if(tls&&(!env.PRAXIS_CERT||!env.PRAXIS_TLS_KEY))throw Error('HTTPS certificate and key required for shared access')
 return {recovery:true,product:true,hub:true,host,port,tls:tls?{cert:fs.readFileSync(env.PRAXIS_CERT),key:fs.readFileSync(env.PRAXIS_TLS_KEY),minVersion:'TLSv1.2'}:undefined}
}
if(require.main===module){
 const opt=config(process.env)
 const dir=require('./release-link').dir()
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const k=path.join(process.env.LOCALAPPDATA||os.homedir(),'Praxis','qwen-key.txt')
 if(!process.env.DASHSCOPE_API_KEY&&fs.existsSync(k)&&fs.lstatSync(k).isFile()&&fs.statSync(k).size<1024)process.env.DASHSCOPE_API_KEY=fs.readFileSync(k,'utf8').trim()
 const file=path.join(dir,'hub.sqlite')
 if(!fs.existsSync(file)&&fs.existsSync(file+'.key'))throw Error('Database missing. Stop and verify the local recovery mirror before recovery.cjs.')
 const operatorRoot=path.join(process.env.LOCALAPPDATA||os.homedir(),'Praxis','ME-Gate4')
 const groups=require('./live/workspaces.cjs')(operatorRoot)
 groups.startExpiry()
 opt.monitor=require('./live/monitor.cjs').monitor(groups)
 const s=app(file,undefined,opt)
 s.listen(opt.port,opt.host,()=>{
  console.log('Praxis internal QA | simulated market and read-only testnet status | '+(opt.tls?'https':'http')+'://'+opt.host+':'+opt.port)
  console.log('Local Ed25519 issuer pin',s.pin)
  console.log('Type author, buyer or reviewer and press Enter for one private invitation (30 min).')
  require('readline').createInterface({input:process.stdin}).on('line',line=>{
   try{const role=line.trim();if(role.startsWith('reset '))console.log('Single-use reset (10 min)',s.resetMember(role.slice(6)));else console.log(role,s.invite(role))}catch{console.log('Invalid role or reviewer already registered.')}
  })
 })
}
module.exports=config
