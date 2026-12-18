'use strict'
// No worker, author method, network or database dependency. Runs under Node 24 and Web Crypto.
async function inspectPackage(pkg,chain=null){
 const ok=(x,m)=>{if(!x)throw Error(m)}
 function json(x){
  if(Array.isArray(x))return '['+x.map(json).join(',')+']'
  if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+json(x[k])).join(',')+'}'
  ok(x===null||['string','boolean'].includes(typeof x)||Number.isSafeInteger(x),'非法字段')
  return JSON.stringify(x)
 }
 const same=(x,y)=>json(x)===json(y)
 const digest=async(tag,x,s)=>{
  if(tag!=='terms')ok(typeof s==='string'&&/^[a-f0-9]{64}$/.test(s),'缺少有效盐')
  const enc=x=>new TextEncoder().encode(x)
  const b=new Uint8Array([...enc('praxis.v1/'+tag+'\n'),...(s?s.match(/../g).map(h=>parseInt(h,16)):[]),...enc(json(x))])
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('')
 }
 const {order:o,delivery:d,terms,task,taskSalt,events}=pkg
 if(chain){
  ok(pkg.format==='praxis-network-1'&&terms.chainId==='mechain_400-1'&&terms.contract===chain.contract&&terms.checkerVersion==='replay-1','不支持的网络或格式')
  ok(chain.phase==='verified'&&['fixture','read-only-rpc'].includes(chain.mode)&&chain.paused===false&&chain.state===o.state,'链上订单不一致')
  ok(chain.id===o.orderId&&chain.buyer===o.buyer&&chain.price===o.amount&&chain.version===o.version&&chain.author===o.author&&chain.runner===o.runner,'钱包、执行方、版本或金额不符')
  ok(chain.taskHash===o.taskHash&&chain.reportHash===o.reportHash&&chain.termsHash===await digest('terms',terms),'链上承诺与回执不符')
 }else ok(pkg.format==='praxis-local-1'&&terms.chainId==='praxis-local-02'&&terms.checkerVersion==='replay-1','不支持的网络或格式')
 ok(['review','settled'].includes(o.state)&&!o.paused&&!o.blocked&&o.job==='ready','订单不可用')
 ok(o.author===terms.author&&o.runner===terms.runner&&o.amount===terms.price&&o.denom===terms.denom&&terms.calls===1&&!terms.mix&&!terms.training&&!terms.resale,'条款不符')
 ok(/^[a-f0-9]{32}$/.test(o.orderId)&&/^[A-F0-9]{64}$/.test(o.claimTx)&&/^[A-F0-9]{64}$/.test(d.deliveryTx),'订单或交易编号缺失')
 const binding={chainId:terms.chainId,contract:terms.contract,buyer:o.buyer,orderId:o.orderId,line:0,author:o.author,version:o.version,runner:o.runner}
 ok(await digest('input',{...binding,task},taskSalt)===o.taskHash,'原始任务与承诺不一致')
 const r=d.receipt,termsHash=await digest('terms',terms)
 ok(same(r,{...binding,taskHash:o.taskHash,termsHash,claimTx:o.claimTx,templateHash:terms.templateHash,report:r.report}),'回执绑定不一致')
 ok(await digest('report',r,d.reportSalt)===o.reportHash,'交付摘要不一致')
 const expected=['buy','claim','deliver']
 if(o.state==='settled')expected.push('accept')
 const id=o.orderId
 if(chain){
  const tx=chain.receipts
  ok(same(tx.map(x=>x.action),expected)&&new Set(tx.map(x=>x.hash)).size===tx.length,'缺失或重复的交易')
  ok(tx.every((x,i)=>/^[A-F0-9]{64}$/.test(x.hash)&&(!i||BigInt(x.height)>=BigInt(tx[i-1].height)))&&tx[1].hash===o.claimTx&&tx[2].hash===d.deliveryTx,'交易对应关系错误')
 }else{
 ok(same(events.map(e=>Object.keys(e.msg).join(',')),expected),'交易顺序或数量不符')
 const [buy,claim,deliver,accept]=events
 ok(events.every((e,i)=>e.mode==='LOCAL_ONLY'&&(!i||BigInt(e.blockTimeNs)>=BigInt(events[i-1].blockTimeNs))&&(i===0||!e.funds.length)),'本地流水异常')
 ok(buy.sender===o.buyer&&buy.msg.buy.id===id&&same(buy.funds,[{amount:o.amount,denom:o.denom}])&&same(buy.msg.buy.items,[{author:o.author,version:o.version,task:o.taskHash,amount:o.amount}]),'托管不一致')
 ok(claim.sender===o.runner&&claim.tx===o.claimTx&&same(claim.msg.claim,{buyer:o.buyer,id,line:0,version:o.version,task:o.taskHash}),'领取不一致')
 ok(deliver.sender===o.runner&&deliver.tx===d.deliveryTx&&same(deliver.msg.deliver,{buyer:o.buyer,id,line:0,report:o.reportHash}),'交付流水不一致')
 const sec=1000000000n
 ok(BigInt(buy.msg.buy.valid_until)>BigInt(buy.blockTimeNs)&&BigInt(buy.msg.buy.valid_until)<=BigInt(buy.blockTimeNs)+120n*sec&&BigInt(deliver.blockTimeNs)<BigInt(buy.blockTimeNs)+900n*sec&&BigInt(o.deadlineNs)===BigInt(deliver.blockTimeNs)+600n*sec,'期限不一致')
 if(accept)ok(accept.sender===o.buyer&&same(accept.msg.accept,{id,reports:[o.reportHash]})&&accept.blockTimeNs===o.closedAtNs&&BigInt(o.closedAtNs)<BigInt(o.deadlineNs),'结算记录不一致')
 }
 const {advice:a,cases,checkerVersion}=r.report
 ok(checkerVersion==='replay-1'&&cases.length===2&&task.operation==='WRITE'&&task.error==='TRANSIENT'&&task.outcome==='UNKNOWN'&&typeof task.dedupe==='boolean'&&[0,1,2].includes(task.retryLimit),'模板不符')
 const action=!task.dedupe?'CHECK':task.retryLimit?'RETRY':'STOP'
 ok(a.action===action&&(action==='RETRY'?[1,2].includes(a.maxExtra)&&a.maxExtra<=task.retryLimit:a.maxExtra===0),'动作超出许可')
 // Independent counter derivation, using only the public advice.
 cases.forEach((c,i)=>{
  const lost=task.dedupe&&i===1?2:1
  const lookup=!task.dedupe&&i===1?'timeout':'found'
  ok(same(c.faults,Array(lost).fill('lost').concat('done'))&&c.lookup===lookup,'故障输入不符')
  const submits=1+Math.min(a.maxExtra,lost)
  const outcome=action==='CHECK'?(lookup==='found'?'done':'unknown'):submits>lost?'done':'stopped'
  ok(same(c.baseline,{submits:2,writes:task.dedupe?1:2,lookups:0,outcome:lost===1?'done':'stopped'})&&same(c.applied,{submits,writes:1,lookups:Number(action==='CHECK'),outcome}),'故障 '+(i+1)+' 计数不一致')
 })
 return {orderId:id,action,cases:cases.length,state:o.state,reportHash:o.reportHash}
}
if(typeof module!=='undefined'){
 module.exports=inspectPackage
 if(require.main===module)(async()=>{
  const fs=require('node:fs'),file=process.argv[2]
  if(!file||fs.statSync(file).size>131072)throw Error('node audit.js <receipt.json>  (max 128 KiB)')
  console.log('LOCAL SNAPSHOT ONLY',await inspectPackage(JSON.parse(fs.readFileSync(file,'utf8'))))
 })().catch(e=>{console.error('FAIL',e.message);process.exitCode=1})
}
