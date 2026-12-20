import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { environment, http } from './exchange-fixture.mjs'
import { exampleClient, purchaseClient, unpackClient, clientFacts } from './agent-install-fixture.mjs'
import { callFixture, buyerAddress, publicKey, me } from './me-file-fixture.mjs'
import { acceptCall } from './call-fixture.mjs'
import { archive, clientArchive } from '../../../packages/skill-production/archive.mjs'

const digest = x => createHash('sha256').update(x).digest('hex')
const share = (id, o) => ({ id, orderId: o.id, report: o.delivery.hash, confirmed: true })
async function start(origin, x) {
  const proof = randomBytes(32).toString('hex')
  const binding = { skillId: x.id, passport: x.passport }
  const { id, code } = await http(origin)('skills/agent-start', { ...binding, challenge: digest(proof) })
  const body = { id, ...binding }
  const claim = (status = 200, fields = {}) => http(origin, 'claim_' + proof)('skills/agent-result', { ...body, ...fields }, status)
  return { id, code, body, claim, pair: { id, code } }
}

test('client ZIP only contains public identifiers and the fixed helper; both installations work, copied ZIP has no ticket', async t => {
  const { seller, buyer, third, origin } = await environment(t)
  const x = await exampleClient(seller)
  const path = 'skills/' + x.id + '/client'
  await http(origin)(path, undefined, 401)
  const pkg = await buyer(path)
  assert.deepEqual(pkg, await third(path))
  await third('skills', { title: '复制转售测试', summary: '客户端不能转售', price: 1, file: { name: 'resale.zip', data: pkg.data } }, 400)
  assert.equal(digest(Buffer.from(pkg.data, 'base64')), pkg.sha256)
  const device = unpackClient(t, pkg), copy = unpackClient(t, pkg)
  const { name, run, home } = device
  const manifest = JSON.parse(readFileSync(join(device.path(), 'manifest.json')))
  assert.deepEqual(manifest, { name, version: 1, origin, skillId: x.id, passport: x.passport, kind: 'returns' })
  const files = Buffer.from(pkg.data, 'base64').toString()
  for (const value of [x.title, x.summary, x.limits, '不超过7346元', seller.user.username, '进入快速复核',
    'references/policy.json', 'references/criteria.json', 'studio_', 'trade_']) assert(!files.includes(value))
  assert.throws(() => archive({ name, files: { 'scripts/invoke.mjs': 'x' } }))
  assert.throws(() => clientArchive({ name, files: { 'SKILL.md': 'x', 'manifest.json': 'x', '../secret': 'x' } }))
  assert.throws(() => clientArchive({ name, files: { 'SKILL.md': 'x' } }))
  assert.deepEqual((await run(null, 'install', 'both')).installs.map(x => x.status), ['installed', 'installed'])
  assert.equal((await run(null, 'install', 'codex')).installs[0].status, 'already-installed')
  for (const dir of ['.agents', '.claude']) {
    assert.match(readFileSync(join(device.path(dir), 'SKILL.md'), 'utf8'), new RegExp('^---\\nname: ' + name + '\\n'))
  }
  const req = await run('.agents', 'start')
  assert.equal(req.approvalUrl, origin + '/#/agent/' + req.id)
  assert.match(req.pairingCode, /^\d{8}$/)
  assert.deepEqual(Object.keys(req).sort(), ['approvalUrl', 'expires', 'id', 'pairingCode', 'status'])
  const ticket = join(home, '.praxis-requests', req.id)
  assert.equal(lstatSync(ticket).mode & 0o777, 0o600)
  assert.equal(lstatSync(join(home, '.praxis-requests')).mode & 0o777, 0o700)
  assert.equal((await run('.agents', 'result', req.id)).status, 'pending')
  // A second legitimate package installed on this same device must not send the first package's proof.
  const different = await exampleClient(seller, { title: '另一个独立的客户端' })
  const deviceB = unpackClient(t, await buyer('skills/' + different.id + '/client'))
  const otherManifest = readFileSync(join(deviceB.path(), 'manifest.json'))
  writeFileSync(join(device.path(), 'manifest.json'), otherManifest)
  await assert.rejects(run(null, 'result', req.id), /different client/)
  writeFileSync(join(device.path(), 'manifest.json'), readFileSync(join(device.path('.agents'), 'manifest.json')))
  await buyer('skills/agent-connect', { id: req.id, code: req.pairingCode })
  const o = await purchaseClient(buyer, x)
  await buyer('skills/agent-share', share(req.id, o))
  await copy.run(null, 'install', 'claude')
  await assert.rejects(copy.run('.claude', 'result', req.id), /No local ticket/)
  chmodSync(ticket, 0o644)
  await assert.rejects(run('.agents', 'result', req.id), /Unsafe local ticket/)
  chmodSync(ticket, 0o600)
  const data = await run('.agents', 'result', req.id)
  assert.deepEqual(data, { status: 'ready', report: o.delivery.hash, result: o.delivery.text })
  assert(!existsSync(ticket))
  await assert.rejects(run('.agents', 'result', req.id), /No local ticket/)
  assert.deepEqual(await buyer(path), pkg)
  const second = await run('.claude', 'start')
  await buyer('skills/agent-connect', { id: second.id, code: second.pairingCode })
  await buyer('skills/agent-share', share(second.id, o))
  assert.deepEqual(await run('.claude', 'result', second.id), data)
  assert.equal((await buyer('skill-orders')).length, 1)
  const old = join(device.path('.agents'), 'SKILL.md')
  writeFileSync(old, 'leave existing file intact')
  await assert.rejects(run(null, 'install', 'codex'), /already exists/)
  assert.equal(readFileSync(old, 'utf8'), 'leave existing file intact')
  const unsafe = unpackClient(t, pkg)
  symlinkSync(home, join(unsafe.home, '.agents'))
  await assert.rejects(unsafe.run(null, 'install', 'codex'), /unsafe/)
  await assert.rejects(unsafe.run(null, 'result', '../manifest.json'), /request ID/)
})

test('claim requires a verified matching order, active buyer session, grant and private proof; concurrent reads consume once', async t => {
  const { seller, buyer, origin, third } = await environment(t)
  const x = await exampleClient(seller)
  const y = await exampleClient(seller, { title: '另一个退货判断版本' })
  const o = await purchaseClient(buyer, x)
  const r = await start(origin, x)
  await http(origin)('skills/agent-connect', r.pair, 401)
  await buyer('skills/agent-connect', { ...r.pair, code: r.code === '00000000' ? '00000001' : '00000000' }, 403)
  await seller('skills/agent-connect', r.pair, 403)
  await buyer('skills/agent-connect', r.pair)
  await third('skills/agent-connect', r.pair, 410)
  await third('skills/agent-share', share(r.id, o), 410)
  await buyer('skills/agent-share', { ...share(r.id, o), confirmed: false }, 400)
  await buyer('skills/agent-share', { ...share(r.id, o), report: '0'.repeat(64) }, 409)
  const wrong = await start(origin, y)
  await buyer('skills/agent-connect', wrong.pair)
  await buyer('skills/agent-share', share(wrong.id, o), 403)
  const denied = await start(origin, x)
  await third('skills/agent-connect', denied.pair)
  await third('skills/agent-share', share(denied.id, o), 404)
  assert.deepEqual(await denied.claim(), { status: 'pending' })
  await r.claim(403, { passport: y.passport })
  await r.claim(400, { orderId: o.id })
  assert.deepEqual(await r.claim(), { status: 'pending' })
  await buyer('skills/agent-share', share(r.id, o))
  await buyer('skills/agent-share', share(r.id, o), 410)
  await buyer('skills/agent-result', r.body, 401)
  await http(origin, 'claim_' + 'f'.repeat(64))('skills/agent-result', r.body, 403)
  const results = await Promise.all([r.claim(null), r.claim(null)])
  assert.deepEqual(results.map(x => x.code).sort(), [200, 410])
  assert.deepEqual(results.find(x => x.code === 200).data, { status: 'ready', skillId: x.id, passport: x.passport, report: o.delivery.hash, result: o.delivery.text })
  await r.claim(410)
  await buyer('skills/agent-share', share(r.id, o), 410)
  const file = await seller('skills', { title: '普通文件', summary: '普通文件不提供按次入口', category: '其他', price: 1, text: '这个文件没有判断规则。' })
  await buyer('skills/' + file.id + '/client', undefined, 404)
})

test('unredeemed results close on cancel, expiry, restart, refund or sign-out', async t => {
  let time = Date.now()
  const { seller, buyer, origin, restartStudio } = await environment(t, { clock: () => new Date(time).toISOString() })
  const x = await exampleClient(seller)
  const o = await purchaseClient(buyer, x)
  const grant = async () => {
    const r = await start(origin, x)
    await buyer('skills/agent-connect', r.pair)
    await buyer('skills/agent-share', share(r.id, o))
    return r
  }
  let r = await grant()
  await buyer('skills/agent-cancel', { id: r.id })
  await r.claim(410)
  r = await grant()
  time += 300001
  await r.claim(410)
  r = await grant()
  await restartStudio()
  await r.claim(410)
  const signedOut = await grant()
  const other = await http(origin)('auth/login', buyer.credentials)
  const secondSession = http(origin, other.token)
  await secondSession('skills/agent-share', share(signedOut.id, o), 410)
  await buyer('auth/logout', {})
  await signedOut.claim(410)
  r = await start(origin, x)
  await secondSession('skills/agent-connect', r.pair)
  await secondSession('skills/agent-share', share(r.id, o))
  await secondSession('skill-orders/' + o.id + '/refund', { reason: '测试撤回授权' })
  await r.claim(410)
})

test('ME Wasm · no result until delivery, recheck on claim, offline retry, reject a refund since approval', async t => {
  const chain = callFixture(t)
  const { buyer, seller, origin } = await environment(t, { meCalls: chain.meCalls })
  const x = await exampleClient(seller, { me })
  const listing = 'skills/' + x.id
  const execute = async (who, path, action) => chain.execute(await who(path + '/me-prepare', { action, publicKey, confirmed: true }))
  await execute(seller, listing, 'publish')
  await seller(listing + '/me-sync')
  const r = await start(origin, x)
  await buyer('skills/agent-connect', r.pair)
  const draft = await buyer(listing + '/buy', { passport: x.passport, price: x.price, buyer: buyerAddress, requestId: randomUUID(), confirmed: true, facts: clientFacts })
  const path = 'skill-orders/' + draft.id
  const authorize = (req, report, status) => buyer('skills/agent-share', { id: req.id, orderId: draft.id, report, confirmed: true }, status)
  await authorize(r, 'a'.repeat(64), 409)
  await execute(buyer, path, 'buy')
  await buyer(path + '/verify')
  await execute(seller, path, 'claim')
  const run = await seller(path + '/execute', { confirmed: true })
  await authorize(r, run.delivery.hash, 409)
  await execute(seller, path, 'deliver')
  const delivered = await buyer(path + '/verify')
  assert.equal(delivered.status, 'delivered')
  assert.equal((await buyer(path)).delivery.text, undefined)
  await authorize(r, delivered.delivery.hash)
  chain.flags.offline = true
  await r.claim(503)
  chain.flags.offline = false
  assert.equal((await r.claim()).result, delivered.delivery.text)
  const second = await start(origin, x)
  await buyer('skills/agent-connect', second.pair)
  await authorize(second, delivered.delivery.hash)
  await execute(buyer, path, 'refund')
  // No manual refresh after this on-chain change. Claim itself must detect the refund.
  assert.equal((await buyer(path)).status, 'delivered')
  await second.claim(410)
  assert.equal((await buyer(path)).status, 'refunded')
  assert.equal(chain.rows.length, 5)
})

test('Prefill is optional, bounded and untrusted. A request cannot approve conditions, choose prices or add hidden text', async t => {
  const { seller, buyer, origin } = await environment(t)
  const x = await exampleClient(seller)
  const device = unpackClient(t, await buyer('skills/' + x.id + '/client'))
  const guest = http(origin)
  const base = { skillId: x.id, passport: x.passport, challenge: digest(randomBytes(32)) }
  for (const suggestion of [{ gate: true, value: -2 }, { gate: true, value: '12' }, { gate: true, value: 1.2 },
    { gate: false, value: 12 }, { gate: true, value: 12, note: 'unknown field' }, clientFacts]) {
    await guest('skills/agent-start', { ...base, suggestion }, 400)
  }
  await assert.rejects(device.suggest(null, { gate: true, value: 1, confirmed: true }), /only the boolean/)
  await guest('skills/agent-start', { ...base, price: 0 }, 400)
  const wrong = await guest('skills/agent-start', { ...base, suggestion: { condition: false } })
  await buyer('skills/agent-connect', { id: wrong.id, code: wrong.code }, 400)
  const r = await device.suggest(null, { gate: false, value: null })
  const badCode = r.pairingCode === '11111111' ? '11111112' : '11111111'
  for (let i = 0; i < 5; i++) await buyer('skills/agent-connect', { id: r.id, code: badCode }, 403)
  await buyer('skills/agent-connect', { id: r.id, code: r.pairingCode }, 410)
  assert.equal((await device.run(null, 'result', r.id)).status, 'closed')
  assert.equal((await buyer('skill-orders')).length, 0)
})

test('Completed result can be paired again without running or settling any other purchase. Password changes revoke all sessions', async t => {
  let time = Date.now()
  const { buyer, seller, origin } = await environment(t, { clock: () => new Date(time).toISOString() })
  const x = await exampleClient(seller)
  const o = await purchaseClient(buyer, x)
  await buyer('skill-orders/' + o.id + '/accept', acceptCall(o))
  const file = await seller('skills', { title: '独立文件', summary: '不相关的普通文件', text: '这笔交易独立于客户端的请求。', price: 1 })
  const other = await buyer('skills/' + file.id + '/buy', { price: 1, confirmed: true })
  const expired = await start(origin, x)
  time += 86400001
  await buyer('skills/agent-connect', expired.pair, 410)
  const r = await start(origin, x)
  await buyer('skills/agent-connect', r.pair)
  await buyer('skills/agent-share', share(r.id, o))
  assert.equal((await r.claim()).result, o.delivery.text)
  const receipt = await buyer('skill-orders/' + other.id + '/verify')
  assert.equal(receipt.status, 'delivered')
  assert.equal((await buyer('skill-orders/' + other.id)).status, 'completed')
  const second = http(origin, (await http(origin)('auth/login', buyer.credentials)).token)
  const a = await start(origin, x), b = await start(origin, x)
  await buyer('skills/agent-connect', a.pair)
  await second('skills/agent-connect', b.pair)
  await second('skills/agent-share', share(b.id, o))
  await buyer('auth/password', { password: buyer.credentials.password, next: randomUUID() })
  await a.claim(410)
  await b.claim(410)
})

test('Public listener pins packages to the external origin and accepts result requests without Studio tokens', async t => {
  const reserved = createServer().listen(0, '127.0.0.1')
  await once(reserved, 'listening')
  const { port } = reserved.address()
  const origin = 'http://127.0.0.1:' + port
  const { demo, seller, buyer } = await environment(t, { demoOrigin: origin })
  reserved.close()
  await once(reserved, 'close')
  demo.listen(port, '127.0.0.1')
  await once(demo, 'listening')
  const x = await exampleClient(seller)
  const response = await fetch(origin + '/api/skills/' + x.id + '/client', {
    headers: { Origin: origin, Authorization: 'Bearer ' + buyer.token }
  })
  assert.equal(response.status, 200)
  const pkg = await response.json()
  assert.equal(pkg.origin, origin)
  assert.notEqual((await buyer('skills/' + x.id + '/client')).origin, pkg.origin)
  const device = unpackClient(t, pkg)
  const r = await device.run(null, 'start')
  assert.equal(r.approvalUrl, origin + '/#/agent/' + r.id)
  await http(origin)('skills/agent-start', {}, 403)
  await buyer('skills/agent-connect', { id: r.id, code: r.pairingCode })
  const o = await purchaseClient(buyer, x)
  await buyer('skills/agent-share', share(r.id, o))
  assert.equal((await device.run(null, 'result', r.id)).result, o.delivery.text)
})
