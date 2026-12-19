// 文件技能：上传（文件或文字）、市场可见，经 Praxis 按次交易合约托管购买、验收放款、退款、期满结算，
// 回执可离线重放合约，下载权限与下架（retire）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verifyLocalReceipt } from '../../../packages/exchange/messages.mjs'
import { WASM_SHA256 } from '../../../packages/exchange/local-vm.mjs'
import { environment } from './exchange-fixture.mjs'

const pdf = Buffer.from('%PDF-1.4\n% 示例技能文件\n').toString('base64')
const listing = (extra = {}) => ({ title: '退货复核流程', summary: '小额退货快速复核、大额主管复核的判断方法。', price: 120, category: '运营增长', file: { name: '退货复核.pdf', data: pdf }, ...extra })

test('上架登记合约，买家托管购买后下载并验收放款，回执可离线重放；下架后已购仍可下载', async t => {
  const { seller: a, buyer: b, third: c } = await environment(t)
  const skill = await a('skills', listing())
  assert.equal(skill.mine, true)
  assert.equal(skill.category, '运营增长')
  assert.match(skill.passport, /^[0-9a-f]{64}$/)
  assert.match(skill.file.sha256, /^[0-9a-f]{64}$/)
  const note = await a('skills', { title: '需求验证笔记', summary: '先看用户现在怎么解决问题。', price: 50, text: '# 需求验证\n\n先访谈三位真正的使用者。' })
  assert.equal(note.file.name, '需求验证笔记.md')
  assert.equal(note.category, '其他', '未选分类时归入其他')

  // 参数校验
  await a('skills', { title: '缺内容', summary: '没有文件也没有文字', price: 10 }, 400)
  await a('skills', listing({ text: '内容足够长的文字内容' }), 400)
  await a('skills', listing({ price: 0 }), 400)
  await a('skills', listing({ category: '黑客' }), 400)
  await a('skills', listing({ file: { name: '../x.pdf', data: pdf } }), 400)

  const market = await b('skills')
  const x = market.items.find(i => i.id === skill.id)
  assert.equal(x.mine, false)
  assert.equal(x.owned, false)
  assert.equal(market.balance, 1000)
  assert(!JSON.stringify(market).includes(a.user.id), '不暴露卖家账号编号')

  await b('skills/' + skill.id + '/file', undefined, 403)
  await a('skills/' + skill.id + '/buy', { confirmed: true, price: 120 }, 409)
  await b('skills/' + skill.id + '/buy', { confirmed: true, price: 100 }, 409)
  await b('skills/' + skill.id + '/buy', { price: 120 }, 400)
  const [o, again] = await Promise.all([
    b('skills/' + skill.id + '/buy', { confirmed: true, price: 120 }),
    b('skills/' + skill.id + '/buy', { confirmed: true, price: 120 })])
  assert.equal(o.id, again.id, '同一买家重复购买只托管一次')
  assert.equal(o.status, 'delivered')
  assert.equal(o.escrow.phase, 'delivered')
  assert.equal(o.escrow.remaining, 0, '单次许可已领取')
  assert.equal(o.escrow.wasmSha256, WASM_SHA256)
  assert.match(o.delivery.hash, /^[0-9a-f]{64}$/)
  assert(!JSON.stringify(o).includes('Salt'), '不返回随机盐')

  // 托管期间：买家已下载，钱在合约里
  assert.equal((await b('skills/' + skill.id + '/file')).data, pdf)
  await c('skills/' + skill.id + '/file', undefined, 403)
  let wb = await b('wallet'), wa = await a('wallet')
  assert.equal(wb.held, 120)
  assert.equal(wb.available, 880)
  assert.equal(wa.incoming, 120)
  assert.equal(wa.balance, 1000)
  assert.equal((await a('skill-orders/' + o.id)).side, 'sell')
  await c('skill-orders/' + o.id, undefined, 404)

  // 只有买家验收，且摘要必须一致
  await a('skill-orders/' + o.id + '/accept', { confirmed: true, report: o.delivery.hash }, 403)
  await b('skill-orders/' + o.id + '/accept', { confirmed: true, report: '0'.repeat(64) }, 409)
  const done = await b('skill-orders/' + o.id + '/accept', { confirmed: true, report: o.delivery.hash })
  assert.equal(done.status, 'completed')
  await b('skill-orders/' + o.id + '/refund', {}, 409)
  wb = await b('wallet'); wa = await a('wallet')
  assert.equal(wb.available, 880)
  assert.equal(wa.balance, 1120)
  assert.equal(wa.earned, 120)

  const v = await b('skill-orders/' + o.id + '/verify')
  assert.equal(v.verified, true)
  assert.equal(v.deployed, true, '与测试网 code 199 同一份 Wasm')
  assert.deepEqual(v.steps, ['publish', 'buy', 'claim', 'deliver', 'accept'])
  assert.equal(v.state.phase, 'completed')
  const receipt = await a('skill-orders/' + o.id + '/receipt')
  assert.equal(verifyLocalReceipt(receipt), true, '回执可离线重放')
  assert.equal(verifyLocalReceipt({ ...receipt, order: { ...receipt.order, price: 1 } }), false, '篡改金额后重放失败')

  const mineA = await a('skills/mine'), mineB = await b('skills/mine')
  assert.equal(mineA.selling.find(s => s.id === skill.id).sales, 1)
  assert.equal(mineA.selling.find(s => s.id === skill.id).earned, 120)
  assert.equal(mineB.bought.length, 1)

  // 下架即合约 retire：市场不再显示、不能新购；已购买家仍可打开和下载
  await b('skills/' + skill.id + '/unlist', {}, 404)
  await a('skills/' + skill.id + '/unlist', {})
  assert(!(await c('skills')).items.some(i => i.id === skill.id))
  await c('skills/' + skill.id + '/buy', { confirmed: true, price: 120 }, 404)
  await c('skills/' + skill.id, undefined, 404)
  assert.equal((await b('skills/' + skill.id)).item.owned, true)
  assert.equal((await b('skills/' + skill.id + '/file')).name, '退货复核.pdf')
  assert.equal((await c('skills/' + note.id)).item.author, a.credentials.username)
  assert.equal((await b('chain')).contract.codeId, 199)
})

test('验收期内退款后不能下载、可重新购买；期满未处理由合约结算给卖家；余额不足与 5 MB 上限', async t => {
  let time = Date.parse('2026-12-19T08:00:00Z')
  const { seller: a, buyer: b, origin } = await environment(t, { clock: () => new Date(time).toISOString() })
  const skill = await a('skills', listing({ price: 300 }))
  const first = await b('skills/' + skill.id + '/buy', { confirmed: true, price: 300 })
  const refunded = await b('skill-orders/' + first.id + '/refund', { reason: '内容与简介不符' })
  assert.equal(refunded.status, 'refunded')
  assert.equal((await b('wallet')).available, 1000)
  await b('skills/' + skill.id + '/file', undefined, 403)
  assert.deepEqual((await b('skill-orders/' + first.id + '/verify')).steps, ['publish', 'buy', 'claim', 'deliver', 'refund'])

  time += 60_000
  const second = await b('skills/' + skill.id + '/buy', { confirmed: true, price: 300 })
  assert.notEqual(second.id, first.id, '退款后可以重新购买')
  time += 24 * 3600_000 + 1000
  await b('skill-orders/' + second.id + '/refund', {}, 409)
  const settled = await a('skill-orders/' + second.id)
  assert.equal(settled.status, 'completed', '验收期满结算给卖家')
  assert.deepEqual((await a('skill-orders/' + second.id + '/verify')).steps, ['publish', 'buy', 'claim', 'deliver', 'release'])
  assert.equal((await a('wallet')).balance, 1300)
  assert.equal((await b('wallet')).available, 700)

  const big = Buffer.alloc(4 * 1024 * 1024, 7).toString('base64')
  const pricey = await a('skills', listing({ title: '大文件技能', price: 1000, file: { name: 'big.bin', data: big } }))
  await b('skills/' + pricey.id + '/buy', { confirmed: true, price: 1000 }, 409)
  const tooBig = Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64')
  await a('skills', listing({ file: { name: 'x.bin', data: tooBig } }), 413)
  const res = await fetch(origin + '/api/scan', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer x' }, body: JSON.stringify({ text: 'x'.repeat(70000) }) })
  assert.equal(res.status, 413)
})
