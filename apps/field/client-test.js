// In-memory HTML controls, real network and client methods.
const fs=require('node:fs'),vm=require('node:vm')
const s=require('./server')()
s.listen(0,'127.0.0.1',async()=>{
 const root='http://127.0.0.1:'+s.address().port
 try{
 const html=await (await fetch(root)).text()
 const scripts=await Promise.all(['audit.js','score.js','extract.js','source.js','handoff.js','client.js'].map(async name=>(await fetch(root+'/'+name)).text()))
 async function page(role){
  const fields={}
  const field=id=>fields[id]??={value:'',replaceChildren(){},append(){},insertAdjacentHTML(_,text){this.innerHTML=text}}
  for(const match of html.matchAll(/id="(\w+)"/g))field(match[1])
  const document={getElementById:field,createElement:()=>({append(){}})}
  const records=new Map()
  const buyerStore=async(account,id,x)=>x===null?records.delete(id):x?records.set(id,x):records.get(id)
  const ctx=vm.createContext({document,crypto,buyerStore,TextEncoder,fetch:(p,o)=>fetch(root+p,o)})
  for(const code of scripts)vm.runInContext(code,ctx)
  field('budget').value='1000000';field('code').value=s.pair(role)
  await ctx.act('pair')
  return {field,act:ctx.act,approve:()=>{field('eventId').value='E1';field('rev').value='2';vm.runInContext('selected.forEach(x=>x.checked=true)',ctx)}}
 }
 const a=await page('author'),r=await page('reviewer'),b=await page('buyer')
 a.field('story').value=html.match(/<textarea[^>]+>(.*?)<\/textarea>/)[1]
 await a.act('split');a.approve();await a.act('extract')
 ;['CHECK','STOP','RETRY1','CHECK','RETRY1','ASK'].forEach((v,i)=>a.field('answer'+i).value=v)
 a.field('prediction').value='2';a.field('confirm').checked=true
 await a.act('trial')
 a.field('permit').checked=true;await a.act('publish')
 await r.act('refresh')
 const id=r.field('list').innerHTML.match(/data-id="(\w+)"/)[1]
 r.field('answer').value='check';await r.act('review',id)
 await b.act('refresh')
 b.field('ded').value='no';b.field('limit').value='2'
 await b.act('quote');await b.act('buy')
 const order=b.field('list').innerHTML.match(/data-id="(\w+)"/)[1]
 await b.act('accept',order)
 if(!b.field('list').innerHTML.includes('已结算'))throw Error('settlement')
 console.log('PASS client methods with DOM stub + local HTTP: extraction to settlement')
 }catch(e){console.error(e);process.exitCode=1}finally{s.close()}
})

