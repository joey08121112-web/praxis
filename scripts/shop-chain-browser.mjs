// UI for the native single-validator test. Only throwaway keys sign, and only the loopback adapter broadcasts.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { TxRaw } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import assert from 'node:assert/strict'

function chrome() {
  try { return createRequire(import.meta.url)('playwright').chromium }
  catch {
    const base=execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim()
    return createRequire(join(base,'index.js'))('playwright').chromium
  }
}
const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
const visible=node=>node.waitFor({state:'visible'})
async function capture(page,name) {
  if (!process.env.PRAXIS_SHOP_SHOTS) return
  await page.screenshot({path:join(process.env.PRAXIS_SHOP_SHOTS,name+'.png'),fullPage:!await page.locator('dialog[open]').count()})
}

export async function chainBrowser(t,origin,send) {
  const browser=await chrome().launch({channel:'chrome',headless:true})
  t.after(()=>browser.close())
  const errors=[]
  async function authorize(user,wallet,grant) {
    const page=await browser.newPage({viewport:{width:1280,height:960}})
    page.setDefaultTimeout(12000)
    await page.route('**/*',route=>{
      if (route.request().url().startsWith(origin+'/')) return route.continue()
      errors.push('Unexpected external request')
      return route.abort()
    })
    page.on('pageerror',err=>errors.push(err.message))
    const sent=[]
    await page.exposeFunction('signFixture',doc=>{
      const raw=wallet.sign(doc)
      return Buffer.from(TxRaw.decode(raw).signatures[0]).toString('base64')
    })
    await page.exposeFunction('sendFixture',async bytes=>{
      const tx=await send(Uint8Array.from(bytes))
      sent.push(tx)
      return tx.txhash
    })
    await page.addInitScript(({address,publicKey})=>{
      localStorage.setItem('praxis.language','zh')
      const b64=x=>btoa(String.fromCharCode(...x))
      window.keplr={
        enable:async()=>{},
        getKey:async()=>({bech32Address:address,pubKey:Uint8Array.from(atob(publicKey),x=>x.charCodeAt(0))}),
        signDirect:async(chainId,sender,doc)=>{
          const signDoc={chainId,bodyBytes:b64(doc.bodyBytes),authInfoBytes:b64(doc.authInfoBytes),accountNumber:String(doc.accountNumber)}
          const signature=await window.signFixture({sender,signDoc})
          return {signed:doc,signature:{signature}}
        },
        sendTx:async(_,raw)=>Uint8Array.from((await window.sendFixture([...raw])).match(/../g),x=>parseInt(x,16))
      }
    },{address:wallet.address,publicKey:wallet.publicKey})
    await page.goto(origin+'/#/agents')
    await page.getByLabel('账号名',{exact:true}).fill(user.credentials.username)
    await page.getByLabel('密码',{exact:true}).fill(user.credentials.password)
    await button(page,'登录').click()
    const seller=grant.role==='seller', d=page.locator('dialog')
    await button(page,seller?'设置自动交付':'输入配对码').click()
    await button(d,'从钱包填入地址').click()
    if (seller) {
      await d.getByLabel('按次操作次数').fill(String(grant.calls))
      await d.getByLabel(/我同意服务/).check()
    } else {
      await d.getByLabel('Codex 配对码').fill(grant.code)
      await d.getByLabel('在预算内自动购买').check()
      await d.getByLabel('单笔上限').fill((grant.perOrder/100).toFixed(2))
      await d.getByLabel('按次技能预算').fill((grant.calls/100).toFixed(2))
      await d.getByLabel(/配对码来自/).check()
    }
    await d.getByLabel(/手续费次数/).fill(String(grant.feeCount))
    await button(d,'保存连接').click()
    await button(d,'打开钱包签名').click()
    await visible(d.getByText('ME 已核实链上授权。'))
    await capture(page,seller?'07-卖方委托':'08-买方委托')
    await button(d,'关闭').click()
    await visible(button(page,'核验授权'))
    assert.equal(sent.length,1)
    const [p]=(await user('shop/dashboard')).connections
    assert.equal(p.wallet,wallet.address)
    assert.equal(p.files,0)
    assert.equal(p.calls,grant.calls)
    assert.deepEqual(errors,[])
    async function confirmOnce() {
      await visible(button(d,'仅批准本单'))
      await visible(d.getByText('0.05 测试 MEC',{exact:true}))
      await capture(page,'10-按次超出预算')
      await button(d,'仅批准本单').click()
      await visible(button(d,'连接钱包'))
    }
    async function signOrder(action) {
      if (action) await button(page,action).click()
      const count=sent.length
      await button(d,'连接钱包').click()
      await button(d,'签名并广播').click()
      await d.waitFor({state:'detached'})
      assert.equal(sent.length,count+1)
      assert.deepEqual(errors,[])
      return sent.at(-1)
    }
    async function viewDelivery(url,name) {
      await page.goto(url)
      await page.reload()
      await visible(page.getByText('本浏览器已核对输入、结果摘要及两份服务签名。'))
      await visible(page.getByText(/本次判断建议为「主管复核」/))
      await capture(page,name)
      assert.deepEqual(errors,[])
    }
    return {p,confirmOnce,signOrder,viewDelivery,count:()=>sent.length,grant:sent[0]}
  }
  return authorize
}

