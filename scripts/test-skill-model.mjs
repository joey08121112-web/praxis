// Explicit opt-in check. Executes the pinned offline runner with synthetic data and an isolated ME Wasm.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { probeSkillModel } from '../apps/studio/local-ai/model.mjs'
import { setupShop, author, inputFor } from '../apps/studio/test/shop-fixture.mjs'

const source = {
  kind: 'markdown', question: '哪些项目已经完成？',
  markdown: '---\nname: private-status-example\n---\n将本次完成的事项写成一行简短的中文工作简报。原样保留地点、数量及单位，不增加猜测或计划。',
  examples: ['天津仓入库了14箱文具。', '武汉仓已清点32件货物。']
}
const facts = task => ({ applies: true, exception: 'none', task })

test('private SKILL.md · offline model, isolated checkout, restart, replay and no renewal', { timeout: 320000 }, async t => {
  const skillModel = await probeSkillModel()
  assert.ok(skillModel, 'Offline model unavailable. See docs/development/pay-per-use.md for installation.')
  const { seller, publish, pair, agent, calls, restartStudio } = await setupShop(t, { fileSales: false, skillModel })
  const x = await publish(true, {
    title: '仓库进度简报', summary: '把已核对的仓库进度写成简报', limits: '只提供脱敏资料',
    source, uses: 2, price: 1
  })
  await seller('shop/connect', { ...author, files: 0, calls: 2, feeCount: 2 })
  await pair({ files: 0, calls: 1, perOrder: 1, feeCount: 1, instantOnly: true })
  const purchase = inputFor(x, facts('长沙仓已完成28件退货的验收。'))
  const first = await agent('purchase_skill', purchase)
  assert.equal(first.status, 'ready')
  assert.match(first.result, /长沙.*28/)
  assert.equal(first.pack.remaining, 1)
  const request = { purchaseId: purchase.requestId, passport: x.passport,
    requestId: randomUUID(), facts: facts('南宁仓已完成19件货物的打包。') }
  const second = await agent('use_pack', request)
  assert.match(second.result, /南宁.*19/)
  assert.doesNotMatch(JSON.stringify([first, second]), /private-status-example|天津仓|武汉仓|原样保留地点/)
  assert.equal(second.charged, 0)
  assert.equal(second.pack.remaining, 0)
  await restartStudio()
  const replay = await agent('use_pack', request)
  assert.equal(replay.replay, true)
  assert.equal(replay.receipt, second.receipt)
  await agent('use_pack', { ...request, requestId: randomUUID() }, true)
  assert.equal(calls.rows.length, 4)
})
