'use strict'
const c=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const provision=require('../provision.cjs')
function seal(v,pass,tag){
 assert(typeof pass==='string'&&pass.length>=12)
 const salt=c.randomBytes(16),iv=c.randomBytes(12)
 const key=c.scryptSync(pass,salt,32,{N:65536,maxmem:128*1024*1024})
 try{
  const cipher=c.createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(Buffer.from('Praxis-testnet-v1/'+tag))
  const body=Buffer.concat([cipher.update(JSON.stringify(v),'utf8'),cipher.final()])
  return [salt,iv,body,cipher.getAuthTag()].map(b=>b.toString('base64'))
 }finally{key.fill(0)}
}
function open(blob,pass,tag){
 assert(Array.isArray(blob)&&blob.length===4)
 const [salt,iv,body,auth]=blob.map(v=>Buffer.from(v,'base64'))
 const key=c.scryptSync(pass,salt,32,{N:65536,maxmem:128*1024*1024})
 try{
  const dec=c.createDecipheriv('aes-256-gcm',key,iv)
  dec.setAAD(Buffer.from('Praxis-testnet-v1/'+tag));dec.setAuthTag(auth)
  return JSON.parse(Buffer.concat([dec.update(body),dec.final()]).toString('utf8'))
 }finally{key.fill(0)}
}
function save(file,data){fs.writeFileSync(file,JSON.stringify(data,null,2),{flag:'wx',flush:true,mode:0o600})}
function load(file){assert(!fs.lstatSync(file).isSymbolicLink()&&fs.statSync(file).size<262144);return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}
const roles=['author','reviewer','runner','buyer']
async function create(root,role,pass,SDK){
 assert(roles.includes(role))
 const f=path.join(root,role+'.vault')
 assert(!fs.existsSync(f))
 const curve=c.createECDH('secp256k1');curve.generateKeys()
 const bytes=curve.getPrivateKey()
 try{
  const pk='0x'+bytes.toString('hex').padStart(64,'0')
  const w=await provision.connect(async api=>(await api.createPrivateKeyWallet(pk,'cosmos')).address,SDK)
  const address=w.address
  save(f,{address,sealed:seal({pk,address},pass,role)})
  return address
 }finally{bytes.fill(0)}
}
async function unlock(root,role,pass,expected,SDK){
 assert(roles.includes(role))
 const stored=load(path.join(root,role+'.vault'))
 assert.equal(stored.address,expected)
 const payload=open(stored.sealed,pass,role)
 assert.equal(payload.address,expected)
 const w=await provision.connect(async api=>(await api.createPrivateKeyWallet(payload.pk,'cosmos')).address,SDK)
 assert.equal(w.address,expected)
 return w
}
module.exports={open,seal,create,unlock,roles,save,load}

