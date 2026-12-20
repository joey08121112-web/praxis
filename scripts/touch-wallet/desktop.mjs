// Runs only in a dedicated macOS browser window. No HTTP listener, wallet extension,
// raw sign request or cross-origin redirect is accepted by the native bridge.
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {address} from '../../packages/exchange/me-address.mjs'
import {privateDir} from '../../apps/inbox/src/accounts.mjs'
import {openWallet} from './session.mjs'
import {attachCheckout,touchWindow} from './checkout.mjs'
const require=createRequire(import.meta.url)
function chrome(){
  try{return require('playwright').chromium}
  catch{
    const base=execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim()
    return createRequire(join(base,'index.js'))('playwright').chromium
  }
}
async function start([origin,owner,...other]) {
  process.umask(0o077)
  if(other.length||!/^https:\/\/[a-z0-9.-]+$/.test(origin)||new URL(origin).origin!==origin)throw Error('请指定原站 HTTPS 来源')
  address(owner,20)
  const root=privateDir(join(privateDir(fileURLToPath(new URL('../../.run',import.meta.url))),'touch-wallet'))
  const keyring=resolve(process.env.PRAXIS_ME_KEYRING_DIR||join(homedir(),'.mechain'))
  const browser=await chrome().launch({channel:'chrome',headless:false,env:{HOME:root,TMPDIR:root,PATH:process.env.PATH,LANG:'zh_CN.UTF-8'}})
  const controller=new AbortController()
  let connection,connected,shutdown=false
  try {
    const page=await browser.newPage({viewport:null,locale:'zh-CN'})
    const local=()=>!shutdown&&!page.isClosed()&&new URL(page.url()).origin===origin
    const disconnect=()=>{
      if(shutdown)return
      shutdown=true
      controller.abort()
      connected?.close()
      void browser.close()
    }
    page.on('framenavigated',f=>{if(f===page.mainFrame()&&!local())disconnect()})
    page.once('close',disconnect)
    const api=async(path,body)=>{
      if(!local()||!/^((skills|skill-orders|shop)\/[0-9a-f-]{36}(\/(check|verify|prepare|me-prepare))?|shop\/dashboard)$/.test(path))throw Error('请求已阻止')
      return page.evaluate(async({path,body})=>(await import(new URL('/api.js',location.origin).href)).api(path,body),{path,body})
    }
    const submit=async(id,action,valid=local)=>{
      if(!local()||!valid())throw Error('授权页已关闭')
      connection??=openWallet({owner,origin,keyring,api,signal:controller.signal}).catch(e=>{connection=null;throw e})
      connected=await connection
      if(!local()||!valid()){connected.close();throw Error('已停止')}
      return connected.submit(id,action,valid)
    }
    attachCheckout(page,origin,{submit,close:disconnect})
    page.on('response',async r=>{
      if(!local()||r.request().frame()!==page.mainFrame()||r.url()!==origin+'/api/shop/connect'||r.request().method()!=='POST'||r.status()!==200)return
      try{
        const p=await r.json()
        if(p.wallet!==owner||p.role!=='buyer'||p.calls!==0||!p.files||!p.delegate)return
        const valid=()=>local()&&new URL(page.url()).hash.startsWith('#/agents')
        await submit(p.id,'grant',valid)
        await api('shop/'+p.id+'/check',{})
        if(valid())await page.reload()
      }catch{
        if(local())await page.evaluate(()=>window.alert('尚未核实授权，请先点「核验授权」，请勿重复签名。')).catch(()=>{})
      }
    })
    await page.addInitScript(touchWindow,origin)
    await page.goto(origin+'/#/agents',{waitUntil:'domcontentloaded'})
    if(local())await once(page,'close')
  } finally { controller.abort(); connected?.close(); await browser.close() }
}
if(import.meta.main)start(process.argv.slice(2)).catch(()=>{console.error('未能打开指定的 Praxis 钱包窗口');process.exitCode=1})
