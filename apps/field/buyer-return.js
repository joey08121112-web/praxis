'use strict'
;(()=>{
 const hex=data=>Array.from(new Uint8Array(data),n=>n.toString(16).padStart(2,'0')).join('')
 const bytes=str=>{if(!/^(?:[a-f0-9]{2})+$/.test(str))throw Error('Invalid box');return Uint8Array.from(str.match(/../g),n=>parseInt(n,16))}
 const encode=s=>new TextEncoder().encode(s)
 const aad=id=>encode('praxis.buyer.receipt.1/'+id)
 async function derive(code){
  if(!/^[a-f0-9]{32}-[a-f0-9]{64}$/.test(code))throw Error('导入码格式不正确')
  const k=await crypto.subtle.importKey('raw',bytes(code.slice(33)),'HKDF',false,['deriveBits'])
  return hex(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:bytes(code.slice(0,32)),info:encode('praxis.buyer.return.1')},k,256))
 }
 const key=(secret,op)=>crypto.subtle.importKey('raw',bytes(secret),'AES-GCM',false,[op])
 async function seal(id,secret,data){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(id)},await key(secret,'encrypt'),encode(JSON.stringify(data)))
  return {iv:hex(iv),cipher:hex(cipher)}
 }
 async function inspect(code,row,packet){
  const {id,chain}=row
  if(code.slice(0,32)!==id||!chain||chain.phase!=='verified'||!['review','settled'].includes(chain.state)||chain.paused)throw Error('交易或订单待核实')
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(packet.iv),additionalData:aad(id)},await key(await derive(code),'decrypt'),bytes(packet.cipher))
  const {terms,task,taskSalt,receipt,reportSalt}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))
  const tx=chain.receipts
  const order={orderId:id,author:chain.author,buyer:row.wallet,runner:chain.runner,version:chain.version,amount:row.price,denom:'umec',taskHash:chain.taskHash,reportHash:chain.reportHash,claimTx:tx[1].hash,state:chain.state,job:'ready',paused:false,blocked:false}
  const delivery={receipt,reportSalt,deliveryTx:tx[2].hash}
  const audit=typeof module==='object'?require('./audit'):inspectPackage
  const result=await audit({format:'praxis-network-1',terms,task,taskSalt,order,delivery},chain)
  return {result,report:receipt.report,task}
 }
 const api={derive,seal,inspect}
 if(typeof module==='object')module.exports=api
 else window.BuyerReturn=api
})()
