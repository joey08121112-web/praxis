'use strict'
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
const s=require('./server')(':memory:',undefined,{hub:true})
const shell=path.join(process.env.LOCALAPPDATA||'', 'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe')
const chrome=process.env.CHROME_PATH||(fs.existsSync(shell)?shell:null)||'C:/Program Files/Google/Chrome/Application/chrome.exe'

async function drive(codes){
 if(getComputedStyle(document.querySelector('header')).display!=='flex'){await fetch('/fail',{method:'POST',body:'CSS'});return}
 window.confirm=()=>true
 const $=id=>document.getElementById(id)
 const wait=ms=>new Promise(r=>setTimeout(r,ms))
 let step=''
 async function click(name,idx=0){
  step=name
  const b=[...document.querySelectorAll('button')].filter(x=>x.textContent===name)[idx]
  if(!b)throw Error('no button')
  b.click()
  for(let i=0;i<400&&document.body.classList.contains('busy');i++)await wait(20)
  if($('note').className==='error'||document.body.classList.contains('busy'))throw Error($('note').textContent)
 }
 const enter=async()=>{$('code').value=codes.shift();await click('进入工作区 →')}
 try{
  for(let n=1;n<=2;n++){
   await enter();await click('填入虚构案例')
   $('raw').value=$('raw').value.replace('1次',n+'次')
   await click('选择原句')
   for(const c of document.querySelectorAll('input[type=checkbox]'))c.click()
   await click('本地提炼');await click('确认规则并试跑')
   $('price').value=String(1000000/n)
   await click('授权登记并提交评审');await click('退出')
  }
  await enter()
  for(let i=0;i<2;i++){
   document.querySelector('#view select').value='CHECK'
   await click('提交评审')
  }
  await click('退出');await enter()
  $('dedupe').value='yes'
  await click('搜索并自动询价')
  if(!document.querySelector('.best').textContent.includes('500000 umec')||document.querySelectorAll('#view article').length!==3)throw Error('ranking')
  await click('确认购买并执行')
  await click('退出');await enter();await click('我的订单')
  await click('独立复验报告')
  if(!document.querySelector('.verified').textContent.includes('补试 2 次'))throw Error('wrong expert')
  await click('签收并模拟放款')
  if(!$('view').textContent.includes('已结算'))throw Error('not settled')
  await click('退出');await enter();await click('销售订单')
  if(!$('view').textContent.includes('已结算'))throw Error('sale not found')
  await fetch('/pass')
 }catch(e){await fetch('/fail',{method:'POST',body:step+' / '+e.message})}
}
let result=''
const req=s.listeners('request')[0];s.removeListener('request',req)
s.on('request',(r,w)=>{
 if(r.url==='/hub.js'){
  const codes=['author','author2','reviewer','buyer','buyer','author2'].map(x=>s.pair(x))
  const end=w.end.bind(w);w.end=b=>end(b.toString()+'\n;('+drive.toString()+')('+JSON.stringify(codes)+')')
 }
 if(r.url==='/pass'){result='pass';return w.end()}
 if(r.url==='/fail'){r.on('data',x=>{result=x.toString()});return w.end()}
 req(r,w)
})
s.listen(0,'127.0.0.1',async()=>{
 const root='http://127.0.0.1:'+s.address().port,token=''
 try{
   const tmp=fs.mkdtempSync(path.join(require('os').tmpdir(),'praxis-desk-'))
  const child=require('child_process').execFile(chrome,['--headless=new','--disable-gpu','--in-process-gpu','--single-process','--no-first-run','--disable-background-networking','--user-data-dir='+tmp,root+'/#'+token],{timeout:30000},()=>{})
  child.stderr.on('data',chunk=>{if(chunk.toString().includes('CONSOLE'))console.log(chunk.toString().slice(0,120))})

 try{
  for(let i=0;i<125&&!result;i++)await new Promise(r=>setTimeout(r,200))
  assert.equal(result,'pass')
  console.log('PASS Chromium author x2, review, ranking, quote, buy, re-pair, replay, payout and sales')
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
