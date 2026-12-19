// 两个合成账号并发访问同一对真实进程，不使用工作目录的数据库、账号、密钥或 Persome。
import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { existsSync, mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { openAccounts } from '../../inbox/src/accounts.mjs'
import { sample, example, product } from '../../inbox/examples/sample.mjs'
import { describeSource } from '../../../packages/personal-agent/persome.mjs'
import { sandbox } from '../scripts/sandbox.mjs'

const credentials = name => ({ username: 'synthetic-' + name, password: randomUUID() })
const grant = { name: 'Codex', permission: 'draft_only', days: 7, confirmed: true }
const opts = { seed: false, quiet: true, fixture: false }
let env, a, b, ca, cb
async function call(origin, token, path, body, status = 200) {
  const response = await fetch(origin + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  assert.equal(response.status, status, path + ' HTTP ' + response.status + ' (expected ' + status + ')')
  return response.json()
}
const api = (actor, ...args) => call(env.origin, actor?.token, ...args)
const inbox = (token, ...args) => call(env.inboxUrl, token, ...args)
async function accounts() {
  return Promise.all([ca, cb].map(c => api(null, 'auth/register', c)))
}
async function client(t, token, stdio = false) {
  const c = new Client({ name: 'synthetic', version: '1' })
  t.after(() => c.close())
  const transport = stdio ? new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL('../../inbox/src/server.mjs', import.meta.url))],
    env: { PRAXIS_DATA: env.inboxData, PRAXIS_MCP_TOKEN: token }
  }) : new StreamableHTTPClientTransport(new URL('/mcp', env.inboxUrl), {
    requestInit: { headers: { Authorization: 'Bearer ' + token } }
  })
  await c.connect(transport)
  return async (name, args, blocked = false) => {
    const r = await c.callTool({ name: 'praxis_' + name, arguments: args })
    assert.equal(!!r.isError, blocked, name)
    return r.structuredContent
  }
}
async function reviewer(actor) {
  const url = new URL((await api(actor, 'links/inbox', {})).url)
  assert.equal(url.origin, env.inboxUrl)
  const ticket = url.hash.slice(1)
  const { token } = await inbox(ticket, 'session', {})
  await inbox(ticket, 'session', {}, 401)
  return token
}
before(async () => { env = await sandbox(opts) })
beforeEach(async () => {
  ca = credentials('alpha-' + randomUUID().slice(0, 8))
  cb = credentials('beta-' + randomUUID().slice(0, 8))
  ;[a, b] = await accounts()
})
after(async () => { await env?.close() })

test('同机双账号注册、密码登录、作用域及未绑定记忆来源均由服务端校验', async () => {
  for (const key of ['id', 'memorySpaceId']) assert.notEqual(a.user[key], b.user[key])
  assert.notEqual(a.user.agent.id, b.user.agent.id)
  assert.notEqual(a.token, b.token)
  await api(null, 'auth/register', { ...ca, username: ca.username.toUpperCase() }, 409)
  await api(null, 'auth/register', { ...ca, password: 'short' }, 400)
  await api(null, 'auth/register', { ...ca, userId: b.user.id }, 400)
  await api(null, 'auth/login', { ...ca, password: cb.password }, 401)
  await api(null, 'auth/me', undefined, 401)
  await api({ token: 'a'.repeat(64) }, 'memories', undefined, 401)
  await api(a, 'settings', { memory: { persome: true } }, 403)
  assert.equal((await api(b, 'personal/discover', { manual: true })).status, 'disabled')
  await api(a, 'agent', { name: '甲的助手' })
  await api(b, 'agent', { name: '乙的助手' })
  await api(b, 'agent', { name: '共用', userId: a.user.id }, 400)
  assert.equal((await api(a, 'agent')).name, '甲的助手')
  assert.equal((await api(b, 'auth/me')).user.agent.name, '乙的助手')
  assert.notEqual((await api(a, 'wallet')).identity, (await api(b, 'wallet')).identity)
  assert.ok(!existsSync(join(env.studioData, 'studio.sqlite')))
  for (const actor of [a, b]) assert.ok(existsSync(join(env.studioData, 'users', actor.user.id, 'studio.sqlite')))
})

async function learn(actor, text) {
  const memory = await api(actor, 'memories', { text, confirmed: true })
  assert.equal(memory.spaceId, actor.user.memorySpaceId)
  assert.equal(memory.agentId, actor.user.agent.id)
  const iv = await api(actor, 'interviews', { type: 'memory', memoryId: memory.id })
  await api(actor, 'interviews/' + iv.id + '/answer', { type: 'text', text: '虚构情景中出现了两个备选方案，我们决定用小样本验证。' })
  await api(actor, 'interviews/' + iv.id + '/finish', {})
  const cap = await api(actor, 'interviews/' + iv.id + '/save', { verdict: 'accurate' })
  assert.equal(cap.agentId, actor.user.agent.id)
  assert.ok(cap.sources.some(item => item.type === 'memory' && item.ref === memory.id))
  return { memory, iv, cap }
}

test('双向拒绝越权读写记忆、采访、经验、订单和导出，重登仍只看到自己的数据', async () => {
  await api(a, 'memories', { text: '未确认', confirmed: false }, 400)
  await api(b, 'memories', { text: '错位', confirmed: true, spaceId: a.user.memorySpaceId }, 400)
  const [first, second] = await Promise.all([
    learn(a, '虚构甲组记忆，判断前先做一轮访谈。'), learn(b, '虚构乙组记忆，判断前先安排回归测试。')
  ])
  for (const [actor, own, other] of [[a, first, second], [b, second, first]]) {
    const { memory, iv, cap } = other
    assert.deepEqual((await api(actor, 'memories')).map(x => x.id), [own.memory.id])
    await api(actor, 'memories/' + memory.id, undefined, 404)
    await api(actor, 'memories/' + memory.id + '/delete', { confirmed: true }, 404)
    await api(actor, 'interviews', { type: 'memory', memoryId: memory.id }, 404)
    await api(actor, 'interviews/' + iv.id, undefined, 404)
    await api(actor, 'interviews/' + iv.id + '/abandon', {}, 404)
    await api(actor, 'capabilities/' + cap.id, undefined, 404)
    await api(actor, 'capabilities/' + cap.id + '/delete', { confirmed: true }, 404)
    await api(actor, 'capabilities/' + cap.id + '/edit', { field: 'name', value: '错位' }, 404)
    const exported = JSON.stringify(await api(actor, 'export'))
    assert.ok(exported.includes(own.memory.text))
    for (const foreign of [memory.text, memory.id, iv.id, cap.id, actor.token]) assert.ok(!exported.includes(foreign))
  }
  const order = await api(a, 'market/sample-sales/buy', { confirmed: true, problem: '虚构情景下如何确定试用结果是否可靠？' })
  await api(b, 'orders/' + order.id, undefined, 404)
  assert.equal((await api(b, 'orders')).length, 0)
  const again = await api(null, 'auth/login', ca)
  assert.equal((await api(again, 'memories'))[0].id, first.memory.id)
  assert.equal(again.user.agent.id, a.user.agent.id)
  await api(again, 'auth/logout', {})
  await api(again, 'export', undefined, 401)
})

test('MCP 两个账号可同名同请求号，跨账号/客户端不可读写，撤销对已连 stdio 即时生效', async t => {
  await api(a, 'mcp/grants', { ...grant, permission: 'read' }, 400)
  await api(a, 'mcp/grants', { ...grant, confirmed: false }, 400)
  const [ga, gb] = await Promise.all([a, b].map(u => api(u, 'mcp/grants', grant)))
  const another = await api(a, 'mcp/grants', grant)
  const [stdio, httpA, httpB, other] = await Promise.all([
    client(t, ga.token, true), client(t, ga.token), client(t, gb.token), client(t, another.token)
  ])
  assert.notEqual(ga.token, gb.token)
  const list = await api(b, 'mcp/grants')
  assert.deepEqual(list.map(x => x.id), [gb.id])
  assert.ok(!JSON.stringify(list).includes(gb.token))
  await api(ga, 'memories', undefined, 401)
  await inbox(ga.token, 'list', {}, 401)
  await inbox(a.token, 'list', {}, 401)
  await httpA('create_draft', { ...sample, situation: '禁止把合成测试令牌写进草稿 ' + 'mcp_' + 'b'.repeat(64) }, true)
  await api(a, 'mcp/grants/' + gb.id + '/revoke', {}, 404)
  const [da, db] = await Promise.all([stdio('create_draft', sample), httpB('create_draft', { ...sample, title: '乙组虚构报名超时处理' })])
  assert.notEqual(da.draftId, db.draftId)
  const ref = { draftId: da.draftId }
  assert.equal((await httpA('create_draft', sample)).duplicate, true)
  for (const who of [httpB, other]) {
    for (const tool of ['preview_skill', 'get_feedback', 'validate_skill']) await who(tool, ref, true)
    await who('add_evidence', { ...example, ...ref }, true)
  }
  await api(b, 'interviews', { type: 'agent-draft', ...ref }, 404)
  const [ra, rb] = await Promise.all([reviewer(a), reviewer(b)])
  await inbox(rb, 'list', { userId: a.user.id }, 400)
  await api({ token: ra }, 'home', undefined, 401)
  const mine = (await inbox(ra, 'list', {})).drafts
  assert.deepEqual(mine.map(x => x.draftId), [da.draftId])
  assert.deepEqual((await inbox(rb, 'list', {})).drafts.map(x => x.draftId), [db.draftId])
  for (const path of ['share', 'remove', 'export']) {
    const fields = path === 'share' ? { note: 'checked' } : { confirmed: true }
    await inbox(rb, path, { ...ref, revision: mine[0].revision, ...fields }, 409)
  }
  await api(a, 'mcp/grants/' + ga.id + '/revoke', {})
  await stdio('create_draft', product, true)
  await assert.rejects(httpA('preview_skill', ref), /请重新授权/)
  const revoked = await fetch(env.inboxUrl + '/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + ga.token } })
  assert.equal(revoked.status, 401)
  await httpB('preview_skill', { draftId: db.draftId })
  await api(a, 'settings', { memory: { agentDrafts: false } })
  await inbox(ra, 'list', {}, 401)
  await api(a, 'mcp/grants', grant, 403)
  await api(a, 'links/inbox', {}, 403)
  assert.ok((await api(a, 'mcp/grants')).every(x => !x.active))
  await api(a, 'settings', { memory: { agentDrafts: true } })
  assert.ok((await api(a, 'mcp/grants')).every(x => !x.active))
  assert.ok((await api(b, 'mcp/grants'))[0].active)
  await inbox(rb, 'list', {})
})

test('改密注销本账号全部登录、短票据及 MCP 授权，清空甲账号不会影响乙', async t => {
  await Promise.all([learn(a, '甲组在开发前先核对需求。'), learn(b, '乙组在开发前先估算成本。')])
  const gb = await api(b, 'mcp/grants', grant)
  const write = await client(t, gb.token)
  await write('create_draft', product)
  const login = await api(null, 'auth/login', ca)
  const review = await reviewer(a)
  await api(a, 'mcp/grants', grant)
  const next = randomUUID()
  await api(a, 'auth/password', { password: cb.password, next }, 403)
  await api(a, 'auth/password', { password: ca.password, next })
  for (const u of [a, login]) await api(u, 'auth/me', undefined, 401)
  await inbox(review, 'list', {}, 401)
  await api(null, 'auth/login', ca, 401)
  const signed = await api(null, 'auth/login', { ...ca, password: next })
  assert.ok((await api(signed, 'mcp/grants')).every(x => !x.active))
  const own = await api(b, 'export')
  await api(signed, 'wipe', { confirmed: true })
  assert.deepEqual(await api(signed, 'memories'), [])
  assert.deepEqual(await api(signed, 'capabilities'), [])
  for (const kind of ['memories', 'capabilities', 'interviews']) assert.deepEqual((await api(b, 'export'))[kind], own[kind])
  assert.equal((await api(b, 'agent-drafts')).drafts.length, 1)
  assert.equal((await api(b, 'mcp/grants'))[0].active, true)
})

test('Persome 绑定拒绝目录别名、重复连接和注册名，解除或换源后必须重新同意', async () => {
  const auth = openAccounts(env.inboxData)
  try {
    const root = join(env.studioData, 'synthetic-root')
    const alt = join(env.studioData, 'synthetic-alt')
    const alias = join(env.studioData, 'alias')
    mkdirSync(root); mkdirSync(alt); symlinkSync(root, alias)
    const descriptor = (n, directory, id) => describeSource(n, {
      command: '/synthetic/persome', env: { PERSOME_ROOT: directory, PERSOME_CONNECTION_ID: id }
    })
    const src = descriptor('persome-beta', root, 'beta')
    auth.bindSource(b.user.id, src)
    assert.throws(() => auth.bindSource(a.user.id, descriptor('persome-alpha', alias, 'other')))
    assert.throws(() => auth.bindSource(a.user.id, descriptor('persome-alpha', alt, 'beta')))
    assert.throws(() => auth.bindSource(a.user.id, descriptor('persome-beta', alt, 'other')))
    await api(b, 'settings', { memory: { persome: true } })
    assert.equal((await api(b, 'settings')).memory.persome, true)
    auth.unbindSource(b.user.id)
    auth.bindSource(b.user.id, descriptor('persome-new', alt, 'changed'))
    assert.equal((await api(b, 'settings')).memory.persome, false)
    auth.unbindSource(b.user.id)
    await api(b, 'settings', { memory: { persome: true } }, 403)
  } finally { auth.close() }
})

test('两套合成 Personal Agent 记忆来源、邀请及确认票据独立，保存仅到本人私有草稿箱', async t => {
  const reads = new Map()
  const local = await sandbox({ ...opts, patternSource: async ({ userId, agentId, memorySpaceId }) => {
    reads.set(userId, { agentId, memorySpaceId })
    return [{ id: 'verify', title: '模拟记忆 ' + userId }]
  } })
  t.after(local.close)
  const use = (u, ...args) => call(local.origin, u?.token, ...args)
  const [first, second] = await Promise.all([ca, cb].map(c => use(null, 'auth/register', c)))
  await use(first, 'settings', { memory: { persome: true } })
  assert.equal((await use(second, 'personal/discover', { manual: true })).status, 'disabled')
  await use(second, 'settings', { memory: { persome: true } })
  const [one, two] = await Promise.all([first, second].map(u => use(u, 'personal/discover', { manual: true })))
  for (const [u, item] of [[first, one], [second, two]]) {
    assert.equal(item.card.title, '模拟记忆 ' + u.user.id)
    assert.deepEqual(reads.get(u.user.id), { agentId: u.user.agent.id, memorySpaceId: u.user.memorySpaceId })
  }
  assert.notEqual(one.ticket, two.ticket)
  const { title, situation, steps, limits } = product
  const summary = { title, situation, steps, limits }
  const digest = createHash('sha256').update(JSON.stringify(summary)).digest('hex')
  const ticket = one.ticket
  await use(second, 'personal/review', { ticket, digest }, 409)
  const { review } = await use(first, 'personal/review', { ticket, digest })
  const approved = { ticket, review, summary, confirmed: true }
  await use(second, 'personal/save', approved, 409)
  await use(first, 'personal/save', { ...approved, confirmed: false }, 400)
  assert.equal((await use(first, 'agent-drafts')).drafts.length, 0)
  await use(first, 'personal/save', approved)
  assert.equal((await use(first, 'agent-drafts')).drafts.length, 1)
  assert.equal((await use(second, 'agent-drafts')).drafts.length, 0)
  await use(second, 'personal/decline', { ticket: two.ticket, action: 'later' })
})
