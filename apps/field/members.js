'use strict'
const crypto=require('crypto'),{must,addresses}=require('./service')
const rand=()=>crypto.randomBytes(24).toString('hex')
const sha=x=>crypto.createHash('sha256').update(x).digest('hex')
const derive=(pw,salt)=>require('util').promisify(crypto.scrypt)(pw,salt,32,{N:32768,r:8,p:1,maxmem:67108864})
module.exports=function identities(db,clock,codes,tokens,clear=()=>{},sync=()=>{}){
 db.exec('CREATE TABLE IF NOT EXISTS members (name TEXT PRIMARY KEY, role TEXT NOT NULL, account TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, verifier BLOB NOT NULL, epoch INTEGER NOT NULL DEFAULT 1)')
 const byName=db.prepare('SELECT * FROM members WHERE name=?')
 const recoveries=new Map(),pending=new Map(),throttle=new Map()
 const anonymous=rand()
 let active=0
 function invite(role){
  must(['author','buyer','reviewer'].includes(role))
  if(role==='reviewer')must(!db.prepare("SELECT 1 FROM members WHERE role='reviewer'").get(),'REVIEWER_EXISTS',409)
  const c=rand()
  pending.set(sha(c),{role,end:clock()+1800})
  return c
 }
 function reset(name){
  must(/^[a-z][a-z0-9_-]{2,31}$/.test(name))
  const r=byName.get(name);must(r)
  const value=rand()
  recoveries.set(name,{hash:sha(value),end:clock()+600,epoch:r.epoch})
  return value
 }
 async function handle(path,b,ip,session){
  const register=path==='enroll',change=path==='password',recover=path==='recover'
  const fields=recover?'name,password,reset':register?'invite,name,password':change?'next,password':'name,password'
  must(Object.keys(b).sort().join()===fields)
  const name=change?session?.name:b.name
  must(typeof name==='string'&&/^[a-z][a-z0-9_-]{2,31}$/.test(name))
  const valid=p=>typeof p==='string'&&p.length>=12&&p.length<=128&&p.trim().length>=12
  must(valid(b.password)&&(!change||valid(b.next)),'INVALID_PASSWORD')
  const time=clock()
  for(const m of [throttle,pending,recoveries])for(const [k,v] of m)if(v.end<=time)m.delete(k)
  const limit=(k,n)=>{
   const v=throttle.get(k)||{count:0,end:time+60}
   must(v.count<n,'RATE_LIMITED',429)
   v.count++;throttle.set(k,v)
  }
  limit('ip:'+ip,50);limit(name,12)
  must(active<4,'RATE_LIMITED',429)
  active++
  try{
   if(recover){
    const ticket=recoveries.get(name)
    must(ticket&&typeof b.reset==='string'&&ticket.hash===sha(b.reset),'UNAUTHORIZED',401)
    const salt=rand(),key=await derive(b.password,salt)
    must(recoveries.get(name)===ticket&&ticket.end>clock(),'UNAUTHORIZED',401)
    recoveries.delete(name);clear()
    must(db.prepare('UPDATE members SET verifier=?,salt=?,epoch=epoch+1 WHERE name=? AND epoch=?').run(key,salt,name,ticket.epoch).changes,'UNAUTHORIZED',401)
    for(const map of [tokens,codes])for(const [k,v] of map)if(v.name===name)map.delete(k)
    sync()
   }else if(register){
    must(typeof b.invite==='string')
    const k=sha(b.invite),entry=pending.get(k)
    must(entry&&entry.end>time,'INVITE_INVALID',403)
    const salt=rand(),verifier=await derive(b.password,salt)
    must(pending.get(k)===entry&&entry.end>clock(),'INVITE_INVALID',403)
    const account=entry.role==='reviewer'?addresses.reviewer:'me1'+Array.from(crypto.randomBytes(38),v=>'qpzry9x8gf2tvdw0s3jn54khce6mua7l'[v%32]).join('')
    clear();must(db.prepare('INSERT OR IGNORE INTO members(name,role,account,salt,verifier) VALUES(?,?,?,?,?)').run(name,entry.role,account,salt,verifier).changes,'ACCOUNT_EXISTS',409)
    pending.delete(k);sync()
   }else{
    const record=byName.get(name)
    const key=await derive(b.password,record?.salt||anonymous)
    must(record&&crypto.timingSafeEqual(key,record.verifier)&&record.epoch===byName.get(name)?.epoch,'UNAUTHORIZED',401)
    if(change){
     must(session.epoch===record.epoch&&b.next!==b.password)
     const salt=rand(),verifier=await derive(b.next,salt)
     clear();must(db.prepare('UPDATE members SET verifier=?,salt=?,epoch=epoch+1 WHERE name=? AND epoch=?').run(verifier,salt,name,record.epoch).changes,'UNAUTHORIZED',401)
     for(const map of [tokens,codes])for(const [k,v] of map)if(v.name===name)map.delete(k)
     sync();return {changed:true}
    }
   }
   const code=rand(),{role,account,epoch}=byName.get(name)
   codes.set(sha(code),{role,account,epoch,name,end:clock()+60})
   return {code}
  }finally{active--}
 }
 function current(p){return !!p?.name&&byName.get(p.name)?.epoch===p.epoch}
 return {invite,handle,current,reset}
}
