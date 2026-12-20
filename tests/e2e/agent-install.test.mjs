// Full handoff from the ZIP downloaded by Chrome to a temporary device. No real profile or wallet.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { environment } from '../../apps/studio/test/exchange-fixture.mjs'
import { exampleClient, unpackClient } from '../../apps/studio/test/agent-install-fixture.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) }
catch {
  const base = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(base, 'index.js'))('playwright'))
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
async function fits(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  assert.doesNotMatch(await page.locator('main').innerText(), /undefined|NaN|\[object /)
}

test('Download ZIP, pair on sign-in, pay once, review result in Chrome and authorize one local claim', { timeout: 60000 }, async t => {
  const { origin, seller, buyer } = await environment(t)
  const x = await exampleClient(seller)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const errors = []
  async function open(url, width) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block', acceptDownloads: true })
    page.setDefaultTimeout(10000)
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', req => { if (!req.url().startsWith(origin + '/')) errors.push('unexpected network request') })
    await page.addInitScript(() => localStorage.setItem('praxis.language', 'zh'))
    await page.goto(url)
    await page.locator('#username').fill(buyer.credentials.username)
    await page.locator('#password').fill(buyer.credentials.password)
    await page.locator('.login [type=submit]').click()
    await page.locator('.tabs').waitFor()
    return page
  }
  const market = await open(origin + '/', 1280)
  await market.getByRole('link').filter({ hasText: x.title }).first().click()
  await market.locator('.agent-install summary').click()
  await fits(market)
  const [download] = await Promise.all([market.waitForEvent('download'), button(market, '下载客户端 ZIP').click()])
  const data = (await readFile(await download.path())).toString('base64')
  const pkg = { name: download.suggestedFilename(), data }
  const device = unpackClient(t, pkg), clone = unpackClient(t, pkg)
  await device.run(null, 'install', 'both')
  const r = await device.suggest('.agents', { gate: true, value: 75 })
  const page = await open(r.approvalUrl, 360)
  await page.locator('#agent-code').waitFor()
  await fits(page)
  assert.equal(page.url(), r.approvalUrl)
  await page.locator('#agent-code').fill(r.pairingCode === '00000000' ? '00000001' : '00000000')
  await button(page, '核对技能和价格').click()
  await page.getByText(/配对码有误/).waitFor()
  await page.locator('#agent-code').fill(r.pairingCode)
  await button(page, '核对技能和价格').click()
  await page.getByText(/已连接 ·/).waitFor()
  await fits(page)
  assert.equal((await buyer('skill-orders')).length, 0)
  assert.equal((await device.run('.agents', 'result', r.id)).status, 'pending')
  assert.equal(await page.locator('.call-form select').inputValue(), 'yes')
  assert.equal(await page.locator('.call-form input[type=number]').inputValue(), '75')
  assert.equal(await page.locator('.call-form input[type=checkbox]').isChecked(), false)
  assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('praxis.agent.request')).suggestion), undefined)
  await page.locator('.call-form input[type=number]').fill('60')
  await page.locator('.call-form input[type=checkbox]').check()
  await button(page, '确认托管并运行一次').click()
  await page.locator('.call-result').waitFor()
  await fits(page)
  assert.equal((await device.run('.agents', 'result', r.id)).status, 'pending')
  const [o] = await buyer('skill-orders')
  assert.equal(o.escrow.remaining, 0)
  assert.equal(o.status, 'delivered')
  assert.match(await page.locator('.agent-install h2').innerText(), new RegExp(r.id.slice(0, 8).toUpperCase()))
  await button(page, '确认发送本次结果').click()
  await page.getByText(/已授权。/).waitFor()
  await fits(page)
  await assert.rejects(clone.run(null, 'result', r.id), /No local ticket/)
  const result = await device.run('.agents', 'result', r.id)
  assert.deepEqual(result, { status: 'ready', report: o.delivery.hash, result: o.delivery.text, inputAdjusted: true })
  assert.equal((await buyer('skill-orders')).length, 1)
  await button(page, '断开连接').click()
  await page.locator('.agent-install').waitFor({ state: 'detached' })
  await page.locator('.call-result').waitFor()
  assert.deepEqual(errors, [])
})
