'use strict'
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const {verifyContract}=require('../provision.cjs'),{chain}=require('../ops/me.cjs')
const rpc='https://beta-hub-26657.explorer-testnet.me',rest='https://beta-hub-1317.explorer-testnet.me'
const hash=v=>crypto.createHash('sha256').update(v).digest('hex')
const key=x=>hash(JSON.stringify(x))
const seconds=1000000000n
async function get(url){
 const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(9000)})
 assert(res.ok);return res.json()
}
async function query(c,q,read=get){
 return (await read(rest+'/cosmwasm/wasm/v1/contract/'+c.contract+'/smart/'+encodeURIComponent(Buffer.from(JSON.stringify(q)).toString('base64')))).data
}
async function head(read=get){
 const [b,s]=await Promise.all([read(rest+'/cosmos/base/tendermint/v1beta1/blocks/latest'),read(rpc+'/status')])
 const h=b.block.header
 assert.equal(h.chain_id,chain);assert.equal(s.result.node_info.network,chain)
 assert.equal(s.result.sync_info.catching_up,false)
 assert(Math.abs(Date.now()-Date.parse(h.time))<30000)
 assert(BigInt(h.height)>0n)
 return BigInt(Date.parse(h.time))*1000000n
}
const addr=x=>assert.match(x,/^me1[023456789acdefghjklmnpqrstuvwxyz]{38}$/)
const hex=x=>assert(typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x))
function offer(c){
 for(const x of [c.version,c.terms])hex(x)
 return {author:c.author,version:c.version,terms:c.terms,runner:c.runner,price:require('../amount.cjs')(c),mix:false}
}
function verifyOffer(c,a){
 const fields=offer(c)
 for(const k in fields)assert.equal(a[k],fields[k])
}
async function prepare(c,op,read=get){
 assert(['publish','attest','retire','pause'].includes(op))
 await verifyContract(c,read)
 const now=await head(read),{author,version}=c
 const sender=op==='attest'||op==='pause'?c.reviewer:author
 const base={author,version}
 let body=base
 if(op==='publish'){
  const {author:unused,...args}=offer(c);body=args
 }else{
  const a=await query(c,{offer:base},read)
  verifyOffer(c,a);assert.equal(a.paused,false)
  if(op!=='pause')assert.equal(a.retired,false)
  if(op==='attest'){
   hex(c.evidence);assert.equal(a.evidence,null)
   assert.match(c.expires,/^[1-9]\d{17,19}$/)
   if(c.link?.expires)assert(BigInt(c.expires)<=BigInt(c.link.expires))
   assert(BigInt(c.expires)>now+120n*seconds&&BigInt(c.expires)<2n**64n)
   body={...base,evidence:c.evidence,expires:c.expires}
  }
 }
 return {chain,contract:c.contract,sender,msg:{[op]:body},funds:[]}
}
async function check(c,record,read=get){
 const {txHash:h,chain:net,contract,sender,msg,funds}=record
 assert.match(h,/^[A-F0-9]{64}$/);assert.equal(net,chain);assert.equal(contract,c.contract)
 const op=Object.keys(msg)[0];assert.deepEqual(Object.keys(msg),[op])
 assert(['publish','attest','retire','pause'].includes(op))
 assert.equal(sender,['attest','pause'].includes(op)?c.reviewer:c.author)
 assert.deepEqual(funds,[])
 const {author,version}=c
 const {author:unused,...pub}=offer(c)
 assert.deepEqual(msg[op],op==='publish'?pub:op==='attest'?{author,version,evidence:c.evidence,expires:c.expires}:{author,version})
 await head(read);await verifyContract(c,read)
 const [raw,tx,a]=await Promise.all([read(rpc+'/tx?hash=0x'+h),read(rest+'/cosmos/tx/v1beta1/txs/'+h),query(c,{offer:{author,version}},read)])
 const r=raw.result,t=tx.tx_response
 assert.equal(r.hash,h);assert.equal(hash(Buffer.from(r.tx,'base64')).toUpperCase(),h)
 assert.equal(r.tx_result.code,0);assert.equal(t.txhash,h);assert.equal(t.code,0)
 assert.equal(r.height,t.height);assert(BigInt(r.height)>0n)
 const ms=tx.tx.body.messages;assert.equal(ms.length,1)
 const m=ms[0];assert.equal(m['@type'],'/cosmwasm.wasm.v1.MsgExecuteContract')
 assert.equal(m.sender,sender);assert.equal(m.contract,contract);assert.deepEqual(m.funds,[])
 assert.deepEqual(typeof m.msg==='string'?JSON.parse(Buffer.from(m.msg,'base64').toString()):m.msg,msg)
 assert(t.events.some(e=>e.type==='wasm'&&[['_contract_address',contract],['action',op]].every(([k,v])=>e.attributes.some(x=>x.key===k&&x.value===v))))
 verifyOffer(c,a)
 if(op==='attest'){assert.equal(a.evidence,c.evidence);assert.equal(a.expires,c.expires)}
 if(op==='retire')assert.equal(a.retired,true)
 if(op==='pause')assert.equal(a.paused,true)
 return {op,height:t.height,hash:h}
}
async function submit(c,op,approved,wallet,j,read=get){
 const p=await prepare(c,op,read)
 assert.deepEqual(approved,p);assert.equal(wallet.chainId,chain);assert.equal(wallet.address,p.sender)
 const id=key([chain,c.contract,c.author,c.version,op])
 await j.reserve(id,p)
 const h=await wallet.sdk.contract.executeContract({sender:p.sender,contractAddress:p.contract,msg:structuredClone(p.msg),funds:[],layer:'wasm'})
 assert.match(h,/^[A-Fa-f0-9]{64}$/)
 const record={...p,txHash:h.toUpperCase()}
 await j.record(id,record)
 return {record,state:await check(c,record,read)}
}
module.exports={query,head,prepare,check,submit,addr,hex,key,verifyOffer,get}

