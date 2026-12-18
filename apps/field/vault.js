'use strict'
const fs=require('node:fs'),crypto=require('node:crypto')
module.exports=function vault(file){
 const memory=file===':memory:'
 const path=file+'.key'
 if(!memory&&!fs.existsSync(path)){
  if(fs.existsSync(file)&&fs.statSync(file).size)throw Error('Missing database key. Restore the matching key before starting.')
  fs.writeFileSync(path,crypto.randomBytes(32),{flag:'wx',mode:0o600})
 }
 const key=memory?crypto.randomBytes(32):fs.readFileSync(path)
 if(key.length!==32)throw Error('Invalid database key')
 return {
  seal(state){
   const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv)
   const b=Buffer.concat([c.update(JSON.stringify(state),'utf8'),c.final()])
   return Buffer.concat([iv,c.getAuthTag(),b]).toString('base64')
  },
  open(payload){
   if(!payload)return null
   const b=Buffer.from(payload,'base64')
   const c=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12))
   c.setAuthTag(b.subarray(12,28))
   return JSON.parse(Buffer.concat([c.update(b.subarray(28)),c.final()]).toString('utf8'))
  }
 }
}
