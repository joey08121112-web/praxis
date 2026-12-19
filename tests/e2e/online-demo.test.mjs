import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { sandbox } from '../../apps/studio/scripts/sandbox.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch {
  const global = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(global, 'index.js'))('playwright'))
}

test('Chrome 在线体验版：窄屏注册、首页、市场及隐私设置只使用演示入口', { timeout: 45000 }, async t => {
  // 暂时保留端口，避免与沙盒内的 Studio、Inbox 争用。
  const host = '127.0.0.1'
  const reserved = createServer().listen(0, host)
  t.after(() => { if (reserved.listening) reserved.close() })
  await once(reserved, 'listening')
  const port = reserved.address().port
  const demoOrigin = 'http://' + host + ':' + port
  const env = await sandbox({ demoOrigin, quiet: true, fixture: false, seed: false })
  t.after(env.close)
  reserved.close()
  await once(reserved, 'close')
  env.demo.listen(port, host)
  await once(env.demo, 'listening')

  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block', viewport: { width: 375, height: 812 } })
  page.setDefaultTimeout(8000)
  const errors = []
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const local = /^\/api\/(personal|links|mcp|trade|integrations)(\/|$)/.test(url.pathname)
    return url.origin === demoOrigin && !local ? route.continue() : route.abort()
  })
  page.on('pageerror', e => errors.push(e.name))
  page.on('requestfailed', req => errors.push('请求失败 ' + new URL(req.url()).pathname))
  page.on('response', res => { if (res.status() >= 400) errors.push(res.status() + ' ' + new URL(res.url()).pathname) })

  const button = name => page.getByRole('button', { name, exact: true })
  const check = async title => {
    if (title !== '注册') await page.locator('[data-title="' + title + '"]').waitFor()
    const text = await page.locator('main').innerText()
    if (title !== '发现能力') assert.ok(/虚构资料.*暂存在服务器.*可能清空/s.test(text), title + ' 缺少演示数据说明')
    assert.ok(!/只保存在本机|只保存在这台电脑|npm run dev|连接本机 Codex|Agent 授权/.test(text), title + ' 显示了本机功能')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(overflow <= 1, title + ' 横向溢出 ' + overflow + 'px')
  }
  await page.goto(demoOrigin)
  await button('注册新账号').click()
  await check('注册')
  const password = randomUUID()
  await page.getByLabel('账号名', { exact: true }).fill('demo-' + randomUUID().slice(0, 12))
  for (const name of ['密码', '确认密码']) await page.getByLabel(name, { exact: true }).fill(password)
  await button('创建账号并登录').click()
  await check('首页')
  await page.getByRole('link', { name: '逛能力市场' }).click()
  await check('发现能力')
  await page.locator('main a[href="#/market/item/sample-sales"]').waitFor()
  await page.locator('#tabbar a[href="#/me/wallet"]').click()
  await page.getByRole('link', { name: '隐私设置', exact: true }).click()
  await check('隐私设置')
  await button('退出登录').click()
  await button('登录').waitFor()
  assert.deepEqual(errors, [])
})
