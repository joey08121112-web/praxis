'use strict'
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
let fixture=false
const returnSecret=require('node:crypto').randomBytes(32).toString('hex')
const {digest,random,report}=require('./core')
const boxes=new Map()
const monitor={view(r){
 if(!fixture||r.revoked)return null
 if(boxes.has(r.id))return boxes.get(r.id).chain
 const terms={...require('./service').terms,price:r.price,chainId:r.chain,contract:r.contract,runner:r.runner,author:r.author}
 const version=random(),binding={chainId:r.chain,contract:r.contract,buyer:r.wallet,orderId:r.id,line:0,author:r.author,version,runner:r.runner}
 const task={operation:'WRITE',error:'TRANSIENT',outcome:'UNKNOWN',dedupe:true,retryLimit:1}
 const taskSalt=random(),reportSalt=random(),termsHash=digest('terms',terms),taskHash=digest('input',{...binding,task},taskSalt)
 const receipts=['buy','claim','deliver','accept'].map((action,i)=>({action,height:String(4202+i),hash:random().toUpperCase(),blockTime:'2026-01-01T10:30:00Z',fee:[{amount:'273',denom:'umec'}]}))
 const receipt={...binding,taskHash,termsHash,claimTx:receipts[1].hash,templateHash:terms.templateHash,report:report(task,2)}
 const reportHash=digest('report',receipt,reportSalt)
 const chain={mode:'fixture',phase:'verified',state:'settled',checked:Date.now(),escrow:'0',contract:r.contract,version,receipts,id:r.id,author:r.author,buyer:r.wallet,price:r.price,runner:r.runner,taskHash,reportHash,termsHash,paused:false}
 const crypto=require('node:crypto'),iv=crypto.randomBytes(12)
 const key=crypto.hkdfSync('sha256',Buffer.from(returnSecret,'hex'),Buffer.from(r.id,'hex'),Buffer.from('praxis.buyer.return.1'),32)
 const enc=crypto.createCipheriv('aes-256-gcm',key,iv)
 enc.setAAD(Buffer.from('praxis.buyer.receipt.1/'+r.id))
 const cipher=Buffer.concat([enc.update(JSON.stringify({task,taskSalt,terms,receipt,reportSalt})),enc.final(),enc.getAuthTag()]).toString('hex')
 boxes.set(r.id,{chain,packet:{iv:iv.toString('hex'),cipher}})
 return chain
},packet(r){return boxes.get(r.id).packet}}
const s=require('./server')(':memory:',undefined,{hub:true,product:true,monitor})
const shell=path.join(process.env.LOCALAPPDATA||'', 'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe')
const chrome=process.env.CHROME_PATH||(fs.existsSync(shell)?shell:null)||'C:/Program Files/Google/Chrome/Application/chrome.exe'

async function drive(codes,pin,returnSecret){
 if(getComputedStyle(document.querySelector('header')).display!=='flex'){await fetch('/fail',{method:'POST',body:'CSS'});return}
 window.confirm=()=>true
 window.prompt=()=>pin
 let downloaded
 HTMLAnchorElement.prototype.click=function(){downloaded=this.download}
 const $=id=>document.getElementById(id)
 const wait=ms=>new Promise(r=>setTimeout(r,ms))
 let step=''
 async function click(name,idx=0){
  step=name
  const b=[...document.querySelectorAll('button')].filter(x=>x.textContent===name)[idx]
  if(!b)throw Error('no button')
  b.click()
  for(let i=0;i<900&&document.body.classList.contains('busy');i++)await wait(20)
  if($('note').className==='error'||document.body.classList.contains('busy'))throw Error($('note').textContent)
 }
 let names=['examplea','exampleb','testreview','examplebuyer','exampleb','examplebuyer','examplebuyer','exampleb']
 const enter=async()=>{
  const enroll=codes.length>0
  if(enroll){await click('首次注册');$('code').value=codes.shift()}
  $('name').value=names.shift();$('password').value='Test only password!'
  await click(enroll?'注册并进入':'进入工作区 →')
  if($('desk').hidden)throw Error('invalid form')
 }
 try{
  await click('English')
  if($('enter').textContent!=='Open workspace →')throw Error('locale')
  await click('中文');await click('找回密码')
  if($('resetRow').hidden)throw Error('reset')
  await click('登录')
  for(let n=1;n<=2;n++){
   await enter()
   if(n===1){
    const source='不能可靠去重时先查原报名状态。能可靠去重时最多补试1次。回查超时停止并转人工。买家禁止补试就停止。'
    const dt=new DataTransfer()
    dt.items.add(new File([source+'\nAI 建议：补试2次\nhttps://example.test/private\n未授权：不要发送'], 'test.md'))
    $('sourceFile').files=dt.files;$('sourceFile').dispatchEvent(new Event('change'))
    while(document.body.classList.contains('busy'))await wait(10)
    if(!$('fileHint').textContent.includes('可选 4 段'))throw Error('source filtering')
   }else await click('填入虚构案例')
   $('raw').value=$('raw').value.replace('1次',n+'次')
   await click('选择原句')
   for(const c of document.querySelectorAll('input[type=checkbox]'))c.click()
   await click('本地提炼');await click('确认规则并试跑')
   $('price').value=String(1000000/n)
   if(!document.querySelector('.terms')?.textContent.includes('本地执行方'))throw Error('no consent preview')
   await click('授权登记并提交评审');await click('本机复算来源与版本');if(!$('note').textContent.includes('两项摘要一致'))throw Error('source');await click('退出')
  }
  await enter()
  for(let i=0;i<2;i++){
   const article=document.querySelector('#view select').closest('article')
   for(const v of article.querySelectorAll('select')){
    const label=v.parentElement.textContent,k=Number(label.match(/上限 (\d)/)[1])
    v.value=label.includes('无法保证')?'CHECK':k===0?'STOP':'RETRY'+Math.min(k,2-i)
   }
   await click('提交评审')
  }
  await click('退出');await enter()
  await click('退出');await enter();await click('技能版本')
  document.querySelector('.addr').value='me1ztm27hey4dq24cys0gxlv4wfn0nmwtjd5en5zj'
  document.querySelector('.runner').value='me130lrv6pdl7mamr58fhzl6nasnmkqcgclmmtezh'
  document.querySelector('.contract').value='me1f7fm69ykalkukz5dzj7tdz79fxps3udpr7rsaaky94h438mla02q9603wn'
  await click('生成测试网授权')
  if(JSON.parse(document.querySelector('#view textarea').value).price!=='500000')throw Error('wrong grant price')
  await click('退出');await enter()
  $('intent').value='报名写入超时，可靠去重，最多补试2次，预算1000000 umec，价格优先'
  await click('解析需求')
  await click('搜索并自动询价').then(()=>{throw Error('allowed unknown scope')},e=>{if(!e.message.includes('模板'))throw e})
  $('scope').click()
  await click('搜索并自动询价')
  if(!document.querySelector('.best').textContent.includes('500000 umec')||document.querySelectorAll('#view article').length!==3)throw Error('ranking')
  if(document.documentElement.scrollWidth>window.innerWidth+2)throw Error('horizontal overflow')
  document.querySelector('.wallet').value='me13uvvqphxjg7n0djykq5ae46s5tfd5sj8d9nqmj'
  await click('生成加密请求')
  if(document.querySelector('.importKey').value.length!==97)throw Error('bad code')
  await click('我的订单')
  if(!$('view').textContent.includes('本机请求有效'))throw Error('missing request')
  await click('撤销本机请求')
  await click('技能市场')
  $('intent').value='报名写入超时，可靠去重，最多补试1次，预算1000000 umec，价格优先'
  await click('解析需求');$('scope').click();await click('搜索并自动询价')
  document.querySelector('.wallet').value='me13uvvqphxjg7n0djykq5ae46s5tfd5sj8d9nqmj'
  await click('生成加密请求')
  const privateId=document.querySelector('.importKey').value.slice(0,32)
  await fetch('/fixture-status')
  await click('我的订单')
  const detail=document.querySelector('.chain')?.textContent
  if(!detail?.includes('273 umec')||!detail.includes('4205')||!detail.includes('模拟节点')||!detail.includes('已结算'))throw Error('buyer receipt')
  if(document.documentElement.scrollWidth>window.innerWidth+2)throw Error('receipt overflow')
  const key=document.querySelector('.importKey')
  key.value=privateId+'-'+'0'.repeat(64)
  await click('本机复验 ME 报告').then(()=>{throw Error('wrong key accepted')},e=>{if(!e.message.includes('复验失败'))throw e})
  if(key.value||document.querySelector('.chain-report'))throw Error('failed verification retained data')
  key.value=privateId+'-'+returnSecret
  await click('本机复验 ME 报告')
  if(!document.querySelector('.chain-report')?.textContent.includes('RETRY')||key.value)throw Error('no verified ME package')
  await click('技能市场')
  $('intent').value='报名写入超时，可靠去重，最多补试2次，预算1000000 umec，价格优先'
  await click('解析需求');$('scope').click()
  await click('搜索并自动询价')
  await click('确认购买并执行')
  await click('退出');await enter();await click('我的订单')
  await click('独立复验报告')
  if(document.querySelectorAll('.comparison .case').length!==2||!document.querySelector('.clock'))throw Error('missing report or deadline')
  if(!document.querySelector('.verified').textContent.includes('补试 2 次'))throw Error('wrong expert')
  await click('签收并模拟放款');await click('导出已签名凭证')
  if(!downloaded?.startsWith('Praxis-'))throw Error('no signed proof')
  await click('有帮助')
  if(!$('view').textContent.includes('已结算'))throw Error('not settled')
  await click('退出');await enter();await click('销售订单')
  if(!$('view').textContent.includes('已结算'))throw Error('sale not found')
  if(!document.querySelector('.chain')?.textContent.includes('4205'))throw Error('no author receipt')
  await click('退出')
  names.push('examplea')
  await enter();await click('销售订单')
  if(document.querySelector('.chain')||$('view').textContent.includes('4205'))throw Error('unrelated author saw receipt')
  await fetch('/pass')
 }catch(e){await fetch('/fail',{method:'POST',body:step+' / '+e.message})}
}
let result=''
const req=s.listeners('request')[0];s.removeListener('request',req)
s.on('request',(r,w)=>{
 if(r.url==='/product.js'){
  const codes=['author','author','reviewer','buyer'].map(x=>s.invite(x))
  const end=w.end.bind(w);w.end=b=>end(b.toString()+'\n;('+drive.toString()+')('+JSON.stringify(codes)+','+JSON.stringify(s.pin)+','+JSON.stringify(returnSecret)+')')
 }
 if(r.url==='/fixture-status'){fixture=true;return w.end()}
 if(r.url==='/pass'){result='pass';return w.end()}
 if(r.url==='/fail'){r.on('data',x=>{result=x.toString()});return w.end()}
 req(r,w)
})
s.listen(0,'127.0.0.1',async()=>{
 const root='http://127.0.0.1:'+s.address().port,token=''
 try{
   const tmp=fs.mkdtempSync(path.join(require('os').tmpdir(),'praxis-desk-'))
  const child=require('child_process').execFile(chrome,['--headless=new','--window-size=390,844','--disable-gpu','--in-process-gpu','--single-process','--no-first-run','--disable-background-networking','--user-data-dir='+tmp,root+'/#'+token],{timeout:90000},()=>{})
  child.stderr.on('data',chunk=>{if(chunk.toString().includes('CONSOLE'))console.log(chunk.toString().slice(0,120))})

 try{
  for(let i=0;i<410&&!result;i++)await new Promise(r=>setTimeout(r,200))
  assert.equal(result,'pass')
  console.log('PASS Chromium 390px file import, scope, encrypted order, cancellation, simulated payout, buyer and author receipts, unrelated author isolation')
 }finally{
  if(child.exitCode===null&&child.signalCode===null){
   await new Promise(r=>{child.once('close',r);child.kill();setTimeout(r,5000).unref()})
  }
  const base=path.resolve(require('os').tmpdir())
  assert.equal(path.dirname(path.resolve(tmp)),base)
  assert(/^praxis-[a-z-]+[a-z0-9]{6}$/i.test(path.basename(tmp)))
  await fs.promises.rm(tmp,{force:true,recursive:true,maxRetries:20,retryDelay:180})
 }
 }finally{s.close();s.closeAllConnections()}
})
