'use strict'
// Store per-order recovery material inside this browser. Never upload the recovery key.
async function buyerStore(account,id,input,scope=input?.terms){
 if(!scope?.chainId||!scope.contract||!account||!id)throw Error('缺少订单部署标识')
 if(input&& (input.terms?.chainId!==scope.chainId||input.terms?.contract!==scope.contract))throw Error('部署信息不一致')
 const key=JSON.stringify([scope.chainId,scope.contract,account,id])
 if(!globalThis.indexedDB)throw Error('浏览器未开放 IndexedDB，已停止交易')
 const db=await new Promise((resolve,reject)=>{
  const q=indexedDB.open('praxisRC6',1)
  q.onupgradeneeded=()=>q.result.createObjectStore('recovery')
  q.onsuccess=()=>resolve(q.result)
  q.onerror=()=>reject(q.error)
 })
 function transaction(method,value){
  return new Promise((resolve,reject)=>{
   const t=db.transaction('recovery','readwrite'),s=t.objectStore('recovery')
   const q=method==='add'?s.add(value,key):s[method](key)
   t.oncomplete=()=>resolve(q.result)
   t.onabort=()=>reject(t.error)
  })
 }
 try{
  await new Promise((ok,fail)=>{
   const t=db.transaction('recovery','readwrite'),q=t.objectStore('recovery').openCursor()
   q.onsuccess=()=>{const c=q.result;if(!c)return;if(c.value.expires<=Date.now())c.delete();c.continue()}
   t.oncomplete=ok;t.onabort=()=>fail(t.error)
  })
  const additionalData=new TextEncoder().encode(key)
  if(input===null)return await transaction('delete')
  if(input){
   const k=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},k,new TextEncoder().encode(JSON.stringify(input)))
   await transaction('add',{k,iv,data,expires:id.startsWith('source-')?Number.MAX_SAFE_INTEGER:Date.now()+86400000})
   return
  }
  const v=await transaction('get')
  if(!v||Date.now()>=v.expires){
   if(v)await transaction('delete')
   throw Error('本机原件缺失或已过期，不能复验或放款。请在原浏览器恢复或按规则退款。')
  }
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:v.iv,additionalData},v.k,v.data)
  return JSON.parse(new TextDecoder().decode(data))
 }finally{db.close()}
}
