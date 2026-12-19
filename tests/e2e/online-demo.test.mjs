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

async function openDemo(t, { questionModel, sampleSkills = false, startInChinese = true } = {}) {
  // 暂时保留端口，避免与沙盒内的 Studio、Inbox 争用。
  const host = '127.0.0.1'
  const reserved = createServer().listen(0, host)
  t.after(() => { if (reserved.listening) reserved.close() })
  await once(reserved, 'listening')
  const port = reserved.address().port
  const demoOrigin = 'http://' + host + ':' + port
  const env = await sandbox({ demoOrigin, quiet: true, fixture: false, seed: false, questionModel, sampleSkills })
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
    // 弹窗和通知挂在 main 外，输入框提示也不在 innerText 中。
    const text = await page.evaluate(() => [
      document.title, document.body.innerText,
      ...Array.from(document.querySelectorAll('[placeholder],[title],[aria-label]'), node =>
        [node.getAttribute('placeholder'), node.title, node.getAttribute('aria-label')].join(' '))
    ].join('\n'))
    assert.doesNotMatch(text, /演示|体验版|体验站|体验人数|用来体验|虚构资料|模拟结算|测试密码|数据可能清空|\b(?:this|online) demo\b/i, title + ' 出现旧提示')
    assert.ok(!/只保存在本机|只保存在这台电脑|npm run dev|Codex|Agent 授权/.test(text), title + ' 显示了本机功能')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(overflow <= 1, title + ' 横向溢出 ' + overflow + 'px')
  }
  const register = async () => {
    await button('登录').waitFor()
    assert.equal(await page.locator('#top').isVisible(), false, '登录页不显示空白顶栏')
    await check('登录')
    await button('注册新账号').click()
    await check('注册')
    const password = randomUUID()
    await page.getByLabel('账号名', { exact: true }).fill('member-' + randomUUID().slice(0, 12))
    for (const name of ['密码', '确认密码']) await page.getByLabel(name, { exact: true }).fill(password)
    await button('创建并登录').click()
    await page.getByRole('heading', { name: '买别人用实践换来的经验' }).waitFor()
    assert.doesNotMatch(await page.locator('.hero').innerText(), /测试额度|模拟托管|不上链|清空|重启/)
    await check('首页')
  }
  await page.goto(demoOrigin)
  if (startInChinese) {
    await button('中文').click()
    await register()
  }
  return { page, button, check, errors, register }
}

test('Chrome 网站：手机端上架文字和 AI 技能包，桌面端购买、查单与断网重试，各入口不显示演示提示', { timeout: 45000 }, async t => {
  const { page, button, check, errors, register } = await openDemo(t)
  await button('上架技能').first().click()
  const dlg = page.locator('dialog')
  await check('上架窗口')
  await dlg.getByLabel('名称').fill('收纳清单')
  await dlg.getByLabel('简介').fill('每周整理房间的步骤。')
  await dlg.getByLabel('分类').selectOption('生活')
  await button('直接写').click()
  await dlg.getByLabel('技能内容').fill('# 收纳清单\n\n先整理衣柜，再整理书桌。')
  await button('上架').click()
  await page.getByRole('heading', { name: '收纳清单' }).waitFor()
  assert.equal(await page.locator('.skill .tag', { hasText: '示例' }).count(), 0, '用户上架的技能不标示例')
  await check('首页')
  await page.getByRole('heading', { name: '收纳清单' }).click()
  await page.getByRole('heading', { name: '你将获得' }).waitFor()
  assert.match(await page.locator('.file').innerText(), /服务重启后文件会清空/)
  assert.match(await page.locator('.points').innerText(), /退款后无法再次下载/)
  assert.match(await page.locator('.points').innerText(), /测试额度模拟托管，订单不上链，不涉及真实资金/)
  await check('技能详情')
  await page.locator('.byline').click()
  await page.locator('.profile').waitFor()
  await check('卖家主页')
  await page.getByRole('link', { name: '我的技能' }).click()
  await page.getByRole('heading', { name: '我在卖' }).waitFor()
  await check('我的技能')

  // 和 AI 对话生成技能：不弹窗，直接进入对话；AI 接住回答；结束后在对话里总结、补齐、确认，再编译技能包上架。没有表单。
  await button('和 AI 对话生成技能').first().click()
  await page.waitForURL(/#\/create\/new$/)
  assert.equal(await dlg.count(), 0, '不再弹出开始对话的窗口')
  await page.getByText('最近一次让你觉得「这件事我有把握」的判断，是什么事？').waitFor()
  await check('AI 对话')
  assert.equal(await page.locator('.consent').count(), 0, '未配置智谱时不显示智谱选项')
  const reply = async text => {
    const count = await page.locator('.msg.ai').count()
    await page.getByLabel('你的回答').fill(text)
    await page.getByLabel('你的回答').press('Enter')
    await page.locator('.msg.ai').nth(count).waitFor()
    await page.locator('.typing').waitFor({ state: 'detached' })
  }
  await reply('上周末我把家务拆成每天十分钟的小任务，周日不再大扫除。')
  await page.waitForURL(/#\/create\/[a-f0-9-]{36}$/)
  assert.match(await page.locator('.msg.ai').last().innerText(), /你提到「.+」，我记在「真实案例」里。/)
  await reply('我最先看周末是不是被大扫除占满了')
  assert.match(await page.locator('.msg.ai').last().innerText(), /我记在「关键信号」里。/)
  await button('结束并整理').click()
  await page.getByText('看看我理解得对不对').waitFor()
  assert.equal(await page.locator('textarea[aria-label="适用场景"], .fields-form').count(), 0, '没有字段表单')
  await check('对话里的总结')
  assert.ok(await button('就是这样，生成技能包').isDisabled(), '缺必填项时不能编译')
  // AI 依次追问缺少的必填项，回答直接记进去
  for (const [label, text] of [['适用场景', '双职工家庭安排一周家务'], ['决策逻辑', '把家务拆成每天十分钟的小任务，周日不再大扫除'], ['例外情况', '家里有人生病时先停掉非必要家务']]) {
    await page.getByText('还差「' + label + '」').waitFor()
    await reply(text)
  }
  await page.getByText('如果这样没问题').waitFor()
  // 没有指定项时，AI 问这句话放在哪一项
  await reply('平时每天能挤出多少时间')
  await page.getByText('这句话放在哪一项？').waitFor()
  await page.locator('.say .opt', { hasText: '关键信号' }).click()
  await page.locator('.sum-item', { hasText: '关键信号' }).getByText('平时每天能挤出多少时间').waitFor()
  await page.getByRole('button', { name: '删掉这条：平时每天能挤出多少时间' }).click()
  await page.getByText('好，这条从「关键信号」里删掉了。').waitFor()
  assert.equal(await page.locator('.sum-item').getByText('平时每天能挤出多少时间').count(), 0)
  await button('就是这样，生成技能包').click()
  await page.getByText('技能包编译好了。').waitFor()
  await page.getByText('查看 SKILL.md').click()
  const skillMd = await page.locator('.skill-doc details pre').first().innerText()
  assert.match(skillMd, /^---\nname: praxis-guide-[a-f0-9]{12}/)
  assert.match(skillMd, /# 作者的判断方法/)
  assert.match(await page.locator('.skill-doc details pre').nth(1).textContent(), /每天十分钟/, '规则文件保留本人确认的原话')
  await check('技能包')
  await button('上架这个技能包').click()
  await check('技能包上架窗口')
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

  // 桌面端买家检查订单及合约，避免移动端隐藏的文案遗漏。
  await page.setViewportSize({ width: 1280, height: 900 })
  await register()
  await page.getByRole('heading', { name: '收纳清单' }).click()
  await Promise.all([page.waitForEvent('download'), button('立即购买').click()])
  await page.getByRole('heading', { name: '模拟托管凭证' }).waitFor()
  assert.match(await page.locator('.kv').innerText(), /服务器模拟执行，未广播/)
  await check('订单详情')
  await page.getByRole('link', { name: '订单', exact: true }).click()
  await page.getByRole('heading', { name: '我买的' }).waitFor()
  await check('订单列表')
  await page.getByRole('link', { name: /ME 测试网合约/ }).click()
  await page.getByRole('heading', { name: '链上托管合约' }).waitFor()
  assert.match(await page.locator('main').innerText(), /不会广播到测试网/)
  await check('合约页')
  assert.deepEqual(errors, [])

  await page.route('**/api/skills', route => route.abort(), { times: 1 })
  await page.getByRole('link', { name: '技能市场', exact: true }).click()
  await button('重试').waitFor()
  await check('断网提示')
  await button('重试').click()
  await page.getByRole('heading', { name: '收纳清单' }).waitFor()
  assert.deepEqual(errors, ['请求失败 /api/skills'])
})

test('Chrome 有预置技能时保留示例标识，购买后可识别卖家和退款，页面无演示横幅', { timeout: 45000 }, async t => {
  const { page, button, check, errors } = await openDemo(t, { sampleSkills: true })
  const sellers = page.locator('.sellers .seller')
  const skills = page.locator('.grid .skill')
  for (const cards of [sellers, skills]) {
    assert.ok(await cards.count() > 0)
    assert.equal(await cards.locator('.tag', { hasText: '示例' }).count(), await cards.count())
    assert.equal(await cards.locator('.title,.who-name', { hasText: /·示例/ }).count(), 0, '同一张卡片不重复显示示例后缀')
  }
  await sellers.first().click()
  await page.locator('.profile').waitFor()
  assert.match(await page.locator('.profile h1').innerText(), /·示例$/)
  await check('示例卖家主页')
  await skills.first().click()
  await button('立即购买').waitFor()
  assert.match(await page.locator('.byline').innerText(), /·示例/)
  await check('示例技能详情')
  await Promise.all([page.waitForEvent('download'), button('立即购买').click()])
  await button('申请退款').waitFor()
  assert.match(await page.locator('main').innerText(), /·示例/)
  await check('示例订单')
  await button('申请退款').click()
  await check('退款弹窗')
  await button('确认退款').click()
  await page.locator('.chip', { hasText: '已退款' }).waitFor()
  assert.equal(await button('下载文件').count(), 0)
  await check('退款后订单')
  assert.deepEqual(errors, [])
})

test('Chrome 智谱对话：对话里默认勾选并说明发送内容，智谱写出整句回应；等待时取消勾选会停止请求，离开对话也会停止', { timeout: 45000 }, async t => {
  // 模拟模型：第一次立即给出回应，之后一直等到浏览器取消。没有任何外部调用。
  const calls = []
  const model = Object.assign(async (excerpt, signal) => {
    calls.push({ excerpt, signal })
    if (calls.length === 1) return '你提到小额商品退货。审核这笔退货申请时，最先引起你注意的是什么？'
    await once(signal, 'abort', { signal: AbortSignal.timeout(8000) })
    return null
  }, { engine: 'glm-5.3-flash' })
  const { page, button, check, errors } = await openDemo(t, { questionModel: model })
  await page.getByRole('link', { name: '我的技能' }).click()
  await button('和 AI 对话生成技能').first().click()
  const consent = page.getByRole('checkbox', { name: /用智谱 AI 让对话更自然/ })
  await consent.waitFor()
  assert.equal(await consent.isChecked(), true, '默认勾选')
  assert.match(await page.locator('.consent').innerText(), /上一条回答的前 300 字和本轮提问目标发给智谱 GLM-5\.3-Flash/)
  await check('智谱对话')
  const input = page.getByLabel('你的回答')
  const send = async text => {
    await page.locator('.composer textarea:enabled').waitFor()
    await input.fill(text)
    await input.press('Enter')
  }

  const answer = '上周我审核一笔退货申请，顾客希望尽快处理小额商品退货。'
  await send(answer)
  await page.getByText('你提到小额商品退货。审核这笔退货申请时，最先引起你注意的是什么？').waitFor()
  assert.equal(calls[0].excerpt.回答摘录, answer)
  assert.equal(await page.locator('.msg.ai .layer', { hasText: '智谱' }).count(), 1)

  // 等待时取消勾选：请求被取消，保留规则回应
  await send('我最先看的是订单金额和有没有开箱照片')
  await t.waitFor(() => assert.equal(calls.length, 2))
  assert.equal(await input.isEditable(), false, '等待期间禁止输入')
  await consent.uncheck()
  await t.waitFor(() => assert.ok(calls[1].signal.aborted))
  await page.getByText('我记在「关键信号」里。').waitFor()
  await send('金额小于两百并且照片清楚就走快速通道，否则交给主管复核')
  await page.getByText('我记在「决策逻辑」里。').waitFor()
  assert.equal(calls.length, 2, '取消勾选后不再请求')

  // 重新勾选后离开对话：请求被取消
  await consent.check()
  await send('因为小额退货占了大部分，主管只需要看少数大额的')
  await t.waitFor(() => assert.equal(calls.length, 3))
  await page.getByRole('link', { name: '← 我的技能' }).click()
  await t.waitFor(() => assert.ok(calls[2].signal.aborted))
  assert.deepEqual(errors.filter(e => !/^请求失败 .*\/question$/.test(e)), [])
})

test('Chrome 英文首访、保留表单和筛选、跨语言订单与英文技能包', { timeout: 45000 }, async t => {
  // Even a Chinese browser starts in English until the visitor chooses a language.
  const { page, button, check, errors } = await openDemo(t, { sampleSkills: true, startInChinese: false })
  const link = name => page.getByRole('link', { name, exact: true })
  const english = async title => {
    await check(title)
    assert.equal(await page.locator('html').getAttribute('lang'), 'en-US')
    const text = await page.evaluate(() => [
      document.title, document.body.innerText.replace('中文', ''),
      ...[...document.querySelectorAll('[placeholder],[title],[aria-label]')].map(el =>
        [el.getAttribute('placeholder'), el.title, el.getAttribute('aria-label')].join(' '))
    ].join('\n'))
    assert.doesNotMatch(text, /\p{Script=Han}|undefined|NaN/u, title)
  }
  await button('Sign in').waitFor()
  await english('Sign in')
  await button('Create an account').click()
  const name = 'member-' + randomUUID().slice(0, 12)
  const password = randomUUID()
  await page.getByLabel('Username').fill(name)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await button('中文').press('Enter')
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
  assert.equal(await page.getByLabel('账号名').inputValue(), name)
  await button('English').click()
  await page.getByLabel('Confirm password').fill(password + 'x')
  await button('Create account and sign in').click()
  await page.getByText('Passwords don’t match.').waitFor()
  await page.getByLabel('Confirm password').fill(password)
  await button('Create account and sign in').click()
  const cards = page.locator('.grid .skill')
  await cards.nth(11).waitFor()
  await english('Marketplace')
  for (const width of [320, 375, 731, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await check('Marketplace ' + width)
  }
  await page.getByLabel('Search skills').fill('onboarding')
  await page.getByRole('button', { name: /^Design/ }).click()
  await button('Lowest price').click()
  assert.equal(await cards.count(), 1)
  await button('中文').click()
  assert.equal(await page.getByLabel('搜索技能').inputValue(), 'onboarding')
  assert.equal(await page.locator('.seg [aria-pressed=true]').innerText(), '价格低')
  assert.match(await page.locator('.chips [aria-pressed=true]').innerText(), /设计/)
  assert.equal(await cards.count(), 1)
  await cards.first().click()
  await button('立即购买').waitFor()
  const url = page.url()
  await page.reload()
  await button('立即购买').waitFor()
  await button('English').click()
  await button('Buy now').waitFor()
  assert.equal(page.url(), url)
  await english('Skill')
  await page.locator('.byline').click()
  await page.locator('.profile').waitFor()
  await english('Seller')
  await page.getByRole('heading', { name: /onboarding/i }).click()
  await Promise.all([page.waitForEvent('download'), button('Buy now').click()])
  await button('Request refund').waitFor()
  await english('Order')
  await button('Verify contract').click()
  await page.locator('.verified').waitFor()
  await english('Verification')
  await link('My skills').click()
  await page.locator('.item', { hasText: /onboarding/i }).waitFor()
  await english('Purchases')
  await link('Orders').click()
  await page.locator('a.item').waitFor()
  await english('Orders')
  await page.locator('a.item').click()
  await button('Request refund').click()
  await english('Refund')
  await button('Confirm refund').click()
  await page.locator('.chip', { hasText: 'Refunded' }).waitFor()
  await english('Refunded')
  await link('ME Testnet').click()
  await page.getByRole('heading', { name: 'Testnet escrow contract' }).waitFor()
  await english('Testnet')
  await link('My skills').click()
  await button('Draft a skill with AI').first().click()
  const input = page.getByLabel('Your answer')
  const opening = 'Our support team was getting duplicate reports every Friday.'
  await input.fill(opening)
  await button('中文').click()
  await button('English').click()
  assert.equal(await input.inputValue(), opening)
  await input.press('Enter')
  await page.getByText(/What did you notice first/).waitFor()
  const answer = async text => {
    await input.fill(text)
    await input.press('Enter')
    await page.locator('.typing').waitFor({ state: 'detached' })
    await page.locator('.msg.me').getByText(text, { exact: true }).waitFor()
  }
  await answer('Repeated entries in the same hour')
  await button('Finish & review').click()
  await button('Build skill package').waitFor()
  for (const text of ['Triage of duplicate support tickets.', 'Compare timestamps and report IDs.', 'Handle security incidents separately.']) await answer(text)
  await button('Build skill package').click()
  await button('List this package').waitFor()
  await english('Skill package')
  await button('List this package').click()
  await english('Listing form')
  await page.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Engineering' })
  await button('Publish').click()
  await page.getByRole('heading', { name: 'My listings' }).waitFor()
  await page.locator('.item', { hasText: 'Engineering' }).waitFor()
  await english('My listings')
  await button('Sign out').click()
  await button('Sign in').waitFor()
  assert.deepEqual(errors, [])
})
