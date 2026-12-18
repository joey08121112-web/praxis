'use strict'
const fs=require('node:fs'),path=require('node:path'),{random}=require('./core')
function team(){
 const clock=Math.floor(Date.now()/1000)
 const s=require('./server')(':memory:',()=>clock)
 const handler=s.listeners('request')[0],key=random()
 s.removeAllListeners('request')
 s.on('request',(req,res)=>{
  const host='127.0.0.1:'+s.address().port
  if(req.headers.host!==host||(req.headers.origin&&req.headers.origin!=='http://'+host)){res.writeHead(403);return res.end()}
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self';style-src 'unsafe-inline';frame-ancestors 'none';base-uri 'none'")
  if(req.url==='/lab/draft'){res.writeHead(403);return res.end()}
  if(req.method==='GET'&&['/team.html','/journey.js','/team-ui.js'].includes(req.url)){
   res.setHeader('Content-Type',req.url.endsWith('html')?'text/html;charset=utf-8':'text/javascript;charset=utf-8')
   return res.end(fs.readFileSync(path.join(__dirname,req.url.slice(1))))
  }
  if(req.url==='/team-seed'){
   if(req.method!=='POST'||req.headers.authorization!=='Bearer '+key||s.used){res.writeHead(403);return res.end()}
   s.used=true
   res.setHeader('Content-Type','application/json;charset=utf-8')
   return res.end(JSON.stringify({pin:s.pin,codes:Object.fromEntries(['buyer','author','reviewer'].map(r=>[r,s.pair(r)])),text:fs.readFileSync(path.join(__dirname,'LinChe.md'),'utf8')}))
  }
  return handler(req,res)
 })
 s.link=()=> 'http://127.0.0.1:'+s.address().port+'/team.html#'+key
 return s
}
module.exports=team
if(require.main===module){
 const s=team()
 s.listen(0,'127.0.0.1',()=>{
  console.log('Praxis RC2 | LOCAL DEMO | private one-time URL\n'+s.link()+'\nIssuer SHA-256 '+s.pin+'\nClose this window to clear the run.')
  if(process.platform==='win32'&&!process.argv.includes('--no-open')){
   const browser=require('node:child_process').spawn('rundll32.exe',['url.dll,FileProtocolHandler',s.link()],{windowsHide:true,stdio:'ignore'})
   browser.on('error',()=>console.log('Open the link above.'))
  }
 })
}