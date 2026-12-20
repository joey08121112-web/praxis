// The wallet below never touches a chain, a keyring or a real user profile.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { environment } from '../../apps/studio/test/exchange-fixture.mjs'
import { buyerAddress, sellerAddress, callFixture, publicKey } from '../../apps/studio/test/me-file-fixture.mjs'

let chromium
try { ({ chromium } = createRequire(import.meta.url)('playwright')) }
catch {
  const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(root, 'index.js'))('playwright'))
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
const title = '退货复核建议'
const visible = el => el.waitFor({ state: 'visible' })
async function fits(page) {
  const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth,
    ...[...document.querySelectorAll('dialog')].map(d => d.scrollWidth - d.clientWidth)))
  assert(overflow <= 1, 'overflow ' + overflow)
  assert.doesNotMatch(await page.locator('main').innerText(), /undefined|NaN|\[object /)
}

async function setup(t, live, options = {}) {
  const chain = live && callFixture(t)
  const env = await environment(t, { ...(live ? { meCalls: chain.meCalls } : {}), ...options })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const errors = []
  async function tab(user, address, width) {
    const p = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block' })
    p.setDefaultTimeout(9000)
    p.on('pageerror', e => errors.push(e.message))
    p.on('request', req => { if (!req.url().startsWith(env.origin + '/')) errors.push('external request') })
    if (chain) await p.exposeFunction('mockSend', raw => chain.broadcast(Uint8Array.from(raw)))
    await p.addInitScript(({ token, address, publicKey, live }) => {
      localStorage.setItem('praxis.language', 'zh')
      sessionStorage.setItem('praxis.session', token)
      if (!live) return
      window.keplr = {
        async enable(id) { if (id !== 'mechain_400-1') throw Error('unexpected chain') },
        async getKey() { return { bech32Address: address, pubKey: Uint8Array.from(atob(publicKey), c => c.charCodeAt(0)) } },
        async signDirect(id, sender, doc) {
          if (id !== 'mechain_400-1' || sender !== address) throw Error('wrong wallet')
          return { signed: doc, signature: { signature: btoa('x'.repeat(65)) } }
        },
        async sendTx(id, raw) {
          const hash = await window.mockSend([...raw])
          return Uint8Array.from(hash.match(/../g), h => parseInt(h, 16))
        }
      }
    }, { token: user.token, address, publicKey, live })
    await p.goto(env.url)
    await visible(button(p, '和 AI 对话生成技能'))
    await fits(p)
    return p
  }
  const a = await tab(env.seller, sellerAddress, 1280)
  const b = await tab(env.buyer, buyerAddress, 375)
  return { ...env, chain, a, b, errors }
}

async function publish(a, live) {
  await button(a, '或用模板、SKILL.md 上架').click()
  const d = a.locator('dialog')
  await d.getByLabel('公开标题').fill(title)
  await d.getByLabel('公开说明').fill('为电商售后团队选择本笔退货的复核路径。')
  await d.getByLabel('适用限制与例外').fill('仅限普通商品，危险品请单独核实。')
  await d.getByLabel('单次价格').fill('0.35')
  if (live) {
    await d.getByLabel('结算方式').selectOption('me')
    await button(d, '从钱包填入地址').click()
    assert.equal(await d.getByLabel('卖家 ME 公开地址').inputValue(), sellerAddress)
  } else assert.equal(await d.getByLabel('结算方式').locator('option[value="me"]').isDisabled(), true)
  await button(d, '试算并核对').click()
  await visible(d.getByText('逐项核对试算结果'))
  await fits(a)
  const confirm = button(d, live ? '创建待签名版本' : '确认按次上架')
  await confirm.click()
  assert.equal(await d.getByRole('checkbox').count(), 4)
  for (const n of await d.getByRole('checkbox').all()) await n.check()
  await confirm.click()
  await a.waitForURL(u => u.hash.startsWith('#/skill/'))
  await visible(a.getByRole('heading', { name: title, exact: true }))
  await fits(a)
  assert.equal(await button(a, '下载文件').count(), 0)
}

async function purchase(b, live, amount = '120') {
  await visible(b.getByRole('heading', { name: title, exact: true }))
  await visible(button(b, '下载客户端 ZIP'))
  await b.getByLabel('凭证是否齐全').selectOption('yes')
  await b.getByLabel('商品金额（元）').fill(amount)
  if (live) await button(b, '从钱包填入地址').click()
  await b.getByLabel(/我已核对适用范围/).check()
  await fits(b)
  await button(b, live ? '核对 ME 订单' : '确认托管并运行一次').click()
  await b.waitForURL(/#\/order\//)
  await visible(b.getByText(live ? 'ME 链上托管凭证' : '模拟托管凭证', { exact: true }))
  await fits(b)
}

async function approve(p, action) {
  await button(p, action).click()
  const d = p.locator('dialog')
  await visible(button(d, '连接钱包'))
  await button(d, '连接钱包').click()
  await visible(button(d, '签名并广播'))
  await fits(p)
  await button(d, '签名并广播').click()
  await d.waitFor({ state: 'detached' })
}

test('网页按次 · 手机购买、核验、退款、重新购买及结算，订单无源文件下载', { timeout: 90000 }, async t => {
  const { a, b, buyer, seller, url, errors } = await setup(t, false)
  await publish(a, false)
  await b.reload()
  await b.locator('.card.skill').filter({ hasText: title }).click()
  await purchase(b, false)
  await visible(b.getByText(/本次判断建议为「主管复核」/))
  assert.equal(await button(b, '下载文件').count(), 0)
  await button(b, '核验合约').click()
  await visible(b.getByText('上架与执行签名均已核验。'))
  await button(b, '申请退款').click()
  await b.getByLabel('退款原因').fill('不符合我的需求')
  await button(b, '确认退款').click()
  await visible(b.locator('.chip.refunded'))
  assert.doesNotMatch(await b.locator('main').innerText(), /主管复核/)
  await b.goto(a.url())
  await purchase(b, false, '60')
  await visible(b.getByText(/本次判断建议为「进入快速复核」/))
  await button(b, '确认收货，放款给卖家').click()
  await visible(b.locator('.chip.completed'))
  await b.goto(url + '#/mine')
  await visible(b.getByRole('link', { name: '查看结果' }))
  await fits(b)
  await a.goto(url + '#/orders')
  await visible(a.locator('.chip.completed'))
  assert.equal((await seller('skills/mine')).wallet.earned, 35)
  assert.equal((await buyer('skill-orders')).length, 2)
  assert.deepEqual(errors, [])
})

test('网页按次 · 英文手机发布和购买保留原始签名正文', { timeout: 90000 }, async t => {
  const { a, b, errors } = await setup(t, false)
  await a.setViewportSize({ width: 360, height: 820 })
  await button(a, 'English').click()
  // 手机首页只保留 AI 对话主按钮，模板入口在「我的技能」。
  await a.evaluate(() => { location.hash = '#/mine' })
  await button(a, 'List from a template or SKILL.md').click()
  const d = a.locator('dialog')
  await d.getByLabel('Public title').fill('Returns review')
  await d.getByLabel('Public description').fill('Choose a review path for a regular return.')
  await d.getByLabel('Limits and exceptions').fill('Exclude dangerous goods.')
  await d.getByLabel('Price per use').fill('0.40')
  await fits(a)
  await button(d, 'Preview results').click()
  await visible(d.getByText(/Recommendation · Request supervisor review/))
  for (const n of await d.getByRole('checkbox').all()) await n.check()
  await fits(a)
  await button(d, 'Publish per use').click()
  await a.waitForURL(u => u.hash.startsWith('#/skill/'))
  await visible(a.getByRole('heading', { name: 'Returns review', exact: true }))
  await b.goto(a.url())
  await visible(b.getByLabel('凭证是否齐全'))
  await button(b, 'English').click()
  await b.getByLabel('Are the receipts complete?').selectOption('no')
  await b.getByLabel(/I meet the listed conditions/).check()
  await button(b, 'Pay and run once').click()
  await visible(b.getByText('Recommendation · Collect missing receipts'))
  await b.getByText('Original signed text').click()
  await visible(b.getByText('本次判断建议为「补齐凭证」。'))
  await button(b, 'Verify contract').click()
  await visible(b.getByText('Release and execution signatures verified.'))
  await fits(b)
  assert.deepEqual(errors, [])
})

test('网页按次 · 隔离钱包发布、付款、领取、执行、交付、验收与公开查询', { timeout: 90000 }, async t => {
  const { a, b, seller, buyer, url, chain, errors } = await setup(t, true)
  await publish(a, true)
  const listing = a.url()
  const draft = (await seller('skills/mine')).selling[0]
  const request = await seller('skills/' + draft.id + '/me-prepare', { action: 'publish', confirmed: true, publicKey })
  const refused = await a.evaluate(async ({ request, draft }) => {
    const { checkRequest } = await import('/views/me-sign.js')
    checkRequest(request, draft, 'publish')
    const changes = [r => { r.msg.publish.skill.build = 'a'.repeat(64) }, r => { r.msg.publish.certificate = 'b'.repeat(88) },
      r => { r.msg.publish.extra = 'x' }, r => { r.contract = r.sender }]
    return changes.map(change => {
      const r = structuredClone(request)
      change(r)
      r.command = r.command.replace(JSON.stringify(request.msg), JSON.stringify(r.msg))
      try { checkRequest(r, draft, 'publish'); return false } catch { return true }
    })
  }, { request, draft })
  assert(refused.every(Boolean))
  await approve(a, '签名上架')
  await visible(button(a, '签名下架'))
  await b.goto(listing)
  await purchase(b, true)
  await approve(b, '付款托管')
  await visible(b.locator('.chip.escrow'))
  await a.goto(b.url())
  await approve(a, '领取订单')
  await button(a, '执行核准版本').click()
  await visible(button(a, '登记交付'))
  await b.reload()
  await visible(b.locator('.chip.running'))
  assert.doesNotMatch(await b.locator('main').innerText(), /主管复核/)
  await approve(a, '登记交付')
  await b.route('**/api/skill-orders/*/verify', async route => {
    const response = await route.fetch()
    const data = await response.json()
    data.delivery.text = '被替换的正文'
    await route.fulfill({ response, json: data })
  }, { times: 1 })
  await button(b, '刷新链上记录').click()
  await visible(b.getByText(/浏览器未能核对服务签名或正文摘要/))
  assert.equal(await button(b, '确认收货，放款给卖家').count(), 0)
  assert.equal(await button(b, '全额退款').count(), 1)
  assert.doesNotMatch(await b.locator('main').innerText(), /被替换的正文/)
  await button(b, '刷新链上记录').click()
  await visible(b.getByText(/本浏览器已核对输入、结果摘要及两份服务签名/))
  await visible(b.getByText(/本次判断建议为「主管复核」/))
  await approve(b, '确认收货，放款给卖家')
  await visible(b.locator('.chip.completed'))
  await fits(b)
  const o = (await buyer('skill-orders'))[0]
  assert.equal(chain.rows.length, 5)
  await b.goto(url + '#/chain')
  await button(b, '填入按次示例').click()
  assert.equal(await b.getByLabel('订单类型').inputValue(), 'example')
  await b.getByLabel('订单类型').selectOption('skill')
  await b.getByLabel('买家 ME 公开地址').fill(buyerAddress)
  await b.getByLabel('链上订单号').fill(o.me.orderId)
  await button(b, '核验链上订单').click()
  await visible(b.getByText(/上架与执行签名均已核验。链上首单剩余次数 0。套餐余次请在 Praxis 订单内查看。/))
  await fits(b)
  assert.deepEqual(errors, [])
})

test('网页套餐 · 上传私有 SKILL.md，手机购买后复用，刷新只读历史，浏览器拒绝被改过的回执', { timeout: 60000 }, async t => {
  const {a,b,errors,buyer}=await setup(t,false,{fileSales:false,skillModel: async ({task})=>'发货通知：'+task})
  await button(a,'或用模板、SKILL.md 上架').click()
  const d=a.locator('dialog')
  assert.equal(await d.getByLabel('每单使用次数').inputValue(),'1')
  await d.getByLabel('判断方式').selectOption('markdown')
  const original='---\nname: private-ship\n---\n内部编号 PALE-GREEN-429。将买家的信息改写为正式的发货通知。'
  await d.getByLabel('选择 Markdown 文件').setInputFiles({ name:'SKILL.md', mimeType:'text/markdown', buffer:Buffer.from(original) })
  await d.getByLabel('公开的输入要求').fill('本次物流进展')
  await d.getByLabel('私有试运行 1').fill('暂停出库')
  await d.getByLabel('私有试运行 2').fill('恢复出库')
  await d.getByLabel('公开标题').fill('物流进度短讯')
  await d.getByLabel('公开说明').fill('将最新进展写成给客户的简短告知')
  await d.getByLabel('适用限制与例外').fill('不填写个人资料')
  await d.getByLabel('每单使用次数').fill('2')
  await d.getByLabel('套餐总价').fill('0.03')
  assert.equal(await d.getByLabel('私有 SKILL.md 正文').inputValue(),original)
  await button(d,'试算并核对').click()
  await visible(button(d,'确认按次上架'))
  for(const n of await d.getByRole('checkbox').all()) await n.check()
  await button(d,'确认按次上架').click()
  await a.waitForURL(/#\/skill\//)
  await b.goto(a.url())
  await visible(b.getByText('2 次套餐',{exact:true}))
  await b.getByLabel('本次物流进展').fill('首批已发车')
  await b.getByLabel(/我已核对适用范围/).check()
  await fits(b)
  await button(b,'购买套餐并首次使用').click()
  await visible(b.getByText('套餐剩余 1 / 2 次'))
  await b.getByLabel('本次物流进展').fill('第二批明日发出')
  await b.getByLabel(/确认消耗套餐/).check()
  await button(b,'使用 1 次 · 无需付款').click()
  await visible(b.getByText('发货通知：第二批明日发出'))
  await fits(b)
  const id=b.url().split('/').pop()
  const order=await buyer('skill-orders/'+id), history=await buyer('skill-orders/'+id+'/uses')
  const verified=await b.evaluate(async ({order,history})=>{
    const {verifyUses}=await import('/views/me-proof.js')
    const ok=await verifyUses(order,history)
    history.runs[0].result='不同的结果'
    return [ok, await verifyUses(order,history)]
  },{order,history})
  assert.deepEqual(verified,[true,false])
  await b.reload()
  await visible(b.getByText('套餐剩余 0 / 2 次'))
  await visible(b.getByText('发货通知：第二批明日发出'))
  assert.equal(await button(b,'使用 1 次 · 无需付款').count(),0)
  assert.doesNotMatch(await b.locator('main').innerText(),/PALE-GREEN|暂停出库|恢复出库/)
  assert.deepEqual(errors,[])
})
