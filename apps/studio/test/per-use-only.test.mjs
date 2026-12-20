// 默认只开放按次出售：文件不能上架、不能新购，市场与 Agent 采购只列出按次商品；体验版示例都是按次商品。
import test from 'node:test'
import assert from 'node:assert/strict'
import { environment } from './exchange-fixture.mjs'
import { applies, publishCall, quoteCall } from './call-fixture.mjs'
import { sampleCalls, seedSampleCalls } from '../src/sample-calls.mjs'

const note = { title: '我的笔记', summary: '一份可以下载的操作指南。', price: 10, text: '# 笔记\n\n这是一段足够长的内容。' }

test('按次专用 · 文件上架被拒绝，市场只列出按次商品且不交付源文件', async t => {
  const { seller, buyer } = await environment(t, { fileSales: false })
  const refused = await seller('skills', note, 410)
  assert.match(refused.error, /按次/)
  const x = await publishCall(seller)
  const market = await buyer('skills')
  assert.equal(market.fileSales, false)
  assert.deepEqual(market.items.map(i => i.id), [x.id])
  assert(market.items.every(i => i.call && !i.file))
  assert.equal((await seller('skills/mine')).fileSales, false)
  await buyer('skills/' + x.id + '/file', undefined, 403)
})

test('按次专用 · 体验版上架的示例全部是按次商品，可购买并交付一次结果，重启不重复', { timeout: 30000 }, async t => {
  const { buyer, studioData } = await environment(t,
    { demoOrigin: 'https://test.invalid', sampleSkills: true, fileSales: false })
  const { items } = await buyer('skills')
  assert.equal(items.length, sampleCalls.length)
  assert(items.every(x => x.call && !x.file && x.sample && !x.mine && x.author.endsWith('·示例') && x.canExecute))
  assert(new Set(items.map(x => x.category)).size >= 6, '覆盖多个分类')

  const pick = items.find(x => x.title === '线上故障要不要立即回滚')
  const o = await buyer('skills/' + pick.id + '/buy', await quoteCall(buyer, pick, { ...applies, condition: true }))
  assert.equal(o.status, 'delivered')
  assert.equal(o.delivery.text, '本次判断建议为「立即回滚到上一个版本」。')
  assert.equal(o.escrow.remaining, 0)
  await buyer('skills/' + pick.id + '/file', undefined, 403)

  const returns = items.find(x => x.call.kind === 'returns')
  const r = await buyer('skills/' + returns.id + '/buy', await quoteCall(buyer, returns, { ...applies, gate: true, value: 120 }))
  assert.equal(r.delivery.text, '本次判断建议为「主管复核」。')

  // 再次启动时的上架检查：交易库里已有示例，不会重复。
  assert.equal(await seedSampleCalls({ data: studioData, privateSkills: true }, () => new Date().toISOString()), 0)
  assert.equal((await buyer('skills')).items.length, sampleCalls.length, '重启后不重复上架')
})
