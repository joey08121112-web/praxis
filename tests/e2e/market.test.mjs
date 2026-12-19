// 技能市场浏览器回归：桌面卖家上架（文件与文字），手机买家浏览、筛选、购买进入合约托管并下载，
// 核验合约、导出回执、确认收货后卖家才入账、退款、链上记录页、下架，以及同一标签页退出换号不残留。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { environment } from '../../apps/studio/test/exchange-fixture.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch {
  const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(root, 'index.js'))('playwright'))
}

const MD = '# 需求验证三步法\n\n1. 先访谈三位真正的使用者\n2. 给一个表格版本试一周\n3. 看谁在重复使用，再决定是否开发\n'
const button = (page, name) => page.getByRole('button', { name, exact: true })
const visible = locator => locator.waitFor({ state: 'visible' })

async function enter(page, credentials, url) {
  await page.goto(url)
  await visible(page.locator('.login'))
  if (await page.locator('html').getAttribute('lang') !== 'zh-CN') await button(page, '中文').click()
  await page.getByLabel('账号名', { exact: true }).fill(credentials.username)
  await page.getByLabel('密码', { exact: true }).fill(credentials.password)
  await button(page, '登录').click()
  await visible(page.locator('main .page'))
}
async function check(page, name) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 1, name + ' 横向溢出 ' + overflow + 'px')
  assert.doesNotMatch(await page.locator('main').innerText(), /undefined|NaN|\[object /, name)
}
async function list(page, { title, summary, category, price }, content) {
  await button(page, '上架技能').first().click()
  const dlg = page.locator('dialog')
  await dlg.getByLabel('名称').fill(title)
  await dlg.getByLabel('简介').fill(summary)
  await dlg.getByLabel('分类').selectOption(category)
  await dlg.getByLabel('价格（测试 MEC / 份）').fill(price)
  if (content.file) {
    const input = dlg.getByLabel('技能文件')
    await input.setInputFiles({ ...content.file, name: '旧版本.md' })
    await input.setInputFiles({ ...content.file, name: '空文件.md', buffer: Buffer.alloc(0) })
    await visible(page.getByText('请选择非空且不超过 5 MB 的文件'))
    await button(dlg, '上架').click()
    await visible(page.getByText('请选择一个文件'))
    assert.equal(await dlg.getByText('旧版本.md').count(), 0, '无效选择不能继续发布旧文件')
    await input.setInputFiles(content.file)
  } else {
    await button(dlg, '直接写').click()
    await dlg.getByLabel('技能内容').fill(content.text)
  }
  await button(dlg, '上架').click()
  // 连续上架时前一条通知可能还在显示，用本次商品名确认刷新已经完成。
  await dlg.waitFor({ state: 'detached' })
  await visible(page.getByText('已上架到技能市场').last())
  await visible(page.getByRole('heading', { name: title, exact: true }))
}

test('桌面卖家上架，手机买家购买进入合约托管，核验、回执、验收放款、退款、链上记录、下架，换号无残留', { timeout: 60000 }, async t => {
  const { seller, buyer, origin, url } = await environment(t)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const errors = []
  async function tab(width) {
    const ctx = await browser.newContext({ locale: 'zh-CN', viewport: { width, height: 880 }, serviceWorkers: 'block', acceptDownloads: true })
    const page = await ctx.newPage()
    page.setDefaultTimeout(7500)
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', req => { if (!req.url().startsWith(origin + '/')) errors.push('跨域请求 ' + req.url()) })
    page.on('dialog', d => d.accept())
    return page
  }
  const a = await tab(1280), b = await tab(375)

  // 卖家：空市场 → 上传 Markdown 文件、直接写一份文字技能
  await enter(a, seller.credentials, url)
  await visible(a.getByText('还没有卖家上架技能'))
  await list(a, { title: '需求验证三步法', summary: '用户提新需求时，先验证再开发，省下无效迭代。', category: '产品', price: '1.20' },
    { file: { name: '需求验证三步法.md', mimeType: 'text/markdown', buffer: Buffer.from(MD) } })
  await list(a, { title: '线上故障复盘清单', summary: '故障后 24 小时内要回答的 9 个问题。', category: '工程', price: '0.80' },
    { text: '# 故障复盘\n\n先写时间线，再找根因，最后定改进项。' })
  await visible(a.getByRole('heading', { name: '线上故障复盘清单' }))
  await check(a, '卖家首页')

  // 买家（手机宽度）：首页看到卖家与技能，分类筛选，打开详情购买并下载
  await enter(b, buyer.credentials, url)
  await visible(b.getByRole('heading', { name: '热门卖家' }))
  await visible(b.locator('.sellers').getByText(seller.credentials.username))
  await check(b, '买家首页')
  await b.locator('.chips').getByRole('button', { name: /^工程/ }).click()
  assert.equal(await b.locator('.grid .skill').count(), 1)
  assert.equal(await b.getByRole('heading', { name: '热门卖家' }).count(), 0, '筛选时隐藏热门卖家')
  await b.locator('.chips').getByRole('button', { name: /^全部/ }).click()
  await b.getByRole('heading', { name: '需求验证三步法' }).click()
  await visible(b.getByRole('heading', { name: '你将获得' }))
  await check(b, '技能详情')
  const [download] = await Promise.all([b.waitForEvent('download'), button(b, '立即购买').click()])
  assert.equal(download.suggestedFilename(), '需求验证三步法.md')
  assert.equal(await readFile(await download.path(), 'utf8'), MD)
  // 购买后进入订单：付款托管、文件已交付、待验收；本机重放合约并导出回执
  await visible(b.getByRole('heading', { name: '合约记录' }))
  assert.match(await b.locator('main .chip').first().innerText(), /待验收/)
  await check(b, '订单详情')
  await button(b, '核验合约').click()
  await visible(b.getByText('合约重放一致'))
  assert.match(await b.locator('.steps').innerText(), /publish[\s\S]*buy[\s\S]*claim[\s\S]*deliver/)
  assert.match(await b.locator('.verified').innerText(), /code 199/)
  const [receipt] = await Promise.all([b.waitForEvent('download'), button(b, '导出回执').click()])
  const doc = JSON.parse(await readFile(await receipt.path(), 'utf8'))
  assert.equal(doc.order.status, 'delivered')
  assert.equal(doc.terms.execution, 'file')
  assert.ok(doc.reportSalt && doc.contract, '回执含重放所需的盐和合约状态')
  await b.getByRole('link', { name: '需求验证三步法' }).click()
  await visible(button(b, '下载文件'))
  assert.match(await b.locator('.order-state').innerText(), /待验收/)
  await b.getByRole('link', { name: /查看卖家主页/ }).click()
  await visible(b.getByRole('heading', { name: seller.credentials.username, exact: true }))
  assert.equal(await b.locator('.grid .skill').count(), 2)
  await check(b, '卖家主页')
  await b.getByRole('link', { name: '我的技能' }).click()
  await visible(b.locator('.item').getByText('需求验证三步法', { exact: true }))
  assert.match(await b.locator('.stats').innerText(), /8\.80[\s\S]*1\.20\s*托管中/)
  await check(b, '买家我的技能')

  // 卖家：验收前只是待结算；订单页看到卖出的单子
  await a.getByRole('link', { name: '我的技能' }).click()
  await visible(a.getByRole('heading', { name: '我在卖' }))
  assert.match(await a.locator('.stats').innerText(), /1\.20\s*待结算[\s\S]*0\.00\s*已结算收入/)
  await a.getByRole('link', { name: '订单', exact: true }).click()
  await visible(a.getByRole('heading', { name: '我卖的' }))
  const sold = a.locator('.item', { hasText: '需求验证三步法' })
  assert.match(await sold.innerText(), /买家[\s\S]*待验收/)

  // 买家确认收货，合约放款，卖家收入入账
  await b.locator('.item', { hasText: '需求验证三步法' }).getByRole('link').click()
  await button(b, '确认收货，放款给卖家').click()
  await visible(b.locator('main .chip', { hasText: '已完成' }))
  assert.match(await b.locator('.timeline').innerText(), /确认收货/)
  await a.getByRole('link', { name: '我的技能' }).click()
  await visible(a.getByRole('heading', { name: '我在卖' }))
  assert.match(await a.locator('.stats').innerText(), /0\.00\s*待结算[\s\S]*1\.20\s*已结算收入/)

  // 链上记录：测试网 code 199、本机 Wasm 一致、9 笔测试网交易
  await a.getByRole('link', { name: /ME 测试网合约/ }).click()
  await visible(a.getByRole('heading', { name: '链上托管合约' }))
  assert.match(await a.locator('.stats').innerText(), /199[\s\S]*一致/)
  assert.equal(await a.locator('section .list .item').count(), 9)
  await check(a, '链上记录')

  // 卖家下架后买家市场看不到，已购仍可下载
  await a.getByRole('link', { name: '我的技能' }).click()
  await visible(a.getByRole('heading', { name: '我在卖' }))
  const row = a.locator('.item', { hasText: '需求验证三步法' })
  assert.match(await row.innerText(), /已售 1/)
  await button(row, '下架').click()
  await visible(row.getByText('已下架'))
  await b.goto(url + '#/')
  await b.reload()
  await visible(b.getByRole('heading', { name: '线上故障复盘清单' }))
  assert.equal(await b.getByRole('heading', { name: '需求验证三步法' }).count(), 0)
  await b.goto(url + '#/mine')
  const again = b.locator('.item', { hasText: '需求验证三步法' })
  const [second] = await Promise.all([b.waitForEvent('download'), button(again, '下载').click()])
  assert.equal(second.suggestedFilename(), '需求验证三步法.md')

  // 退款：买第二份，验收期内申请退款，合约全额退回，可以重新购买
  await b.getByRole('link', { name: '技能市场' }).click()
  await visible(b.getByRole('heading', { name: '热门卖家' }))
  await b.getByRole('heading', { name: '线上故障复盘清单' }).click()
  // 买入已完成而第一次自动下载失败，仍应进入原订单并支持直接重试。
  await b.route('**/api/skills/*/file', route => route.abort(), { times: 1 })
  await button(b, '立即购买').click()
  await visible(b.getByText(/订单已创建，自动下载失败/))
  await visible(b.getByRole('heading', { name: '合约记录' }))
  const [retry] = await Promise.all([b.waitForEvent('download'), button(b, '下载文件').click()])
  assert.equal(retry.suggestedFilename(), '线上故障复盘清单.md')
  await button(b, '申请退款').click()
  await b.locator('dialog').getByLabel('退款原因').fill('和我的场景不符')
  await button(b.locator('dialog'), '确认退款').click()
  await visible(b.locator('main .chip', { hasText: '已退款' }))
  assert.match(await b.locator('.timeline').innerText(), /退回[\s\S]*\+0\.80/)
  await b.getByRole('link', { name: '线上故障复盘清单' }).click()
  await visible(button(b, '立即购买'))
  await b.getByRole('link', { name: '我的技能' }).click()
  await visible(b.getByRole('heading', { name: '我买到的' }))
  assert.match(await b.locator('.stats').innerText(), /8\.80[\s\S]*0\.00\s*托管中/)

  // 同一标签页退出后换卖家登录，不残留买家的购买记录
  await button(b, '退出').click()
  await visible(button(b, '登录'))
  assert.equal(await b.evaluate(() => sessionStorage.length), 0)
  await enter(b, seller.credentials, url)
  await b.goto(url + '#/mine')
  await visible(b.getByRole('heading', { name: '我在卖' }))
  assert.match(await b.locator('.top').textContent(), new RegExp(seller.credentials.username), '窄屏隐藏但仍是当前账号')
  await visible(b.getByText('还没有购买技能'))
  assert.deepEqual(errors, [])
})
