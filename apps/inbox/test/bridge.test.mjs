import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { existsSync, chmodSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sample, example } from '../examples/sample.mjs'
import { setup } from './harness.mjs'
import { draftInput, evidenceInput, validate, exportText } from '../src/drafts.mjs'

test('stdio 私有授权文件可用，缺少授权、旧通道名、权限过宽、链接或凭证冲突均拒绝', async t => {
  const { dir, key, connect } = await setup(t)
  const file = join(dir, 'synthetic-token')
  const credentials = { PRAXIS_MCP_TOKEN_FILE: file }
  writeFileSync(file, key('agent') + '\n', { mode: 0o600 })
  const { data } = await connect('test-file', credentials)
  const ref = await data('create_draft', sample)
  const http = await connect('http')
  assert.equal((await http.data('preview_skill', { draftId: ref.draftId })).title, sample.title)
  await assert.rejects(connect('test-file', { PRAXIS_CHANNEL: 'legacy' }))
  await assert.rejects(connect('test-file', { ...credentials, PRAXIS_MCP_TOKEN: key('agent') }))
  symlinkSync(file, file + '-link')
  await assert.rejects(connect('test-file', { PRAXIS_MCP_TOKEN_FILE: file + '-link' }))
  chmodSync(file, 0o640)
  await assert.rejects(connect('test-file', credentials))
})

test('stdio · 五项工具、重复请求、跨通道隔离与持久化', async t => {
  const { connect, post } = await setup(t)
  const { client, data } = await connect()
  assert.deepEqual((await client.listTools()).tools.map(x=>x.name).sort(),
    ['praxis_add_evidence', 'praxis_create_draft', 'praxis_get_feedback', 'praxis_preview_skill', 'praxis_validate_skill'])
  const { draftId } = await data('create_draft', sample)
  const ref = { draftId }
  assert.equal((await data('create_draft', sample)).duplicate, true)
  await assert.rejects(data('create_draft', { ...sample, title: '内容改变' }), /不一致/)
  assert.equal((await data('validate_skill', ref)).canRequestExport, false)
  assert.equal((await data('add_evidence', { ...example, draftId })).evidenceCount, 1)
  assert.equal((await data('add_evidence', { ...example, draftId })).duplicate, true)
  const preview = await data('preview_skill', ref)
  assert.equal(preview.canRequestExport, true)
  assert.equal(preview.publicationAllowed, false)
  assert.equal(preview.evidenceCount, 1)
  assert(!JSON.stringify(preview).includes(example.example))
  assert.equal((await (await post('/api/list')).json()).drafts.length, 1)
  const again = await connect()
  assert.equal((await again.data('preview_skill', ref)).title, sample.title)
  const other = await connect('other')
  await assert.rejects(other.data('preview_skill', ref), /通道/)
  await assert.rejects(other.data('add_evidence', { ...example, draftId }), /通道/)
})

test('Streamable HTTP · 主动分享意见、版本变更、作者授权导出、删除', async t => {
  const { connect, post } = await setup(t)
  const { data } = await connect('http')
  const { draftId } = await data('create_draft', sample)
  const ref = { draftId }
  const read = async () => (await data('get_feedback', ref)).feedback
  assert.deepEqual(await read(), [])
  assert.equal((await post('/api/share', { draftId, revision: 1, note:'example' })).status, 200)
  assert.equal((await read()).length, 1)
  await data('add_evidence', { draftId, ...example })
  assert.deepEqual(await read(), [])
  assert.equal((await post('/api/export', { draftId, revision: 1, confirmed:true })).status, 409)
  assert.equal((await post('/api/export', { draftId, revision: 2 })).status, 409)
  const args = { draftId, revision: 2, confirmed: true }
  const out = await (await post('/api/export', args)).json()
  assert.equal(out.markdown, sample.steps.join('\n') + '\n')
  assert.equal((await post('/api/remove', args)).status, 200)
  await assert.rejects(read(), /不存在/)
})
test('HTTP · 凭证不能混用，拒绝外部来源及过大的请求', async t => {
  const { post } = await setup(t)
  for (const [route, who] of [['/mcp', null], ['/mcp','author'], ['/api/list','agent'], ['/api/export','agent'], ['/api/share','agent'], ['/api/stop','agent']]) {
    assert.equal((await post(route, {}, who)).status, 401)
  }
  assert.equal((await post('/api/list', {}, 'author', { Origin:'https://example.com' })).status, 403)
  assert.equal((await post('/mcp', { a: 'x'.repeat(33000) }, 'agent')).status, 413)
})
test('拒绝无授权、常见敏感信息与额外字段，通用经验只进草稿箱', async t => {
  const { connect, post } = await setup(t)
  const { data } = await connect()
  for (const extra of [{ permission:'publish' }, { permission: undefined }, { rawHistory:'原始对话' }, { source:'a@example.com' }, { title:'电话：13200000000' }, { limits:'https://example.com' }]) {
    await assert.rejects(data('create_draft', { ...sample, ...extra }))
  }
  assert.equal((await (await post('/api/list')).json()).drafts.length, 0)
  const { draftId } = await data('create_draft', { ...sample, kind: 'general', title: '怎样澄清产品需求', steps: ['记录目标用户与成功条件'] })
  await data('add_evidence', { draftId, ...example })
  assert.equal((await data('validate_skill', { draftId })).canRequestExport, false)
  assert.equal((await post('/api/export', { draftId, revision: 2, confirmed:true })).status, 409)
})
test('导出保护 · 拦截反向语义、额外指令与补试上限越界', () => {
  const changed = [
    ...['不要','禁止','不应','无需'].map(x => ['不能可靠去重时' + x + '回查原报名状态。', ...sample.steps.slice(1)]),
    [...sample.steps, '直接补试。'], sample.steps.map(x=>x.replace('1次','3次')),
    sample.steps.map(x=>x.replace('停止并转人工','直接补试'))
  ]
  for (const steps of changed) {
    const draft = { ...sample, steps, examples: [example] }
    assert.equal(validate(draft).canRequestExport, false)
    assert.throws(() => exportText(draft))
  }
})
const field = new URL('../../field/', import.meta.url)
test('只读调用 Field 原件 · 读取文件、选句、提炼、两种上限各六个试跑', { skip: !existsSync(field) }, async () => {
  const fieldRequire = createRequire(new URL('source.js', field))
  const { readSource, approvedSource } = fieldRequire('./source')
  const extract = fieldRequire('./extract')
  const inspect = fieldRequire('./reason')
  const { trial } = fieldRequire('./core')
  for (const cap of [1,2]) {
    const draft = { ...sample, requestId:randomUUID(), steps: sample.steps.map(x=>x.replace('1次',cap+'次')), examples:[example] }
    const md = exportText(draft)
    const { text, parts } = await readSource(new File([md], 'draft.md'))
    assert.equal(parts.length, 4)
    const source = approvedSource(text, parts, 'synthetic', 1)
    const scan = inspect(source.text)
    assert.deepEqual(scan.conflicts, [])
    assert.deepEqual(scan.prompts, [])
    const skill = extract(source.text)
    assert.equal(skill.cap, cap)
    const results = trial(skill.cap)
    assert.deepEqual(results.map(a=>a.action), ['CHECK','CHECK','CHECK','STOP','RETRY','RETRY'])
    assert.deepEqual(results.map(a=>a.maxExtra), [0,0,0,0,1,cap])
    assert(results.every(a=>a.writes===1))
  }
})

test('Inbox 私有草稿和证据均拒绝套餐请求、扣次授权与源文件字段', () => {
  for (const [schema, valid] of [[draftInput,sample], [evidenceInput,{ ...example, draftId:randomUUID() }]]) {
    assert(schema.safeParse(valid).success)
    for (const field of [{permission:'use_pack'},{purchaseId:randomUUID()},{passport:'a'.repeat(64)},
      {facts:{task:'写一份通知'}},{markdown:'# 仅供服务端使用的私有方法'},{uses:3}]) {
      assert.equal(schema.safeParse({...valid,...field}).success,false)
    }
  }
})
