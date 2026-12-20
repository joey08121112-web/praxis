// This browser test uses a synthetic extension and the real Wasm. For native grants run scripts/test-shop-chain.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { parsePermission } from '../../scripts/me-permission.mjs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { TxRaw,TxBody } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { MsgGrant } from 'cosmjs-types/cosmos/authz/v1beta1/tx'
import { setupShop, inputFor, author } from '../../apps/studio/test/shop-fixture.mjs'
import { buyerAddress,publicKey } from '../../apps/studio/test/me-file-fixture.mjs'
import { codexShop } from '../../scripts/shop-codex-client.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch {
  const base = execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim()
  ;({ chromium } = createRequire(join(base,'index.js'))('playwright'))
}
const btn=(page,name)=>page.getByRole('button',{name,exact:true})
const see=locator=>locator.waitFor({state:'visible'})
async function snap(page,name) {
  const over=await page.evaluate(()=>Math.max(document.documentElement.scrollWidth-innerWidth,...[...document.querySelectorAll('dialog')].map(d=>d.scrollWidth-d.clientWidth)))
  assert(over<=1,name+' horizontal overflow '+over)
  assert.doesNotMatch(await page.locator('body').innerText(),/undefined|NaN|\[object Object\]/)
  if(process.env.PRAXIS_SHOP_SHOTS) await page.screenshot({path:join(process.env.PRAXIS_SHOP_SHOTS,name+'.png'),fullPage:!await page.locator('dialog[open]').count()})
}
test('Agent shop · pair, bounded authorization, purchase, one-time popup, wallet checkout, receive and disable', {timeout:100000}, async t=>{
  const s=await setupShop(t)
  const agent=process.env.PRAXIS_SHOP_CODEX_TEST==='1'?await codexShop(t,s.origin):s.agent
  const browser=await chromium.launch({channel:'chrome',headless:true})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:1280,height:900}})
  page.setDefaultTimeout(9000)
  const errors=[],messages=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',req=>{ if(!req.url().startsWith(s.origin+'/'))errors.push('external') })
  await page.exposeFunction('testTx',bytes=>{
    const raw=Uint8Array.from(bytes)
    const {bodyBytes}=TxRaw.decode(raw), tx=TxBody.decode(bodyBytes)
    messages.push(tx.messages[0].typeUrl)
    if(tx.messages[0].typeUrl===MsgGrant.typeUrl) {
      assert.equal(tx.messages.length,2)
      assert.equal(tx.messages[1].typeUrl,'/cosmos.feegrant.v1beta1.MsgGrantAllowance')
      return createHash('sha256').update(raw).digest('hex')
    }
    return s.files.broadcast(raw)
  })
  await page.addInitScript(({publicKey,buyerAddress})=>{
    localStorage.setItem('praxis.language','zh')
    window.shopSignCount=0
    window.keplr={
      enable: async()=>{},
      getKey: async()=>({bech32Address:buyerAddress,pubKey:Uint8Array.from(atob(publicKey),c=>c.charCodeAt(0))}),
      signDirect:async(id,sender,doc)=>{
        window.shopSignCount++
        if(id!=='mechain_400-1'||sender!==buyerAddress)throw Error('Wrong chain or wallet')
        return {signed:doc,signature:{signature:btoa('x'.repeat(65))}}
      },
      sendTx:async(id,raw)=>Uint8Array.from((await window.testTx([...raw])).match(/../g),h=>parseInt(h,16))
    }
  },{publicKey,buyerAddress})
  const product=await s.publish(false,{title:'订单写入检查清单',price:35})
  const second=await s.publish(false,{title:'退款争议判断方法',price:45,text:'先确认退货凭证，再按金额判断复核路径。'})
  await s.seller('shop/connect',author)
  await page.goto(s.url)
  await page.getByLabel('账号名',{exact:true}).fill(s.buyer.credentials.username)
  await page.getByLabel('密码',{exact:true}).fill(s.buyer.credentials.password)
  await btn(page,'登录').click()
  await page.getByRole('link',{name:'Agent 采购'}).click()
  await see(btn(page,'输入配对码'))
  await snap(page,'01-连接')
  const pairing=await agent('connect')
  await btn(page,'输入配对码').click()
  const d=page.locator('dialog')
  await d.getByLabel('Codex 配对码').fill(pairing.code)
  await btn(d,'从钱包填入地址').click()
  await d.getByLabel('在预算内自动购买').check()
  await d.getByLabel('单笔上限').fill('0.40')
  await d.getByLabel('文件技能预算').fill('0.60')
  await d.getByLabel('按次技能预算').fill('0.40')
  await d.getByLabel(/配对码来自/).check()
  await btn(d,'保存连接').click()
  await see(btn(d,'打开钱包签名'))
  await snap(page,'02-链上授权')
  const med=d.locator('details').filter({hasText:'用本机 med 签名'})
  await med.locator('summary').click()
  const download=page.waitForEvent('download')
  await btn(med,'下载公开授权参数').click()
  const file=await download
  assert.match(file.suggestedFilename(),/^praxis-me-grant-[a-f0-9]{8}\.json$/)
  const doc=JSON.parse(readFileSync(await file.path(),'utf8'))
  const parsed=parsePermission(doc, Date.now(), s.calls.meCalls.target)
  assert.equal(parsed.wallet,buyerAddress)
  assert.equal(parsed.role,'buyer')
  assert.equal(parsed.origin,s.origin)
  assert.equal(parsed.files,60)
  assert.equal(parsed.calls,40)
  assert.equal(parsed.perOrder,40)
  assert.equal(parsed.action,'grant')
  assert.equal(await page.evaluate(()=>window.shopSignCount),0)
  await snap(page,'02b-med')
  await med.locator('summary').click()
  // The browser must check the actual protobuf, even if the visible budget is unchanged.
  const prepare='**/api/shop/*/prepare'
  await page.route(prepare,async route=>{
    const response=await route.fetch()
    const data=await response.json()
    const body=TxBody.decode(Buffer.from(data.signDoc.bodyBytes,'base64'))
    body.messages.push(body.messages[0])
    data.signDoc.bodyBytes=Buffer.from(TxBody.encode(body).finish()).toString('base64')
    await route.fulfill({response,json:data})
  })
  await btn(d,'打开钱包签名').click()
  await see(d.getByText(/未发送交易/))
  assert.equal(await page.evaluate(()=>window.shopSignCount),0)
  assert.equal(messages.length,0)
  await page.unroute(prepare)
  await btn(d,'打开钱包签名').click()
  await see(d.getByText('ME 已核实链上授权。'))
  await btn(d,'关闭').click()
  assert.equal(messages[0],MsgGrant.typeUrl)
  const ids=(await agent('search_skills',{query:'订单写入'})).items
  assert.equal(ids[0].skillId,product.id)
  const approved=inputFor(ids[0])
  const r=await agent('purchase_skill',approved)
  assert.equal(r.status,'ready')
  assert.match(r.result,/写入/)
  assert.equal(messages.length,1)
  await page.reload()
  await see(btn(page,'核验授权'))
  assert.equal(await btn(page,'在 ME 上授权').count(),0)
  await see(page.getByText('已交付',{exact:false}).last())
  await snap(page,'03-限额')
  await page.getByRole('link',{name:'技能市场',exact:true}).click()
  await page.setViewportSize({width:390,height:844})
  const args=inputFor(second)
  const held=await agent('purchase_skill',args)
  assert.equal(held.status,'approval_required')
  await see(btn(d,'仅批准本单'))
  assert.equal((await s.buyer('skill-orders')).length,1)
  await see(d.getByText('0.25 测试 MEC',{exact:true}))
  await see(d.getByText('0.40 测试 MEC',{exact:true}))
  await snap(page,'04-超额确认')
  await btn(d,'仅批准本单').click()
  await see(btn(d,'连接钱包'))
  await btn(d,'连接钱包').click()
  await btn(d,'签名并广播').click()
  await see(page.locator('.toasts').getByText(/ME 已核验/))
  const final=await agent('get_purchase',{requestId:args.requestId,waitSeconds:6})
  assert.equal(final.status,'ready')
  assert.match(final.result,/退货凭证/)
  assert.equal(messages.length,2)
  assert.equal((await agent('connect')).remaining.files,25)
  await page.reload()
  await see(page.locator('main .page'))
  await snap(page,'05-交付')
  await page.getByRole('link',{name:/Agent 采购/}).click()
  await see(btn(page,'停用'))
  await snap(page,'06-手机')
  // Another tab opens a direct review URL without credentials. Login must preserve only this UUID.
  const later=await s.publish(false,{title:'验收检查',price:49,text:'退货前检查凭证记录是否重复。'})
  const separate=await agent('purchase_skill',inputFor(later))
  const fresh=await browser.newPage({viewport:{width:360,height:760}})
  fresh.setDefaultTimeout(9000)
  await fresh.addInitScript(()=>localStorage.setItem('praxis.language','zh'))
  await fresh.goto(separate.approvalUrl)
  await fresh.getByLabel('账号名',{exact:true}).fill(s.buyer.credentials.username)
  await fresh.getByLabel('密码',{exact:true}).fill(s.buyer.credentials.password)
  await btn(fresh,'登录').click()
  await see(fresh.locator('dialog').getByText('验收检查'))
  await btn(fresh.locator('dialog'),'拒绝').click()
  await see(fresh.locator('.toasts').getByText('已拒绝请求。'))
  assert.equal((await agent('get_purchase',{requestId:separate.requestId})).status,'declined')
  await fresh.close()
  await page.reload()
  await see(btn(page,'停用'))
  page.once('dialog',dialog=>dialog.accept())
  await btn(page,'停用').click()
  await see(page.getByText('已停用的连接'))
  assert.equal((await agent('connect')).status,'revoked')
  assert.deepEqual(errors,[])
})
