'use strict'
async function verifyProof(pack,pin){
 const audit=typeof module==='undefined'?inspectPackage:require('./audit')
 const {snapshot,publicKey,signature}=pack.proof
 if(!/^[a-f0-9]{64}$/.test(pin||''))throw Error('请从服务控制台独立核对公钥指纹')
 const decode=x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0))
 const der=decode(publicKey)
 const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',der)),b=>b.toString(16).padStart(2,'0')).join('')
 if(pin!==actual)throw Error('签发方指纹不匹配')
 function canonical(x){
  if(Array.isArray(x))return '['+x.map(canonical).join(',')+']'
  if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}'
  return JSON.stringify(x)
 }
 const {proof,task,taskSalt,...bound}=pack
 if(snapshot.order.state!=='settled'||canonical(snapshot)!==canonical(bound))throw Error('订单与签名快照不一致')
 const key=await crypto.subtle.importKey('spki',der,'Ed25519',false,['verify'])
 const bytes=new TextEncoder().encode('praxis.local.settled.v1\n'+canonical(snapshot))
 if(!await crypto.subtle.verify('Ed25519',key,decode(signature),bytes))throw Error('签名无效')
 return audit(pack)
}
if(typeof module!=='undefined'){
 module.exports=verifyProof
 if(require.main===module)(async()=>{
  const fs=require('node:fs'),[file,pin]=process.argv.slice(2)
  if(!file||fs.statSync(file).size>131072)throw Error('node verify.js file.json PIN')
  console.log('SIGNED LOCAL SNAPSHOT',await verifyProof(JSON.parse(fs.readFileSync(file,'utf8')),pin))
 })().catch(e=>{console.error(e.message);process.exitCode=1})
}