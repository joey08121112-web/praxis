'use strict'
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict')
const {execFileSync}=require('child_process'),https=require('https')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'praxis-https-'))
const cert=path.join(dir,'test.crt'),key=path.join(dir,'test.key')
const openssl='C:/Program Files/Git/usr/bin/openssl.exe'
let s
async function main(){
 execFileSync(fs.existsSync(openssl)?openssl:'openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{windowsHide:true,stdio:'pipe'})
 const c=require('./hub-server')({PRAXIS_HOST:'127.0.0.1',PRAXIS_CERT:cert,PRAXIS_TLS_KEY:key})
 s=require('./server')(':memory:',undefined,c)
 await new Promise(r=>s.listen(0,'127.0.0.1',r))
 const origin='https://127.0.0.1:'+s.address().port
 function get(url,token,body,from=origin){
  return new Promise((resolve,reject)=>{
   const h=https.request(origin+url,{agent:false,ca:c.tls.cert,method:body?'POST':'GET',headers:{origin:from,authorization:'Bearer '+token,'content-type':'application/json'}},r=>{
    let out='';r.on('data',b=>out+=b);r.on('end',()=>resolve([r.statusCode,JSON.parse(out)]))
   })
   h.on('error',reject);h.end(body?JSON.stringify(body):undefined)
  })
 }
 const sessions=await Promise.all(['buyer','buyer2','author','author2','reviewer'].map(r=>get('/v1/sessions','',{code:s.pair(r)})))
 const ids=await Promise.all(sessions.map(([status,x])=>{assert.equal(status,200);return get('/hub/account',x.accessToken)}))
 assert.equal(new Set(ids.map(([status,v])=>{assert.equal(status,200);return v.address})).size,5)
 assert.equal((await get('/hub/account',sessions[0][1].accessToken,null,'http://127.0.0.1:'+s.address().port))[0],403)
 console.log('PASS HTTPS with verified temporary cert, 5 independent connections, wrong origin denied')
}
main().finally(()=>{if(s?.listening)s.close();fs.rmSync(dir,{force:true,recursive:true})})
