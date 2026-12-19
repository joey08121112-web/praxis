import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { startDemo } from '../../packages/bridge/bridge.mjs'
import { sample, product, example } from '../../apps/inbox/examples/sample.mjs'

const require = createRequire(import.meta.url)
let chromium
try {
  ;({ chromium } = require('playwright'))
} catch {
  const g = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(g, 'index.js'))('playwright'))
}
const fieldDir = resolve(process.env.PRAXIS_FIELD_APP || join(import.meta.dirname, '../../apps/field'))
const { trial } = require(join(fieldDir, 'core.js'))

async function shot(target, name) {
  if (process.env.PRAXIS_SHOTS) {
    await target.screenshot({ path: join(process.env.PRAXIS_SHOTS, name + '.png') })
  }
}

test('MCP 草稿箱 → Field 作者页 → 本地试跑', async t => {
  const demo = await startDemo()
  t.after(async () => { await demo.close() })
  const { inboxUrl, fieldOrigin } = demo
  const inboxOrigin = new URL(inboxUrl).origin
  assert.notEqual(inboxOrigin, fieldOrigin)
  for (const origin of [inboxOrigin, fieldOrigin]) {
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert(![18761, 18762].includes(Number(new URL(origin).port)))
  }
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const ctx = await browser.newContext({ locale: 'zh-CN', serviceWorkers: 'block', viewport: { width: 1360, height: 1000 } })
  ctx.setDefaultTimeout(8000)
  const violations = []
  let trials = 0, exports = 0
  ctx.on('weberror', () => violations.push('页面脚本报错'))
  ctx.on('dialog', async dialog => {
    if (dialog.type() === 'confirm' && dialog.message().startsWith('仅供试跑')) return dialog.accept()
    violations.push('意外的授权对话框')
    await dialog.dismiss()
  })
  // 拒绝所有第三方请求、云端提炼、登记、交易及其他写入。
  await ctx.route('**/*', route => {
    const req = route.request()
    const { origin, pathname } = new URL(req.url())
    const allowed = origin === inboxOrigin ? ['/api/session', '/api/list', '/api/export']
      : origin === fieldOrigin ? ['/hub/login', '/v1/sessions', '/v1/trials'] : null
    if (allowed && (req.method() === 'GET' || (req.method() === 'POST' && allowed.includes(pathname)))) {
      if (pathname === '/v1/trials') trials++
      if (pathname === '/api/export') exports++
      return route.continue()
    }
    violations.push('非预期网络请求')
    return route.abort()
  })
  // 在接收端观察实际传输。只报告是否符合约定，不把意外字段写入测试日志。
  await ctx.addInitScript(origin => {
    if (location.origin !== origin) return
    window.handoffs = []
    window.MessageChannel = class extends MessageChannel {
      constructor() {
        super()
        this.port1.addEventListener('message', e => window.handoffs.push(e.data))
      }
    }
  }, fieldOrigin)
  const received = (field, expected) => field.evaluate(value =>
    window.handoffs.length === 1 &&
    JSON.stringify(window.handoffs[0]) === JSON.stringify(value), expected)
  // 检查后续请求，确保作者凭证和草稿原文未发往 Field 服务。
  const secrets = [sample.source, sample.situation, sample.limits, example.example, example.outcome,
    ...sample.steps, '能可靠去重时最多补试2次。', new URL(inboxUrl).hash.slice(1)]
  ctx.on('request', req => {
    if (new URL(req.url()).origin !== fieldOrigin) return
    const wire = decodeURIComponent(req.url()) + req.postData() + JSON.stringify(req.headers())
    if (secrets.some(s => wire.includes(s))) violations.push('向 Field 发送了私有字段')
  })

  const inbox = await ctx.newPage()
  await inbox.goto(inboxUrl)
  const select = title => inbox.locator('#queue button').filter({ has: inbox.getByText(title, { exact: true }) }).click()
  await select(product.title)
  assert(await inbox.locator('#sendField').isHidden())
  async function openField(title, capture = false) {
    await select(title)
    assert(await inbox.locator('#sendField').isDisabled())
    await inbox.check('#confirm')
    if (capture) await shot(inbox.locator('.export'), '01-inbox')
    const [field] = await Promise.all([inbox.waitForEvent('popup'), inbox.click('#sendField')])
    await field.locator('#name').waitFor()
    assert.equal(new URL(field.url()).origin, fieldOrigin)
    assert(await field.locator('#receiveDraft').isHidden())
    await field.fill('#name', demo.username)
    await field.fill('#password', demo.password)
    await field.click('#enter')
    await field.locator('#receiveDraft').waitFor()
    assert.equal(await field.inputValue('#raw'), '')
    assert.equal(await field.evaluate(() => window.handoffs.length), 0)
    return field
  }

  for (const cap of [1, 2]) await t.test('作者确认四句，补试上限 ' + cap, async () => {
    const title = cap === 1 ? sample.title : await demo.seedSecond()
    if (cap === 2) await inbox.click('#reload')
    const field = await openField(title, cap === 1)
    await field.click('#receiveDraft')
    await field.locator('#fileHint').filter({ hasText: '已接收' }).waitFor()
    await inbox.locator('#status').filter({ hasText: 'Field 已接收四句' }).waitFor()
    assert(await field.locator('#receiveDraft').isHidden())
    assert(!await inbox.isChecked('#confirm'))
    const expected = sample.steps.join('\n').replace('1次', cap + '次') + '\n'
    assert(await received(field, { markdown: expected }))
    assert.equal(await field.inputValue('#raw'), expected)
    const click = name => field.getByRole('button', { name, exact: true }).click()
    await click('选择原句')
    const checks = field.locator('#choose input[type=checkbox]')
    assert.equal(await checks.count(), 4)
    for (const check of await checks.all()) {
      assert(!await check.isChecked())
      await check.check()
    }
    if (cap === 1) await shot(field.locator('#view'), '02-field')
    await click('本地提炼')
    assert.equal(trials, cap - 1)
    const [response] = await Promise.all([
      field.waitForResponse(r => r.url() === fieldOrigin + '/v1/trials'),
      click('确认规则并试跑')
    ])
    const body = response.request().postDataJSON()
    assert.deepEqual(Object.keys(body).sort(), ['confirmed', 'method', 'scope', 'sourceHash', 'sourceRev'])
    assert.equal(body.scope, 'trial_only')
    assert.equal(body.confirmed, true)
    assert.deepEqual(body.method, { template: 'write-timeout-1', withoutDedupe: 'CHECK', dedupeCap: cap })
    assert.equal(response.status(), 201)
    const { passed, results } = await response.json()
    assert.equal(passed, true)
    // Field 接口返回三个探针。用相同上限再跑原件 core.trial 的六种输入组合。
    assert.deepEqual(results.map(x => x.result.action), ['CHECK', 'RETRY', 'STOP'])
    assert.deepEqual(results.map(x => x.result.maxExtra), [0, cap, 0])
    assert(results.every(x => x.result.passed && x.result.observed.writes === 1))
    const cases = trial(body.method.dedupeCap)
    assert.deepEqual(cases.map(x => x.action), ['CHECK', 'CHECK', 'CHECK', 'STOP', 'RETRY', 'RETRY'])
    assert.deepEqual(cases.map(x => x.maxExtra), [0, 0, 0, 0, 1, cap])
    await field.locator('#price').waitFor()
    if (cap === 1) await shot(field.locator('#choose'), '03-trial')
    await field.close()
  })

  await t.test('保留已有手写原文', async () => {
    const field = await openField(sample.title)
    await field.fill('#raw', '这段手写内容需要保留')
    await field.click('#receiveDraft')
    await field.locator('#note.error').filter({ hasText: '已有内容' }).waitFor()
    assert.equal(await field.evaluate(() => window.handoffs.length), 0)
    assert.equal(await field.inputValue('#raw'), '这段手写内容需要保留')
    await field.close()
  })
  await t.test('取消核对后不再导出，备用文件仍可手动下载', async () => {
    const field = await openField(sample.title)
    await inbox.uncheck('#confirm')
    const before = exports
    await field.click('#receiveDraft')
    await field.locator('#receiveDraft:disabled').waitFor()
    await inbox.check('#confirm')
    const [download] = await Promise.all([inbox.waitForEvent('download'), inbox.click('#download')])
    assert(download.suggestedFilename().endsWith('.md'))
    const stream = await download.createReadStream()
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    assert.equal(Buffer.concat(chunks).toString(), sample.steps.join('\n') + '\n')
    assert.equal(exports, before + 1)
    assert.equal(await field.evaluate(() => window.handoffs.length), 0)
    await field.close()
  })
  await t.test('确认后新增案例，拒收旧版本', async () => {
    const field = await openField(sample.title)
    await demo.addEvidence()
    const [response] = await Promise.all([
      inbox.waitForResponse(r => r.url() === inboxOrigin + '/api/export'),
      field.click('#receiveDraft')
    ])
    assert.equal(response.status(), 409)
    await field.locator('#note.error').filter({ hasText: '失效' }).waitFor()
    assert(await received(field, { refused: true }))
    assert.equal(await field.inputValue('#raw'), '')
    await field.close()
  })
  assert.equal(trials, 2)
  assert.equal(exports, 4)
  assert.deepEqual(violations, [])
  const offers = await ctx.request.get(fieldOrigin + '/v1/offers', { maxRedirects: 0 })
  assert.deepEqual((await offers.json()).offers, [])
})
