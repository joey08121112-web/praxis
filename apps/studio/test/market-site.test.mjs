import test from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID, randomBytes, randomInt } from 'node:crypto'
import { marketSite, siteConfig } from '../../../scripts/market-site.mjs'
import { shopNetworks, terms, author, inputFor } from './shop-fixture.mjs'
import { me, publicKey } from './me-file-fixture.mjs'

const host='market.praxis.example', origin='https://'+host
test('ME site · only a fixed HTTPS origin and a separate port range',()=>{
  for (const value of [undefined,'http://'+host,origin+'/app',origin+'?a','https://name@'+host,origin+'/']) {
    assert.throws(()=>siteConfig({PRAXIS_SITE_ORIGIN:value}))
  }
  for (const port of [18758,18760,18762,65534]) assert.throws(()=>siteConfig({PRAXIS_SITE_ORIGIN:origin,PRAXIS_SITE_PORT:port}))
  assert.equal(siteConfig({PRAXIS_SITE_ORIGIN:origin}).port,18770)
})

test('ME site · restart retains the pair, authorized purchase and receipt. Only the site routes are exposed',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'praxis-site-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const backend={...shopNetworks(t),skillModel:null}
  const env={PRAXIS_SITE_ORIGIN:origin,PRAXIS_SITE_PORT:randomInt(24000,45000),PRAXIS_FILE_SALES:'1'}
  let site=await marketSite(env,dir,backend)
  t.after(()=>site.close())
  async function http(path,data,authorization,expected=200,patch={}) {
    const headers={host,origin,'Content-Type':'application/json',Accept:'application/json, text/event-stream',
      ...(authorization && {Authorization:'Bearer '+authorization}),...patch}
    const response=await new Promise((resolve,reject)=>{
      const req=request({host:'127.0.0.1',port:site.port,path,method:data===undefined?'GET':'POST',headers},resolve)
      req.on('error',reject)
      req.end(JSON.stringify(data))
    })
    let text=''
    for await(const part of response.setEncoding('utf8')) text+=part
    assert.equal(response.statusCode,expected,path)
    return response.headers['content-type']?.startsWith('application/json')?JSON.parse(text):text
  }
  async function register() {
    const {token}=await http('/api/auth/register',{username:'user-'+randomUUID().slice(0,8),password:randomUUID()})
    return (path,data,status)=>http('/api/'+path,data,token,status)
  }
  await http('/healthz')
  const script=await http('/praxis-shop.mjs')
  assert(script.includes("const packaged = '"+origin+"'"))
  await http('/mcp/shop',{},null,401)
  await http('/mcp/shop',{},null,403,{origin:'https://other.invalid'})
  await http('/api/stop',{},null,404)
  await http('/api/trade/grants',{},null,404)
  await http('/mcp/buyer',{},null,404)
  const [buyer,seller]=await Promise.all([register(),register()])
  assert.equal((await buyer('shop/dashboard')).settings.automatic,true)
  const token='shop_'+randomBytes(32).toString('hex')
  const tools=async (name,args={})=>{
    const r=await http('/mcp/shop',{id:1,jsonrpc:'2.0',method:'tools/call',params:{name:'praxis_'+name,arguments:args}},token)
    assert(!r.result.isError)
    return r.result.structuredContent
  }
  const pair=await tools('connect')
  assert.equal(pair.website,origin+'/#/agents')
  const p=await buyer('shop/connect',{...terms,code:pair.code})
  await seller('shop/connect',author)
  await seller('shop/'+p.id+'/check',{},403)
  const signed=await buyer('shop/'+p.id+'/prepare',{action:'grant',publicKey})
  assert.equal(signed.action,'grant')
  await buyer('shop/'+p.id+'/check',{})
  await buyer('shop/'+p.id+'/prepare',{action:'grant',publicKey},409)
  const skill=await seller('skills',{title:'测试交付',summary:'测试专用方法',price:35,text:'检查产品的规格是否符合约定。',me})
  const path='skills/'+skill.id
  backend.files.execute(await seller(path+'/me-prepare',{action:'publish',confirmed:true,publicKey}))
  await seller(path+'/me-sync')
  const [hit]=(await tools('search_skills',{query:'测试'})).items
  const args=inputFor(hit)
  const ready=await tools('purchase_skill',args)
  assert.equal(ready.status,'ready')
  assert.equal(ready.orderUrl,origin+'/#/order/'+ready.orderId)
  assert.match(ready.result,/产品的规格/)
  await site.close()
  site=await marketSite(env,dir,backend)
  assert.equal((await tools('connect')).remaining.files,25)
  const retried=await tools('purchase_skill',args)
  assert.equal(retried.paymentHash,ready.paymentHash)
  assert.equal(backend.files.rows.length,4)
  await buyer('shop/'+p.id+'/disable',{})
  assert.equal((await tools('connect')).status,'revoked')
})
