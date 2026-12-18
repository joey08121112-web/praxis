'use strict'
const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto')
const {DatabaseSync}=require('node:sqlite')
const {must,validate,route,terms,addresses,ns}=require('./service')
const {random,canonical}=require('./core')
const sha=x=>crypto.createHash('sha256').update(x).digest('hex')
function app(file=':memory:',clock=()=>Math.floor(Date.now()/1000),opts={}){
 const vault=require('./vault')(file)
 const issuer=require("./signer")(file)
 const db=new DatabaseSync(file),codes=new Map(),tokens=new Map()
 db.exec('PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS lab(id INTEGER PRIMARY KEY,state TEXT)')
 const backup=opts.recovery&&file!==':memory:'?require('./recovery.cjs'):null
 const invalidate=()=>backup?.clear(file)
 const sync=()=>{if(backup)try{backup.write(file,db,clock)}catch{console.error('RECOVERY MIRROR NOT CURRENT')}}
 const members=opts.product?require('./members')(db,clock,codes,tokens,invalidate,sync):null
 const read=db.prepare('SELECT state FROM lab WHERE id=1'),save=db.prepare('INSERT OR REPLACE INTO lab VALUES(1,?)')
 const server=opts.tls?require('https').createServer(opts.tls):http.createServer()
 server.on('request',async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self';style-src 'self' 'unsafe-inline';frame-ancestors 'none';base-uri 'none'")
  const host=(opts.host||'127.0.0.1')+':'+server.address().port
  const reply=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json;charset=utf-8'});res.end(JSON.stringify(data))}
  try{
   must(req.headers.host===host&&(!req.headers.origin||req.headers.origin===(opts.tls?'https://':'http://')+host),'FORBIDDEN',403)
   res.setHeader('X-Content-Type-Options','nosniff')
   const url=req.method+' '+req.url
   if(opts.hub&&['GET /','GET /hub.js','GET /hub.css','GET /verify.js','GET /intent.js','GET /locale.js','GET /product.js','GET /envelope.js','GET /buyer-return.js','GET /policy.js','GET /audit.js','GET /source.js','GET /extract.js','GET /reason.js','GET /buyer-store.js','GET /handoff-protocol.js'].includes(url)){
    const f=req.url==='/'?(opts.product?'/product.html':'/hub.html'):req.url
    res.setHeader('Content-Type',({'html':'text/html','css':'text/css','js':'text/javascript'})[f.split('.').pop()]+';charset=utf-8')
    return res.end(fs.readFileSync(__dirname+f))
   }
   if(opts.hub&&url.startsWith('GET /')&&!/^GET \/(lab|v1|hub)\//.test(url))must(false,'NOT_FOUND',404)
   if(['GET /','GET /center.js','GET /reason.js','GET /workbench.js','GET /review6.html','GET /study.js','GET /review6.js','GET /interview.html','GET /interview.js','GET /workshop.js','GET /field.html','GET /field-data.js','GET /field.js','GET /benchmark.html','GET /domains.js','GET /benchmark.js','GET /orbit.js','GET /studio.html','GET /expert.js','GET /studio.js','GET /demo-proof.js','GET /verify.js','GET /lab.html','GET /policy.js','GET /sweep.js','GET /visual.js','GET /client.js','GET /handoff.js','GET /source.js','GET /extract.js','GET /score.js','GET /audit.js','GET /buyer-store.js'].includes(url)){
    const home=req.url==='/'
    res.setHeader('Content-Type',(home||req.url.endsWith('.html'))?'text/html;charset=utf-8':'text/javascript;charset=utf-8')
    return res.end(fs.readFileSync(__dirname+(home?'/index.html':req.url)))
   }
   const write=req.method!=='GET'
   let body={}
   if(write){
    must(req.headers['content-type']?.split(';')[0]==='application/json','UNSUPPORTED_MEDIA',415)
    const data=[];let size=0
    for await(const chunk of req){size+=chunk.length;must(size<=65536,'TOO_LARGE',413);data.push(chunk)}
    body=require('./strict-json')(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(data)))
    must(body&&typeof body==='object'&&!Array.isArray(body))
   }
   const now=clock()
   for(const [k,v] of tokens)if(v.end<=now)tokens.delete(k)
   for(const [k,v] of codes)if(v.end<=now)codes.delete(k)
   if(members&&['POST /hub/enroll','POST /hub/login','POST /hub/recover'].includes(url))return reply(200,await members.handle(req.url.slice(5),body,req.socket.remoteAddress))
   if(url==='POST /v1/sessions'){
    validate('SessionRequest',body)
    const key=sha(body.code),p=codes.get(key)
    must(p&&(!members||members.current(p))&&now<p.end,'UNAUTHORIZED',401);codes.delete(key)
    const accessToken=random(),role=p.role,end=now+3600
    const account=p.account?p.account:role==='author2'?'me1'+'z'.repeat(38):role==='buyer2'?'me1'+'x'.repeat(38):addresses[role]
    tokens.set(sha(accessToken),{name:p.name,epoch:p.epoch,role:role==='author2'?'author':role==='buyer2'?'buyer':role,end,account})
    return reply(200,{accessToken,role:role==='author2'?'author':role==='buyer2'?'buyer':role,address:account,chainId:terms.chainId,contract:terms.contract,expiresNs:ns(end)})
   }
   const session=tokens.get(sha((req.headers.authorization||'').match(/^Bearer ([a-f0-9]{64})$/)?.[1]||''))
   must(url==='GET /v1/offers'||session&&session.end>now&&(!members||members.current(session)),'UNAUTHORIZED',401)
   const role=session?.role
   if(members&&url==='POST /hub/password')return reply(200,await members.handle('password',body,req.socket.remoteAddress,session))
   if(opts.hub){
    if(url==='POST /lab/draft')must(body.provider==='dashscope'&&!body.domain,'SCOPE_DENIED',403)
    must(!['POST /lab/advance','GET /lab/center'].includes(url),'FORBIDDEN',403)
    if(write&&url.startsWith('POST /lab/')&&!url.endsWith('/draft')&&!url.endsWith('/hold')){
     must(Object.keys(body).join(',')===(url.endsWith('/accept')?'reportHash':''))
    }
   }
   if(url==='POST /lab/logout'){
    tokens.delete(sha(req.headers.authorization.slice(7)))
    return reply(200,{signedOut:true})
   }
   if(url==='GET /lab/model-status'){
    must(role==='author','FORBIDDEN',403)
    return reply(200,{configured:!!process.env.DASHSCOPE_API_KEY?.trim(),verified:!!session.cloudVerified})
   }
   if(url==='POST /lab/draft'){
    must(session.role==='author','FORBIDDEN',403)
    const stamp=Date.now()
    session.calls=(session.calls||[]).filter(t=>t>stamp-60000)
    must(!session.drafting&&session.calls.length<5,'MODEL_LIMIT',429)
    session.drafting=true;session.calls.push(stamp)
    try{
     const result=await require('./draft')(body)
     if(body.provider==='dashscope')session.cloudVerified=true
     return reply(200,result)
    }catch(err){
     if(body.provider==='dashscope'&&err.message==='MODEL_AUTH')session.cloudVerified=false
     throw err
    }finally{session.drafting=false}
   }
   db.exec('BEGIN IMMEDIATE')
   let result,status=200
   try{
    const dbState=vault.open(read.get()?.state)||{height:1,offset:0,trials:{},releases:{},quotes:{},orders:{},keys:{}}
    if(members)require('./lifecycle').sweep(dbState,now)
    const header=req.headers['x-praxis-family']
    if(header!==undefined)must(!!members&&url==='POST /v1/trials'&&/^[a-f0-9]{64}$/.test(header))
    const books=dbState.books??={}
    const other=members&&role==='buyer'?(books[session.account]??={orders:{},keys:{},quotes:{},journal:[],height:1,offset:0}):dbState.secondary??={orders:{},keys:{},quotes:{},journal:[],height:1,offset:0}
    const s=role==='buyer'&&(members||session.account!==addresses.buyer)?other:dbState
    if(s===other){s.releases=dbState.releases;s.trials={};s.identity=session.account}
    Object.defineProperties(s,{actor:{value:session?.account},multi:{value:!!opts.hub},product:{value:!!members}})
    const t=now+s.offset
    if(opts.hub)for(const id in s.owners||{})if(!s.trials[id])delete s.owners[id]
    for(const account of [dbState,...new Set([other,...Object.values(books)])]){
     const time=now+account.offset
     for(const [id,q] of Object.entries(account.quotes))if(BigInt(q.validUntilNs)<=BigInt(ns(time)))delete account.quotes[id]
     for(const [id,k] of Object.entries(account.keys))if(k.end<=time)delete account.keys[id]
     account.quota=(account.quota||[]).filter(x=>x.at>now-86400)
    }
    if(members&&s!==dbState)require('./audit-guard').guard(dbState)
    if(write||opts.hub)require('./audit-guard').guard(s)
    for(const [k,v] of Object.entries(s.trials))if(BigInt(v.purgeAtNs)<=BigInt(ns(t)))delete s.trials[k]
    for(const r of Object.values(s.releases)){
     if(r.stage==='active'&&BigInt(r.expiresNs)<=BigInt(ns(now)))r.stage='expired'
     if(r.stage==='prepared'&&now>=r.created+86400)delete s.releases[r.version]
    }
    for(const o of Object.values(s.orders))if(t>=(o.closed||o.until)+86400)delete o.delivery
    for(const [k,v] of Object.entries(s.keys))if(t>=v.end)delete s.keys[k]
    let key,old,fp
    if(write&&url!=='POST /hub/search'){
     validate('Id',req.headers['idempotency-key'])
     key=(opts.hub?session.account:role)+':'+req.headers['idempotency-key'];old=s.keys[key];fp=sha(url+(header||'')+canonical(body))
     if(old){
      must(!old.withdrawn,'PAUSED',409)
      must(old.fp===fp,'IDEMPOTENCY_CONFLICT',409)
      if(opts.hub&&old.result?.validUntilNs)must(BigInt(old.result.validUntilNs)>BigInt(ns(t))&&s.releases[old.version]?.stage==='active','STALE_OFFER',409)
      if(old.orderId)result=route(s,role,'GET /v1/orders/'+old.orderId,{},t)
      else if(old.version&&s.releases[old.version]?.blocked&&!(opts.hub&&url.endsWith('/blocks')))must(false,'PAUSED',409)
      else result=old.result
      status=old.status
     }else s.height++
    }
    if(!old){
     if(opts.hub&&write&&url==='POST /v1/releases')must(Object.keys(s.releases).length<500,'RELEASE_LIMIT',429)
     if(url==='PUT /v1/orders/'+url.split('/')[3]+'/input'&&role==='buyer'&&s.orders[url.split('/')[3]]?.job==='awaiting_input'&&body.task)require('./shield').consume(s,'input',now,body.task)
     if(url==='POST /v1/quotes'||/^POST \/lab\/orders\/[a-f0-9]{32}\/hold$/.test(url)){
      const stamp=Date.now()
      session.purchases=(session.purchases||[]).filter(t=>t>stamp-60000)
      must(session.purchases.length<60,'SESSION_LIMIT',429)
      session.purchases.push(stamp)
      if(url==='POST /v1/quotes')require('./shield').consume(s,'quote',now)
     }
     if(members&&url==='POST /hub/request')result=require('./network-orders.cjs').submit(dbState,s,session,body,t)
     else if(members&&url==='POST /hub/cancel-request')result=require('./network-orders.cjs').cancel(s,session,body,t,opts.monitor)
     else if(members&&url==='POST /hub/testnet')result=require('./release-link').authorize(s,session,body,now)
     else if(members&&/^GET \/hub\/chain-proof\/[0-9a-f]{32}$/.test(url)){
      must(role==='buyer','FORBIDDEN',403)
      const row=s.network?.[url.split('/').pop()]
      must(row&&row.mode==='A'&&row.owner===session.account&&!row.revoked&&!s.releases[row.version]?.blocked,'NOT_FOUND',404)
      must(opts.monitor&&s.releases[row.version]&&t<row.until+86400,'NOT_READY',409)
      try{result=opts.monitor.packet(row)}catch{must(false,'NOT_READY',409)}
     }
     else if(opts.hub&&url==='GET /hub/account')result=require('./market').account(dbState,s,session,t,opts.monitor)
     else if(opts.hub&&url==='POST /hub/search')result=require('./market').search(s,role,body,t)
     else if(url==='GET /lab/center')result=require('./insights').center(s,role,t)
     else if(url==='POST /lab/advance'){must(role==='buyer');s.offset+=900;result={advanced:900}}
     else if(/^GET \/lab\/proof\/[0-9a-f]{32}$/.test(url)){
      must(role==='buyer','FORBIDDEN',403)
      const id=url.split('/').pop(),path='GET /v1/orders/'+id
      const order=route(s,role,path,{},t)
      must(order.state==='settled','NOT_READY',409)
      const delivery=route(s,role,path+'/delivery',{},t)
      const events=(s.journal||[]).filter(e=>Object.values(e.msg)[0].id===id)
      result=issuer.seal({format:'praxis-local-1',order,delivery,events,terms:s.releases[order.version].terms||terms})
     }
     else if(url==='GET /lab/ledger'){
      must(role==='buyer','FORBIDDEN',403)
      result={events:s.journal||[],balances:require('./journal').totals(s)}
     }else {
      const stage=(phase='saved')=>{
       // Checkpoint only an encrypted saved result, not a delivery or ledger event.
       if(s===other){delete other.releases;delete other.trials}
       const sealed=vault.seal(dbState)
       invalidate();save.run(sealed);db.exec('COMMIT');sync();db.exec('BEGIN IMMEDIATE')
       must(read.get().state===sealed,'TX_UNKNOWN',409)
       if(s===other){s.releases=dbState.releases;s.trials={}}
       if(phase==='saved'&&server.testAfterSave)server.testAfterSave()
       if(phase==='before'&&server.testBeforeExecute)server.testBeforeExecute()
       must(clock()===now||clock()+s.offset<s.orders[url.split('/')[3]].until,'EXPIRED',410)
      }
      result=route(s,role,url,body,t,stage)
      if(members&&write)require('./lifecycle').bind(s,url,body,result,session.account,header)
     }
     if(opts.hub&&url==='GET /v1/offers')result.offers=result.offers.slice(0,1)
     if(url.endsWith('/checks')&&result.evidence.passed){
      for(const r of Object.values(s.releases))must(r.stage!=='active'||(opts.hub&&r.terms.author!==s.releases[result.evidence.version].terms.author)||r.version===result.evidence.version,'STALE_OFFER',409)
     }
     if(['POST /v1/trials','POST /v1/releases'].includes(url))status=201
     if(/\/(jobs|input)$/.test(url))status=202
     if(write&&url!=='POST /hub/search'){
      if(!s.claimReplay)require('./journal').record(s,url,role,result,t)
      require('./insights').record(s,role,url,result,t)
      require('./audit-guard').checkpoint(s)
      const entry={fp,status,end:t+86400,version:result.version||result.evidence?.version||result.offer?.version}
      if(result.job)entry.orderId=result.orderId
      else entry.result=result
      s.keys[key]=entry
     }
    }
    if(s===other){delete other.releases;delete other.trials}
    require('./purge')(dbState,now)
    invalidate();save.run(vault.seal(dbState));db.exec('COMMIT');sync()
   }catch(e){db.exec('ROLLBACK');throw e}
   reply(status,result)
  }catch(e){let code=e.status?e.message:'BAD_REQUEST';if(opts.hub&&e.status===429)code='RATE_LIMITED';reply(e.status||400,{code,message:code,requestId:random(16),retryable:false})}
 })
 if(members){
  function maintain(){
   db.exec('BEGIN IMMEDIATE')
   try{
    const state=vault.open(read.get()?.state)
    if(state){
     const before=JSON.stringify(state)
     require('./lifecycle').sweep(state,clock())
     if(before!==JSON.stringify(state)){invalidate();save.run(vault.seal(state))}
    }
    db.exec('COMMIT')
    if(backup&&!fs.existsSync(backup.mirror(file)))sync()
   }catch(e){db.exec('ROLLBACK');throw e}
  }
  server.resetMember=members.reset
  maintain()
  const timer=setInterval(()=>{try{maintain()}catch{console.error('Praxis retention check failed')}} ,opts.sweepMs||30000)
  timer.unref()
  server.on('close',()=>clearInterval(timer))
 }
 server.pin=issuer.pin
 if(members)server.invite=members.invite
 server.pair=role=>{must(!members);must(['author','author2','buyer','buyer2','reviewer'].includes(role)&& (opts.hub||role!=='author2'));const c=random(16);codes.set(sha(c),{role,end:clock()+300});return c}
 server.on('close',()=>db.close())
 return server
}
if(require.main===module){
 const server=app(__dirname+'/praxisRC6.sqlite')
 server.listen(18756,'127.0.0.1',()=>{
  console.log('Praxis LOCAL ONLY   http://127.0.0.1:18756')
  console.log('Local issuer SHA-256',server.pin)
  function issue(){for(const role of [...Object.keys(addresses),'buyer2'])console.log(role.padEnd(10),server.pair(role))}
  console.log('Single-use codes (5 min). Press Enter for new codes. Never share this screen.')
  issue();process.stdin.on('data',issue)
 })
}
module.exports=app
