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

async function openDemo(t, { questionModel, sampleSkills = false } = {}) {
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
    assert.doesNotMatch(text, /演示|体验版|体验人数|用来体验|虚构资料|模拟结算|测试密码|数据可能清空/, title + ' 出现旧提示')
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
  await register()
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

  // 和 AI 对话生成技能：未配置智谱时按规则提问，结束后逐项确认字段，经编译器生成技能包再上架
  await button('和 AI 对话生成技能').first().click()
  await check('开始对话窗口')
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

test('Chrome 智谱追问：保护未发草稿，等待时可以停止，离开对话撤销授权', { timeout: 45000 }, async t => {
  // 模拟一个尚未返回的追问，直接观察浏览器取消是否传到了服务器。没有任何外部调用。
  const calls = []
  const model = Object.assign(async (excerpt, signal) => {
    calls.push({ excerpt, signal })
    await once(signal, 'abort', { signal: AbortSignal.timeout(8000) })
    return '审核这笔退货申请时，最先引起你注意的是什么？'
  }, { engine: 'glm-5.3-flash' })
  const { page, button, check, errors } = await openDemo(t, { questionModel: model })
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
    await check('智谱追问授权')
    assert.match(await page.locator('dialog').innerText(), /上一条回答的前 160 字.*提问目标.*智谱 GLM-5\.3-Flash.*仅本次对话有效/)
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
