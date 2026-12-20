#!/usr/bin/env node
// 双窗口体验技能市场：两个临时账号，A 上架技能，B 购买（付款进入合约托管）并下载。只在临时沙盒内使用虚构数据。
// --per-use 走私有判断交易。--check 在无界面临时环境自动验收，不使用任何钱包。
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { environment } from '../apps/studio/test/exchange-fixture.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch {
  const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(root, 'index.js'))('playwright'))
}
const check = process.argv.includes('--check')
const perUse = process.argv.includes('--per-use')
const cleanup = []
const scope = { after: fn => cleanup.unshift(fn) }
const button = (p, name) => p.getByRole('button', { name, exact: true })
let done
const closed = new Promise(resolve => { done = resolve })
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => done('closed'))

async function enter(browser, credentials, url) {
  const context = await browser.newContext({ locale: 'zh-CN', serviceWorkers: 'block', viewport: { width: 1120, height: 850 }, acceptDownloads: true })
  const page = await context.newPage()
  page.on('close', () => done('closed'))
  page.on('dialog', d => d.accept())
  await page.goto(url)
  await button(page, '中文').click()
  await page.getByLabel('账号名', { exact: true }).fill(credentials.username)
  await page.getByLabel('密码', { exact: true }).fill(credentials.password)
  await button(page, '登录').click()
  await page.locator('main .page').waitFor()
  return page
}

async function tryCall(browser, a, seller, buyer, url) {
  const timeout = check ? 15_000 : 0
  const title = '电商退货复核建议'
  await button(a, '或用模板、SKILL.md 上架').click()
  const dialog = a.locator('dialog')
  await dialog.getByLabel('公开标题').fill(title)
  await dialog.getByLabel('公开说明').fill('给一线售后人员使用。收到退货申请后，选择下一步复核方式。')
  await dialog.getByLabel('适用限制与例外').fill('仅适用于普通商品。涉及安全风险或特殊品类时，请先转人工。')
  await dialog.getByLabel('单次价格').fill('0.35')
  await dialog.getByLabel('分类').selectOption('运营增长')
  const b = await enter(browser, buyer.credentials, url)
  await a.bringToFront()
  console.log('两个窗口仅使用临时账号和模拟额度。关闭任一窗口或按 Control + C 退出。')
  console.log('卖家窗口已填入示例。点击「试算并核对」，逐项核准后按次上架。')
  if (check) {
    await button(dialog, '试算并核对').click()
    await button(dialog, '确认按次上架').waitFor()
    for (const n of await dialog.getByRole('checkbox').all()) await n.check()
    await button(dialog, '确认按次上架').click()
  }
  if (await Promise.race([a.waitForURL(current => current.hash.startsWith('#/skill/'), { timeout }), closed]) === 'closed') return
  const listing = (await seller('skills/mine')).selling[0]
  if (!listing.call || listing.me || listing.file) throw Error('请使用模拟按次版本')
  await b.goto(url + '#/skill/' + listing.id)
  await b.bringToFront()
  if (listing.call.kind === 'returns') {
    await b.getByLabel('凭证是否齐全').selectOption('yes')
    await b.getByLabel('商品金额（元）').fill('120')
  }
  console.log('买家窗口已打开商品。核对条件和价格，确认适用后可运行一次，交付后可核验合约。')
  if (check) {
    await b.getByLabel(/我已核对适用范围/).check()
    await button(b, '确认托管并运行一次').click()
  }
  if (await Promise.race([b.locator('.call-result').waitFor({ timeout }), closed]) === 'closed') return
  const o = (await buyer('skill-orders'))[0]
  const evidence = await buyer('skill-orders/' + o.id + '/verify')
  if (!evidence.executionVerified || !evidence.releaseVerified || evidence.state.remaining !== 0) throw Error('回执未核实')
  console.log('本单签名通过核验，剩余次数为 0。卖家窗口可在验收后刷新查看收入。')
  await a.goto(url + '#/mine')
  if (!check) return closed
  await button(b, '核验合约').click()
  await b.getByText('上架与执行签名均已核验。').waitFor()
  await button(b, '确认收货，放款给卖家').click()
  await b.locator('.chip.completed').waitFor()
  if ((await seller('skills/mine')).wallet.earned !== listing.price) throw Error('结算金额不一致')
  console.log('双窗口验收通过。模拟额度已结算，未广播交易。')
}

async function tryMarket() {
  const { buyer, seller, url } = await environment(scope)
  const browser = await chromium.launch({ channel: 'chrome', headless: check })
  scope.after(() => browser.close())
  const a = await enter(browser, seller.credentials, url)
  if (perUse) return tryCall(browser, a, seller, buyer, url)
  // 预填 A 的上架表单，由本人核对后点击「上架」。
  await button(a, '上架技能').first().click()
  const dlg = a.locator('dialog')
  await dlg.getByLabel('名称').fill('需求验证三步法')
  await dlg.getByLabel('简介').fill('用户提新需求时，先看他们现在怎么凑合，再用表格版试一周，最后决定做不做。')
  await dlg.getByLabel('分类').selectOption('产品')
  await button(dlg, '直接写').click()
  await dlg.getByLabel('技能内容').fill('# 需求验证三步法\n\n1. 先访谈三位真正的使用者\n2. 给一个表格版本试一周\n3. 看谁在重复使用，再决定是否开发\n')
  const b = await enter(browser, buyer.credentials, url)
  await a.bringToFront()
  console.log('A 窗口已预填一份虚构技能。核对后点击「上架」，再到 B 窗口刷新市场、打开技能并购买。')
  console.log('关闭任一窗口或按 Control + C 即退出并删除临时数据。')
  const timeout = check ? 15_000 : 0
  const listed = a.getByText('已上架到技能市场').waitFor({ timeout })
  if (check) await button(dlg, '上架').click()
  if (await Promise.race([listed, closed]) === 'closed') return
  if (check) {
    await b.reload()
    await b.getByRole('heading', { name: '需求验证三步法' }).click()
  }
  // 先监听再点击，避免本机响应过快时漏掉下载事件。
  const bought = b.waitForEvent('download', { timeout })
  if (check) await button(b, '立即购买').click()
  if (await Promise.race([bought, closed]) === 'closed') return
  const { selling } = await seller('skills/mine'), { bought: got } = await buyer('skills/mine')
  if (selling[0]?.sales !== 1 || got.length !== 1 || got[0].status !== 'delivered') throw Error('双方记录不一致')
  console.log('B 已购买并下载，付款在合约托管中。B 在订单页「确认收货」后，A 的「我的技能」里才会出现这笔收入。')
  await a.goto(url + '#/mine')
  if (!check) await closed
}

try { await tryMarket() }
catch {
  if (check) { console.error('双窗口验收失败'); process.exitCode = 1 }
  else console.error('体验已结束或连接中断。请检查 Node 24+、Chrome 与 Playwright。')
} finally {
  for (const close of cleanup) await close()
}
