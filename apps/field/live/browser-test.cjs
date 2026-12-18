'use strict'
const assert=require('node:assert/strict'),crypto=require('crypto'),fs=require('fs'),path=require('path')
const {server,names}=require('./panel.cjs')
const token=crypto.randomBytes(24).toString('hex')
let ops=[],finish
const s=server(token,async x=>{ops.push(x)})
const shell=path.join(process.env.LOCALAPPDATA||'', 'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe')
const chrome=process.env.CHROME_PATH||(fs.existsSync(shell)?shell:null)||'C:/Program Files/Google/Chrome/Application/chrome.exe'
const req=s.listeners('request')[0]
s.removeListener('request',req)
s.on('request',(r,w)=>{
 if(!r.headers.authorization || r.method==='POST')console.log('test request',r.url.slice(0,20))
 if(r.url==='/ui.js'){
  const end=w.end.bind(w)
  w.end=buf=>end(Buffer.concat([buf,Buffer.from("\n;const loop=setInterval(()=>{const items=document.querySelectorAll('#steps button');if(items.length==="+names.length+"){clearInterval(loop);window.confirm=()=>true;items[items.length-3].click()}},100)")]))
 }
 req(r,w)
})
s.listen(0,'127.0.0.1',async()=>{
 const root='http://127.0.0.1:'+s.address().port
 try{
  assert.equal((await fetch(root+'/status')).status,401)
  const post=(origin,payload)=>fetch(root+'/run',{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(payload)})
  assert.equal((await post('https://example.org',['init'])).status,403)
  assert.equal((await post(root,['init','other'])).status,400)
  assert.equal((await post(root,['bogus'])).status,400)
  assert.equal((await post(root,['check','0'.repeat(24)])).status,409)
  assert.equal(ops.length,0)
  const tmp=fs.mkdtempSync(path.join(require('os').tmpdir(),'praxis-desk-'))
  const child=require('child_process').execFile(chrome,['--headless=new','--disable-gpu','--in-process-gpu','--single-process','--no-first-run','--disable-background-networking','--user-data-dir='+tmp,root+'/#'+token],{timeout:30000},()=>{})
  child.stderr.on('data',chunk=>{if(chunk.toString().includes('CONSOLE'))console.log(chunk.toString().slice(0,120))})
  try{
   for(let i=0;i<60&&!ops.length;i++)await new Promise(r=>setTimeout(r,200))
   assert.deepEqual(ops,[['check']])
   console.log('PASS Chromium renders '+names.length+' actions, authenticated check; denied unauthenticated, cross-origin and extraneous arguments')
  }finally{child.kill()}
 }finally{s.close()}
})
