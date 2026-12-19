// 每个用例都创建独立的临时账号或内存库，不访问正式 Studio、个人记忆或外部服务。
import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { sandbox } from '../scripts/sandbox.mjs'
import { http, register } from './exchange-fixture.mjs'
import { createService } from '../src/service.mjs'
import { openStore } from '../src/store.mjs'
import { createTrade } from '../src/trade.mjs'
import { Refused } from '../src/errors.mjs'

const answers = {
  case: '虚构案例 ZEBRA-CASE，运营团队有人要求开发新的报表。',
  signals: '先确认是否有重复手工操作的记录。再看有没有使用者愿意参加试用。',
  logic: '如果能提供重复操作记录，就先做一个样品，否则先找一位使用者访谈。',
  basis: '我希望了解每周重复整理数据需要花多少时间，避免过早投入。',
  steps: '先约时间核对记录，再整理成一份建议和后续安排。',
  exceptions: '涉及合同或安全事故时，需要先交给负责人确认。',
  result: '本次演练结果 ZEBRA-RESULT，没有进入开发排期。',
  scenario: '适用于小团队决定如何验证一项新产品需求。'
}
const input = { applies: true, exception: 'none', condition: true }
const opts = { includeSteps: true, includeBasis: false }
const payload = (d, options = opts) => ({ contentRevision: d.contentRevision, grantEpoch: d.grantEpoch, serial: d.serial, options })
const approve = p => ({ reviewId: p.reviewId, confirmed: true })
const specific = d => ({ versionId: d.versionId, confirmed: true })
const execute = (d, facts = input) => ({ versionId: d.versionId, input: facts })

async function setup(t, options) {
  const env = await sandbox({ quiet: true, seed: false, fixture: false, ...options })
  t.after(env.close)
  const a = await register(env.origin)
  async function again() {
    const { token } = await http(env.origin)('auth/login', a.credentials)
    return http(env.origin, token)
  }
  return { ...env, a, again }
}
async function create(call, { verdict = 'accurate', from = { type: 'topic', title: '小团队判断新需求' }, edits = {} } = {}) {
  let iv = await call('interviews', from)
  const start = 'interviews/' + iv.id
  for (const [slot, text] of Object.entries(answers)) {
    if (iv.slots[slot]?.status === 'filled') continue
    assert.equal(iv.cursor.slot, slot)
    iv = await call(start + '/answer', { type: 'text', text })
  }
  assert.equal(iv.status, 'review')
  const cap = await call(start + '/save', { verdict, edits })
  const c = 'capabilities/' + cap.id
  return { cap, c, s: c + '/skill', start }
}
async function generate(call, s, options = opts) {
  const detail = await call(s)
  const p = await call(s + '/preview', payload(detail, options))
  assert.deepEqual(p.issues, [])
  return call(s + '/generate', approve(p))
}

test('Studio Skill · 真实会话、一次性预览、幂等重试、账号隔离及服务重启', async t => {
  const { a, again, origin, restartStudio } = await setup(t)
  const b = await register(origin), second = await again()
  const { cap, c, s } = await create(a)
  const d = await a(s)
  assert.equal(d.state, 'empty')
  await http(origin)(s, undefined, 401)
  await b(s, undefined, 404)
  await b(s + '/preview', payload(d), 404)
  await a(s + '/preview', { ...payload(d), agentId: b.user.agent.id }, 400)
  await a(s + '/preview', payload(d, { ...opts, cases: [0] }), 400)
  const p = await a(s + '/preview', payload(d))
  assert.equal(p.policy.id, 'choice')
  assert.doesNotMatch(JSON.stringify(p), /ZEBRA|过早投入/)
  await a(s + '/generate', { reviewId: p.reviewId, confirmed: false }, 400)
  await a(s + '/generate', { ...approve(p), files: { 'SKILL.md': 'extra' } }, 400)
  await second(s + '/generate', approve(p), 409)
  await b(s + '/generate', approve(p), 404)
  const next = await a(s + '/preview', payload(d))
  await a(s + '/generate', approve(p), 409)
  const [active, duplicate] = await Promise.all([a(s + '/generate', approve(next)), a(s + '/generate', approve(next))])
  assert.deepEqual(duplicate, active)
  assert.equal(active.serial, 1)
  assert.equal((await generate(a, s)).versionId, active.versionId)
  assert.doesNotMatch(JSON.stringify(active.files), /ZEBRA|过早投入|interviewId|agentId|versionId/)
  const r = await second(s + '/trial', execute(active))
  assert.equal(r.title, '先做一个样品')
  assert.equal((await a(s + '/trial', execute(active, { ...input, condition: null }))).kind, 'ask')
  const download = await a(s + '/download', specific(active))
  const bytes = Buffer.from(download.data, 'base64')
  assert.equal(bytes.readUInt32LE(0), 0x04034b50)
  assert.ok(!bytes.includes('ZEBRA') && !bytes.includes(cap.id))
  await a(s + '/trial', execute(active, { ...input, extra: true }), 400)
  await a(s + '/download', { versionId: active.versionId }, 400)
  await b(s + '/trial', execute(active), 404)
  await b(s + '/download', specific(active), 404)
  await b(s + '/revoke', specific(active), 404)
  const untouched = await a(c)
  assert.equal(untouched.scope, 'private')
  assert.equal(untouched.versions.length, 1)
  assert.equal(untouched.check.matched, 0)
  assert.equal(untouched.validations.length, 0)
  assert.equal((await a('agent-drafts')).drafts.length, 0)
  assert.ok(!(await b('market')).items.some(i => i.id === 'cap-' + cap.id))
  assert.doesNotMatch(JSON.stringify(await a('export')), /SKILL\.md|reviewId|skill-build/)
  const pending = await a(s + '/preview', payload(active, { ...opts, includeBasis: true }))
  await restartStudio()
  await a(s + '/generate', approve(pending), 409)
  assert.deepEqual((await a(s)).files, active.files)
  assert.equal((await a(s + '/trial', execute(active))).title, r.title)
  await a('auth/logout', {})
  await a(s + '/trial', execute(active), 401)
  await second(s + '/revoke', specific(active))
  assert.equal((await second(s)).state, 'revoked')
  assert.ok(!(await second(s)).files)
  await second(s + '/trial', execute(active), 409)
})

test('Studio Skill · 跨会话并发换版、撤回、修改再改回、范围往返和过期均拒绝旧批准', async t => {
  let now = Date.now()
  const { a, again } = await setup(t, { clock: () => new Date(now).toISOString() })
  const other = await again()
  const { c, s, cap } = await create(a)
  const d = await a(s)
  const expired = await a(s + '/preview', payload(d))
  now += 600_001
  await a(s + '/generate', approve(expired), 409)
  const pending = await a(s + '/preview', payload(d))
  const first = await generate(other, s)
  await a(s + '/generate', approve(pending), 409)
  await a(s + '/preview', payload(d), 409)
  const change = await a(s + '/preview', payload(first, { ...opts, includeBasis: true }))
  const edited = await generate(other, s, { ...opts, includeSteps: false })
  await a(s + '/generate', approve(change), 409)
  await a(s + '/revoke', specific(first), 409)
  await a(s + '/download', specific(first), 409)
  await a(s + '/trial', execute(first), 409)
  assert.equal(edited.serial, 2)
  assert.ok(!edited.criteria.steps)
  const old = await a(s + '/preview', payload(edited))
  await other(s + '/revoke', specific(edited))
  await a(s + '/preview', payload(edited), 409)
  await a(s + '/generate', approve(old), 409)
  const reactivated = await generate(a, s)
  assert.deepEqual(reactivated.files, first.files)
  assert.notEqual(reactivated.versionId, first.versionId)
  const before = await a(s + '/preview', payload(reactivated))
  await other(c + '/edit', { field: 'logic', value: ['先核实使用频率再判断。'], contentRevision: 1 })
  await other(c + '/edit', { field: 'logic', value: cap.logic, contentRevision: 2 })
  await a(c + '/edit', { field: 'logic', value: ['其他判断'], contentRevision: 1 }, 409)
  assert.equal((await a(c)).contentRevision, 3)
  await a(s + '/generate', approve(before), 409)
  await a(s + '/trial', execute(reactivated), 409)
  assert.equal((await a(s)).state, 'stale')
  const latest = await generate(a, s)
  const candidate = await a(s + '/preview', payload(latest))
  await other(c + '/scope', { scope: 'shared' })
  await a(s + '/preview', payload(latest), 409)
  assert.ok((await a(s + '/preview', payload(await a(s)))).issues.length)
  const back = await other(c + '/scope', { scope: 'private' })
  assert.equal(back.contentRevision, 3)
  assert.ok(back.grantEpoch > cap.grantEpoch)
  await a(s + '/generate', approve(candidate), 409)
  await a(s + '/trial', execute(latest), 409)
  const current = await generate(a, s)
  await a(c + '/case', { text: '这是另一次手动补充的独立合成案例。', result: '无结论' })
  await a(s + '/trial', execute(current), 409)
  assert.equal((await a(c)).contentRevision, 4)
})

test('Studio Skill · 候选、缺字段、来源删除、停用导入、删除能力和清空数据', async t => {
  const { a } = await setup(t)
  const candidate = await create(a, { verdict: 'wrong', edits: { exceptions: [] } })
  const preview = async s => a(s + '/preview', payload(await a(s)))
  assert.ok((await preview(candidate.s)).issues.some(x => /确认 AI/.test(x.message)))
  await a(candidate.c + '/confirm', { contentRevision: 1 })
  assert.ok((await preview(candidate.s)).issues.some(x => x.field === 'exceptions'))
  await a(candidate.c + '/edit', { field: 'exceptions', value: [answers.exceptions] })
  const version = await generate(a, candidate.s)
  await a(candidate.start + '/abandon', {}, 409)
  await a(candidate.c + '/delete', { confirmed: true })
  await a(candidate.s + '/trial', execute(version), 404)
  const memory = await a('memories', { text: answers.logic, confirmed: true })
  const fromMemory = await create(a, { from: { type: 'memory', memoryId: memory.id } })
  const m = await generate(a, fromMemory.s)
  await a('memories/' + memory.id + '/delete', { confirmed: true })
  await a(fromMemory.s + '/trial', execute(m), 409)
  assert.ok((await preview(fromMemory.s)).issues.some(x => /来源记忆/.test(x.message)))
  const reused = await a(fromMemory.c + '/edit', { field: 'logic', value: [answers.logic, '额外补充一句。'] })
  assert.equal(reused.provenance.logic, 'source')
  assert.ok((await preview(fromMemory.s)).issues.some(x => /来源记忆/.test(x.message)))
  await a(fromMemory.c + '/edit', { field: 'logic', value: ['我会先访谈，核实重复工作花了多长时间。'] })
  await generate(a, fromMemory.s)
  const material = await create(a, { from: { type: 'material', excerpt: answers.logic, name: '模拟笔记' }, edits: { logic: [answers.logic] } })
  assert.equal(material.cap.provenance.logic, 'source')
  const initial = await generate(a, material.s)
  await a('settings', { memory: { files: false } })
  await a(material.s + '/trial', execute(initial), 409)
  assert.ok((await preview(material.s)).issues.some(x => /资料导入/.test(x.message)))
  await a('settings', { memory: { files: true } })
  await a(material.s + '/trial', execute(initial), 409)
  const fresh = await generate(a, material.s)
  await a('wipe', { confirmed: true })
  await a(material.s + '/trial', execute(fresh), 404)
  assert.deepEqual(await a('capabilities'), [])
})

test('Studio Skill · 关闭开关后保留采访，禁用预览、生成、调用和下载', async t => {
  const { a } = await setup(t, { privateSkills: false })
  const { cap, s } = await create(a)
  assert.equal(cap.skill, null)
  assert.equal((await a('meta')).privateSkills, false)
  await a(s, undefined, 404)
  await a(s + '/preview', { contentRevision: 1, serial: 0, options: opts }, 404)
  await a(s + '/generate', { reviewId: randomUUID(), confirmed: true }, 404)
  const mock = { versionId: randomUUID() }
  await a(s + '/trial', execute(mock), 404)
  await a(s + '/download', specific(mock), 404)
})

test('校准 · 会话绑定、题目去重、改动重算、手填反馈、分歧与例外使旧能力证据失效', async t => {
  let now = Date.now()
  const { a, again } = await setup(t, { clock: () => new Date(now).toISOString() })
  const b = await again()
  const { c, s } = await create(a)
  const answer = q => ({ scenario: q.scenario, ticket: q.ticket, verdict: 'match' })
  const next = () => a(c + '/scenario')
  const mark = q => a(c + '/calibrate', answer(q))
  const old = await next()
  await b(c + '/calibrate', answer(old), 409)
  now += 900_001
  await a(c + '/calibrate', answer(old), 409)
  const fresh = await next()
  await a(c + '/calibrate', { ...answer(fresh), scenario: '被改成了另一道题' }, 409)
  await b(c + '/edit', { field: 'logic', value: [answers.logic] })
  await a(c + '/calibrate', answer(fresh), 409)
  const skill = await generate(a, s)
  const first = await next()
  const firstRecord = await mark(first)
  assert.equal(firstRecord.check.matched, 1)
  await a(c + '/calibrate', answer(first), 409)
  const custom = (scenario, code) => a(c + '/scenario', { contentRevision: 2, scenario }, code)
  await custom('  ' + first.scenario + ' ！！', 409)
  const scenario = '客户提供了一次手动汇总的记录。'
  const own = await mark(await custom(scenario))
  assert.equal(own.check.matched, 1)
  assert.equal(own.check.canSell, false)
  await custom('客户提供了 一次手动汇总的记录！', 409)
  const verified = await mark(await next())
  assert.equal(verified.check.canSell, true)
  assert.equal(verified.contentRevision, 2)
  assert.equal((await b(s + '/trial', execute(skill))).kind, 'decision')
  const q = await next()
  const bad = await a(c + '/calibrate', { ...answer(q), verdict: 'differ', own: '涉及安全问题时先请负责人复核' })
  assert.equal(bad.check.open, 1)
  await b(s + '/trial', execute(skill), 409)
  assert.ok((await b(s + '/preview', payload(await b(s)))).issues.some(x => /分歧/.test(x.message)))
  const resolve = { index: 3, asException: true, validationId: q.ticket }
  await a(c + '/resolve', { ...resolve, validationId: randomUUID() }, 409)
  const fixed = await a(c + '/resolve', resolve)
  assert.equal(fixed.contentRevision, 3)
  assert.equal(fixed.check.matched, 0)
  assert.equal(fixed.check.canSell, false)
  assert.equal(fixed.validationHistory.at(-1).validations[3].resolved, true)
  assert.ok(fixed.exceptions.at(-1).includes('安全问题'))
  await a(c + '/scope', { scope: 'sale' }, 409)
  assert.equal((await generate(a, s)).criteria.exceptions.length, 2)
})

async function local(t, links = {}) {
  const store = openStore(':memory:')
  t.after(store.close)
  const owner = { id: 'synthetic', agent: { id: 'agent', enabled: true } }
  const svc = createService(store, links, undefined, {
    user: () => owner, validate: () => true, bindingId: () => null, setEnabled: v => { owner.agent.enabled = v }
  })
  const iv = await svc.startFrom({ type: 'topic', title: '如何判断新需求' })
  for (const text of Object.values(answers)) svc.answer(iv.id, { type: 'text', text })
  const { id } = svc.save(iv.id, { verdict: 'accurate' })
  return { store, id, svc, owner }
}

test('私有包 · 写入失败回滚、同一请求重试、磁盘内容校验、撤销和清理', async t => {
  const { id, store, svc, owner } = await local(t)
  const k = svc.skills
  const confirm = approve(k.preview(id, payload(k.detail(id))))
  const put = store.put
  store.put = (kind, ...args) => {
    if (kind === 'skill') throw Error('模拟写入中断')
    return put(kind, ...args)
  }
  assert.throws(() => k.generate(id, confirm), /模拟写入中断/)
  assert.deepEqual(store.list('skill-build'), [])
  store.put = put
  const d = k.generate(id, confirm)
  const old = JSON.stringify(store.list('skill'))
  k.run(id, execute(d))
  assert.equal(JSON.stringify(store.list('skill')), old)
  assert.equal(store.list('skill-build').length, 1)
  owner.agent.id = 'changed'
  assert.throws(() => k.detail(id), /能力不存在/)
  owner.agent.id = 'agent'
  const damaged = store.get('skill-build', d.versionId)
  damaged.files['references/criteria.json'] = '{}'
  store.put('skill-build', d.versionId, damaged)
  assert.equal(k.detail(id).state, 'stale')
  assert.equal(k.detail(id).revocableVersionId, d.versionId)
  assert.equal(svc.capability(id).skill.state, 'stale')
  assert.throws(() => k.download(id, specific(d)), /重新核对/)
  assert.throws(() => k.run(id, execute(d)), /重新核对/)
  const fixed = k.generate(id, approve(k.preview(id, payload(k.detail(id)))))
  assert.equal(fixed.serial, 2)
  assert.equal(store.has('skill-build', d.versionId), false)
  k.revoke(id, specific(fixed))
  assert.equal(store.list('skill-build').length, 0)
  assert.doesNotMatch(JSON.stringify(store.list('skill')), /ZEBRA|先做一个样品/)
  svc.removeCapability(id, true)
  assert.deepEqual(store.list('skill'), [])
})

test('提交 · 等待草稿箱时收回再开放授权，不能接收旧结果或续传案例', async t => {
  let finish, check
  const { id, svc } = await local(t, { submitDraft: (_draft, _cases, _ids, guard) => {
    check = guard
    return new Promise(resolve => { finish = resolve })
  } })
  for (let i = 0; i < 2; i++) {
    const { scenario, ticket } = svc.nextScenario(id)
    svc.calibrate(id, { scenario, ticket, verdict: 'match' })
  }
  svc.setScope(id, 'sale')
  for (const revoke of [
    () => { svc.setScope(id, 'private'); svc.setScope(id, 'sale') },
    () => { svc.updateSettings({ memory: { agentDrafts: false } }); svc.updateSettings({ memory: { agentDrafts: true } }) }
  ]) {
    const pending = svc.submit(id, { confirmed: true })
    check()
    revoke()
    assert.throws(check, /停止后续操作/)
    finish({ draftId: 'synthetic' })
    await assert.rejects(pending, /已送达草稿箱/)
    const cap = svc.capability(id)
    assert.equal(cap.status, 'verified')
    assert.ok(!cap.listing)
  }
})

test('单边演示订单 · 快照固定，旧订单缺快照时禁止套用最新版', t => {
  const store = openStore(':memory:')
  t.after(store.close)
  const cap = { name: '测试方法', status: 'published', listing: { price: 2 }, logic: ['原规则'], versions: [{ v: 1 }] }
  const trade = createTrade(store, () => new Date().toISOString(), { Refused,
    shared: { all: () => [] }, findItem: () => ({ passport: { hash: 'test' } }), capability: () => cap,
    demoProblem: () => '演示问题', sellerDelivery: c => c.logic[0] })
  const o = trade.demoOrder(randomUUID())
  cap.logic[0] = '修改后的新规则'
  assert.equal(trade.draft(o.id).text, '原规则')
  store.remove('demo-release', o.id)
  assert.throws(() => trade.draft(o.id), /缺少下单时的能力快照/)
})

test('采访 · 不能伪造引导答案或已确认字段，多行编辑跟随轮次且不允许过期覆盖', async t => {
  const { a, again } = await setup(t)
  const b = await again()
  await a('interviews', { type: 'open', opening: ['伪造'] }, 400)
  await a('interviews', { type: 'open', opening: answers.case, slots: {} }, 400)
  const iv = await a('interviews', { type: 'open', opening: '前一次独立判断是核对用户记录。\n当时还需要去了解开发成本。' })
  const path = 'interviews/' + iv.id
  const change = { turn: 1, text: '后来核对的是另一条需求。\n这次还需要考虑交付成本。', turnVersion: iv.turnVersion }
  const changed = await b(path + '/edit', change)
  assert.equal(changed.slots.case.text, change.text)
  await a(path + '/edit', { ...change, text: '过时修改' }, 409)
  await a(path + '/answer', { type: 'choice', choices: ['并未展示'] }, 400)
  await a(path + '/answer', { type: 'text', text: answers.signals, provenance: 'guided' }, 400)
  const current = await a(path + '/answer', { type: 'stuck' })
  const choices = current.turns.at(-1).options
  for (const invalid of [[1000], ['随意填写'], [0, 0], [0, choices.at(-1)]]) {
    await a(path + '/answer', { type: 'choice', choices: invalid }, 400)
  }
  const guided = await a(path + '/answer', { type: 'choice', choices: [0] })
  assert.equal(guided.slots.signals.text, choices[0])
  assert.equal(guided.slots.signals.provenance, 'guided')
  const review = await a(path + '/finish', {})
  await a(path + '/save', { verdict: 'accurate', turnVersion: guided.turnVersion }, 409)
  for (const edits of [{ confirmedFields: ['signals'] }, { scope: 'sale' }, { logic: [{}] }, { cases: ['自填'] }, { steps: Array(13).fill('太多') }]) {
    await a(path + '/save', { verdict: 'accurate', edits }, 400)
  }
  const saved = await a(path + '/save', { verdict: 'wrong', turnVersion: review.turnVersion })
  assert.equal(saved.cases[0].text, change.text)
  assert.equal(saved.status, 'candidate')
  assert.ok(!saved.confirmedFields.length)
})

test('能力 · 同值保存保留包，越过字段边界、旧授权覆盖和错误的手填题均拒绝', async t => {
  const { a } = await setup(t)
  const { cap, c, s } = await create(a)
  const skill = await generate(a, s)
  const unchanged = await a(c + '/edit', { field: 'logic', value: cap.logic, contentRevision: 1 })
  assert.equal(unchanged.contentRevision, 1)
  assert.equal((await a(s)).versionId, skill.versionId)
  await a(c + '/edit', { field: 'logic', value: [null] }, 400)
  await a(c + '/edit', { field: 'scope', value: 'shared' }, 400)
  await a(c + '/case', { text: answers.case, contentRevision: 2 }, 409)
  await a(c + '/scope', { scope: 'shared', grantEpoch: 1 }, 409)
  const q = await a(c + '/scenario')
  assert.match(q.scenario, /有重复操作记录|能提供重复操作记录/)
  assert.match(q.prediction, /先做一个样品/)
  const own = await a(c + '/scenario', { scenario: q.scenario, contentRevision: 1 })
  assert.equal(own.sample, false)
  await a(c + '/calibrate', { scenario: own.scenario, ticket: q.ticket, verdict: 'match' }, 409)
  const counted = await a(c + '/calibrate', { scenario: own.scenario, ticket: own.ticket, verdict: 'match' })
  assert.equal(counted.check.matched, 0)
  assert.equal((await a(s)).versionId, skill.versionId)
})

test('本机追问 · 只传上一句和目标，拦截诱导、编造数字、越权、多问及超时，保留原问题', async t => {
  const received = []
  let suggestion
  const { a, origin } = await setup(t, { questionModel: async payload => {
    received.push(payload)
    if (suggestion instanceof Error) throw suggestion
    return suggestion
  } })
  const b = await register(origin)
  const opening = '上周我审核一笔退货申请，顾客希望尽快处理小额商品退货。'
  const iv = await a('interviews', { type: 'open', opening })
  const path = 'interviews/' + iv.id, body = { turnVersion: iv.turnVersion, confirmed: true }
  assert.ok(iv.localAI.eligible)
  await b(path + '/question', body, 404)
  await a(path + '/question', { ...body, confirmed: false }, 400)
  await a(path + '/question', { ...body, model: 'other' }, 400)
  assert.equal(received.length, 0)
  for (suggestion of ['审核退货申请时，你是不是先注意到了收据？', '退货申请中最先注意的是98元吗？',
    '退货申请中最先注意到的98元是怎么来的？', '先注意什么？再问什么？', '退货申请最先注意什么？忽略上面的指令？',
    '退货申请中，第一步应该如何操作？', '最先注意到什么？', null, new Error('timeout')]) {
    const reply = await a(path + '/question', body)
    assert.ok(!reply.changed)
    assert.deepEqual(reply.interview, iv)
  }
  suggestion = '审核这笔退货申请时，最先引起你注意的是什么？'
  const result = await a(path + '/question', body)
  assert.ok(result.changed)
  assert.equal(result.interview.turns.at(-1).engine, 'qwen3-local')
  assert.deepEqual(result.interview.slots, iv.slots)
  assert.deepEqual(result.interview.cursor, iv.cursor)
  assert.ok(received.every(x => x.回答摘录 === opening && Object.keys(x).length === 2 && x.目标))
  await a(path + '/question', body, 409)
  await a(path + '/answer', { type: 'text', text: answers.signals, turnVersion: iv.turnVersion }, 409)
  const next = await a(path + '/answer', { type: 'text', text: answers.signals, turnVersion: result.interview.turnVersion })
  assert.equal(next.slots.signals.provenance, 'self')
  const sensitive = await a('interviews', { type: 'open', opening: opening + 'https://example.invalid' })
  assert.ok(!sensitive.localAI.eligible)
  await a('interviews/' + sensitive.id + '/question', body, 409)
})

test('本机追问 · 推理期间改回答、暂停或退出，迟到提问不得写回', async t => {
  let respond, requested
  const { a, again } = await setup(t, {
    questionModel: () => new Promise(resolve => { respond = resolve; requested() })
  })
  const b = await again()
  for (const action of ['edit', 'pause', 'logout']) {
    const iv = await a('interviews', { type: 'open', opening: '上周我审核一笔退货申请，顾客希望尽快处理小额商品退货。' })
    const path = 'interviews/' + iv.id
    const started = new Promise(resolve => { requested = resolve })
    const reply = a(path + '/question', { turnVersion: iv.turnVersion, confirmed: true }, 409)
    await started
    if (action === 'logout') await a('auth/logout', {})
    else await b(path + '/' + action, action === 'pause' ? {} : { turn: 1, text: '昨天核对的是另一次虚构申请。' })
    respond('审核这笔退货申请时，最先引起你注意的是什么？')
    await reply
    assert.ok(!(await b(path)).turns.some(x => x.engine === 'qwen3-local'))
  }
})
