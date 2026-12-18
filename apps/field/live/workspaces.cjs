'use strict'
// An operation pins its order group until it returns. Wallets and deployment are shared.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {AsyncLocalStorage}=require('node:async_hooks')
const {random}=require('../core'),v=require('./vault.cjs')
function workspaces(root){
 const groups=path.join(root,'groups'),pointer=path.join(root,'selected.json'),store=new AsyncLocalStorage()
 const valid=id=>typeof id==='string'&&/^[a-f0-9]{24}$/.test(id)
 function dir(id){
  if(id==='legacy')return root
  assert(valid(id))
  const p=path.join(groups,id)
  assert(fs.lstatSync(groups).isDirectory()&&fs.lstatSync(p).isDirectory())
  return p
 }
 function active(){
  const id=store.getStore()??(fs.existsSync(pointer)?v.load(pointer).id:'legacy')
  dir(id);return id
 }
 function select(id){
  dir(id)
  fs.mkdirSync(root,{recursive:true,mode:0o700})
  const temp=path.join(root,'select-'+random(12)+'.tmp')
  v.save(temp,{id});fs.renameSync(temp,pointer)
  return id
 }
 function create(){
  fs.mkdirSync(groups,{recursive:true,mode:0o700})
  assert(fs.lstatSync(groups).isDirectory())
  const id=random(12);fs.mkdirSync(path.join(groups,id),{mode:0o700})
  return select(id)
 }
 function use(id,fn){dir(id);return store.run(id,fn)}
 function file(n){
  assert(typeof n==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(n)&&!n.includes('..'))
  const shared=/^(?:author|reviewer|runner|buyer)\.vault$|^(?:build|code|instance)\.json$|^(?:store|instantiate)\./.test(n)
  return path.join(shared?root:dir(active()),n)
 }
 const load=n=>v.load(file(n)),save=(n,x)=>v.save(file(n),x),has=n=>fs.existsSync(file(n))
 function summary(){
  const ids=fs.existsSync(groups)?fs.readdirSync(groups).filter(valid):[]
  return ['legacy',...ids].map(id=>use(id,()=>{
   const pub=has('demo.json')?load('demo.json').pub:null
   const items=pub?.orders?.map(x=>x.id.slice(0,8))||[]
   const state=has('accept.ok.json')||has('refundA.ok.json')?'closed':has('buyA.intent.json')?'pending':pub?'staged':'empty'
   return {id,items,price:pub?require('../amount.cjs')(pub):null,state:items.length===2&&state==='closed'&&!has('refund.ok.json')?'pending':state}
  }))
 }
 function index(ticket){
  assert(typeof ticket==='string'&&/^[a-f0-9]{64}$/.test(ticket))
  return path.join(root,'links',ticket+'.json')
 }
 function link(ticket){
  const target=index(ticket)
  if(!fs.existsSync(target))return null
  assert(fs.lstatSync(path.dirname(target)).isDirectory())
  const x=v.load(target);dir(x.group);return x
 }
 function bind(c,i){
  if(!c.link)return
  const {id,ticket,task}=c.orders[i]
  const data={group:active(),i,id,ticket,task,version:c.version,local:c.link.version,price:require('../amount.cjs')(c)}
  const target=index(ticket)
  fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700})
  assert(fs.lstatSync(path.dirname(target)).isDirectory())
  try{v.save(target,data)}catch(e){
   if(e.code!=='EEXIST')throw e
   assert.deepEqual(link(ticket),data)
  }
 }
 function forget(now=Date.now()){
  if(!has('demo.json'))return false
  const job=load('demo.json')
  // Apply only to newly opted-in cases. Never touch legacy groups, wallets or deployment state.
  if(job.retention!=='private-24h'||!Number.isSafeInteger(job.createdMs)||now<job.createdMs)return false
  if(now-job.createdMs<86400000&&!has('refundA.ok.json')&&!has('pause.ok.json'))return false
  let changed=false
  for(const n of ['delivery.json','review.json','demo.json']){
   if(!has(n))continue
   const old=load(n)
   if(!old.sealed&&!old.returnBox)continue
   const {sealed,returnBox,...rest}=old
   const tmp=file('public-'+random(12)+'.tmp')
   v.save(tmp,{...rest,erasedMs:now})
   fs.renameSync(tmp,file(n));changed=true
  }
  return changed
 }
 function expire(now=Date.now()){
  let count=0
  const ids=fs.existsSync(groups)?fs.readdirSync(groups).filter(valid):[]
  for(const id of ['legacy',...ids]){
   try{if(use(id,()=>forget(now)))count++}catch{console.error('Order group retention incomplete:',id)}
  }
  return count
 }
 function startExpiry(){
  expire()
  const timer=setInterval(()=>expire(),30000)
  timer.unref();return timer
 }
 return {expire,forget,startExpiry,root,dir,select,active,create,use,summary,file,has,load,save,bind,link}
}
module.exports=workspaces
