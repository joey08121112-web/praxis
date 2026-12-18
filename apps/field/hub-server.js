'use strict'
const fs=require('fs'),path=require('path'),os=require('os'),app=require('./server')
function config(env){
 const host=env.PRAXIS_HOST||'127.0.0.1'
 const port=Number(env.PRAXIS_PORT||18758)
 if(!/^[a-zA-Z0-9.-]+$/.test(host)||host==='0.0.0.0'||!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid host/port')
 const tls=env.PRAXIS_CERT||env.PRAXIS_TLS_KEY||host!=='127.0.0.1'
 if(tls&&(!env.PRAXIS_CERT||!env.PRAXIS_TLS_KEY))throw Error('HTTPS certificate and key required for shared access')
 return {hub:true,host,port,tls:tls?{cert:fs.readFileSync(env.PRAXIS_CERT),key:fs.readFileSync(env.PRAXIS_TLS_KEY),minVersion:'TLSv1.2'}:undefined}
}
if(require.main===module){
 const opt=config(process.env)
 const dir=path.join(process.env.LOCALAPPDATA||os.homedir(),'Praxis','Hub1')
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const k=path.join(process.env.LOCALAPPDATA||os.homedir(),'Praxis','qwen-key.txt')
 if(!process.env.DASHSCOPE_API_KEY&&fs.existsSync(k)&&fs.lstatSync(k).isFile()&&fs.statSync(k).size<1024)process.env.DASHSCOPE_API_KEY=fs.readFileSync(k,'utf8').trim()
 const s=app(path.join(dir,'hub.sqlite'),undefined,opt)
 s.listen(opt.port,opt.host,()=>{
  console.log('Praxis Hub | simulated settlement only | '+(opt.tls?'https':'http')+'://'+opt.host+':'+opt.port)
  console.log('Private one-use codes, valid 5 minutes. Share only the assigned code. Enter for new codes.')
  function issue(){for(const role of ['author','author2','reviewer','buyer','buyer2'])console.log(role.padEnd(10),s.pair(role))}
  issue();process.stdin.on('data',issue)
 })
}
module.exports=config
