// The test extension never talks to ME. Exercise the same wallet prompt, protobuf bytes,
// on-chain indexing and download checks against an in-memory Wasm instance.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { environment } from '../../apps/studio/test/exchange-fixture.mjs'
import { buyerAddress, sellerAddress, fixture, publicKey } from '../../apps/studio/test/me-file-fixture.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch {
  const base = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(base, 'index.js'))('playwright'))
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
const text = (p, name) => p.getByText(name, { exact: true })
const visible = locator => locator.waitFor({ state: 'visible' })
const title = '链上文件购买', contents = '先核对内容，再决定是否确认放款。'

async function fits(p) {
  const over = await p.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth,
    ...[...document.querySelectorAll('dialog')].map(d => d.scrollWidth - d.clientWidth)))
  assert(over <= 1, 'horizontal overflow ' + over)
  assert.doesNotMatch(await p.locator('main').innerText(), /undefined|NaN|\[object /)
}

async function approve(page, action, tamper = false) {
  await button(page, action).click()
  const dialog = page.locator('dialog')
  await visible(button(dialog, '连接钱包'))
  const cmd = await dialog.getByLabel('med', { exact: true }).inputValue()
  assert.match(cmd, /--chain-id mechain_400-1/)
  assert.match(cmd, /--fees 50000umec/)
  assert.equal(cmd.includes('--amount 1000000umec'), action === '付款托管')
  await button(dialog, '连接钱包').click()
  await visible(button(dialog, '签名并广播'))
  await fits(page)
  if (tamper) {
    await page.evaluate(() => { window.testTamper = true })
    await button(dialog, '签名并广播').click()
    await visible(dialog.getByText(/交易内容不一致/))
    await page.evaluate(() => { window.testTamper = false })
  }
  await button(dialog, '签名并广播').click()
  await dialog.waitFor({ state: 'detached' })
  await visible(page.locator('.toasts').getByText(/ME 已核验/).last())
}

test('ME browser · mismatched commands and unsigned transaction bytes stop before the wallet prompt', async t => {
  const chain = fixture()
  const { url, seller } = await environment(t, { meNetwork: chain.meNetwork })
  const draft = await seller('skills', { title, summary: '核对交易预览', text: contents, category: '投资', price: 1,
    me: { network: 'mechain_400-1', address: sellerAddress, confirmed: true } })
  const request = await seller('skills/' + draft.id + '/me-prepare', { action: 'publish', confirmed: true, publicKey })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.goto(url)
  const result = await page.evaluate(async ({ request, draft, publicKey }) => {
    const { checkRequest, sign } = await import('/views/me-sign.js')
    let rejected = 0, prompts = 0
    const connection = { publicKey, address: request.sender, wallet: {
      getKey: async () => ({ bech32Address: request.sender, pubKey: Uint8Array.from(atob(publicKey), c => c.charCodeAt(0)) }),
      signDirect: async () => { prompts++; throw Error('unexpected wallet prompt') }
    } }
    checkRequest(request, draft, 'publish')
    for (const command of [request.command + ' --yes', request.command.replace('50000umec', '60000umec')]) {
      try { checkRequest({ ...request, command }, draft, 'publish') } catch { rejected++ }
    }
    for (const key of ['bodyBytes', 'authInfoBytes']) {
      const r = structuredClone(request)
      r.signDoc[key] += 'AA=='
      try { await sign(r, connection) } catch { rejected++ }
    }
    return { rejected, prompts }
  }, { request, draft, publicKey })
  assert.deepEqual(result, { rejected: 4, prompts: 0 })
  assert.equal(chain.rows.length, 0)
})

test('ME browser · desktop seller and mobile buyer sign, refund, rebuy, accept and verify order links', { timeout: 120000 }, async t => {
  const chain = fixture()
  const { origin, url, buyer, seller } = await environment(t, { meNetwork: chain.meNetwork })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const errors = []
  async function tab(width, user, address) {
    const page = await browser.newPage({ viewport: { width, height: 860 }, serviceWorkers: 'block', acceptDownloads: true })
    page.setDefaultTimeout(10000)
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', req => { if (!req.url().startsWith(origin + '/')) errors.push('unexpected network request') })
    await page.exposeFunction('mockSend', raw => chain.broadcast(Uint8Array.from(raw)))
    await page.addInitScript(({ address, publicKey }) => {
      localStorage.setItem('praxis.language', 'zh')
      const chainId = 'mechain_400-1'
      window.keplr = {
        async experimentalSuggestChain(info) { if (info.chainId !== chainId || info.currencies[0].coinDecimals !== 8) throw Error('wrong chain') },
        async enable(id) { if (id !== chainId) throw Error('wrong network') },
        async getKey() { return { bech32Address: address, pubKey: Uint8Array.from(atob(publicKey), c => c.charCodeAt(0)) } },
        async signDirect(id, signer, doc) {
          if (signer !== address || id !== chainId) throw Error('unexpected sender')
          if (window.testTamper) doc.authInfoBytes[1] ^= 1
          return { signed: doc, signature: { signature: btoa('x'.repeat(65)) } }
        },
        async sendTx(id, raw, mode) {
          if (id !== chainId || mode !== 'sync') throw Error('unexpected mode')
          const hash = await window.mockSend([...raw])
          return Uint8Array.from(hash.match(/../g), h => parseInt(h, 16))
        }
      }
    }, { address, publicKey })
    await page.goto(url)
    await page.getByLabel('账号名', { exact: true }).fill(user.credentials.username)
    await page.getByLabel('密码', { exact: true }).fill(user.credentials.password)
    await button(page, '登录').click()
    await visible(page.locator('main .page'))
    return page
  }
  const a = await tab(1280, seller, sellerAddress), b = await tab(375, buyer, buyerAddress)
  await button(a, '上架技能').first().click()
  const dlg = a.locator('dialog')
  await dlg.getByLabel('名称').fill(title)
  await dlg.getByLabel('简介').fill('测试网联调文件')
  await dlg.getByLabel('价格（测试 MEC / 份）').fill('0.01')
  await dlg.getByLabel('结算方式').selectOption('me')
  await button(dlg, '从钱包填入地址').click()
  await button(dlg, '直接写').click()
  await dlg.getByLabel('技能内容').fill(contents)
  await button(dlg, '创建待签名版本').click()
  await visible(button(a, '签名上架'))
  assert.equal((await buyer('skills')).items.length, 0)
  await approve(a, '签名上架', true)
  await visible(text(a, '已上链'))
  assert.equal(chain.rows.length, 1)
  const skillUrl = a.url()
  for (const last of ['全额退款', '确认收货，放款给卖家']) {
    await b.goto(skillUrl)
    await visible(button(b, '在 ME 测试网购买'))
    await fits(b)
    await button(b, '从钱包填入地址').click()
    await button(b, '在 ME 测试网购买').click()
    await visible(button(b, '付款托管'))
    const orderUrl = b.url()
    await approve(b, '付款托管')
    await visible(text(b, '托管中'))
    assert.equal(await button(b, '下载文件').count(), 0)
    await a.goto(orderUrl)
    await approve(a, '领取订单')
    await approve(a, '登记交付')
    await visible(text(a, '待验收'))
    await button(b, '刷新链上记录').click()
    await visible(button(b, '下载文件'))
    const [file] = await Promise.all([b.waitForEvent('download'), button(b, '下载文件').click()])
    assert.equal(await readFile(await file.path(), 'utf8'), contents)
    await fits(b)
    await approve(b, last)
    await visible(text(b, last === '全额退款' ? '已退款' : '已完成'))
    assert.equal(await b.locator('.me-timeline li').count(), 5)
    const [receipt] = await Promise.all([b.waitForEvent('download'), button(b, '导出回执').click()])
    const doc = JSON.parse(await readFile(await receipt.path(), 'utf8'))
    assert.deepEqual(await b.locator('.me-timeline a').evaluateAll(links => links.map(a => a.href)), doc.history.map(tx => tx.url))
    assert.equal(doc.history.at(-1).recipient, last === '全额退款' ? buyerAddress : sellerAddress)
    assert.equal(await button(b, '下载文件').count(), last === '全额退款' ? 0 : 1)
  }
  assert.equal(chain.rows.length, 9)
  chain.flags.offline = true
  await button(b, '刷新链上记录').click()
  await visible(b.getByText(/上次保存的状态/))
  assert.equal(await button(b, '下载文件').count(), 0)
  chain.flags.offline = false
  await button(b, 'English').click()
  await visible(text(b, 'Verified transactions'))
  await fits(b)
  await b.goto(origin + '/#/chain')
  await visible(text(b, 'My testnet orders'))
  assert.equal(await b.locator('a[href^="#/order/"]').count(), 2)
  await b.getByLabel('Public ME buyer address').fill(buyerAddress)
  await b.getByLabel('On-chain order ID').fill(chain.rows.at(-1).fields.id)
  await button(b, 'Verify order on ME').click()
  await visible(text(b, 'Buyer confirmed and paid seller'))
  await fits(b)
  assert.deepEqual(errors, [])
})

test('ME browser · a med payment in another window closes the original prompt after inclusion without signing again', { timeout: 45000 }, async t => {
  const chain = fixture()
  const { origin, buyer, seller } = await environment(t, { meNetwork: chain.meNetwork })
  const draft = await seller('skills', { title, summary:'测试网联调文件', price:1, text:contents,
    me:{network:'mechain_400-1',address:sellerAddress,confirmed:true} })
  chain.execute(await seller('skills/'+draft.id+'/me-prepare',{action:'publish',confirmed:true,publicKey}))
  await seller('skills/'+draft.id+'/me-sync')
  const order = await buyer('skills/'+draft.id+'/buy',{price:1,passport:draft.passport,confirmed:true,buyer:buyerAddress})
  const browser=await chromium.launch({channel:'chrome',headless:true})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:390,height:820}})
  const prompts=[]
  page.on('request',r=>{ if (r.url().endsWith('/me-prepare')) prompts.push(r.url()) })
  await page.addInitScript(()=>localStorage.setItem('praxis.language','zh'))
  await page.goto(origin+'/#/order/'+order.id)
  await page.getByLabel('账号名',{exact:true}).fill(buyer.credentials.username)
  await page.getByLabel('密码',{exact:true}).fill(buyer.credentials.password)
  await button(page,'登录').click()
  await button(page,'付款托管').click()
  await visible(page.locator('dialog').getByLabel('med',{exact:true}))
  const unsigned=await buyer('skill-orders/'+order.id+'/me-prepare',{action:'buy',confirmed:true,publicKey})
  chain.execute(unsigned)
  await page.locator('dialog').waitFor({state:'detached',timeout:18000})
  await visible(text(page,'托管中'))
  assert.equal(prompts.length,1)
  assert.equal(chain.rows.length,2)
  assert.equal(await button(page,'付款托管').count(),0)
})
