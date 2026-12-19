// Studio 服务端集成测试：在临时目录里启动草稿箱 + 内存交易台 + Studio，
// 走一遍「采访 → 确认 → 校准 → 授权出售 → MCP 提交到草稿箱」，并覆盖每一道拒绝路径。
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { sandbox } from '../scripts/sandbox.mjs'

let env
before(async () => { env = await sandbox({ quiet: true }) })
after(async () => { await env?.close() })

const raw = (path, { method = 'GET', body, headers = {} } = {}) => fetch(env.origin + path, {
  method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
  body: body !== undefined ? JSON.stringify(body) : undefined
})
async function call(path, body, expect = 200) {
  const res = await raw('/api/' + path, { method: body ? 'POST' : 'GET', body, headers: { Authorization: 'Bearer ' + env.key } })
  const json = await res.json()
  assert.equal(res.status, expect, path + ' → ' + res.status + ' ' + (json.error || ''))
  return json
}

const ANSWERS = [
  '上个月销售说大客户想要一个数据看板，催得很急，团队差点就排进了迭代。',
  '我最先注意到提需求的是销售，不是每天用产品的人；而且客户现在每周都在用 Excel 自己做汇总。',
  '我会先看用户现在怎么解决这个问题。如果他们已经用表格凑合得很好，说明需求没那么强；如果他们为此花了很多时间、还经常出错，才值得做。',
  '以前做过一个导出功能，客户强烈要求，上线后三个月只用了两次，浪费了一个月。',
  '先访谈三位真正的使用者；再给他们一个表格版本试一周；最后看谁在重复使用，再决定是否开发。',
  '涉及安全、合规或者线上故障时，不做验证直接修；合同里写明要交付的功能也直接做。',
  '三位客户里只有一位每周打开表格，我们没有做看板，省下了两周开发。',
  '用户提出新功能，但团队还不清楚用户真实要解决什么问题的时候。'
]

test('静态页面带严格 CSP，API 需要账号登录，跨来源与错误 Host 被拒绝', async () => {
  const page = await raw('/')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'; script-src 'self'/)
  assert.equal((await raw('/api/home')).status, 401)
  assert.equal((await raw('/api/home', { headers: { Authorization: 'Bearer ' + '0'.repeat(64) } })).status, 401)
  assert.equal((await raw('/api/home', { headers: { Authorization: 'Bearer ' + env.key, Origin: 'http://evil.test' } })).status, 403)
  const notJson = await fetch(env.origin + '/api/settings', { method: 'POST', headers: { Authorization: 'Bearer ' + env.key, 'Content-Type': 'text/plain' }, body: '{}' })
  assert.equal(notJson.status, 415)
  const big = await raw('/api/scan', { method: 'POST', body: { text: 'x'.repeat(70000) }, headers: { Authorization: 'Bearer ' + env.key } })
  assert.equal(big.status, 413)
})

test('新用户首页、示例数据标记与真实连接状态', async () => {
  const home = await call('home')
  assert.equal(home.isNew, true)
  assert.ok(home.discovery.length >= 1 && home.discovery.every(d => d.sample === true), '发现卡片必须标记为示例')
  const drafts = await call('agent-drafts')
  assert.equal(drafts.online, true, '草稿箱在线')
  assert.ok(drafts.drafts.length >= 1, '体验环境预置了 Agent 草稿')
  const market = await call('market')
  assert.equal(market.fieldOnline, true)
  assert.ok(market.items.length && market.items.every(c => c.sample === true && c.buyable && !c.mine), '新用户的市场里只有示例能力')
  assert.equal(market.review.open, false, '评审认证未开放')
  const w = await call('wallet')
  assert.equal(w.simulated, true)
  assert.equal(w.balance, 1000)
  const e = await call('earnings')
  assert.equal(e.simulated, true)
  assert.equal(e.count, 0)
})

test('完整路径：采访 → 确认 → 校准 → 授权出售 → 提交到草稿箱（幂等重试）', async () => {
  let iv = await call('interviews', { type: 'discovery', id: 'sample-product-demand' })
  assert.equal(iv.status, 'active')
  assert.ok(iv.turns.at(-1).text.split(/[？?]/).length - 1 === 1, '一次只问一个问题')

  // 结束前不能保存
  await call('interviews/' + iv.id + '/save', { verdict: 'accurate' }, 409)
  for (const text of ANSWERS) iv = await call('interviews/' + iv.id + '/answer', { type: 'text', text })
  assert.equal(iv.status, 'review')
  assert.ok(iv.draft.name)

  const cap = await call('interviews/' + iv.id + '/save', { verdict: 'accurate' })
  assert.equal(cap.status, 'confirmed')
  assert.equal(cap.scope, 'private')

  // 未校准不能授权出售，也不能提交
  await call('capabilities/' + cap.id + '/scope', { scope: 'sale' }, 409)
  await call('capabilities/' + cap.id + '/submit', { confirmed: true }, 409)

  // 不一致时必须写下本人的判断；作为例外吸收后再校准一致两次
  let sc = await call('capabilities/' + cap.id + '/scenario')
  await call('capabilities/' + cap.id + '/calibrate', { scenario: sc.scenario, verdict: 'differ' }, 400)
  let c = await call('capabilities/' + cap.id + '/calibrate', { scenario: sc.scenario, verdict: 'differ', own: '投资人演示时我会直接做可点击原型，目标是讲清方向。' })
  assert.equal(c.check.verified, false)
  c = await call('capabilities/' + cap.id + '/resolve', { index: c.validations.length - 1, asException: true })
  assert.ok(c.exceptions.some(e => e.includes('投资人演示')))
  for (let i = 0; i < 2; i++) {
    sc = await call('capabilities/' + cap.id + '/scenario')
    c = await call('capabilities/' + cap.id + '/calibrate', { scenario: sc.scenario, verdict: 'match' })
  }
  assert.equal(c.status, 'verified')
  assert.equal(c.check.canSell, true)

  c = await call('capabilities/' + cap.id + '/scope', { scope: 'sale' })
  assert.equal(c.scope, 'sale')
  await call('capabilities/' + cap.id + '/submit', { confirmed: false }, 400)
  await call('capabilities/' + cap.id + '/submit', { confirmed: true, price: 0 }, 400)
  await call('capabilities/' + cap.id + '/submit', { confirmed: true, price: 1.5 }, 400)
  const sent = await call('capabilities/' + cap.id + '/submit', { confirmed: true, cases: [0], price: 3 })
  assert.equal(sent.status, 'published')
  assert.equal(sent.listing.price, 3)
  assert.equal(sent.publish.stage, 'inbox')
  assert.match(sent.publish.draftId, /\S/)

  // 同一版本重试不会在草稿箱里产生第二份草稿
  const again = await call('capabilities/' + cap.id + '/submit', { confirmed: true, cases: [0], price: 3 })
  assert.equal(again.publish.draftId, sent.publish.draftId)

  // 草稿箱里能看到这份来自 Praxis 采访的草稿；Studio 不把自己提交的草稿当作 Agent 草稿
  const agent = await call('agent-drafts')
  assert.ok(!agent.drafts.some(d => d.id === sent.publish.draftId))

  // 已发布的能力不能再改授权范围
  await call('capabilities/' + cap.id + '/scope', { scope: 'private' }, 409)
})

test('一端买卖：购买、托管、签收、退款，出售、交付、结算，钱包与收益一致（模拟结算）', async () => {
  const mine = (await call('capabilities')).find(c => c.status === 'published')
  let market = await call('market')
  const own = market.items.find(x => x.capId === mine.id)
  assert.ok(own && own.mine && !own.buyable, '自己发布的能力出现在市场中，但不可购买')
  await call('market/' + own.id + '/buy', { problem: '想买自己的能力试试', confirmed: true }, 409)
  await call('market/no-such-item/buy', { problem: '不存在的能力', confirmed: true }, 404)

  // 买家：下单进入托管 → 示例交付 → 签收
  await call('market/sample-sales/buy', { problem: '客户一直说再考虑', confirmed: false }, 400)
  await call('market/sample-sales/buy', { problem: '短', confirmed: true }, 400)
  const o1 = await call('market/sample-sales/buy', { problem: '大客户连续三周说再考虑一下，决策人没出现。', confirmed: true })
  assert.equal(o1.status, 'delivered')
  assert.equal(o1.delivery.sample, true)
  assert.equal((await call('wallet')).held, 1)
  await call('orders/' + o1.id + '/deliver', { text: '买家不能替作者交付这笔订单。' }, 409)
  await call('orders/' + o1.id + '/accept', {})
  await call('orders/' + o1.id + '/accept', {}, 409)
  await call('orders/' + o1.id + '/refund', { reason: '签收后不能退款' }, 409)

  // 买家：拒收退款，托管款退回
  const o2 = await call('market/sample-risk/buy', { problem: '一个早期项目，不知道最大的风险在哪里。', confirmed: true })
  await call('orders/' + o2.id + '/refund', {}, 400)
  const r2 = await call('orders/' + o2.id + '/refund', { reason: '没有考虑到我们是硬件项目' })
  assert.equal(r2.status, 'refunded')

  // 卖家：演示买家下单 → 本人交付 → 演示买家签收 → 收益到账
  const s1 = await call('capabilities/' + mine.id + '/demo-order', {})
  assert.equal(s1.side, 'sell')
  assert.equal(s1.status, 'escrow')
  await call('orders/' + s1.id + '/accept', {}, 409)
  await call('orders/' + s1.id + '/demo-accept', {}, 409)
  const draft = await call('orders/' + s1.id + '/draft')
  assert.match(draft.text, /按我的判断方式/)
  await call('orders/' + s1.id + '/deliver', { text: '太短' }, 400)
  await call('orders/' + s1.id + '/deliver', { text: draft.text })
  const done = await call('orders/' + s1.id + '/demo-accept', {})
  assert.equal(done.status, 'completed')

  const w = await call('wallet')
  assert.equal(w.spent, 1)
  assert.equal(w.held, 0)
  assert.equal(w.earned, 3)
  assert.equal(w.balance, 1000 - 1 + 3)
  const e = await call('earnings')
  assert.equal(e.total, 3)
  assert.equal(e.count, 1)

  // 调价、下架：下架后不在市场里，也不能再有新订单
  await call('capabilities/' + mine.id + '/price', { price: 2000 }, 400)
  const repriced = await call('capabilities/' + mine.id + '/price', { price: 5 })
  assert.equal(repriced.listing.price, 5)
  const off = await call('capabilities/' + mine.id + '/unlist', {})
  assert.equal(off.status, 'verified')
  market = await call('market')
  assert.ok(!market.items.some(x => x.capId === mine.id))
  await call('capabilities/' + mine.id + '/demo-order', {}, 409)
  assert.equal((await call('orders')).length, 3)
})

test('采访辅助：说不清时逐层给出候选答案，最后一项总是「以上都不符合」', async () => {
  let iv = await call('interviews', { type: 'open', opening: '上周我否决了一个把交易流程放在首页的方案。' })
  iv = await call('interviews/' + iv.id + '/answer', { type: 'stuck' })
  const last = iv.turns.at(-1)
  assert.equal(last.layer, 5)
  assert.equal(last.options.at(-1), '以上都不符合，我有其他考虑')
  iv = await call('interviews/' + iv.id + '/answer', { type: 'choice', choices: [0] })
  const slot = iv.progress.find(p => p.status === 'filled' && p.provenance === 'guided')
  assert.ok(slot, '选择候选答案记为「引导确认」，不是本人表达')
  await call('interviews/' + iv.id + '/pause', {})
  assert.equal((await call('interviews/' + iv.id)).status, 'paused')
  await call('interviews/' + iv.id + '/answer', { type: 'text', text: '这句不该被接受，因为采访已暂停。' }, 400)
  await call('interviews/' + iv.id + '/resume', {})
  await call('interviews/' + iv.id + '/abandon', {})
})

test('从资料开始：只在本机按规则找判断句，不调用模型', async () => {
  const scan = await call('scan', { text: '今天开会。我们决定先不做看板，因为只有一位客户每周打开表格。下午继续写文档。' })
  assert.ok(scan.candidates.some(s => JSON.stringify(s).includes('决定先不做看板')))
})

test('设置校验与清空数据', async () => {
  await call('settings', { interview: { maxCards: 99 } }, 400)
  const s = await call('settings', { profile: { name: '测试' } })
  assert.equal(s.profile.name, '测试')
  await call('wipe', { confirmed: false }, 400)
  await call('wipe', { confirmed: true })
  assert.equal((await call('capabilities')).length, 0)
})
