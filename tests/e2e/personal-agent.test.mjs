import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { sandbox } from '../../apps/studio/scripts/sandbox.mjs'
import { openAccounts, accountDatabase } from '../../apps/inbox/src/accounts.mjs'
import { openStore } from '../../apps/studio/src/store.mjs'
import { openInbox } from '../../apps/inbox/src/drafts.mjs'
import { describeSource } from '../../packages/personal-agent/persome.mjs'
import { discoverPatterns } from '../../packages/personal-agent/patterns.mjs'
import { codexAction } from '../../packages/personal-agent/codex.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) }
catch {
  const g = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(g, 'index.js'))('playwright'))
}
const cards = discoverPatterns([{
  path: 'skills/skill-code-lookup.md', description: 'Verify documentation against source code. SECRET_CONTEXT',
  playbook: '**Evidence**: 2026-04-06 10:11; 2026-04-09 14:00.\n**Confidence**: high'
}], [], Date.parse('2026-04-10T00:00:00Z'))
const shot = async (page, name) => {
  if (process.env.PRAXIS_SHOTS) await page.screenshot({ path: join(process.env.PRAXIS_SHOTS, 'personal-' + name + '.png') })
}
const button = (loc, name) => loc.getByRole('button', { name, exact: true })
const register = async (page, name) => {
  const password = randomUUID()
  await button(page, '注册新账号').click()
  await page.fill('[name=username]', name)
  await page.fill('[name=password]', password)
  await page.fill('[name=repeat]', password)
  const reply = page.waitForResponse(r => r.url().endsWith('/api/auth/me'))
  await button(page, '创建账号并登录').click()
  const { user } = await (await reply).json()
  await page.locator('.welcome').waitFor()
  return user
}

test('首页主动邀请 → 当前页私密采访 → 仅确认后提交 → 撤销 Codex → 换号无残留', async t => {
  let reads = 0
  const env = await sandbox({ seed: false, quiet: true, fixture: false,
    patternSource: async () => { reads++; return cards } })
  t.after(env.close)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 } })
  page.setDefaultTimeout(6500)
  const problems = [], requests = []
  page.on('pageerror', e => problems.push(e.message))
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url())
    if (url.origin !== env.origin) { problems.push('external request'); return route.abort() }
    if (req.method() === 'POST' && !url.pathname.startsWith('/api/auth/'))
      requests.push({ path: url.pathname, data: req.postDataJSON() })
    return route.continue()
  })
  await page.goto(env.url)
  const owner = await register(page, 'synthetic-a')
  assert.equal(reads, 0)
  const accounts = openAccounts(env.inboxData)
  try {
    accounts.bindSource(owner.id, describeSource('persome', { command: '/synthetic/persome', env: { PERSOME_ROOT: env.studioData } }))
  } finally { accounts.close() }
  const drafts = () => {
    const db = openInbox(accountDatabase(env.inboxData, owner.id, 'inbox.sqlite'))
    try { return db.list() } finally { db.close() }
  }
  const docs = () => {
    const db = openStore(accountDatabase(env.studioData, owner.id, 'studio.sqlite'))
    try { return ['memory', 'interview', 'capability', 'agent-reminder'].flatMap(k => db.list(k)) }
    finally { db.close() }
  }
  const cli = args => codexAction(args, undefined, {
    inboxData: env.inboxData, studioData: env.studioData, source: async () => { throw Error('Expected a quiet gate') }
  })
  await page.locator('.welcome .personal-prompt a').click()
  const toggle = page.getByRole('switch', { name: 'Persome 个人记忆' })
  await toggle.click()
  await button(page, '连接本机 Codex').click()
  await button(page, '取消').click()
  assert.equal((await cli(['status'])).status, 'unpaired')
  await button(page, '连接本机 Codex').click()
  await button(page, '确认连接').click()
  await button(page, '断开 Codex').waitFor()
  assert.equal((await cli(['status'])).status, 'ready')
  assert.equal(reads, 0)
  await page.goto(env.url + '#/home')
  const panel = page.locator('.welcome .personal-prompt')
  await panel.getByText(cards[0].question).waitFor()
  assert.equal(reads, 1)
  assert.doesNotMatch(await page.locator('body').innerText(), /SECRET_CONTEXT/)
  assert.equal((await cli(['review', 'verify'])).status, 'quiet')
  await shot(page, 'home')
  const dialog = page.getByRole('dialog', { name: '个人 Agent 私密采访' })
  const answer = dialog.getByLabel('本次回答')
  const start = () => button(panel, '聊一聊').click()
  const respond = async text => { await answer.fill(text); await button(dialog, '继续').click() }
  await start()
  assert.doesNotMatch(await dialog.innerText(), /null|undefined/)
  await button(dialog, '先整理').click()
  await dialog.getByLabel('经验名称').fill('暂定的名称')
  await button(dialog, '回到采访').click()
  assert.equal(await answer.inputValue(), '')
  await respond('案例原文不离开本页，我见到说明和实际行为有差异。')
  await button(dialog, '上一步').click()
  assert.match(await answer.inputValue(), /案例原文/)
  await button(dialog, '继续').click()
  await button(dialog, '我说不清').click()
  const options = dialog.locator('[aria-pressed]')
  await options.nth(0).click()
  await options.nth(1).click()
  assert.equal(await dialog.locator('[aria-pressed=true]').count(), 2)
  await button(dialog, '继续').click()
  await button(dialog, '上一步').click()
  assert.equal(await dialog.locator('[aria-pressed=true]').count(), 2)
  await button(dialog, '以上都不符合，我有其他考虑').click()
  await respond('关键是读到文档里承诺了所有条件都会成立。')
  await button(dialog, '先整理').click()
  assert.equal(await dialog.getByLabel('经验名称').inputValue(), '暂定的名称')
  await button(dialog, '回到采访').click()
  assert.equal(await answer.inputValue(), '')
  await button(dialog, '先整理').click()
  await dialog.getByLabel('适用场景').fill('有明确的接口文档')
  await dialog.getByLabel('例外与停止条件').fill('https://example.invalid/sensitive')
  await button(dialog, '核对最终内容').click()
  await dialog.getByRole('alert').getByText(/例外与停止条件/).waitFor()
  assert.equal(requests.filter(r => r.path.endsWith('/review')).length, 0)
  assert.ok(!JSON.stringify(requests).includes('example.invalid'))
  await dialog.getByLabel('例外与停止条件').fill('放弃的摘要')
  await button(dialog, '核对最终内容').click()
  const save = button(dialog, '存入私有草稿箱')
  await save.waitFor()
  assert.ok(await save.isDisabled())
  page.once('dialog', d => d.accept())
  await button(dialog, '不保存并退出').click()
  assert.equal(drafts().length, 0)
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'mobile')
  await start()
  await answer.waitFor()
  assert.equal(await answer.inputValue(), '')
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  await shot(page, 'question')
  for (const text of [
    '案例原文只在此页，我发现一段接口说明与代码表现不一致。',
    '接口说明承诺了所有输入都成功，实际偶尔出现空值。',
    '如果描述比实现范围宽，就先去找边界分支。',
    '分支条件可以说明文字描述遗漏了哪些情况。',
    '找到判断条件，再用最小输入检查是否进入该分支。',
    '在没有对应版本的实现时先停下来询问。',
    '结果原文只在本页，最后确认是说明遗漏一种情况。',
    '需要根据接口文档做实现选择的场景。'
  ]) await respond(text)
  await dialog.getByLabel('经验名称').fill('范围核对')
  await shot(page, 'editor')
  await button(dialog, '核对最终内容').click()
  await save.waitFor()
  await button(dialog, '返回修改').click()
  await dialog.getByLabel('经验名称').fill('核对接口说明的适用范围')
  await button(dialog, '核对最终内容').click()
  await save.waitFor()
  assert.ok(await save.isDisabled())
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  assert.doesNotMatch(await dialog.innerText(), /案例原文|结果原文|SECRET_CONTEXT/)
  assert.doesNotMatch(JSON.stringify([requests, docs()]), /案例原文|结果原文|放弃的摘要|范围核对|边界分支|SECRET_CONTEXT/)
  assert.equal(drafts().length, 0)
  for (const r of requests.filter(r => r.path.endsWith('/review'))) assert.deepEqual(Object.keys(r.data).sort(), ['digest', 'ticket'])
  assert.equal(requests.filter(r => r.path.endsWith('/save')).length, 0)
  await shot(page, 'confirm')
  await dialog.getByRole('checkbox').check()
  await save.click()
  await panel.getByText('已存为私有草稿。').waitFor()
  assert.equal(requests.filter(r => r.path.endsWith('/save')).length, 1)
  const stored = drafts()
  assert.equal(stored.length, 1)
  assert.equal(stored[0].title, '核对接口说明的适用范围')
  assert.equal(stored[0].examples.length, 0)
  assert.equal(stored[0].check.publicationAllowed, false)
  assert.doesNotMatch(JSON.stringify([stored, docs()]), /案例原文|结果原文|放弃的摘要|SECRET_CONTEXT/)
  await page.setViewportSize({ width: 1320, height: 900 })
  await page.goto(env.url + '#/intel/memory')
  await button(page, '断开 Codex').click()
  await button(page, '断开').click()
  await button(page, '连接本机 Codex').waitFor()
  assert.equal((await cli(['status'])).status, 'unpaired')
  await toggle.click()
  await button(page, '连接本机 Codex').waitFor({ state: 'detached' })
  await page.goto(env.url + '#/home')
  await panel.getByText('管理记忆来源').waitFor()
  await button(page, '退出').click()
  await register(page, 'synthetic-b')
  assert.equal(reads, 1)
  assert.doesNotMatch(await page.locator('body').innerText(), /技术讲解|核对接口说明|SECRET_CONTEXT/)
  assert.deepEqual(problems, [])
})
