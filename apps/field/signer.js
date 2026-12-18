'use strict'
const crypto=require('node:crypto'),fs=require('node:fs')
const {canonical}=require('./core')
module.exports=function signer(file){
 const path=file+'.signing-key'
 let secret
 if(file!==':memory:'&&fs.existsSync(path))secret=crypto.createPrivateKey(fs.readFileSync(path))
 else{
  if(file!==':memory:'&&fs.existsSync(file)&&fs.statSync(file).size)throw Error('Missing signing key')
  secret=crypto.generateKeyPairSync('ed25519').privateKey
  if(file!==':memory:')fs.writeFileSync(path,secret.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'})
 }
 const der=crypto.createPublicKey(secret).export({type:'spki',format:'der'})
 const pin=crypto.createHash('sha256').update(der).digest('hex')
 return {pin,seal(snapshot){
  const message=Buffer.from('praxis.local.settled.v1\n'+canonical(snapshot))
  return {snapshot,publicKey:der.toString('base64'),signature:crypto.sign(null,message,secret).toString('base64')}
 }}
}