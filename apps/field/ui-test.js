// Test-only in-memory deployment, isolated browser profile. No existing browser or wallet used.
const app=require('./server'),fs=require('node:fs'),path=require('node:path')
const shell=path.join(process.env.LOCALAPPDATA||'', 'ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe')
const chrome=process.env.CHROME_PATH||(fs.existsSync(shell)?shell:null)||'C:/Program Files/Google/Chrome/Application/chrome.exe'
// Offline browser integration. No credentials, requests or responses leave the test process.
process.env.DASHSCOPE_API_KEY='fixture-only-not-a-key'
const expected={lookupQuote:'要是没法排除重复占位，我会查原报名',retryQuote:'同一编号只记一笔，我才敢再点，顶多一回',cap:1}
let sent=0
globalThis.fetch=async(url,opts)=>{
 if(url!=='https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'||opts.redirect!=='error')throw Error('unexpected remote destination')
 const body=JSON.parse(opts.body)
 if(++sent!==1||body.model!=='qwen-plus'||body.messages[1].content!==expected.lookupQuote+'。'+expected.retryQuote)throw Error('unexpected remote request')
 return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(expected)}}]})}
}
const s=app()
async function test(){
 const page=async role=>{
  const f=document.createElement('iframe')
  await new Promise(resolve=>{f.onload=resolve;f.src='/';document.body.append(f)})
  const w=f.contentWindow
  w.document.getElementById('code').value=keys[role]
  await w.act('pair')
  return w
 }
 const a=await page('author'),b=await page('reviewer'),c=await page('buyer')
 const field=(w,k)=>w.document.getElementById(k)
 const original=a.fetch.bind(a)
 const marker='UNSHARED_DEMO_741'
 field(a,'story').value='要是没法排除重复占位，我会查原报名。同一编号只记一笔，我才敢再点，顶多一回'+ '。'+marker+'。<script>blocked</scr'+'ipt>。https://invalid.example'
 a.fetch=(url,opts)=>{
  if(!url.startsWith('/')||opts.body?.includes(marker))throw Error('unexpected source disclosure')
  return original(url,opts)
 }
 await a.act('split')
 const boxes=[...a.document.querySelectorAll('#parts input')]
 if(!boxes.length||boxes.some(x=>x.checked||/invalid.example|blocked/.test(x.value)))throw Error('source selection')
 for(const x of boxes)if(!x.value.includes(marker))x.click()
 field(a,'provider').value='dashscope'
 field(a,'provider').onchange()
 await a.act('fillExcerpt')
 const originalExcerpt=field(a,'excerpt').value
 let denied=0
 try{await a.act('draft')}catch{denied++}
 field(a,'excerpt').value=originalExcerpt.slice(6);field(a,'excerpt').oninput();field(a,'consent').checked=true
 try{await a.act('draft')}catch{denied++}
 if(denied!==2)throw Error('scope gate')
 await a.act('fillExcerpt')
 field(a,'consent').checked=true
 await a.act('draft')
 if(field(a,'consent').checked||field(a,'adopt').hidden)throw Error('must confirm candidate')
 await a.act('adopt')
 if(+field(a,'rev').value!==2||field(a,'confirm').checked||field(a,'permit').checked)throw Error('consent remained after revision')
 const revised=[...a.document.querySelectorAll('#parts input')]
 if(revised.some(x=>x.checked)||revised.length!==4)throw Error('must select revised clauses again')
 for(const x of revised)x.click()
 await a.act('extract')
 if(field(a,'evidence6').hidden||!field(a,'evidence6').textContent.includes('回查'))throw Error('missing private evidence')
 
 if(a.document.querySelector('img'))throw Error('loaded content')
 ;['CHECK','STOP','RETRY1','CHECK','RETRY1','ASK'].forEach((v,i)=>field(a,'answer'+i).value=v)
 field(a,'prediction').value='2';field(a,'confirm').checked=true
 await a.act('trial')
 if(!field(a,'result').textContent.includes('100%'))throw Error('score')
 field(a,'permit').checked=true
 await a.act('publish')
 await b.act('refresh')
 const id=b.document.querySelector('[data-act=review]').dataset.id
 field(b,'answer').value='check'
 await b.act('review',id)
 await c.act('refresh')

 if(!field(a,'providerStatus').textContent.includes('百炼已验证'))throw Error('Missing model status')
 const hub=field(c,'hub')
 const tab=k=>hub.querySelector('[data-hub="'+k+'"]').click()
 const requireUI=(b,msg)=>{if(!b)throw Error('Workspace: '+msg)}
 requireUI(hub.querySelector('.listing'),'market empty '+hub.textContent)
 const searchBox=field(c,'hquery')
 for(const q of ['no match','retry']){
  searchBox.value=q
  searchBox.dispatchEvent(new searchBox.ownerDocument.defaultView.Event('input',{bubbles:true}))
  requireUI(hub.querySelector('.listing').hidden===(q==='no match'),'search')
 }
 tab('lang')
 requireUI(hub.textContent.includes('Expert skill workspace'),'EN')
 tab('profile')
 requireUI(hub.textContent.includes('My orders'),'profile')
 tab('lang');tab('orders')


 field(c,'budget').value='999999';field(c,'budget').oninput()
 if(!field(c,'quote').disabled)throw Error('budget bypass')
 field(c,'budget').value='1000000';field(c,'budget').oninput()
 if(field(c,'quote').disabled)throw Error('budget recovery')
 field(c,'ded').value='no'
 const traffic=c.fetch.bind(c)
 let sabotage='claim',inputs=0,accepts=0,lost=0
 c.fetch=async(path,options)=>{
  if(path.endsWith('/accept'))accepts++
  if(path.endsWith('/input'))inputs++
  const res=await traffic(path,options)
  if(path.endsWith('/jobs')&&sabotage==='claim'){
   const v=await res.json();v.runner='wrong'
   return new Response(JSON.stringify(v),{status:202})
  }
  if(path.endsWith('/input')&&lost++===0)throw Error('lost delivery response')
  if(path.endsWith('/delivery')&&sabotage==='receipt'){
   const d=await res.json();d.receipt.report.advice.reason+='!'
   return new Response(JSON.stringify(d))
  }
  return res
 }
 await c.act('quote')
 let rejected=false
 try{await c.act('buy')}catch{rejected=true}
 if(!rejected||inputs!==0)throw Error('T05 early disclosure')
 sabotage=''
 await c.act('refresh')
 const pending=c.document.querySelector('[data-act=resume]').dataset.id
 await c.act('resume',pending)
 if(inputs!==2)throw Error('T05 lost response')
 const order=c.document.querySelector('[data-act=accept]').dataset.id
 sabotage='receipt'
 rejected=false
 try{await c.act('accept',order)}catch{rejected=true}
 if(!rejected||accepts)throw Error('T06 submitted tampered receipt')
 sabotage=''
 await c.act('accept',order)
 if(!field(c,'list').textContent.includes('已结算'))throw Error('settlement '+field(c,'list').textContent.slice(0,100))
 const pack=await c.signedBundle(order)
 await c.verifyProof(pack,pin)
 const forged=structuredClone(pack)
 forged.proof.signature='A'.repeat(88)
 try{await c.verifyProof(forged,pin);throw Error('accepted forgery')}catch(e){if(e.message==='accepted forgery')throw e}
 if(pack.order.state!=='settled')throw Error('export')
 const corrupted=structuredClone(pack);corrupted.task.dedupe=!pack.task.dedupe
 try{await c.inspectPackage(corrupted);throw Error('unexpected verification')}catch(err){if(err.message==='unexpected verification')throw err}
 await c.act('quote');await c.act('buy')
 const second=c.document.querySelector('[data-act=accept]').dataset.id
 await c.act('refund',second)

 tab('orders');tab('f:refunded')
 requireUI(hub.textContent.includes(second)&&!hub.textContent.includes(order),'refund filter')
 tab('audit')
 requireUI(hub.querySelector('.log').textContent.includes('退款'),'refund audit')
 tab('history')
 requireUI(hub.textContent.includes(id),'version history')


 if(!field(c,'list').textContent.includes('已退款'))throw Error('refund')
 await a.act('block',id);await c.act('refresh')
 if(c.document.querySelector('[data-act=verify]'))throw Error('paused download')
 await c.inspectPackage(pack)
 const lab=document.createElement('iframe')
 await new Promise(resolve=>{lab.onload=resolve;lab.src='/lab.html#2';document.body.append(lab)})
 const doc=lab.contentDocument,mode=doc.getElementById('mode')
 if(doc.querySelectorAll('#grid button').length!==48||doc.getElementById('pass').textContent!=='48 / 48')throw Error('matrix')
 mode.value='over';mode.onchange()
 if(doc.querySelectorAll('.bad').length!==16)throw Error('mutation')
 doc.getElementById('jump').click()
 if(doc.querySelector('[aria-pressed=true]')!==doc.querySelectorAll('#grid button')[25])throw Error('jump')
 const studio=document.createElement('iframe')
 await new Promise(resolve=>{studio.onload=resolve;studio.src='/studio.html';document.body.append(studio)})
 const get=id=>studio.contentDocument.getElementById(id)
 if(get('cells').querySelectorAll('.diff').length!==8)throw Error('profiles '+get('err').textContent)
 get('contrast').click()
 if(!get('sample').textContent.includes('41'))throw Error('first conflict')
 get('ded').value='unknown';get('ded').onchange()
 if(!get('decision').textContent.includes('补问'))throw Error('unknown')
 get('a').oninput()
 if(get('ok').checked||get('cells').children.length)throw Error('consent')
 await get('demo').onclick()
 if(!get('status').textContent.includes('样例签名通过'))throw Error('demo')
 await get('mutate').onclick()
 if(!get('status').textContent.includes('签名无效'))throw Error('mutant')
 const dt=new DataTransfer()
 dt.items.add(new File([JSON.stringify(pack)],'pack.json'))
 get('file').files=dt.files;get('pin').value=pin
 await get('verify').onclick()
 if(!get('status').textContent.includes(pack.order.version))throw Error('verify UI '+get('status').textContent)
 const bench=document.createElement('iframe')
 await new Promise(resolve=>{bench.onload=resolve;bench.src='/benchmark.html';document.body.append(bench)})
 const f=id=>bench.contentDocument.getElementById(id)
 for(const id of ['qa','write','returns']){
  f('domain').value=id;f('domain').onchange()
  if(!f('reveal').disabled||!f('bounds').querySelector('tr.changed'))throw Error('blind start')
  f('more').click();f('home').click()
  if(!f('net').width)throw Error('canvas')
  await f('lock').onclick()
  if(f('commit').textContent.length<64)throw Error('commit')
  await f('reveal').onclick()
  if(!f('result').textContent.includes('/6'))throw Error('grade '+f('errors').textContent)
  f('v2').oninput()
  if(!f('export').disabled||f('scores').children.length)throw Error('stale')
 }
 f('reset').click()
 const upload=async(name,rows)=>{
  const t=new DataTransfer()
  t.items.add(new File([JSON.stringify(rows)],'example.json'))
  f(name).files=t.files;await f(name).onchange()
 }
 await upload('cases',[{id:'hold',gate:true,value:145}])
 await f('lock').onclick()
 if(!f('reveal').disabled||f('answers').disabled)throw Error('external')
 await upload('answers',[{id:'hold',action:'进入快速复核'}])
 if(!f('result').textContent.includes('V2 1/1'))throw Error('answer '+f('errors').textContent)
 const interview=document.createElement('iframe')
 await new Promise(resolve=>{interview.onload=resolve;interview.src='/interview.html';document.body.append(interview)})
 const w=interview.contentWindow,g=k=>w.document.getElementById(k)
 w.confirm=()=>true
 await w.init()
 g('clash').click()
 if(!g('conflicts').textContent.includes('CHECK-4')||!g('save').disabled)throw Error('conflict')
 g('list').querySelector('button').click()
 const editor=g('list').querySelector('aside')
 editor.querySelector('input').value='核对原文'
 editor.querySelector('select').value='进入快速复核'
 await editor.querySelectorAll('button')[1].onclick()
 if(g('conflicts').textContent)throw Error('correction')
 for(const value of [100,102]){
  if(value===102)g('demo').click()
  for(let k=0;k<10&&g('save').disabled;k++){
   const x={gate:g('question').textContent.includes('为未知')?null:true,value:Number(g('question').textContent.match(/金额(\d+)/)?.[1])}
   g('action').value=x.gate===null?'补问条件':x.value<=value?'进入快速复核':'主管复核'
   g('why').value='checked'
   await g('reply').onclick()
  }
  g('note').value='test';g('confirm').checked=true
  await g('save').onclick()
  if(g('alert').textContent)throw Error(g('alert').textContent)
 }
 await w.init()
 if(g('versions').children.length!==2)throw Error('persistence')
 await g('examples').onclick();await g('grade').onclick()
 if(!g('preview').textContent.includes('下一步')||!g('metric').textContent.includes('V2'))throw Error('evolution '+g('alert').textContent)
 const snap=a.fetch
 const authored=await a.api('/lab/center')
 const sampleVersion=authored.versions[0]
 a.fetch=async(p,o)=>p==='/lab/center'?new Response(JSON.stringify({...authored,versions:[{...sampleVersion,cap:1},{...sampleVersion,cap:2,version:'a'.repeat(64)}]})):snap(p,o)
 await a.syncCenter()
 field(a,'hub').querySelector('[data-hub="history"]').click()
 if(!field(a,'changes6').textContent.includes('1 / 6'))throw Error('version compare')
 a.fetch=snap
 const rc=document.createElement('iframe')
 await new Promise(done=>{rc.onload=done;rc.src='/review6.html';document.body.append(rc)})
 const rr=k=>rc.contentDocument.getElementById(k)
 if(rr('metrics').children.length!==6||rr('matrix').querySelectorAll('.diff').length!==1)throw Error('RC6 metric view')
 rr('next').value='1';rr('next').onchange()
 if(rr('matrix').querySelector('.diff'))throw Error('RC6 compare')
 rr('rules').value='[]';rr('run').click()
 if(!rr('save').disabled||!rr('notice').textContent)throw Error('stale comparison')
 rr('reset').click();rr('lang').click()
 if(!rr('heading').textContent.includes('changes'))throw Error('translation')
 const paperData=rc.contentWindow.Study.sample()
 paperData.kind='independent'
 for(const row of paperData.rows)row.split='holdout'
 const dt6=new DataTransfer()
 dt6.items.add(new File([JSON.stringify(paperData)],'answers.json',{type:'application/json'}))
 rr('paper').files=dt6.files;rr('train').value='CASE-1';await rr('paper').onchange()
 if(!rr('save').disabled)throw Error('training overlap accepted')
 rr('train').value='other';rr('run').click()
 if(rr('save').disabled)throw Error('valid holdout refused')
 const sc1={chainId:'testnet',contract:'A'},sc2={...sc1,contract:'B'},sc3={...sc1,chainId:'other'}
 for(const [k,scope] of [sc1,sc2,sc3].entries())await c.buyerStore('same','same',{terms:scope,k},scope)
 for(const [k,scope] of [sc1,sc2,sc3].entries())if((await c.buyerStore('same','same',undefined,scope)).k!==k)throw Error('cross deployment')
 await c.buyerStore('same','same',null,sc1)
 if((await c.buyerStore('same','same',undefined,sc2)).k!==1)throw Error('cross-deployment delete')
 let failed=false
 try{await c.buyerStore('same','same',undefined,sc1)}catch{failed=true}
 if(!failed)throw Error('deleted input readable')

 return 'PASS'
}
let finish
const handler=s.listeners('request')[0]
s.removeAllListeners('request')
s.on('request',(req,res)=>{
 if(req.url==='/result'&&req.method==='POST'){
  let data=''
  req.on('data',b=>data+=b)
  req.on('end',()=>res.end('ok',()=>finish(data)))
  return
 }
 if(req.url!=='/ui-test'){
  // Allow only the test harness to embed the local pages.
  const set=res.setHeader.bind(res)
  res.setHeader=(k,v)=>set(k,k==='Content-Security-Policy'?v.replace("frame-ancestors 'none'","frame-ancestors 'self'"):v)
  return handler(req,res)
 }
 const keys=Object.fromEntries(['author','buyer','reviewer'].map(r=>[r,s.pair(r)]))
 res.setHeader('Content-Type','text/html;charset=utf-8')
 res.end('<!doctype html><body>TEST<script>const pin='+JSON.stringify(s.pin)+';const keys='+JSON.stringify(keys)+';('+test.toString()+')().catch(e=>String(e.stack||e)).then(body=>fetch("/result",{method:"POST",body}))</script></body>')
})
s.listen(0,'127.0.0.1',()=>{
 const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'praxis-ui-'))
 let result
 finish=data=>{result=data;child.kill()}
 const child=require('node:child_process').execFile(chrome,['--headless=new','--disable-gpu','--in-process-gpu','--single-process','--no-first-run','--disable-background-networking','--user-data-dir='+tmp,'http://127.0.0.1:'+s.address().port+'/ui-test'],{timeout:70000},(e,out)=>{
 s.close()
 if(result!=='PASS'||sent!==1){console.error(e?.message?.slice(-360),result?.slice(0,420));process.exitCode=1}
 else console.log('PASS Chrome: mocked Qwen (one scoped excerpt, reconsent, trial to settlement), RC6 deployment cache, holdout import, bilingual tree comparison, T05 wrong runner blocked before input, lost reply recovery, T06 altered receipt blocked before acceptance, author > reviewer > buyer > receipt > settlement, browser vault, tamper rejection, refund, offline replay after pause, 48 cells, mutation and next counterexample, graph, profiles, consensus, signature, forgery rejection, three domains, canvas, locked external prediction and grade, interview corrections, history and holdout')
 })
})



