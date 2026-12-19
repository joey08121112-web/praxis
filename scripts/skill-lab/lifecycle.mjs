// 仅供实验。复用 Field 的纯函数，不写 Field，不通过 MCP 扩权。
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import domains from '../../apps/field/domains.js'
import { checkCapability } from '../../packages/interview/index.mjs'

export const spec = {
  scenario: '模拟电商退货申请的复核分流，仅提供建议，不执行退款。',
  signals: '先核对凭证是否齐全，再核对商品金额的整数元数值',
  logic: n => '凭证不全时补齐凭证。凭证齐全且金额不超过' + n + '元时进入快速复核。超过上限则主管复核。',
  steps: '先确认是否为退货复核，按凭证状态和金额给出一种处理建议',
  exceptions: '缺少凭证状态或凭证齐全但金额未知时补问条件，非退货问题不适用'
}
const bound = z.number().int().min(1).max(9999)
const input = z.strictObject({
  domain: z.enum(['returns', 'shipping']), gate: z.boolean().nullable(), value: z.number().int().nonnegative().nullable()
})
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const item = z.strictObject({
  id: identifier, family: identifier, input,
  expected: z.enum(['进入快速复核', '主管复核', '补齐凭证', '补问条件', '不适用'])
})
const rows = z.array(item).min(1).max(500)
const requireThat = (ok, message) => { if (!ok) throw Error(message) }
// 仅对本实验以固定顺序构造的记录计算摘要，数据库中的内部标识不随 Skill 分发。
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')

function fingerprints(sets) {
  return Object.values(sets).flat().flatMap(r =>
    [digest(['id', r.id]), digest(['family', r.family]), digest(['input', r.input])])
}

export function partition(data) {
  const sets = z.strictObject({ train: rows, val: rows, test: rows }).parse(data)
  const all = fingerprints(sets)
  requireThat(new Set(all).size === all.length, '重复案例、同源场景或输入泄漏')
  return sets
}

// 调度器按题号、试次、版本预登记任务。缺项、重投、额外结果均不能发通过票。
export function checkRuns(cases, variants, count, results) {
  z.number().int().min(1).max(100).parse(count)
  const keys = z.array(identifier).min(1)
  const expected = new Set()
  for (const id of keys.parse(cases)) for (const variant of keys.parse(variants)) {
    for (let run = 1; run <= count; run++) expected.add(JSON.stringify([id, variant, run]))
  }
  requireThat(expected.size === cases.length * variants.length * count, '计划重复')
  for (const { id, variant, run } of results) {
    requireThat(expected.delete(JSON.stringify([id, variant, run])), '重复结果或任务不在计划内')
  }
  requireThat(!expected.size, '缺少评测结果')
}

// 领域适配器采用封闭的三句语法和预先审核的边界。材料中的自由文本不会进入指令区。
function source(cap, agent) {
  requireThat(cap && cap.agentId === agent && cap.scope === 'private', '非本账号私有能力')
  const check = checkCapability(cap)
  requireThat(['confirmed', 'verified', 'calibrating'].includes(cap.status) &&
    check.canConfirm && !check.open && !check.unconfirmed.length, '有未确认项或待核对分歧')
  for (const k of ['logic', 'scenario', 'signals', 'steps', 'exceptions']) {
    requireThat(cap.confirmedFields.includes(k) && ['self', 'guided', 'source'].includes(cap.provenance[k]), '字段待确认')
    if (k !== 'logic') requireThat((k === 'scenario' ? cap[k] : cap[k]?.join('。')) === spec[k], '超出受支持的模板')
  }
  const { limit } = domains.parse('returns', cap.logic.join('。'))
  requireThat(cap.logic.join('。') + '。' === spec.logic(limit), '规则有歧义')
  // 现有版本号兼含业务操作。实验先保守失效，正式接入宜拆出独立内容修订号。
  const key = digest([cap.id, agent, cap.interviewId, cap.versions.at(-1).v, cap.scenario, cap.signals, cap.logic,
    cap.basis, cap.steps, cap.exceptions, cap.provenance, cap.cases, cap.results, cap.sources])
  return { key, limit }
}

export function compile(limit) {
  bound.parse(limit)
  const name = 'praxis-return-review'
  const rule = { id: 'returns', limit }
  const markdown = [
    '---', 'name: ' + name,
    'description: 在模拟电商退货申请中，按凭证状态和商品金额选择复核通道。仅作分流建议，物流查询和实际退款操作不适用。',
    '---', '', '# 退货复核分流', '',
    '按顺序判断，命中第一条就停止。只给出对应的处理建议，不操作订单。', '',
    '1. 非退货复核场景，回答「不适用」。',
    '2. 凭证是否齐全还不清楚，回答「补问条件」。',
    '3. 已知凭证不全，无论金额多少都回答「补齐凭证」。',
    '4. 凭证齐全但缺少金额，回答「补问条件」。金额按非负整数元计。',
    '5. 凭证齐全且金额不超过' + limit + '元（含），回答「进入快速复核」。',
    '6. 凭证齐全且金额超过' + limit + '元，回答「主管复核」。', ''
  ].join('\n')
  const build = { compiler: 'returns/1', name, markdown, rule }
  return { ...build, artifact: digest(build) }
}

export function execute(build, facts) {
  const x = input.parse(facts)
  return x.domain === 'returns' ? domains.decide(build.rule, x) : '不适用'
}

// 仅演示受信表单和模型建议分别传入。正式入口须在服务端验证表单来源、权限和时效。
export function reviewFacts(build, suggestion, confirmed) {
  const trusted = input.partial().parse(confirmed)
  const guess = input.safeParse(suggestion)
  const conflicts = Object.keys(trusted).filter(k => guess.success && trusted[k] !== guess.data[k])
  const action = trusted.domain ? execute(build, {
    domain: trusted.domain, gate: trusted.gate ?? null, value: trusted.value ?? null
  }) : '补问条件'
  return { conflicts, action }
}

// 只允许改变一个整数。取所有已授权训练样本允许的区间内离原值最近的端点。
export function propose(current, training) {
  const examples = rows.parse(training)
  let min = 1, max = 9999
  for (const { input: x, expected } of examples) {
    if (x.domain !== 'returns' || !x.gate || x.value === null) continue
    if (expected === '进入快速复核') min = Math.max(min, x.value)
    if (expected === '主管复核') max = Math.min(max, x.value - 1)
  }
  requireThat(min <= max, '反馈矛盾，退回采访')
  const candidate = compile(Math.max(min, Math.min(max, current.rule.limit)))
  requireThat(examples.every(r => execute(candidate, r.input) === r.expected), '单改阈值不能解决，退回采访')
  return candidate
}

export function compare(old, candidate, data) {
  const details = rows.parse(data).map(({ id, input, expected }) => ({
    id, expected, before: execute(old, input), after: execute(candidate, input)
  }))
  const fixed = details.filter(r => r.before !== r.expected && r.after === r.expected).map(r => r.id)
  const regressed = details.filter(r => r.before === r.expected && r.after !== r.expected).map(r => r.id)
  const correct = details.filter(r => r.after === r.expected).length
  return { total: details.length, old: correct - fixed.length + regressed.length, correct, fixed, regressed, details }
}

// store 来自已选定账号的 Studio。例中的明确同意由合成夹具给出，不能用作实际身份验证。
export function localTrial(store, agent, id) {
  const read = () => source(store.get('capability', id), agent)
  const state = () => store.get('lab-trial', id)
  const put = data => store.put('lab-trial', id, data)
  function active() {
    const s = state()
    requireThat(s && s.agent === agent && s.key === read().key, '授权失效或源内容已变化')
    return s
  }
  const buildId = hash => id + '/' + hash
  function load(hash) {
    const b = store.get('lab-build', buildId(hash))
    requireThat(b && digest(b) === digest(compile(b.rule.limit)) && b.artifact === hash, '构建内容不一致')
    return b
  }
  function save(build) {
    const key = buildId(build.artifact)
    if (!store.get('lab-build', key)) store.put('lab-build', key, build)
    return load(build.artifact)
  }
  function plan(data, nonce) {
    const { key, limit } = read()
    const s = state() && active()
    const initial = s ? load(s.head) : compile(limit)
    const suite = partition(data)
    const seen = new Set(s?.seen)
    for (const f of fingerprints(suite)) {
      requireThat(!seen.has(f), '上一轮案例不得再次用于选择或留出评测')
      seen.add(f)
    }
    const review = digest([nonce, agent, id, key, s?.grant, initial.artifact, digest(suite), 'local-trial'])
    return { initial, review, key, suite, seen: [...seen] }
  }
  function preview(data) {
    return store.transaction(() => {
      const nonce = randomUUID()
      const { initial, review } = plan(data, nonce)
      store.put('lab-preview', id, { agent, nonce })
      return { initial, review }
    })
  }
  function begin(data, approval) {
    return store.transaction(() => {
      const p = store.get('lab-preview', id)
      requireThat(p && p.agent === agent, '请先预览本轮试跑')
      const { initial, review, key, suite, seen } = plan(data, p.nonce)
      requireThat(approval?.confirmed === true && approval.review === review, '须确认本版私有试跑和反馈集')
      const s = state()
      save(initial)
      store.remove('lab-preview', id)
      put({ agent, key, grant: randomUUID(), suite, seen, head: initial.artifact,
        history: s?.history || [initial.artifact], previous: s?.previous || null,
        protectedRows: s?.protectedRows || [], result: null })
      return initial
    })
  }
  function evaluate() {
    return store.transaction(() => {
      const s = active(), old = load(s.head)
      requireThat(s.suite, '请用新反馈开启一轮评测')
      if (s.result) return s.result // 同一轮重试只读原报告，不重复消费留出题
      const candidate = propose(old, s.suite.train)
      const val = compare(old, candidate, s.suite.val)
      // 旧版已揭晓的案例只用于防退步，禁止作为本轮独立成绩。
      const regressions = s.protectedRows.filter(r =>
        execute(old, r.input) === r.expected && execute(candidate, r.input) !== r.expected).map(r => r.id)
      const covered = (set, labels) => labels.every(label => set.some(r => r.expected === label))
      const core = ['主管复核', '进入快速复核', '补齐凭证', '补问条件']
      const passed = val.fixed.length > 0 && !val.regressed.length && !regressions.length && covered(s.suite.val, core)
      const test = passed ? compare(old, candidate, s.suite.test) : null
      const eligible = passed && test.correct === test.total && covered(s.suite.test, [...core, '不适用'])
      const report = { old, candidate, val, regressions, test, eligible }
      const review = digest([s.grant, s.key, s.head, digest(s.suite), report])
      const result = { ...report, review }
      put({ ...s, result })
      return result
    })
  }
  function adopt(approval) {
    return store.transaction(() => {
      const s = active()
      const { review, ...report } = s.result || {}
      requireThat(report.eligible && approval?.confirmed === true && approval.review === review &&
        review === digest([s.grant, s.key, s.head, digest(s.suite), report]), '未通过验证或确认已失效')
      load(s.head)
      const next = save(report.candidate)
      put({ ...s, previous: s.head, head: next.artifact, history: [...s.history, next.artifact],
        protectedRows: s.protectedRows.concat(Object.values(s.suite).flat()), result: null, suite: null })
      return next
    })
  }
  function rollback(expected) {
    return store.transaction(() => {
      const s = active()
      requireThat(s.head === expected && s.previous, '回退版本已变化')
      const old = load(s.previous)
      put({ ...s, grant: randomUUID(), head: s.previous, previous: null, result: null, suite: null })
      return old
    })
  }
  function revoke() {
    store.transaction(() => {
      const s = state(), p = store.get('lab-preview', id)
      requireThat((!s || s.agent === agent) && (!p || p.agent === agent), '无权撤销其他账号的试跑')
      for (const hash of s?.history || []) store.remove('lab-build', buildId(hash))
      store.remove('lab-trial', id)
      store.remove('lab-preview', id)
    })
  }
  function pinned(hash) {
    requireThat(active().history.includes(hash), '未采纳的版本')
    return load(hash)
  }
  return { preview, begin, evaluate, adopt, rollback, revoke, pinned, current: () => load(active().head) }
}
