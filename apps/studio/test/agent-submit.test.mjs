import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { environment, http } from './exchange-fixture.mjs'
import { agentFields } from './agent-submit-fixture.mjs'

const digest = x => createHash('sha256').update(x).digest('hex')
async function submit(origin, extra = {}) {
  const proof = randomBytes(32).toString('hex')
  const r = await http(origin)('skills/agent-submit', { challenge: digest(proof), source: 'claude-code', title: '新功能需求要不要排期', fields: agentFields, ...extra })
  const poll = (code = 200, token = proof) => http(origin, 'claim_' + token)('skills/agent-submit-status', { id: r.id }, code)
  return { ...r, proof, poll }
}

test('Agent 提交 → 本人用配对码核对并领取 → 对话里核对、生成技能包、上架', async t => {
  const { seller: a, buyer: b, origin } = await environment(t)

  // 字段不合格时直接退回给 Agent，不进入待领取
  const bad = await http(origin)('skills/agent-submit', { challenge: digest('x'), source: 'codex', title: '带网址的经验',
    fields: { ...agentFields, logic: ['看 https://example.com 上的说明再决定'] } })
  assert.equal(bad.status, 'needs_changes')
  assert.ok(bad.issues.some(i => i.field === 'logic'))
  assert.equal(bad.id, undefined)
  const pending = await http(origin)('skills/agent-submit', { challenge: digest('x'), source: 'codex', title: '还没核实的效果',
    fields: { ...agentFields, basis: '据说能提升 30% 的效率' } })
  assert.ok(pending.issues.some(i => i.field === 'basis' && i.code === 'pending'))

  // 身份字段、未知字段和缺必填项都拒绝
  await http(origin)('skills/agent-submit', { challenge: digest('x'), source: 'codex', title: '多余字段', fields: agentFields, userId: 'u1' }, 400)
  await http(origin)('skills/agent-submit', { challenge: digest('x'), source: 'codex', title: '缺例外', fields: { ...agentFields, exceptions: [] } }, 400)

  const s = await submit(origin)
  assert.equal(s.status, 'pending')
  assert.match(s.id, /^[0-9a-f]{32}$/)
  assert.match(s.code, /^\d{8}$/)
  assert.equal(s.approvalUrl, origin + '/#/agent-skill/' + s.id)
  assert.equal((await s.poll()).status, 'pending')
  await s.poll(410, randomBytes(32).toString('hex'))
  await http(origin)('skills/agent-submit-status', { id: s.id }, 401)

  // 必须登录；配对码错误会被拒绝
  await http(origin)('skills/agent-submission', { id: s.id, code: s.code }, 401)
  const wrong = s.code === '00000000' ? '11111111' : '00000000'
  await a('skills/agent-submission', { id: s.id, code: wrong }, 403)
  const seen = await a('skills/agent-submission', { id: s.id, code: s.code })
  assert.equal(seen.title, '新功能需求要不要排期')
  assert.deepEqual(seen.fields, agentFields)
  assert.equal(seen.source, 'claude-code')
  // 已被本人会话领取后，其他账号即使拿到配对码也看不到
  await b('skills/agent-submission', { id: s.id, code: s.code }, 410)
  await a('skills/agent-submission-accept', { id: s.id, code: s.code }, 400)

  const { interviewId } = await a('skills/agent-submission-accept', { id: s.id, code: s.code, confirmed: true })
  assert.equal((await s.poll()).status, 'accepted')
  await a('skills/agent-submission', { id: s.id, code: s.code }, 409)
  await a('skills/agent-submission-accept', { id: s.id, code: s.code, confirmed: true }, 409)

  // 存成「我的技能」里一次已整理好的对话；其他账号看不到
  const iv = await a('interviews/' + interviewId)
  assert.equal(iv.status, 'review')
  assert.equal(iv.origin.type, 'agent')
  assert.match(iv.turns[0].text, /Claude Code/)
  assert.deepEqual(iv.skill.fields, agentFields)
  assert.deepEqual(iv.skill.missing, [])
  assert.equal(iv.package, undefined, '技能包要等本人确认后才生成')
  await b('interviews/' + interviewId, undefined, 404)
  assert.ok((await a('interviews')).some(i => i.id === interviewId && i.origin.type === 'agent'))
  assert.deepEqual((await a('skills/mine')).selling, [], '领取后不会自动上架')

  // 本人在对话里改一条，再生成技能包并上架
  await a('interviews/' + interviewId + '/revise', { field: 'exceptions', mode: 'add', text: '老板点名要的先做', turnVersion: iv.turnVersion })
  const { issues, package: pkg } = await a('interviews/' + interviewId + '/package', {})
  assert.deepEqual(issues, [])
  assert.equal(pkg.compiler, 'praxis-market/1')
  const rules = JSON.parse(pkg.files['references/criteria.json'])
  assert.deepEqual(rules.exceptions, ['安全故障直接修', '老板点名要的先做'])
  const skill = await a('skills', { title: '新功能需求要不要排期', summary: '按使用人数和绕路成本判断新需求是否值得排期', price: 35, category: '产品', interview: interviewId })
  assert.deepEqual(skill.build, { name: pkg.name, digest: pkg.digest, compiler: 'praxis-market/1' })
})

test('拒绝与配对码试错上限', async t => {
  const { seller: a, origin } = await environment(t)
  const s = await submit(origin, { source: 'other', language: 'en', title: 'Feature request triage' })
  await a('skills/agent-submission-decline', { id: s.id, code: s.code })
  assert.equal((await s.poll()).status, 'declined')
  await a('skills/agent-submission', { id: s.id, code: s.code }, 409)
  assert.deepEqual(await a('interviews'), [])

  const t2 = await submit(origin)
  const wrong = t2.code === '00000000' ? '11111111' : '00000000'
  for (let i = 0; i < 4; i++) await a('skills/agent-submission', { id: t2.id, code: wrong }, 403)
  await a('skills/agent-submission', { id: t2.id, code: wrong }, 403)
  await a('skills/agent-submission', { id: t2.id, code: t2.code }, 410)
})
