#!/usr/bin/env node
// 使用两个独立 Chrome 浏览器上下文和本机 MCP 客户端。只在临时沙盒内使用合成数据。
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { environment, publishExample, rules, grant, problem } from '../apps/studio/test/exchange-fixture.mjs'
import { openBuyer } from '../apps/studio/test/protocol-client.mjs'
import { verifyLocalReceipt } from '../packages/exchange/messages.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch {
  const root = execFileSync('npm',['root','-g'],{ encoding:'utf8' }).trim()
  ;({ chromium } = createRequire(join(root,'index.js'))('playwright'))
}
const check = process.argv.includes('--check')
const cleanup = []
const scope = { after: fn => cleanup.unshift(fn) }
const button = (p,name) => p.getByRole('button',{name,exact:true})
let done
const closed = new Promise(resolve => {done=resolve})
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => done('closed'))

async function enter(browser, credentials, url) {
  const context = await browser.newContext({locale:'zh-CN',serviceWorkers:'block',viewport:{width:1120,height:850}})
  const page = await context.newPage()
  page.on('close',()=>done('closed'))
  await page.goto(url)
  await page.getByLabel('账号名').fill(credentials.username)
  await page.getByLabel('密码',{exact:true}).fill(credentials.password)
  await button(page,'登录').click()
  await page.locator('main .page').waitFor()
  return page
}

async function tryTrade() {
  const { buyer,seller,origin,url } = await environment(scope)
  const item = await publishExample(seller,rules)
  const { token } = await buyer('trade/grants',grant('试用买家 Agent'))
  const agent = await openBuyer(scope,origin,token)
  const [hit] = (await agent('search_market',{ query:'报表' })).items
  const q = await agent('request_quote',{ itemId:hit.id,passport:hit.passport.hash,maxPrice:hit.price,requestId:randomUUID() })
  assert.equal(q.quote.item.id,item.itemId)
  const browser = await chromium.launch({channel:'chrome',headless:check})
  scope.after(() => browser.close())
  const a = await enter(browser,seller.credentials,url)
  await a.goto(url+'#/orders/sold')
  const b = await enter(browser,buyer.credentials,q.confirmUrl)
  await button(b,'核对并下单').click()
  await b.getByLabel('你遇到的问题').fill(problem)
  await b.bringToFront()
  console.log('临时账号 A 已发布，B 的 Agent 已询价。请在 B 窗口核对问题与价格，勾选两项确认，再点击「确认购买」。')
  console.log('保留预填问题可体验自动交付，报价有效期 5 分钟。只使用虚构内容。关闭任一窗口或按 Control + C 即退出并删除临时数据。')
  const timeout = check ? 15_000 : 0
  const bought = b.waitForURL(loc => loc.origin === origin && loc.hash.startsWith('#/order/'),{timeout})
  if (check) {
    await b.getByLabel('同意「试用买家 Agent」').check()
    await b.getByLabel('我已脱敏').check()
    await button(b,'确认购买').click()
  }
  if (await Promise.race([bought,closed]) === 'closed') return
  const orderId = b.url().split('/').pop()
  const path = 'orders/'+orderId
  const order = await buyer(path)
  if (order.taskId !== q.taskId) throw Error('本次报价与订单不同')
  const result = await agent('dispatch_task',{taskId:q.taskId,contextId:q.contextId,orderId,requestId:randomUUID()})
  await Promise.all([a.goto(url+'#/order/'+orderId), b.reload()])
  if (result.integrityChecked) {
    const fetched = await agent('get_task',{taskId:q.taskId})
    assert.equal(fetched.reportHash,result.reportHash)
    console.log('独立卖方 Agent 已交付，买方 Agent 已核验摘要。可点击「核验合约」，然后签收或退款。')
  } else {
    console.log('规则未匹配。请在 A 窗口手动交付，B 窗口刷新订单查看结果，也可直接退款。')
  }
  const terminal = b.waitForResponse(r=>[origin+'/api/'+path+'/accept',origin+'/api/'+path+'/refund'].includes(r.url()) && r.ok(),{timeout})
  if (check) {
    await button(b,'签收').click()
    await button(b,'签收并结算').click()
  }
  if (await Promise.race([terminal,closed]) === 'closed') return
  const receipt = await buyer(path+'/receipt')
  assert(verifyLocalReceipt(receipt))
  assert.deepEqual(receipt,await seller(path+'/receipt'))
  await a.reload()
  console.log('双方的订单凭证一致，Wasm 复验通过。' + (receipt.order.status === 'completed' ? '已放款。' : '已退款。'))
  if (check) await a.getByText('收益已结算',{exact:true}).waitFor()
  else await closed
}

try { await tryTrade() }
catch {
  if (check) { console.error('双窗口验收失败'); process.exitCode=1 }
  else console.error('体验已结束或连接中断。请检查 Node 24+、Chrome 与 Playwright，并在报价有效期内操作。')
} finally {
  for (const close of cleanup) await close()
}
