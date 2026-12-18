'use strict'
const http=require('http'),crypto=require('crypto'),fs=require('fs'),path=require('path')
const cli=require('./operator.cjs')
const names=['init','build','store','code','instantiate','instance','import','demo','publish','review','attest','buyA','buyB','claim','execute','deliver','accept','refund','reconcile','retire','pause','check','recover','refundA']
function status(){
 const group=cli.groups.active()
 return cli.groups.use(group,()=>readStatus(group))
}
function readStatus(group){
 const config={build:'build.json',code:'code.json',instance:'instance.json',import:'demo.json',demo:'demo.json',review:'review.json',execute:'delivery.json'}
 const roles=['author','reviewer','runner','buyer'].map(k=>[k,cli.has(k+'.vault')?cli.load(k+'.vault').address:null])
 const done=cli.has('instance.json')?cli.load('instance.json').contract:null
 const single=cli.has('demo.json')&&cli.load('demo.json').pub?.orders?.length===1
 const folder=cli.groups.dir(group)
 const audits=fs.existsSync(folder)?fs.readdirSync(folder).filter(n=>/^reconciled-\d+\.json$/.test(n)).sort():[]
 const comparison=audits.length?cli.load(audits.at(-1)).comparison:null
 const items=names.map(k=>{
  if(single&&['buyB','refund'].includes(k))return [k,'skip']
  if(k==='init')return [k,roles.every(r=>r[1])?'ready':'new']
  if(k==='execute'&&!cli.has('delivery.json')&&cli.has('execute.started.json'))return [k,'interrupted']
  if(k==='execute'&&cli.has('delivery.json')&&cli.load('delivery.json').erasedMs)return [k,'purged']
  if(config[k])return [k,cli.has(config[k])?'ready':'new']
  if(k==='reconcile')return [k,comparison?.consistent?'ready':'new']
  if(!cli.has(k+'.tx.json'))return [k,cli.has(k+'.intent.json')?'unknown':'new']
  const hash=cli.load(k+'.tx.json').txHash
  const ok=cli.has(k+'.ok.json')?cli.load(k+'.ok.json'):null
  const receipt=cli.has(k+'.receipt.json')?cli.load(k+'.receipt.json'):null
  const verified=ok&&ok.hash===hash
  const details=verified&&receipt?.hash===hash?{price:receipt.price,id:receipt.id,fee:receipt.fee,state:receipt.state,height:receipt.height}:verified?{height:ok.height}:null
  return [k,verified?'checked':'pending',hash,details]
 })
 return {chain:'mechain_400-1',contract:done,roles,items,single,comparison,group,groups:cli.groups.summary()}
}
function server(token,run=cli.main){
 let busy=false,last=''
 return http.createServer(async(req,res)=>{
  const host='127.0.0.1:'+req.socket.localPort
  const end=(code,body,type='application/json')=>{
   res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
   res.end(type==='application/json'?JSON.stringify(body):body)
  }
  try{
   if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return end(403,{})
   if(req.method==='GET'&&['/','/ui.js'].includes(req.url)){
    const home=req.url==='/'
    return end(200,fs.readFileSync(path.join(__dirname,home?'index.html':'ui.js')),home?'text/html':'text/javascript')
   }
   if(req.headers.authorization!=='Bearer '+token)return end(401,{})
   if(req.method==='GET'&&req.url==='/status')return end(200,{...status(),busy,last})
   if(req.method!=='POST'||!['/run','/group'].includes(req.url)||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return end(403,{})
   let data=''
   for await(const chunk of req){data+=chunk;if(data.length>120)return end(413,{})}
   const args=JSON.parse(data)
   if(!Array.isArray(args)||args.length!==2||!args.every(x=>typeof x==='string'))return end(400,{})
   const [op,group]=args
   if(req.url==='/run'&&!names.includes(op)||req.url==='/group'&&!/^(?:new|legacy|[a-f0-9]{24})$/.test(op))return end(400,{})
   if(!/^(?:legacy|[a-f0-9]{24})$/.test(group))return end(400,{})
   if(busy||group!==cli.groups.active())return end(409,{})
   if(req.url==='/group'){
    const id=op==='new'?cli.groups.create():cli.groups.select(op)
    last='已切换订单组。当前组 '+id
    return end(200,{id})
   }
   busy=true;last='请在启动窗口核对操作。页面不接收钱包凭据。'
   end(202,{})
   try{
    console.log('\nRequested action:',args[0])
    await run([op],group)
    last='本次操作已返回。交易结果以链上核验为准。'
   }catch(e){
    last=e.code==='MODULE_NOT_FOUND'?'缺少 SDK，请先安装并核对依赖。':e.code==='EEXIST'?'已有本地记录，禁止重发。请执行回查。':e.cause?.code==='EACCES'?'网络不可用，未确认交易。':'操作未完成。请检查前置条件、钱包和链上状态，勿重复广播。'
    console.error(last)
   }finally{busy=false}
  }catch{if(!res.headersSent)end(400,{})}
 })
}
module.exports={server,status,names}
if(require.main===module){
 const token=crypto.randomBytes(24).toString('hex')
 cli.groups.startExpiry()
 const app=server(token)
 app.listen(18757,'127.0.0.1',()=>console.log('Praxis ME | Private session - never share this link\nhttp://127.0.0.1:18757/#'+token))
}
