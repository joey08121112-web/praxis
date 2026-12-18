'use strict'
;(()=>{
 const encode=x=>new TextEncoder().encode(x)
 const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
 const bytes=s=>new Uint8Array(s.match(/../g).map(t=>parseInt(t,16)))
 const random=n=>crypto.getRandomValues(new Uint8Array(n))
 const context=x=>encode(JSON.stringify(['praxis-me-request-1',x.id,x.mode,x.owner,x.wallet,x.version,x.grant,x.budget,x.price,x.author,x.runner,x.contract,x.chain]))
 function valid(task){
  if(!task||Object.keys(task).sort().join()!=='dedupe,error,operation,outcome,retryLimit'||task.operation!=='WRITE'||task.error!=='TRANSIENT'||task.outcome!=='UNKNOWN'||typeof task.dedupe!=='boolean'||![0,1,2].includes(task.retryLimit))throw Error('Unsupported task')
 }
 async function pack(ref,id,owner,wallet,mode,budget,task){
  valid(task)
  const {author,runner,contract,chain,version,price,nonce:grant}=ref
  const key=random(32),iv=random(12)
  const body={id,owner,wallet,mode,budget,author,runner,contract,chain,version,price,grant,iv:hex(iv)}
  const k=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt'])
  body.sealed=hex(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(body)},k,encode(JSON.stringify(task))))
  return {body,code:id+'-'+hex(key)}
 }
 async function unpack(x,code){
  if(!/^[a-f0-9]{32}-[a-f0-9]{64}$/.test(code)||code.slice(0,32)!==x.id)throw Error('Invalid request code')
  const k=await crypto.subtle.importKey('raw',bytes(code.slice(33)),'AES-GCM',false,['decrypt'])
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(x.iv),additionalData:context(x)},k,bytes(x.sealed))
  const task=JSON.parse(new TextDecoder().decode(data));valid(task)
  return {id:x.id,mode:x.mode,ticket:x.ticket,task}
 }
 const api={pack,unpack,valid}
 if(typeof module==='object')module.exports=api
 else window.NetworkTask=api
})()
