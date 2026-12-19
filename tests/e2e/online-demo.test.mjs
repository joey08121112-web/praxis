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

async function openDemo(t) {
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
  page.on('dialog', d => d.accept())
  const button = name => page.getByRole('button', { name, exact: true })
  const check = async title => {
    const text = await page.locator('main').innerText()
    assert.ok(/在线演示.*虚构资料.*可能清空/s.test(text), title + ' 缺少演示数据说明')
    assert.ok(!/只保存在本机|只保存在这台电脑|npm run dev|Codex|Agent 授权/.test(text), title + ' 显示了本机功能')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(overflow <= 1, title + ' 横向溢出 ' + overflow + 'px')
  }
  await page.goto(demoOrigin)
  await button('注册新账号').click()
  await check('注册')
  const password = randomUUID()
  await page.getByLabel('账号名', { exact: true }).fill('demo-' + randomUUID().slice(0, 12))
  for (const name of ['密码', '确认密码']) await page.getByLabel(name, { exact: true }).fill(password)
  await button('创建并登录').click()
  await page.getByRole('heading', { name: '买别人用实践换来的经验' }).waitFor()
  await check('首页')
  return { page, button, check, errors }
}

test('Chrome 在线体验版：窄屏注册、上架文字技能、我的技能、和 AI 对话生成技能并上架，每页都有演示说明且不请求本机接口', { timeout: 45000 }, async t => {
  const { page, button, check, errors } = await openDemo(t)
  await button('上架技能').first().click()
  const dlg = page.locator('dialog')
  await dlg.getByLabel('名称').fill('演示技能')
  await dlg.getByLabel('简介').fill('只用虚构内容的演示技能。')
  await dlg.getByLabel('分类').selectOption('生活')
  await button('直接写').click()
  await dlg.getByLabel('技能内容').fill('# 演示\n\n这是一段虚构的技能内容。')
  await button('上架').click()
  await page.getByRole('heading', { name: '演示技能' }).waitFor()
  await check('首页')
  await page.getByRole('heading', { name: '演示技能' }).click()
  await page.getByRole('heading', { name: '你将获得' }).waitFor()
  await check('技能详情')
  await page.getByRole('link', { name: '我的技能' }).click()
  await page.getByRole('heading', { name: '我在卖' }).waitFor()
  await check('我的技能')

  // 和 AI 对话生成技能：未配置智谱时按规则提问，结束后整理成 SKILL.md，预填上架
  await button('和 AI 对话生成技能').first().click()
  await dlg.getByLabel('想沉淀的经验').fill('怎么安排一周的家务')
  await button('开始对话').click()
  await page.locator('.msg.ai').first().waitFor()
  await check('AI 对话')
  assert.equal(await button('开启智谱追问').count(), 0, '未配置智谱时不显示')
  await page.getByLabel('你的回答').fill('上周末我把家务拆成每天十分钟的小任务，周日不再大扫除。')
  await page.getByLabel('你的回答').press('Enter')
  await page.locator('.msg.ai').nth(1).waitFor()
  await button('结束并生成技能').click()
  await page.locator('pre.md').waitFor()
  assert.match(await page.locator('pre.md').innerText(), /^---\nname: [\s\S]*每天十分钟/)
  await check('技能文档')
  await button('上架这份技能').click()
  assert.match(await dlg.getByLabel('技能内容').inputValue(), /每天十分钟/)
  await dlg.getByLabel('分类').selectOption('生活')
  await button('上架').click()
  await page.getByRole('heading', { name: '我在卖' }).waitFor()
  const selling = page.locator('section', { has: page.getByRole('heading', { name: '我在卖' }) }).locator('.item')
  await selling.nth(1).waitFor()
  assert.equal(await selling.count(), 2)
  assert.equal(await page.getByRole('heading', { name: 'AI 对话草稿' }).count(), 0, '上架后不再出现在草稿里')
  await button('退出').click()
  await button('登录').waitFor()
  assert.deepEqual(errors, [])
})
