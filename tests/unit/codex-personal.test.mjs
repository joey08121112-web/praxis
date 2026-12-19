import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, lstatSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { sandbox } from '../../apps/studio/scripts/sandbox.mjs'
import { openAccounts, accountDatabase } from '../../apps/inbox/src/accounts.mjs'
import { openStore } from '../../apps/studio/src/store.mjs'
import { describeSource } from '../../packages/personal-agent/persome.mjs'
import { deviceFile } from '../../packages/personal-agent/device.mjs'
import { codexAction } from '../../packages/personal-agent/codex.mjs'
import { DAY } from '../../packages/personal-agent/patterns.mjs'

const consent = { days: 7, confirmed: true, permission: 'draft_only' }
const sample = { title: '判断是否需复核', situation: '说明与观察不一致时', steps: ['先找到原始定义', '再核对实际行为'], limits: '只凭印象不下结论' }
async function fixture(t) {
  const env = await sandbox({ quiet: true, seed: false, fixture: false })
  t.after(env.close)
  const { origin, inboxData, studioData } = env
  async function api(user, path, body, expected = 200) {
    const response = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: 'Bearer ' + user.token } : {}) }
    })
    assert.equal(response.status, expected, path)
    return response.json()
  }
  const [a, b] = await Promise.all(['a', 'b'].map(k => api(null, 'auth/register', { username: 'test_' + k, password: randomUUID() })))
  const accounts = openAccounts(inboxData)
  try {
    accounts.bindSource(a.user.id, describeSource('persome', {
      command: '/synthetic/persome', env: { PERSOME_ROOT: studioData }
    }))
  } finally { accounts.close() }
  let reads = 0, now = Date.now()
  const source = async () => { reads++; return [{ id: 'verify', title: '合成观察' }] }
  const run = (args, body, override = source) => codexAction(args, body, { inboxData, studioData, source: override, time: () => now })
  const docs = () => {
    const store = openStore(accountDatabase(studioData, a.user.id, 'studio.sqlite'))
    try { return ['agent-reminder', 'memory', 'interview', 'capability'].flatMap(kind => store.list(kind)) }
    finally { store.close() }
  }
  return { a, b, api, run, docs, advance: ms => { now += ms }, reads: () => reads, file: deviceFile(inboxData),
    drafts: async user => (await api(user, 'agent-drafts')).drafts, settings: patch => api(a, 'settings', patch),
    pair: async () => {
      await api(a, 'settings', { memory: { persome: true } })
      return api(a, 'personal/codex', consent)
    } }
}

test('Codex 只在本机主数据源的本人登录、开关与独立设备授权同时有效时观察', async t => {
  const { a, b, api, settings, run, file, reads, advance } = await fixture(t)
  assert.equal((await run(['review', 'verify'])).status, 'unpaired')
  await api(null, 'personal/codex', consent, 401)
  for (const user of [a, b]) await api(user, 'personal/codex', consent, 403)
  await settings({ memory: { persome: true } })
  assert.equal((await api(a, 'personal/codex')).status, 'available')
  for (const bad of [{ days: 31 }, { confirmed: false }, { permission: 'publish' }, { path: 'x' }, { userId: b.user.id }])
    await api(a, 'personal/codex', { ...consent, ...bad }, 400)
  assert.equal((await api(a, 'mcp/grants')).length, 0)
  const connected = await api(a, 'personal/codex', consent)
  assert.deepEqual(Object.keys(connected).sort(), ['expires', 'grant', 'status'])
  assert.equal(lstatSync(file).mode & 0o777, 0o600)
  assert.equal((await api(b, 'personal/codex')).status, 'unavailable')
  await api(b, 'personal/codex', consent, 403)
  await api(a, 'personal/codex', consent, 403)
  assert.equal((await run(['status'])).status, 'ready')
  chmodSync(file, 0o644)
  assert.equal((await run(['review', 'verify'])).status, 'offline')
  chmodSync(file, 0o600)
  await settings({ interview: { review: false } })
  assert.equal((await run(['review', 'verify'])).status, 'quiet')
  assert.equal((await run(['moments', 'not-a-topic'])).status, 'invalid')
  assert.equal(reads(), 0)
  assert.equal((await run(['moments', 'verify'])).status, 'invite')
  assert.equal((await api(a, 'personal/discover', {})).status, 'quiet')
  assert.equal(reads(), 1)
  advance(8 * DAY)
  assert.equal((await run(['moments', 'verify'])).status, 'unpaired')
  assert.equal(reads(), 1)
})

test('Codex 预览和拒绝不写正文，只有明确确认的同一版通过真实 stdio MCP 入本人私有草稿箱', async t => {
  const { pair, run, docs, drafts, a, b, advance, api } = await fixture(t)
  await pair()
  const one = await run(['review', 'verify'])
  assert.equal(one.status, 'invite')
  assert.equal((await run(['later', 'verify', one.reference])).status, 'quiet')
  assert.equal((await run(['review', 'verify'])).status, 'quiet')
  advance(DAY + 1)
  const { reference } = await run(['review', 'verify'])
  assert.notEqual(one.reference, reference)
  const args = ['save', 'verify', reference]
  const old = { ...sample, title: '已被替换的提案' }
  const original = await run(['preview', 'verify', reference], { summary: old })
  const preview = await run(['preview', 'verify', reference], { summary: sample })
  assert.equal((await run(args, { summary: old, review: original.review, confirmed: true })).status, 'changed')
  assert.equal((await api(a, 'personal/discover', { manual: true })).status, 'reviewing')
  assert.ok(!JSON.stringify(docs()).includes(preview.review))
  assert.deepEqual(preview.summary, sample)
  const body = { summary: sample, review: preview.review, confirmed: true }
  for (const invalid of [{ confirmed: false }, { raw: '私人回答' }, { summary: { ...sample, title: 'https://example.invalid' } }])
    assert.equal((await run(args, { ...body, ...invalid })).status, 'invalid')
  assert.equal((await run(args, { ...body, summary: { ...sample, title: '修改后' } })).status, 'changed')
  assert.equal((await run(['save', 'debug', reference], body)).status, 'expired')
  assert.equal((await run(['save', 'verify', one.reference], body)).status, 'expired')
  assert.equal((await drafts(a)).length, 0)
  assert.doesNotMatch(JSON.stringify(docs()), /判断是否|合成观察|私人回答|原始定义|verify/)
  const result = await run(args, body)
  assert.equal(result.status, 'private_draft')
  assert.equal((await run(args, body)).status, 'expired')
  const items = await drafts(a)
  assert.equal(items.length, 1)
  assert.equal(items[0].source, 'Codex')
  assert.equal(items[0].title, sample.title)
  assert.equal(items[0].examples, 0)
  assert.equal((await drafts(b)).length, 0)
})

test('撤销设备授权、关闭再打开记忆、临时变更授权时阻断旧采访和在途查询', async t => {
  const { api, a, pair, run, settings, drafts } = await fixture(t)
  const grant = await pair()
  const pending = await run(['review', 'verify'], undefined, async () => {
    await api(a, 'mcp/grants/' + grant.grant + '/revoke', {})
    return [{ id: 'verify', title: '不应显示' }]
  })
  assert.deepEqual(pending, { status: 'disabled' })
  assert.equal((await run(['status'])).status, 'unpaired')
  await pair()
  const { reference } = await run(['review', 'verify'])
  const { review } = await run(['preview', 'verify', reference], { summary: sample })
  assert.ok(review)
  const save = () => run(['save', 'verify', reference], { summary: sample, review, confirmed: true })
  await settings({ memory: { persome: false } })
  assert.equal((await save()).status, 'disabled')
  await settings({ memory: { persome: true } })
  assert.equal((await save()).status, 'expired')
  assert.equal((await drafts(a)).length, 0)
})
