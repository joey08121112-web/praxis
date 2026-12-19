// 时间可控的生命周期测试。只创建临时合成账号和测试用令牌。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, lstatSync, readFileSync, rmSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openAccounts, accountDatabase } from '../src/accounts.mjs'

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'praxis-identity-'))
  let time = Date.now()
  const db = openAccounts(dir, () => time)
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  return { dir, db, tick: ms => { time += ms } }
}
const person = () => ({ username: 'case-' + randomUUID().slice(0, 8), password: randomUUID() })
const grant = { name: 'test', permission: 'draft_only', days: 1, confirmed: true }

test('登录、一次性入口、审核与 MCP 授权各自到期，身份库没有密码和令牌原文', async t => {
  const { db, dir, tick } = setup(t)
  const input = person()
  const login = await db.authenticate('register', input)
  const actor = db.session(login.token)
  const { token } = db.createGrant(actor, grant)
  const ticket = db.delegate(actor, 'ticket')
  const submit = db.delegate(actor, 'submit')
  const review = db.redeem(db.delegate(actor, 'ticket'))
  const file = join(dir, 'accounts.sqlite')
  assert.equal(lstatSync(file).mode & 0o777, 0o600)
  const bytes = readFileSync(file)
  for (const value of [input.password, login.token, token, ticket, review.token, submit]) assert.equal(bytes.includes(value), false)
  assert.equal(db.withReview(review.token, id => id), actor.user.id)
  assert.equal(db.mcp(submit).id, actor.user.id)
  tick(45_001)
  assert.throws(() => db.redeem(ticket), { code: 401 })
  tick(75_000)
  assert.equal(db.mcp(submit), null)
  tick(30 * 60_000)
  assert.throws(() => db.withReview(review.token, () => assert.fail()), { code: 401 })
  assert.ok(db.session(login.token))
  tick(8 * 3600_000)
  assert.equal(db.session(login.token), null)
  assert.throws(() => db.delegate(actor, 'review'), { code: 401 })
  assert.throws(() => db.createGrant(actor, grant), { code: 401 })
  assert.equal(db.mcp(token).id, actor.user.id)
  tick(16 * 3600_000)
  assert.equal(db.mcp(token), null)
})

test('设备授权绑定唯一来源，解除绑定立即撤销该设备，保留独立的普通草稿授权', async t => {
  const { db } = setup(t)
  const a = db.session((await db.authenticate('register', person())).token)
  const b = db.session((await db.authenticate('register', person())).token)
  const source = { server: 'persome', rootKey: '1'.repeat(64), connectionKey: null, fingerprint: '2'.repeat(64) }
  db.bindSource(a.user.id, source)
  const regular = db.createGrant(a, { ...grant, name: 'Codex Personal Agent' })
  assert.equal(db.device(regular.token), null)
  const issue = actor => db.withStudio(actor, () => db.createDeviceGrant(actor, grant))
  assert.throws(() => issue(b), { code: 403 })
  const paired = issue(a)
  assert.equal(db.device(paired.token).id, a.user.id)
  db.unbindSource(a.user.id)
  assert.equal(db.device(paired.token), null)
  assert.equal(db.mcp(paired.token), null)
  assert.equal(db.mcp(regular.token).id, a.user.id)
  db.bindSource(b.user.id, source)
  assert.equal(db.device(issue(b).token).id, b.user.id)
  assert.equal(db.device(paired.token), null)
})

test('同名并发注册只成功一次，登录限速按规范化的用户名生效', async t => {
  const { db, tick } = setup(t)
  const one = person(), other = person()
  const attempts = await Promise.allSettled([db.authenticate('register', one),
    db.authenticate('register', { ...one, username: ' ' + one.username.toUpperCase() + ' ' })])
  assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1)
  assert.equal(attempts.find(x => x.status === 'rejected').reason.code, 409)
  for (let i = 0; i < 10; i++) {
    await assert.rejects(db.authenticate('login', { ...one, password: randomUUID() }), { code: 401 })
  }
  await assert.rejects(db.authenticate('login', one), { code: 429 })
  assert.ok((await db.authenticate('register', other)).user.id)
  tick(60_001)
  assert.ok((await db.authenticate('login', one)).user.id)
})

test('旧版无归属文件不被新用户打开，身份库替换后旧会话和跨进程授权失效', async t => {
  const { db, dir } = setup(t)
  const legacy = join(dir, 'inbox.sqlite')
  writeFileSync(legacy, 'synthetic legacy data')
  const login = await db.authenticate('register', person())
  const { token } = db.createGrant(db.session(login.token), grant)
  assert.equal(accountDatabase(dir, login.user.id, 'inbox.sqlite'), join(dir, 'users', login.user.id, 'inbox.sqlite'))
  assert.throws(() => accountDatabase(dir, '../../other', 'inbox.sqlite'), { code: 403 })
  assert.throws(() => accountDatabase(dir, login.user.id, '../inbox.sqlite'), { code: 403 })
  assert.equal(readFileSync(legacy, 'utf8'), 'synthetic legacy data')
  const file = join(dir, 'accounts.sqlite')
  renameSync(file, join(dir, 'replaced.sqlite'))
  writeFileSync(file, '')
  assert.throws(() => db.session(login.token), { code: 503 })
  assert.throws(() => db.mcp(token), { code: 503 })
})
