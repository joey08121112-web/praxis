'use strict'
// Optional LAN viewer. Serves a single synthetic page only. No API, upload or storage.
const http=require('node:http'),os=require('node:os'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
function viewer(){
 const page=fs.readFileSync(path.join(__dirname,'Praxis-RC3.html'))
 const token='/'+crypto.randomBytes(24).toString('hex')
 const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
  if(req.method!=='GET'||req.url!==token){res.writeHead(404);return res.end()}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Disposition':'attachment; filename="Praxis-RC3.html"'})
  res.end(page)
 })
 return {server,token}
}
module.exports=viewer
if(require.main===module){
 const addresses=Object.values(os.networkInterfaces()).flat().filter(x=>x.family==='IPv4'&&!x.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(x.address)).map(x=>x.address)
 const ip=process.argv[2]
 if(!addresses.includes(ip)){
  console.log('Choose your trusted LAN address. Run node share-local.js IP',addresses)
 }else{
  const {server,token}=viewer()
  server.listen(0,ip,()=>{
   console.log('Synthetic HTML download only. Open the saved file in Chrome or Edge. Link valid for 30 minutes.')
   console.log('http://'+ip+':'+server.address().port+token)
   setTimeout(()=>server.close(),1800000).unref()
  })
 }
}