'use strict'
// Local recovery mirror. No key, signing secret or plaintext order is in this file.
// Invalidate BEFORE any database change. Losing a mirror is preferable to rolling back a withdrawal.
const fs=require('fs'),crypto=require('crypto'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
const mirror=file=>file+'.mirror'
const stage=file=>file+'.mirror.part'
function clear(file){
 for(const path of [mirror(file),stage(file)])if(fs.existsSync(path))fs.unlinkSync(path)
}
function write(file,db,clock){
 clear(file)
 const seal=require('./vault')(file).seal
 const rows=db.prepare('SELECT name,role,account,salt,hex(verifier) verifier,epoch FROM members').all()
 const state=db.prepare('SELECT state FROM lab WHERE id=1').get()?.state
 const signing=hash(fs.readFileSync(file+'.signing-key'))
 const data=seal({schema:1,signing,time:clock(),rows,state})
 fs.writeFileSync(stage(file),data,{flag:'wx',mode:0o600,flush:true})
 fs.renameSync(stage(file),mirror(file))
}
function recover(file,clock=()=>Math.floor(Date.now()/1000)){
 assert(!fs.existsSync(file)&&fs.existsSync(file+'.key')&&fs.existsSync(file+'.signing-key'))
 const vault=require('./vault')(file)
 const x=vault.open(fs.readFileSync(mirror(file),'utf8'))
 assert(x.schema===1&&x.signing===hash(fs.readFileSync(file+'.signing-key'))&&x.time<=clock())
 let state=x.state&&vault.open(x.state)
 if(state){
  for(const a of [state,state.secondary,...Object.values(state.books||{})].filter(Boolean))require('./audit-guard').guard(a)
  require('./lifecycle').sweep(state,clock())
  for(const r of Object.values(state.releases))delete r.testnet
  for(const a of [state,state.secondary,...Object.values(state.books||{})].filter(Boolean)){
   for(const k of Object.values(a.keys))if(k.result?.ref)k.withdrawn=true
   for(const o of Object.values(a.orders))if(o.job==='executing')o.job='uncertain'
  }
 }
 const dest=file+'.restore-'+crypto.randomUUID()
 const db=new DatabaseSync(dest)
 try{
  db.exec('BEGIN IMMEDIATE;CREATE TABLE lab(id INTEGER PRIMARY KEY,state TEXT)')
  require('./members')(db,clock,new Map(),new Map())
  for(const row of x.rows)db.prepare('INSERT INTO members VALUES(?,?,?,?,?,?)').run(row.name,row.role,row.account,row.salt,Buffer.from(row.verifier,'hex'),row.epoch+1)
  if(state)db.prepare('INSERT INTO lab VALUES(1,?)').run(vault.seal(state))
  db.exec('COMMIT')
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
 }finally{db.close()}
 try{fs.copyFileSync(dest,file,fs.constants.COPYFILE_EXCL)}finally{fs.unlinkSync(dest)}
 clear(file)
}
if(require.main===module){
 const file=require('path').join(require('./release-link').dir(),'hub.sqlite')
 try{recover(file);console.log('Recovered. Sign in again and renew ME approvals.')}
 catch{console.error('No restore. Requires missing database, matching original keys and authenticated mirror.');process.exitCode=1}
}
module.exports={clear,write,recover,mirror}
