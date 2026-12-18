'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const shell=path.join(process.env.LOCALAPPDATA||'', 'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe')
const chrome=process.env.CHROME_PATH||(fs.existsSync(shell)?shell:'C:/Program Files/Google/Chrome/Application/chrome.exe')
async function browser(choice){
 const server=require('./team')(),handler=server.listeners('request')[0]
 server.removeAllListeners('request')
 let done
 const result=new Promise(resolve=>done=resolve)
 server.on('request',(req,res)=>{
  if(req.url==='/out'){
   let output='';req.on('data',x=>output+=x);req.on('end',()=>res.end('ok',()=>done(output)));return
  }
  if(req.url==='/team-ui.js'){
   res.setHeader('Content-Type','application/javascript;charset=utf-8')
   res.end(fs.readFileSync('team-ui.js','utf8')+`
   ;(async()=>{
    for(let i=0;i<200&&el('next').disabled;i++)await new Promise(ok=>setTimeout(ok,50))
    if(el('next').disabled)throw Error('seed '+el('error').textContent)
    el('choice').value='unknown';await el('next').onclick()
    if(n!==0||!el('error').textContent)throw Error('unknown gate')
    el('choice').value='${choice}'
    if(choice==='impossible')throw Error('state')
    if(el('choice').value==='no')await el('auto').onclick()
    else for(let i=0;i<6;i++)await el('next').onclick()
    if(n!==6||el('feedback').hidden||el('held').textContent!=='0.00'||el('returned').textContent!=='0.01'||el('paid').textContent!=='0.01')throw Error(n+' '+el('error').textContent)
    const output=[]
    save=(name,data)=>output.push(data)
    el('download').click();el('receipt').click()
    if(output.length!==2||JSON.stringify(output).includes('accessToken'))throw Error('export')
    await verifyProof(output[1],run.pin)
    return 'PASS'
   })().catch(e=>e.stack).then(body=>fetch('/out',{method:'POST',body}))
   `);return
  }
  handler(req,res)
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'praxis-browser-'))
 const child=require('node:child_process').execFile(chrome,['--headless=new','--disable-gpu','--in-process-gpu','--single-process','--no-first-run','--disable-background-networking','--user-data-dir='+tmp,server.link()],{timeout:50000},e=>done('No result '+e?.code))
 const status=await result
 child.kill();server.close()
 if(status!=='PASS')throw Error(status)
 console.log('PASS Chrome RC2',choice,'unknown blocked, two orders, ledger, signature and feedback')
}
browser('no').then(()=>browser('yes')).catch(e=>{console.error(e);process.exitCode=1})