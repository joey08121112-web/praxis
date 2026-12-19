import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { sandbox } from '../../apps/studio/scripts/sandbox.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch {
  const global = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(global, 'index.js'))('playwright'))
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const visible = locator => locator.waitFor({ state: 'visible' })
const label = (page, name) => page.getByLabel(name, { exact: true })
const at = (page, title) => visible(page.locator('[data-title="' + title + '"]'))
async function fit(page, name) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert.ok(width <= 1, name + ' 横向溢出 ' + width + 'px')
}
async function enter(page, person, register) {
  await visible(button(page, '登录'))
  if (register) await button(page, '注册新账号').click()
  await label(page, '账号名').fill(person.name)
  await label(page, '密码').fill(person.password)
  if (register) await label(page, '确认密码').fill(person.password)
  await button(page, register ? '创建账号并登录' : '登录').click()
  await at(page, '首页')
  assert.equal(page.url().split('#')[1], '/home')
  assert.equal(await page.evaluate(() => localStorage.length), 0)
}

test('Chrome 双账号实测，桌面和窄屏分别注册、记忆采访、审核、授权、退出与换号', { timeout: 70000 }, async t => {
  const env = await sandbox({ quiet: true, seed: false, fixture: false })
  t.after(env.close)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const errors = []
  const people = [
    { name: 'synthetic-desktop', password: randomUUID(), note: '甲队测试记忆，决定前先做访谈。', agent: '测试助手甲', width: 1330 },
    { name: 'synthetic-mobile', password: randomUUID(), note: '乙队测试记忆，发布前先做回归。', agent: '测试助手乙', width: 375 }
  ]
  const pages = await Promise.all(people.map(async (person, index) => {
    const context = await browser.newContext({ locale: 'zh-CN', serviceWorkers: 'block', viewport: { width: person.width, height: 840 } })
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror', error => errors.push(error.name + ' ' + error.message.slice(0, 100)))
    await page.goto(env.url)
    await visible(button(page, '登录'))
    await fit(page, '登录')
    if (process.env.PRAXIS_ACCOUNT_SHOTS) await page.screenshot({ path: join(process.env.PRAXIS_ACCOUNT_SHOTS, 'login-' + index + '.png') })
    await enter(page, person, true)
    await page.goto(env.url + '#/intel/memory')
    await at(page, '我的记忆')
    await label(page, '记忆内容').fill(person.note)
    await button(page, '保存到我的记忆').click()
    await visible(button(page, '开始采访'))
    assert.equal(await page.getByText(people[1 - index].note).count(), 0)
    await fit(page, '我的记忆')
    if (process.env.PRAXIS_ACCOUNT_SHOTS) await page.screenshot({ path: join(process.env.PRAXIS_ACCOUNT_SHOTS, 'notes-' + index + '.png') })
    await button(page, '开始采访').click()
    await visible(button(page, '结束并整理'))
    await button(page, '结束并整理').click()
    await button(page.locator('dialog'), '结束并整理').click()
    await visible(button(page, '符合我的想法'))
    assert.doesNotMatch(await page.locator('main').innerText(), /undefined/)
    await button(page, '符合我的想法').click()
    await page.waitForURL('**/#/capability/*')
    person.cap = page.url()
    await visible(page.locator('main .page h1').first())
    await page.goto(env.url + '#/me/agent')
    await at(page, 'Agent 授权')
    await label(page, 'Agent 名称').fill(person.agent)
    await button(page, '保存名称').click()
    await visible(page.getByText('Agent 名称已保存'))
    await label(page, '客户端名称').fill('测试客户端')
    await button(page, '新建授权').click()
    await button(page, '确认授权').click()
    await visible(label(page, 'MCP 令牌'))
    assert.ok(await label(page, 'MCP 令牌').evaluate(e => /^mcp_[a-f0-9]{64}$/.test(e.textContent)))
    await button(page.locator('dialog'), '关闭').click()
    await visible(button(page, '撤销'))
    assert.equal(await label(page, 'MCP 令牌').count(), 0)
    await fit(page, 'Agent 授权')
    if (process.env.PRAXIS_ACCOUNT_SHOTS) await page.screenshot({ path: join(process.env.PRAXIS_ACCOUNT_SHOTS, 'agent-' + index + '.png') })
    return page
  }))
  assert.notEqual(people[0].cap, people[1].cap)
  const [a, b] = pages
  await button(a, '撤销').click()
  await button(a, '确认撤销').click()
  await visible(a.getByText(/已撤销/))
  await b.reload()
  await visible(button(b, '撤销'))
  assert.equal(await label(b, 'Agent 名称').inputValue(), people[1].agent)
  await b.goto(people[0].cap)
  await visible(b.getByText('能力不存在'))
  assert.ok(!(await b.locator('main').innerText()).includes(people[0].note))
  await a.goto(env.url + '#/me/privacy')
  await button(a, '退出登录').click()
  await visible(button(a, '登录'))
  assert.equal(await a.evaluate(() => sessionStorage.getItem('praxis.session')), null)
  await enter(a, people[1], false)
  await a.goto(env.url + '#/intel/memory')
  await visible(a.getByText(people[1].note, { exact: false }))
  assert.equal(await a.getByText(people[0].note, { exact: false }).count(), 0)
  await b.goto(env.url + '#/me/privacy')
  await fit(b, '隐私设置')
  await button(b, '修改密码').click()
  const next = randomUUID()
  await label(b, '当前密码').fill(people[1].password)
  await label(b, '新密码（12–128 位）').fill(next)
  await label(b, '确认新密码').fill(next)
  await button(b, '确认修改并退出').click()
  await visible(button(b, '登录'))
  await a.reload()
  await visible(button(a, '登录'))
  await enter(b, { ...people[1], password: next }, false)
  await b.goto(env.url + '#/me/agent')
  await visible(b.getByText(/已撤销/))
  assert.deepEqual(errors, [])
})
