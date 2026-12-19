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

async function openDemo(t, questionModel) {
  // 暂时保留端口，避免与沙盒内的 Studio、Inbox 争用。
  const host = '127.0.0.1'
  const reserved = createServer().listen(0, host)
  t.after(() => { if (reserved.listening) reserved.close() })
  await once(reserved, 'listening')
  const port = reserved.address().port
  const demoOrigin = 'http://' + host + ':' + port
  const env = await sandbox({ demoOrigin, quiet: true, fixture: false, seed: false, questionModel })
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
  await button('登录').waitFor()
  assert.equal(await page.locator('#top').isVisible(), false, '登录页不显示空白顶栏')
  await button('注册新账号').click()
  await check('注册')
  const password = randomUUID()
  await page.getByLabel('账号名', { exact: true }).fill('demo-' + randomUUID().slice(0, 12))
  for (const name of ['密码', '确认密码']) await page.getByLabel(name, { exact: true }).fill(password)
  await button('创建并登录').click()
  await page.getByRole('heading', { name: '买别人用实践换来的经验' }).waitFor()
  assert.match(await page.locator('.lead').innerText(), /测试额度模拟托管，订单不上链/)
  await check('首页')
  return { page, button, check, errors }
}

test('Chrome 在线体验版：窄屏注册、上架文字技能、我的技能、和 AI 对话确认字段、编译技能包并上架，每页都有演示说明且不请求本机接口', { timeout: 45000 }, async t => {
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
  assert.match(await page.locator('.file').innerText(), /服务重启后文件会清空/)
  assert.match(await page.locator('.points').innerText(), /退款后无法再次下载/)
  await check('技能详情')
  await page.getByRole('link', { name: '我的技能' }).click()
  await page.getByRole('heading', { name: '我在卖' }).waitFor()
  await check('我的技能')

  // 和 AI 对话生成技能：未配置智谱时按规则提问，结束后逐项确认字段，经编译器生成技能包再上架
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
  await page.getByLabel('适用场景', { exact: true }).waitFor()
  assert.ok(await page.locator('.need-tag').count() > 0, '没聊到的必填字段要标出来')
  await check('确认字段')
  await page.getByLabel('适用场景', { exact: true }).fill('双职工家庭安排一周家务')
  await page.getByLabel('关键信号', { exact: true }).fill('周末是否被大扫除占满\n平时每天能挤出多少时间')
  await page.getByLabel('决策逻辑', { exact: true }).fill('把家务拆成每天十分钟的小任务，周日不再大扫除')
  await page.getByLabel('例外情况', { exact: true }).fill('家里有人生病时先停掉非必要家务')
  await button('确认字段并编译技能包').click()
  const skillPre = page.locator('.skill-doc > pre.md')
  await skillPre.waitFor()
  const skillMd = await skillPre.innerText()
  assert.match(skillMd, /^---\nname: praxis-guide-[a-f0-9]{12}/)
  assert.match(skillMd, /# 作者的判断方法/)
  assert.match(await page.locator('.skill-doc details pre').textContent(), /每天十分钟/, '规则文件保留本人确认的原话')
  await check('技能包')
  await button('上架这个技能包').click()
  assert.match(await dlg.locator('.file').innerText(), /praxis-guide-[a-f0-9]{12}\.zip/)
  assert.equal(await dlg.getByLabel('技能内容').count(), 0, '技能包上架不能再改内容')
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

test('Chrome 智谱追问：保护未发草稿，等待时可以停止，离开对话撤销授权', { timeout: 45000 }, async t => {
  // 模拟一个尚未返回的追问，直接观察浏览器取消是否传到了服务器。没有任何外部调用。
  const calls = []
  const model = Object.assign(async (excerpt, signal) => {
    calls.push({ excerpt, signal })
    await once(signal, 'abort', { signal: AbortSignal.timeout(8000) })
    return '审核这笔退货申请时，最先引起你注意的是什么？'
  }, { engine: 'glm-5.3-flash' })
  const { page, button, errors } = await openDemo(t, model)
  await page.getByRole('link', { name: '我的技能' }).click()
  await button('和 AI 对话生成技能').first().click()
  await page.getByLabel('想沉淀的经验').fill('如何审核申请')
  await button('开始对话').click()
  const input = page.getByLabel('你的回答')
  const answer = '上周我审核一笔退货申请，顾客希望尽快处理小额商品退货。'
  await input.fill(answer)
  await input.press('Enter')
  await page.locator('.msg.ai .say:not(.typing)').nth(1).waitFor()
  const draft = '这是还没有发出的下一条回答。'
  await input.fill(draft)
  await button('开启智谱追问').click()
  assert.equal(await page.locator('dialog').count(), 0)
  assert.equal(await input.inputValue(), draft)
  assert.equal(calls.length, 0)
  await input.fill('')

  async function enable() {
    const index = calls.length
    await button('开启智谱追问').click()
    assert.match(await page.locator('dialog').innerText(), /160 字.*GLM-5\.3-Flash/)
    assert.equal(calls.length, index, '确认前不请求模型')
    await button('本次启用').click()
    await t.waitFor(() => assert.equal(calls.length, index + 1))
    assert.equal(calls[index].excerpt.回答摘录, answer)
    assert.equal(await input.isEditable(), false, '等待期间禁止输入，以免返回结果清空新草稿')
    return calls[index].signal
  }
  const first = await enable()
  await button('关闭智谱追问').click()
  await t.waitFor(() => assert.ok(first.aborted))
  await page.locator('.composer textarea:enabled').waitFor()

  const second = await enable()
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
  await t.waitFor(() => assert.ok(second.aborted))
  await button('开启智谱追问').waitFor()
  await page.locator('.composer textarea:enabled').waitFor()

  const third = await enable()
  await page.getByRole('link', { name: '← 我的技能' }).click()
  await t.waitFor(() => assert.ok(third.aborted))
  await page.getByRole('link', { name: '继续聊' }).click()
  await button('开启智谱追问').waitFor()
  assert.equal(calls.length, 3)
  assert.equal(await page.locator('.msg.ai .layer', { hasText: '智谱追问' }).count(), 0)
  assert.deepEqual(errors.filter(e => !/^请求失败 .*\/question$/.test(e)), [])
})
