#!/usr/bin/env node
// 双窗口体验技能市场：两个临时账号，A 上架技能，B 购买（付款进入合约托管）并下载。只在临时沙盒内使用虚构数据。
// --check：无界面自动走完一遍，用于验收。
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

async function tryMarket() {
  const { buyer, seller, url } = await environment(scope)
  const browser = await chromium.launch({ channel: 'chrome', headless: check })
  scope.after(() => browser.close())
  const a = await enter(browser, seller.credentials, url)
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
