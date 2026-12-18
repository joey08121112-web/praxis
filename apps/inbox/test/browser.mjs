import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { sample, example, product, productCase } from '../examples/sample.mjs'
import { setup } from './harness.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
test('浏览器 · 需作者确认、下载内容与预览一致、反馈可查、窄屏无横向溢出', async t => {
  const { connect, base, key } = await setup(t)
  const { data } = await connect()
  const general = await data('create_draft', product)
  await data('add_evidence', { ...productCase, draftId: general.draftId })
  const { draftId } = await data('create_draft', sample)
  await data('add_evidence', { ...example, draftId })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1220, height: 980 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/#' + key('author'))
  await page.locator('#title').waitFor()
  assert.equal(page.url(), base + '/')
  assert.equal(await page.locator('#title').textContent(), sample.title)
  assert(await page.locator('#download').isDisabled())
  if (process.env.PRAXIS_SCREEN) await page.screenshot({ path: process.env.PRAXIS_SCREEN, fullPage: true })
  await page.check('#confirm')
  const event = page.waitForEvent('download')
  await page.click('#download')
  const file = await event
  assert.equal(readFileSync(await file.path(), 'utf8'), sample.steps.join('\n') + '\n')
  assert.deepEqual((await data('get_feedback', { draftId })).feedback, [])
  await page.click('summary')
  await page.selectOption('#note', 'checked')
  await page.click('#share')
  await page.getByText(/已分享 ·/).waitFor()
  assert.equal((await data('get_feedback', { draftId })).feedback.length, 1)
  await page.locator('nav button').filter({ hasText: product.title }).click()
  assert(await page.locator('#download').isHidden())
  assert.equal(await page.locator('#title').textContent(), product.title)
  await page.setViewportSize({ width: 375, height: 800 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.reload()
  await page.locator('#title').waitFor()
  assert(await page.locator('#download').isDisabled())
  assert.deepEqual(errors, [])
})
