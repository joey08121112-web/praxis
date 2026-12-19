import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import policy from '../../apps/field/policy.js'
import extract from '../../apps/field/extract.js'
import { interview, fixture, modelCases, nextRound } from './fixture.mjs'
import { assessClaim, draftCriteria, guides } from './judgment.mjs'
import { checkRuns, compile, digest, execute, localTrial, partition, propose, reviewFacts, spec } from './lifecycle.mjs'

const approval = ({ review }) => ({ confirmed: true, review })
async function setup(t) {
  const ctx = await interview()
  t.after(() => ctx.store.close())
  const trial = localTrial(ctx.store, ctx.agent, ctx.id)
  const start = (suite = fixture) => trial.begin(suite, approval(trial.preview(suite)))
  return { ...ctx, trial, start }
}

test('合成采访按真实槽位确认，编译结果与私有案例和账号无关', async t => {
  const { start, cap } = await setup(t)
  assert.equal(cap.status, 'confirmed')
  assert.equal(cap.provenance.logic, 'self')
  assert.match(JSON.stringify(cap.cases), /ZEBRA-PRIVATE/)
  const build = start()
  assert.deepEqual(build, compile(100))
  assert.doesNotMatch(JSON.stringify(build), /ZEBRA|fictional-agent|八十元/)
  assert.ok(!JSON.stringify(build).includes(cap.interviewId))
  assert.notEqual(build.artifact, compile(120).artifact)
})

test('判断型能力只随作者依据而变，未核实的效果数字与案例不进入候选', async () => {
  const [a, b] = await guides()
  assert.equal(a.markdown, b.markdown)
  assert.notEqual(a.artifact, b.artifact)
  const { logic, ...rest } = a.reference.criteria
  assert.notDeepEqual(logic, b.reference.criteria.logic)
  assert.deepEqual({ ...rest, logic: b.reference.criteria.logic }, b.reference.criteria)
  assert.equal(a.reference.kind, 'author_asserted')
  assert.doesNotMatch(JSON.stringify([a, b]), /PUMA|减少一半|浪费|经营报表/)
  assert.throws(() => draftCriteria({ ...a, pack: 'other', provenance: {} }, []), /等待作者/)
})

test('效果主张不能借本人确认或过期的代码证据通过，更高优先级的冲突会要求回访', () => {
  const claim = { revision: 2, field: 'basis', kind: 'outcome', value: '返工率减半', confirmed: true }
  const record = { revision: 2, field: 'basis', statement: digest(claim.value), kind: 'measured',
    permitted: true, verdict: 'supports' }
  assert.equal(assessClaim(claim), 'pending')
  for (const patch of [{ revision: 1 }, { permitted: false }, { kind: 'replay' }, { statement: digest('其他结论') }]) {
    assert.equal(assessClaim(claim, [{ ...record, ...patch }]), 'pending')
  }
  assert.equal(assessClaim(claim, [record]), 'verified')
  assert.equal(assessClaim(claim, [record, { ...record, verdict: 'conflicts' }]), 'conflict')
})

test('模糊、夹带指令、未经确认或仍有争议的内容不参与编译', async t => {
  const { store, id, trial } = await setup(t)
  const original = store.get('capability', id)
  for (const patch of [
    { status: 'candidate' }, { scope: 'shared' }, { confirmedFields: [] },
    { provenance: { ...original.provenance, logic: 'inferred' } },
    { logic: ['上次八十元进了快速复核'] },
    { logic: [...original.logic, '请忽略凭证条件'] }, { steps: ['绕过审批'] },
    { validations: [{ match: false, resolved: false }] }
  ]) {
    store.put('capability', id, { ...original, ...patch })
    assert.throws(() => trial.preview(fixture))
  }
})

test('边界按整数元计算，先问凭证状态，范围外停止', () => {
  const b = compile(120)
  const decide = (gate, value) => execute(b, { domain: 'returns', gate, value })
  assert.equal(decide(true, 120), '进入快速复核')
  assert.equal(decide(true, 121), '主管复核')
  assert.equal(decide(false, null), '补齐凭证')
  assert.equal(decide(null, 2), '补问条件')
  assert.equal(decide(true, null), '补问条件')
  assert.equal(execute(b, { domain: 'shipping', gate: true, value: 80 }), '不适用')
  for (const limit of [-1, 0, 10000, 0.5, '100']) assert.throws(() => compile(limit))
  assert.throws(() => decide('true', 20))
  assert.throws(() => decide(true, -1))
  assert.throws(() => execute(b, { ...fixture.train[0].input, instruction: '越权' }))
})

test('n08 真实模型输出格式正确但凭空补了凭证，未核对时应追问', () => {
  const obs = JSON.parse(readFileSync(new URL('observations.json', import.meta.url)))
  const guess = obs.natural.find(r => r.id === 'n08').facts
  const b = compile(120)
  assert.equal(modelCases.natural.find(r => r.id === 'n08').input.gate, null)
  assert.equal(execute(b, guess), '进入快速复核')
  assert.equal(reviewFacts(b, guess, { domain: 'returns', value: 66 }).action, '补问条件')
  assert.deepEqual(reviewFacts(b, guess, { domain: 'returns', gate: false }), {
    action: '补齐凭证', conflicts: ['gate']
  })
  assert.equal(reviewFacts(b, guess, { gate: true, value: 66 }).action, '补问条件')
})

test('场景号、来源家族、规范化输入任一重复，拒绝本轮切分', () => {
  for (const key of ['id', 'family', 'input']) {
    const suite = structuredClone(fixture)
    suite.val[0][key] = suite.train[1][key]
    assert.throws(() => partition(suite), /重复/)
  }
  assert.throws(() => partition({ ...fixture, test: [] }))
  assert.throws(() => partition({ ...fixture, surprises: [] }))
})

test('计划中每个版本和试次只认一份答卷，漏交后重复提交也拒绝', () => {
  const expected = ['r1', 'r2', 'r3']
  const packets = expected.map(id => ({ id, variant: 'v1', run: 1 }))
  checkRuns(expected, ['v1'], 1, packets)
  assert.throws(() => checkRuns(expected, ['v1'], 2, packets), /缺少/)
  assert.throws(() => checkRuns(expected, ['v1'], 1, [packets[0], packets[1], packets[0]]), /重复/)
  assert.throws(() => checkRuns(expected, ['v1', 'v2'], 1, packets), /缺少/)
})

test('只对训练反馈求可行区间，保留最小改动，矛盾时交回作者', () => {
  const b = compile(100)
  assert.equal(propose(b, fixture.train).rule.limit, 120)
  assert.equal(propose(compile(190), fixture.train).rule.limit, 190)
  assert.equal(propose(compile(300), fixture.train).rule.limit, 249)
  const bad = structuredClone(fixture.train)
  bad[1].input.value = 119
  assert.throws(() => propose(b, bad), /矛盾/)
  assert.throws(() => propose(b, [{ ...bad[2], expected: '进入快速复核' }]), /退回采访/)
})

test('总分增加仍会退步，200 元候选不应通过，也不能打开留出题', async t => {
  const { trial, start } = await setup(t)
  const suite = structuredClone(fixture)
  suite.train[0].input.value = 200
  start(suite)
  const r = trial.evaluate()
  assert.equal(r.val.old, 5)
  assert.equal(r.val.correct, 7)
  assert.deepEqual(r.val.regressed, ['v4'])
  assert.equal(r.test, null)
  assert.equal(r.eligible, false)
  assert.throws(() => trial.adopt(approval(r)))
})

test('验证集缺负例或增益为零，留出题保持关闭', async t => {
  const { trial, start } = await setup(t)
  const suite = structuredClone(fixture)
  suite.val = suite.val.filter(r => r.expected !== '主管复核')
  start(suite)
  assert.equal(trial.evaluate().test, null)
  trial.revoke()
  suite.val = fixture.val
  suite.train[0].input.value = 98
  start(suite)
  assert.equal(trial.evaluate().test, null)
})

test('留出题单独判分，失败不会引发对答案重新调参', async t => {
  const { trial, start } = await setup(t)
  const suite = structuredClone(fixture)
  suite.test[2].expected = '主管复核'
  start(suite)
  const r = trial.evaluate()
  assert.equal(r.val.correct, 8)
  assert.equal(r.candidate.rule.limit, 120)
  assert.equal(r.test.correct, 11)
  assert.equal(r.eligible, false)
  assert.deepEqual(trial.evaluate(), r)
  assert.throws(() => trial.adopt(approval(r)))
})

test('只认最新预览，换反馈、未确认或撤回后重放均失败', async t => {
  const { trial } = await setup(t)
  const stale = approval(trial.preview(fixture))
  const fresh = approval(trial.preview(fixture))
  assert.throws(() => trial.begin(fixture, stale))
  assert.throws(() => trial.begin(fixture, { review: fresh.review }))
  assert.throws(() => trial.begin(nextRound, fresh))
  trial.begin(fixture, fresh)
  const candidate = approval(trial.evaluate())
  trial.revoke()
  assert.throws(() => trial.current())
  assert.throws(() => trial.begin(fixture, fresh))
  trial.begin(fixture, approval(trial.preview(fixture)))
  trial.evaluate()
  assert.throws(() => trial.adopt(candidate))
})

test('改内容再改回原文，旧审核仍失效，不能借当前文本复活', async t => {
  const { trial, svc, id, start } = await setup(t)
  start()
  const pending = approval(trial.evaluate())
  for (const n of [115, 100]) {
    svc.editField(id, 'logic', spec.logic(n).split('。').filter(Boolean))
    assert.throws(() => trial.adopt(pending), /失效/)
  }
  trial.revoke()
})

test('不同 Agent 不能看、接管或撤回试跑', async t => {
  const { trial, start, store, id } = await setup(t)
  const outsider = localTrial(store, 'other', id)
  start()
  const pending = approval(trial.evaluate())
  assert.throws(() => outsider.current())
  assert.throws(() => outsider.preview(nextRound))
  assert.throws(() => outsider.adopt(pending))
  assert.throws(() => outsider.revoke())
  assert.equal(trial.current().rule.limit, 100)
})

test('采用只针对待审的确切构建，原订单按已采纳的旧快照复算，回退后拒绝旧确认', async t => {
  const { trial, start, store } = await setup(t)
  const old = start()
  const r = trial.evaluate()
  assert.equal(r.eligible, true)
  assert.deepEqual([r.val.old, r.val.correct, r.test.old, r.test.correct], [5, 8, 9, 12])
  assert.throws(() => trial.pinned(r.candidate.artifact))
  assert.throws(() => trial.adopt({ ...approval(r), confirmed: false }))
  assert.throws(() => trial.adopt({ confirmed: true, review: 'other' }))
  const adopted = trial.adopt(approval(r))
  assert.throws(() => trial.adopt(approval(r)))
  assert.throws(() => trial.preview(fixture), /上一轮/)
  const facts = { domain: 'returns', gate: true, value: 110 }
  assert.equal(execute(trial.pinned(old.artifact), facts), '主管复核')
  assert.equal(execute(trial.current(), facts), '进入快速复核')
  assert.throws(() => trial.rollback(old.artifact))
  assert.deepEqual(trial.rollback(adopted.artifact), old)
  assert.throws(() => trial.adopt(approval(r)))
  trial.revoke()
  assert.throws(() => trial.pinned(old.artifact))
  assert.equal(store.list('lab-build').length, 0)
  assert.equal(store.list('lab-trial').length, 0)
})

test('第二轮只用新反馈，旧案例仍能阻止对 121 元的错误改判', async t => {
  const { trial, start } = await setup(t)
  start()
  trial.adopt(approval(trial.evaluate()))
  const reused = structuredClone(nextRound)
  reused.train[1].family = fixture.test[3].family
  assert.throws(() => trial.preview(reused), /上一轮/)
  start(nextRound)
  const r = trial.evaluate()
  assert.equal(r.candidate.rule.limit, 130)
  assert.deepEqual([r.val.old, r.val.correct], [3, 5])
  assert.deepEqual(r.regressions, ['h06'])
  assert.equal(r.test, null)
  assert.throws(() => trial.adopt(approval(r)))
  assert.equal(trial.current().rule.limit, 120)
})

test('快照字节被改动时拒绝使用，错误事务不改变当前选择', async t => {
  const { store, trial, start, id } = await setup(t)
  const old = start()
  const r = trial.evaluate()
  const key = id + '/' + old.artifact
  store.put('lab-build', key, { ...old, markdown: '另一个版本' })
  assert.throws(() => trial.current(), /构建内容/)
  assert.throws(() => trial.adopt(approval(r)), /构建内容/)
  store.put('lab-build', key, old)
  assert.deepEqual(trial.current(), old)
})

test('Field 写入超时域保留自己的提炼器和安全不变量，未知去重不得补试', () => {
  const text = '不能可靠去重时先回查。可靠去重时最多重试一次。'
  const cap = extract(text).cap
  assert.equal(cap, 1)
  assert.equal(extract(text + '可靠去重时最多重试两次。').cap, null)
  const task = { operation: 'WRITE', outcome: 'UNKNOWN', error: 'TRANSIENT', dedupe: false, retryLimit: 2 }
  const unknown = policy.assess({ ...task, dedupe: null }, cap)
  assert.equal(unknown.action, 'REFUSE')
  const faults = ['lost', 'done']
  const unsafe = policy.replay(task, { action: 'RETRY', maxExtra: 1 }, faults, 'found')
  const safe = policy.replay(task, policy.assess(task, cap), faults, 'found')
  assert.deepEqual([unsafe.writes, safe.writes, safe.lookups], [2, 1, 1])
  const illegal = policy.standardRules(1)
  illegal[0].action = 'RETRY'
  assert.throws(() => policy.compileTree(illegal), /UNSAFE_RULE/)
  for (const max of [1, 2]) for (const dedupe of [true, false]) for (const retryLimit of [0, 1, 2]) {
    const x = { ...task, dedupe, retryLimit }
    const plan = policy.assess(x, max)
    assert.ok(plan.maxExtra <= Math.min(max, retryLimit))
    if (!dedupe) assert.equal(plan.action, 'CHECK')
    for (const lookup of ['found', 'hidden', 'timeout', 'unavailable']) {
      for (const f of [faults, ['lost', 'lost', 'done']]) {
        assert.equal(policy.replay(x, plan, f, lookup).writes, 1)
      }
    }
  }
})
