import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { sandbox } from '../../apps/studio/scripts/sandbox.mjs'
import { register } from '../../apps/studio/test/exchange-fixture.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch {
  const base = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(base, 'index.js'))('playwright'))
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
const visible = locator => locator.waitFor({ state: 'visible' })
const shots = process.env.PRAXIS_SKILL_SHOTS
async function check(page, name) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 1, name + ' 横向滚动 ' + overflow)
  assert.doesNotMatch(await page.locator('main').innerText(), /undefined|NaN|页面没有打开|\[object /)
  if (shots) {
    await page.locator('.toast').first().waitFor({ state: 'detached' })
    await page.screenshot({ path: join(shots, name + '.png'), fullPage: true, animations: 'disabled' })
  }
}

test('浏览器 · 完整采访到私有试用，边界、补问、下载、重开、改版和撤回', { timeout: 200000 }, async t => {
  const model = process.env.PRAXIS_SKILL_TEST_MLX === '1'
  const env = await sandbox({ quiet: true, seed: false, fixture: false, localInterview: model })
  t.after(env.close)
  if (model) assert.ok(env.localInterview, '本机模型未就绪，请先按开发指南准备本机追问器')
  // 长时推理回归使用 Playwright 的独立无头浏览器，常规回归保持与原有套件相同的 Chrome。
  const browser = await chromium.launch({ channel: model ? undefined : 'chrome', headless: true })
  t.after(() => browser.close())
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1350, height: 900 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  const errors = []
  page.setDefaultTimeout(model ? 26000 : 8000)
  const questions = []
  page.on('response', async r => {
    if (r.url().endsWith('/question')) {
      questions.push((await r.json()).changed)
      if (model) t.diagnostic('第 ' + questions.length + ' 轮本机提问耗时 ' + Math.round(r.request().timing().responseStart) + ' ms')
    }
  })
  page.on('pageerror', e => errors.push(e.name + ' ' + e.message.slice(0, 90)))
  page.on('request', r => { if (!r.url().startsWith(env.origin + '/') && !r.url().startsWith('blob:' + env.origin + '/')) errors.push('外部请求') })
  const pass = randomUUID()
  await page.goto(env.url)
  await button(page, '注册新账号').click()
  await page.getByLabel('账号名').fill('synthetic-skills')
  await page.getByLabel('密码', { exact: true }).fill(pass)
  await page.getByLabel('确认密码').fill(pass)
  await button(page, '创建账号并登录').click()
  await visible(page.locator('[data-title="首页"]'))
  await page.getByRole('link', { name: '我的能力', exact: true }).filter({ visible: true }).click()
  await visible(page.locator('[data-title="创建能力"]'))
  await page.locator('main .starter textarea').fill('上周我审核一笔退货申请，顾客提出小额商品退货，请求尽快处理。')
  await button(page, '开始聊').click()
  await page.waitForURL('**/#/interview/*', { timeout: 5000 })
  await visible(page.locator('main .iv, main .empty').first())
  assert.equal(await page.locator('main .empty').count(), 0, await page.locator('main').innerText())
  if (model) {
    await check(page, 'model-before')
    await button(page, '开启本机 AI 追问').click()
    await button(page, '本次启用').click()
    await visible(page.getByText('本机 AI 追问', { exact: true }))
  }
  const answers = [
    '先核对凭证是否齐全，再核对商品金额的整数元数值',
    '凭证不全时补齐凭证。凭证齐全且金额不超过100元时进入快速复核。超过上限则主管复核。',
    '小额快速复核可以缩短等候时间，大额需要主管控制风险。',
    '先说明复核通道，再向申请人说明下一步需要准备的材料。',
    '如果涉及商品安全事故，立即转交负责人核实。',
    '测试结果代号 SYNTHETIC-OUTCOME，已经完成演练。',
    '用于电商退货申请的复核分流，只提供建议，不执行退款。'
  ]
  for (const [i, answer] of answers.entries()) {
    const input = page.getByLabel('你的回答')
    await input.fill(answer)
    if (i === 2) await check(page, 'interview')
    await button(page, '发送').click()
  }
  await visible(button(page, '符合我的想法'))
  if (model) {
    t.diagnostic('本机 AI 追问采用 ' + questions.filter(Boolean).length + ' / ' + questions.length)
    assert.equal(questions.length, 7)
    assert.ok(questions.some(Boolean))
  } else assert.equal(questions.length, 0)
  await check(page, 'extraction')
  if (shots) {
    await button(page, '符合我的想法').scrollIntoViewIfNeeded()
    await check(page, 'review')
  }
  await button(page, '符合我的想法').click()
  await visible(button(page, '一键生成并试用'))
  const cap = page.url()
  await check(page, 'confirmed')
  await button(page, '一键生成并试用').click()
  await visible(button(page, '运行试用'))
  const skill = page.url()
  await check(page, 'trial')
  const output = page.locator('.skill-result')
  async function run(name, heading) {
    await button(page, name).click()
    await visible(output.getByRole('heading', { name: heading, exact: true }))
  }
  await run('刚好 100元', '进入快速复核')
  assert.match(await output.innerText(), /100元 ≤ 100元/)
  await run('超过上限', '主管复核')
  await check(page, 'over-limit')
  await run('凭证未知', '还需要确认凭证是否齐全')
  await run('遇到例外', '暂停常规判断，按例外处理')
  assert.match(await output.innerText(), /商品安全事故/)
  await page.getByText('从一句话填入条件', { exact: true }).click()
  const typed = '凭证齐全，商品金额为 ８８ 元'
  const requests = []
  page.on('request', request => { if (request.postData()?.includes(typed)) requests.push(request.url()) })
  const note = page.getByLabel('新的情况')
  await note.fill(typed)
  await button(page, '填入条件').click()
  assert.equal(await page.getByLabel('商品金额（元）').inputValue(), '88')
  await run('运行试用', '先确认适用范围')
  await button(page, '适用').click()
  await button(page, '没有').click()
  await run('运行试用', '进入快速复核')
  await note.fill('不确定凭证齐全，商品金额为 88 元')
  await button(page, '填入条件').click()
  assert.equal(await page.getByLabel('商品金额（元）').inputValue(), '')
  assert.doesNotMatch(await output.innerText(), /快速复核/)
  assert.deepEqual(requests, [])
  await button(page, '清空').click()
  await button(page, '适用').click()
  await button(page, '没有').click()
  await button(page, '齐全').click()
  await page.getByLabel('商品金额（元）').fill('106')
  await run('运行试用', '主管复核')
  await page.getByLabel('商品金额（元）').fill('66')
  assert.doesNotMatch(await output.innerText(), /主管复核/)
  await run('运行试用', '进入快速复核')
  await page.getByText('SKILL.md', { exact: true }).click()
  await visible(page.locator('pre').first())
  assert.doesNotMatch(await page.locator('.skill-package').innerText(), /SYNTHETIC-OUTCOME|上周我审核/)
  await button(page, '下载 Skill 包').click()
  const download = page.waitForEvent('download')
  await button(page, '确认下载').click()
  const saved = await download
  assert.match(saved.suggestedFilename(), /^praxis-returns-[a-f0-9]{12}\.zip$/)
  const bytes = execFileSync('unzip', ['-p', await saved.path()], { encoding: 'utf8' })
  assert.match(bytes, /"limit": 100/)
  assert.doesNotMatch(bytes, /SYNTHETIC-OUTCOME|上周我审核|缩短等候时间|synthetic-skills/)
  if (shots) await saved.saveAs(join(shots, 'synthetic.zip'))
  await page.reload()
  await visible(button(page, '运行试用'))
  await page.setViewportSize({ width: 375, height: 812 })
  await run('凭证未知', '还需要确认凭证是否齐全')
  await check(page, 'mobile-trial')
  await page.getByRole('link', { name: '调整生成范围' }).click()
  await visible(page.getByLabel('包含个人理由'))
  await page.getByLabel('包含个人理由').check()
  await visible(button(page, '确认替换并试用'))
  await check(page, 'mobile-review')
  await button(page, '确认替换并试用').click()
  await visible(page.getByText(/仅自己使用 · 第 2 版/))
  await page.getByRole('link', { name: '个人 Skill', exact: true }).filter({ visible: true }).click()
  await visible(page.getByRole('link', { name: '试用', exact: true }))
  await check(page, 'mobile-library')
  await page.getByRole('link', { name: '试用', exact: true }).click()
  await visible(button(page, '运行试用'))
  assert.equal(page.url(), skill)
  await page.goto(cap)
  await visible(page.getByRole('link', { name: '试用个人 Skill' }))
  await page.getByTitle('修改决策逻辑').click()
  await page.getByLabel('决策逻辑', { exact: true }).fill(answers[1].replace('100', '120'))
  await button(page, '保存').click()
  await visible(page.getByText(/需重新生成/))
  await check(page, 'mobile-stale')
  await button(page, '一键生成并试用').click()
  await run('刚好 120元', '进入快速复核')
  await button(page, '撤回 Skill').click()
  await button(page, '确认撤回').click()
  await visible(page.getByRole('heading', { name: '核对生成范围' }))
  assert.equal(await button(page, '运行试用').count(), 0)
  await page.goto(cap)
  await visible(button(page, '开始校准'))
  await button(page, '开始校准').click()
  const dialog = page.locator('dialog')
  assert.match(await dialog.locator('textarea').first().inputValue(), /商品金额120元/)
  assert.match(await dialog.locator('.predict').innerText(), /进入快速复核/)
  await dialog.locator('textarea').first().fill('自填反馈，商品需要优先检查材料。')
  assert.ok(await button(dialog, '一致，我也会这样判断').isDisabled())
  await button(dialog, '重新推演').click()
  await button(dialog, '一致，我也会这样判断').click()
  await button(dialog, '记录校准结果').click()
  await visible(page.getByText(/手写反馈 · 自填反馈/))
  assert.match(await page.locator('main').innerText(), /已一致 0 \/ 2/)
  assert.deepEqual(errors, [])
})

test('浏览器 · 采访随时停止推理，需求判断的两种试用方式和另一会话撤回', { timeout: 55000 }, async t => {
  const start = Promise.withResolvers(), stop = Promise.withResolvers()
  const questionModel = (_payload, signal) => new Promise(resolve => {
    start.resolve()
    signal.addEventListener('abort', () => { stop.resolve(); resolve(null) }, { once: true })
  })
  const env = await sandbox({ quiet: true, seed: false, fixture: false, questionModel })
  const owner = await register(env.origin)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(async () => { await browser.close(); await env.close() })
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 860 } })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', e => errors.push(e.name + ' ' + e.message.slice(0, 60)))
  await page.goto(env.url)
  await page.getByLabel('账号名').fill(owner.credentials.username)
  await page.getByLabel('密码', { exact: true }).fill(owner.credentials.password)
  await button(page, '登录').click()
  await visible(page.locator('[data-title="首页"]'))
  await page.locator('main .starter textarea').fill('销售希望开发报表导出功能，我想先确认大家实际使用报表的过程。')
  await button(page, '开始聊').click()
  await button(page, '开启本机 AI 追问').click()
  await button(page, '本次启用').click()
  await start.promise
  await button(page, '追问中 · 停止').click()
  await stop.promise
  await visible(button(page, '开启本机 AI 追问'))
  for (const answer of [
    '看重复手工操作记录。也看有没有用户明确愿意试用。',
    '我会先核对用户记录，再结合开发成本决定下一步。',
    '希望根据实际操作评估工作量，避免只有口头上的需求。',
    '约一次观察，记录用户需要导出哪些内容。',
    '涉及合同或者安全的需求交给负责人核查。',
    '这是一次产品设计演练，先收到了两条改进意见。',
    '在小团队讨论新需求值不值得投入时使用。'
  ]) {
    await page.getByLabel('你的回答').fill(answer)
    await button(page, '发送').click()
  }
  await button(page, '符合我的想法').click()
  await visible(button(page, '一键生成并试用'))
  const id = page.url().split('/').at(-1)
  await button(page, '一键生成并试用').click()
  const result = page.locator('.skill-result')
  await button(page, '少一项信号').click()
  assert.equal(await page.locator('main h1').innerText(), '需求是否值得投入的判断')
  await visible(result.getByText('还需核实 1 项信息'))
  assert.match(await result.innerText(), /重复手工操作记录/)
  await page.getByLabel('看重复手工操作记录').check()
  await button(page, '运行试用').click()
  await visible(result.getByText('按你的方法判断'))
  assert.match(await result.innerText(), /开发成本/)
  await check(page, 'guide')
  await page.getByRole('link', { name: '查看原能力' }).click()
  await page.getByTitle('修改决策逻辑').click()
  await page.getByLabel('决策逻辑', { exact: true }).fill('有重复手工操作记录就先做样品，否则先访谈。\n用户意愿不影响我的选择。')
  await button(page, '保存').click()
  await button(page, '一键生成并试用').click()
  await button(page, '条件成立').click()
  await visible(result.getByRole('heading', { name: '先做样品' }))
  await button(page, '条件不成立').click()
  await visible(result.getByRole('heading', { name: '先访谈' }))
  assert.doesNotMatch(await result.innerText(), /。。/)
  await check(page, 'choice')
  const s = 'capabilities/' + id + '/skill'
  const { versionId } = await owner(s)
  await owner(s + '/revoke', { confirmed: true, versionId })
  await button(page, '运行试用').click()
  await visible(page.getByRole('heading', { name: '核对生成范围' }))
  assert.equal(await page.locator('.skill-result, .skill-package').count(), 0)
  assert.deepEqual(errors, [])
})
