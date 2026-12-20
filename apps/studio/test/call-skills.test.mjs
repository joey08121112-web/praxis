import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { agentFields } from './agent-submit-fixture.mjs'
import { verifyLocalReceipt } from '../../../packages/exchange/messages.mjs'
import { environment, http } from './exchange-fixture.mjs'
import { offer, applies, facts, authorize, publishCall, quoteCall, acceptCall } from './call-fixture.mjs'
import { me } from './me-file-fixture.mjs'

const preview = 'skills/call-preview', publish = 'skills/call-publish'
const privateFields = /SKILL\.md|criteria\.json|policy\.json|113元|快速复核|补齐凭证|reviewId|checkId|snapshot|consent|references\//
const session = async (origin, credentials) => http(origin, (await http(origin)('auth/login', credentials)).token)

test('按次 · 只允许本会话逐条确认原版和出售授权，报价不含私有规则', async t => {
  let now = Date.now()
  const { seller, origin, buyer } = await environment(t, { clock: () => new Date(now).toISOString() })
  const again = await session(origin, seller.credentials)
  for (const patch of [{ source: { kind: 'returns', limit: 0 } }, { source: { kind: 'script' } }, { price: 0 }, { file: {} },
    { category: '任意' }, { source: { kind: 'choice', condition: '有材料', yes: '相同', no: '相同' } }]) {
    await seller(preview, { ...offer, ...patch }, 400)
  }
  const p = await seller(preview, offer)
  assert.deepEqual(p.runs.map(r => r.facts.value), [null, 113, 114])
  const approval = authorize(p)
  await buyer(publish, approval, 409)
  await again(publish, approval, 409)
  await seller(publish, { ...approval, authorizeSale: false }, 400)
  await seller(publish, { ...approval, checked: approval.checked.slice(1) }, 400)
  await seller(publish, { ...approval, build: '0'.repeat(64) }, 409)
  await seller(publish, { ...approval, price: 1 }, 400)
  now += 600_000
  await seller(publish, approval, 409)
  const x = await publishCall(seller)
  assert.equal(x.file, undefined)
  assert.equal(x.call.trials, 3)
  assert.notEqual(x.call.build, p.build)
  assert.doesNotMatch(JSON.stringify([await buyer('skills'), await buyer('skills/' + x.id), await buyer('market')]), privateFields)
  await buyer('skills/' + x.id + '/file', undefined, 403)
  await seller('skills/' + x.id + '/file', undefined, 403)
  await buyer('skills/' + x.id + '/me-copy', { price: 1, me }, 403)
  const client = await buyer('skills/' + x.id + '/client')
  const resell = await buyer('skills', { title: '调用工具', summary: '尝试出售免费客户端', price: 1,
    file: { name: '改名后的客户端.zip', data: client.data } }, 400)
  assert.match(resell.error, /调用客户端/)
  await seller(preview, { ...offer, me }, 503)
  assert.equal((await buyer('skills')).items.length, 1)
  const once = authorize(await seller(preview, offer))
  await seller(publish, once)
  await seller(publish, once, 409)
})

test('按次 · 仅一次扣款与执行，验签后放款，跨账号、改价、改条件和伪造回执被拒绝', async t => {
  const { seller, buyer, third, restartStudio } = await environment(t)
  const x = await publishCall(seller)
  const path = 'skills/' + x.id, buy = path + '/buy'
  const q = await quoteCall(buyer, x)
  const balance = (await buyer('skills')).balance
  await buyer(buy, { ...q, facts: { ...facts, injected: 'x' } }, 400)
  await buyer(buy, { ...q, facts: { ...facts, value: -1 } }, 400)
  await buyer(buy, { ...q, problem: '查询另外一笔记录' }, 400)
  await buyer(buy, { ...q, price: 1 }, 400)
  await buyer(buy, { ...q, facts: { ...facts, applies: false } }, 400)
  await third(buy, q, 404)
  assert.equal((await buyer('skills')).balance, balance)
  const [a, b] = await Promise.all([buyer(buy, q), buyer(buy, q)])
  assert.equal(a.id, b.id)
  const order = 'skill-orders/' + a.id
  await restartStudio()
  const o = await buyer(buy, q)
  assert.equal(o.status, 'delivered')
  assert.equal(o.item.skillId, x.id)
  assert.equal(o.escrow.remaining, 0)
  assert.equal(o.delivery.via, 'skill')
  assert.equal(o.delivery.text, '本次判断建议为「主管复核」。')
  assert.equal((await buyer('skills')).balance, balance - x.price)
  assert.equal((await seller('skill-orders')).length, 1)
  assert.doesNotMatch(JSON.stringify([o, await buyer(order + '/receipt')]), privateFields)
  await buyer(buy, { ...q, facts: { ...facts, value: 18 } }, 409)
  await buyer(path + '/file', undefined, 403)
  await third(order, undefined, 404)
  await third(order + '/receipt', undefined, 404)
  await seller(order + '/accept', acceptCall(o), 403)
  await buyer(order + '/accept', { ...acceptCall(o), receipt: 'f'.repeat(88) }, 409)
  await buyer(order + '/accept', { ...acceptCall(o), reportHash: 'f'.repeat(64) }, 409)
  assert.equal((await buyer(order + '/accept', acceptCall(o))).status, 'completed')
  const v = await buyer(order + '/verify')
  assert.deepEqual(v.steps, ['publish','buy','claim','deliver','accept'])
  assert(v.releaseVerified && v.executionVerified)
  assert.equal(v.recipient, o.item.author)
  const receipt = await buyer(order + '/receipt')
  assert(verifyLocalReceipt(receipt, x.call.verifier))
  receipt.order.delivery.text = '另一份结果'
  assert(!verifyLocalReceipt(receipt, x.call.verifier))
  assert.equal((await seller('skills/mine')).wallet.earned, x.price)
  assert.equal((await buyer(path)).item.sales, 1)
  await buyer(order + '/refund', { reason: '已经结束' }, 409)
})

test('按次 · 退款关闭原单，重新购买生成独立回执，下架保留原单验收和逾期结算', async t => {
  let now = Date.now()
  const { seller, buyer, third } = await environment(t, { clock: () => new Date(now).toISOString() })
  const x = await publishCall(seller, { source: { kind: 'qa', limit: 2 } })
  const path = 'skills/' + x.id
  const start = (await buyer('skills')).balance
  const first = await buyer(path + '/buy', await quoteCall(buyer, x, { ...facts, value: 2 }))
  const original = 'skill-orders/' + first.id
  assert.match(first.delivery.text, /常规复核/)
  assert.equal((await buyer(original + '/refund', { reason: '申请退款' })).delivery, undefined)
  assert.equal((await buyer(original)).delivery, undefined)
  assert.equal((await buyer('orders/' + first.id)).delivery, undefined)
  await buyer(original + '/receipt', undefined, 403)
  await buyer('orders/' + first.id + '/receipt', undefined, 403)
  assert.equal((await buyer('orders')).find(o => o.id === first.id).delivery, undefined)
  assert.equal((await buyer(original + '/verify')).state.phase, 'refunded')
  assert.equal((await buyer('skills')).balance, start)
  const next = await buyer(path + '/buy', await quoteCall(buyer, x, { ...facts, value: 3 }))
  assert.match(next.delivery.text, /加严复检/)
  assert.notEqual(next.id, first.id)
  assert.notEqual(next.delivery.receipt, first.delivery.receipt)
  const q = await quoteCall(third, x)
  await third(path + '/unlist', { passport: x.passport }, 409)
  await seller(path + '/unlist', { passport: x.passport })
  await third(path, undefined, 404)
  await third(path + '/buy', q, 409)
  assert.equal((await buyer(path)).item.removed, true)
  now += 86_400_000
  await buyer('skill-orders/' + next.id + '/refund', { reason: '超过时间' }, 409)
  await seller('orders/' + next.id + '/settle-expired', { confirmed: true })
  assert.equal((await buyer('skill-orders/' + next.id + '/verify')).steps.at(-1), 'release')
})

test('按次 · 对话包仅本人可选，改稿使核对失效，清单只交付已授权的第一步', async t => {
  const { seller, buyer } = await environment(t)
  const iv = await seller('interviews', { type: 'open', opening: '我会在排期前先找使用者核实功能需求。' })
  const base = 'interviews/' + iv.id
  await seller(base + '/finish', {})
  const fields = { scenario: '排期前确认产品需求', signals: ['确认使用频率', '确认影响用户数量'],
    logic: ['结合用户数量与每周耗时安排优先级'], steps: ['访谈实际使用者', '私有后续安排'], exceptions: ['安全类直接处理'] }
  const build = async () => {
    const { package: pkg } = await seller(base + '/package', { fields })
    return { kind: 'interview', id: iv.id, digest: pkg.digest }
  }
  const source = await build()
  await buyer(preview, { ...offer, source }, 409)
  const draft = await seller(preview, { ...offer, source })
  await seller(base + '/reopen', {})
  await seller(publish, authorize(draft), 409)
  await seller(base + '/finish', {})
  const item = await publishCall(seller, { source: await build() })
  assert.equal(item.call.kind, 'guide')
  await seller(preview, { ...offer, source }, 409)
  const q = await quoteCall(buyer, item, { ...applies, known: [true, false] })
  const path = 'skills/' + item.id
  await buyer(path + '/buy', q, 400)
  const o = await buyer(path + '/buy', { ...q, facts: { ...applies, known: [true, true] } })
  assert.equal(o.delivery.text, '第一步建议为「访谈实际使用者」。')
  assert.doesNotMatch(JSON.stringify([await buyer(path), o, await buyer('skill-orders/' + o.id + '/receipt')]), /私有后续安排|结合用户数量|安全类直接处理|criteria\.json/)
  await buyer(path + '/file', undefined, 403)
})

test('按次 · 本人领取的客户端草稿仍须本人编译并逐项授权，购买只得到第一步', async t => {
  const { seller, buyer, origin } = await environment(t)
  const challenge = createHash('sha256').update(randomBytes(32)).digest('hex')
  const sent = await http(origin)('skills/agent-submit', { challenge, source: 'codex', title: '新需求排期', fields: agentFields })
  const claim = { id: sent.id, code: sent.code }
  await seller('skills/agent-submission', claim)
  const { interviewId } = await seller('skills/agent-submission-accept', { ...claim, confirmed: true })
  const source = { kind: 'interview', id: interviewId, digest: '0'.repeat(64) }
  await seller(preview, { ...offer, source }, 409)
  const { package: pkg } = await seller('interviews/' + interviewId + '/package', {})
  source.digest = pkg.digest
  await buyer(preview, { ...offer, source }, 409)
  assert.equal((await buyer('skills')).items.length, 0)
  const item = await publishCall(seller, { source, title: sent.title ?? '新需求排期', summary: '核对是否应把新需求排入开发计划', limits: '安全问题优先' })
  const path = 'skills/' + item.id
  const q = await quoteCall(buyer, item, { ...applies, known: item.call.questions.map(() => true) })
  const o = await buyer(path + '/buy', q)
  assert.equal(o.delivery.text, '第一步建议为「' + agentFields.steps[0] + '」。')
  assert(!JSON.stringify(o).includes(agentFields.logic[0]))
  await buyer(path + '/file', undefined, 403)
})

test('按次 · 自定义二选一的两种建议均与作者核准内容一致，停用开关禁止发布', async t => {
  const { seller, buyer } = await environment(t)
  const item = await publishCall(seller, { source: { kind: 'choice', condition: '样本齐全', yes: '开始评审', no: '重新补齐样本' } })
  for (const condition of [true, false]) {
    const q = await quoteCall(buyer, item, { ...applies, condition })
    const o = await buyer('skills/' + item.id + '/buy', q)
    assert.equal(o.delivery.text, '本次判断建议为「' + (condition ? '开始评审' : '重新补齐样本') + '」。')
    await buyer('skill-orders/' + o.id + '/accept', acceptCall(o))
  }
  const off = await environment(t, { privateSkills: false })
  assert.equal((await off.seller('skills')).perCall, false)
  await off.seller(preview, offer, 503)
})
