import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, me, buyerAddress, sellerAddress, otherAddress, publicKey } from './me-file-fixture.mjs'
import { environment } from './exchange-fixture.mjs'
import { PLAIN } from '../../../packages/exchange/testnet.mjs'

const product = { title: '订单测试', summary: '测试付款与交付', text: '示例文件，只在测试库里保存。', category: '投资', price: 1, me }
const prepare = (call, base, action, more = {}, status = 200) =>
  call(base + '/me-prepare', { action, publicKey, confirmed: true, ...more }, status)

async function shop(t, chain = fixture()) {
  const env = await environment(t, { meNetwork: chain.meNetwork })
  const { seller, buyer } = env
  const draft = await seller('skills', product)
  const skill = 'skills/' + draft.id
  const buy = (params = {}, code) => buyer(skill + '/buy', { confirmed: true, price: 1, passport: draft.passport, buyer: buyerAddress, ...params }, code)
  const publish = async () => {
    const req = await prepare(seller, skill, 'publish')
    assert.equal(req.msg.publish.price, '1000000')
    assert.equal(req.fee, '50000')
    assert.equal(req.sender, sellerAddress)
    assert.equal(req.contract, PLAIN)
    assert.deepEqual(req.funds, [])
    assert.match(req.command, /--yes=false/)
    assert(!JSON.stringify(req).includes(product.text))
    const hash = chain.execute(req)
    const confirmed = await seller(skill + '/me-sync')
    assert.equal(confirmed.status, 'listed')
    assert.equal(confirmed.history[0].txHash, hash)
    return confirmed
  }
  const confirm = async (path, action, more = {}) => {
    const call = ['buy', 'accept', 'refund'].includes(action) ? buyer : seller
    const req = await prepare(call, path, action, more)
    assert.equal(req.sender, call === buyer ? buyerAddress : sellerAddress)
    assert.deepEqual(req.funds, action === 'buy' ? [{ denom: 'umec', amount: '1000000' }] : [])
    const hash = chain.execute(req)
    const verified = await call(path + '/verify')
    assert.equal(verified.me.history.at(-1).txHash, hash)
    return verified
  }
  return { ...env, chain, skill, draft, buy, confirm, publish }
}
const pathFor = o => 'skill-orders/' + o.id

test('ME file · a separately priced copy preserves the original risk guide and its simulated purchase', async t => {
  const chain = fixture()
  const { buyer, seller, third } = await environment(t, { demoOrigin: 'https://test.invalid', sampleSkills: true, meNetwork: chain.meNetwork })
  const original = (await buyer('skills')).items.find(x => x.title === '早期项目的风险判断' && x.sample)
  assert.equal(original.price, 500)
  const oldSkill = 'skills/' + original.id
  const oldOrder = await buyer(oldSkill + '/buy', { confirmed: true, price: original.price })
  const oldFile = await buyer(oldSkill + '/file')
  const copy = await seller(oldSkill + '/me-copy', { price: 1, me })
  assert.notEqual(copy.id, original.id)
  assert.notEqual(copy.passport, original.passport)
  assert.deepEqual(copy.file, original.file)
  assert.equal(copy.me.example, true)
  assert.deepEqual(copy.build, original.build)
  assert.equal(copy.me.status, 'pending')
  const skill = 'skills/' + copy.id
  assert.equal((await seller(skill + '/file')).data, oldFile.data)
  chain.execute(await prepare(seller, skill, 'publish'))
  assert.equal((await seller(skill + '/me-sync')).status, 'listed')
  assert.equal((await buyer(skill)).item.price, 1)
  assert.equal((await buyer(oldSkill)).item.price, 500)
  assert.equal((await buyer(pathFor(oldOrder))).status, 'delivered')
  await buyer(skill + '/file', undefined, 403)
  const privateSkill = await seller('skills', { ...product, me: undefined })
  await third('skills/' + privateSkill.id + '/me-copy', { price: 1, me }, 403)
  await seller(skill + '/me-copy', { price: 1, me }, 403)
})

test('ME file · registration and order intents grant no access, strict role, amount and network checks', async t => {
  const { seller, buyer, third, draft, skill, publish, buy, chain } = await shop(t)
  assert.equal(draft.me.status, 'pending')
  assert.equal((await buyer('skills')).items.length, 0)
  await buyer(skill, undefined, 404)
  await seller('skills', { ...product, me: { ...me, network: 'mainnet' } }, 400)
  await seller('skills', { ...product, me: { ...me, address: 'me1' + 'a'.repeat(38) } }, 400)
  await seller('skills', { ...product, me: { ...me, privateKey: 'not a credential' } }, 400)
  await prepare(buyer, skill, 'publish', {}, 403)
  await prepare(seller, skill, 'publish', { publicKey: Buffer.alloc(33,3).toString('base64') }, 409)
  await prepare(seller, skill, 'publish', { rpc: 'https://example.invalid/' }, 400)
  await buy({}, 409)
  await publish()
  await prepare(seller, skill, 'publish', {}, 409)
  await seller(skill + '/unlist', {}, 409)
  await buyer(skill + '/me-copy', { price: 1, me }, 403)
  await buy({ buyer: sellerAddress }, 409)
  await buy({ price: 2 }, 409)
  await buy({ passport: 'b'.repeat(64) }, 409)
  const [a,b] = await Promise.all([buy(), buy()])
  assert.equal(a.id, b.id)
  assert.equal(a.status, 'unpaid')
  assert.equal(a.me.orderId, a.id.replaceAll('-', ''))
  const path = pathFor(a)
  await buy({ buyer: otherAddress }, 409)
  await buyer(skill + '/file', undefined, 403)
  await buyer(path + '/receipt', undefined, 409)
  await third(path, undefined, 404)
  await third(path + '/verify', undefined, 404)
  await third(path + '/receipt', undefined, 404)
  await buyer(path + '/accept', { confirmed: true, report: '1'.repeat(64) }, 404)
  await buyer(path + '/refund', {}, 404)
  await prepare(seller, path, 'buy', {}, 403)
  await prepare(buyer, path, 'claim', {}, 403)
  await prepare(seller, path, 'deliver', {}, 409)
  chain.flags.balance = '1049999'
  const low = await prepare(buyer, path, 'buy', {}, 409)
  assert.match(low.error, /1050000/)
  chain.flags.balance = '1050000'
  const quote = await prepare(buyer, path, 'buy')
  chain.advance(300000)
  assert.throws(() => chain.execute(quote))
  const next = await prepare(buyer, path, 'buy')
  assert.equal(next.msg.buy.id, quote.msg.buy.id)
  assert.equal(next.msg.buy.task, quote.msg.buy.task)
  assert.notEqual(next.msg.buy.valid_until, quote.msg.buy.valid_until)
  assert.equal((await seller('skill-orders')).length, 0)
  chain.execute(next)
  assert.deepEqual(await seller('skill-orders/me-sync', {}), { updated: 1, failed: 0 })
  assert.equal((await seller('skill-orders'))[0].status, 'escrow')
  await prepare(buyer, path, 'buy', {}, 409)
  await buyer(skill + '/file', undefined, 403)
})

test('ME file · two 0.01 purchases, delivered refund then payout, verified recipients and separate credits across restart', async t => {
  const { seller, buyer, third, publish, buy, skill, confirm, restartStudio, chain } = await shop(t)
  const before = await Promise.all([buyer('skills/mine'), seller('skills/mine')])
  await publish()
  const ids = []
  for (const last of ['refund', 'accept']) {
    const pending = await buy()
    assert(!ids.includes(pending.id))
    ids.push(pending.id)
    const path = pathFor(pending)
    assert.equal((await confirm(path, 'buy')).status, 'escrow')
    assert.equal((await confirm(path, 'claim')).status, 'running')
    await buyer(skill + '/file', undefined, 403)
    if (last === 'refund') await restartStudio()
    const o = await confirm(path, 'deliver')
    assert.equal(o.me.state.report, o.delivery.hash)
    assert.equal(o.status, 'delivered')
    const file = await buyer(skill + '/file')
    assert.equal(Buffer.from(file.data, 'base64').toString(), product.text)
    await prepare(buyer, path, 'accept', { report: '0'.repeat(64) }, 409)
    const done = await confirm(path, last, last === 'accept' ? { report: o.delivery.hash } : {})
    assert.equal(done.status, last === 'accept' ? 'completed' : 'refunded')
    assert.equal((await seller(path + '/verify')).status, done.status)
    const doc = await buyer(path + '/receipt')
    assert.equal(doc.format, 'praxis-me-file-v1')
    assert.deepEqual(doc.history.map(h => h.action), ['publish','buy','claim','deliver',last])
    assert.equal(doc.history.at(-1).recipient, last === 'accept' ? sellerAddress : buyerAddress)
    assert.equal(doc.umec, '1000000')
    assert(!/Salt|practice-|username|^did:|示例文件/.test(JSON.stringify(doc)))
    assert.deepEqual(await seller(path + '/receipt'), doc)
    const identifiers = { buyer: doc.buyer, orderId: doc.orderId }
    const external = await third('skill-orders/me-lookup', identifiers)
    assert.equal(external.contract, PLAIN)
    assert.equal(external.chainId, 'mechain_400-1')
    assert.equal(external.codeId, '199')
    assert.equal(external.wasmSha256, doc.wasmSha256)
    assert.deepEqual(external.history, doc.history)
    assert.deepEqual(external.state, doc.state)
    assert(!JSON.stringify(external).includes(doc.fileSha256))
    await third('skill-orders/me-lookup', { ...identifiers, url: 'https://example.invalid' }, 400)
    await third('skill-orders/me-lookup', { ...identifiers, buyer: otherAddress }, 404)
    await buyer(skill + '/file', undefined, last === 'accept' ? 200 : 403)
    await prepare(buyer, path, 'refund', {}, 409)
  }
  assert.equal(chain.rows.length, 9)
  assert.equal((await buyer('skill-orders')).length, 2)
  assert.equal((await seller('skill-orders')).length, 2)
  assert.equal((await buyer('skills/mine')).bought.length, 1)
  assert.equal((await seller('skills/mine')).selling[0].sales, 1)
  assert.deepEqual((await buyer('skills/mine')).wallet, before[0].wallet)
  assert.deepEqual((await seller('skills/mine')).wallet, before[1].wallet)
})

test('ME file · corrupted evidence, absent index and outages fail closed, then recover on original order', async t => {
  const { chain, buyer, skill, publish, buy, confirm } = await shop(t)
  await publish()
  const path = pathFor(await buy())
  await confirm(path, 'buy')
  await confirm(path, 'claim')
  await confirm(path, 'deliver')
  for (const patch of [
    { offline: true }, { lag: true },
    { mutate: (p, body) => { if (p.includes('smart')) body.readHeight = '1' } },
    { mutate: (p, body) => { if (p === '/status') body.result.node_info.network = 'other-chain' } },
    { mutate: (p, body) => { if (p.includes('smart') && body.data?.phase) body.data.price = '1' } },
    { mutate: (p, body) => { if (p === '/tx_search') body.result.txs[0].tx = 'e30=' } },
    { mutate: (p, body) => { if (p === '/tx_search') body.result.txs[0].tx_result.code = 1 } },
    { mutate: (p, body) => { if (p === '/tx_search') body.result.txs[0].tx_result.events = [] } }
  ]) {
    Object.assign(chain.flags, patch)
    await buyer(skill + '/file', undefined, 503)
    await buyer(path + '/verify', undefined, 503)
    await prepare(buyer, path, 'refund', {}, 503)
    assert.equal((await buyer(path)).status, 'delivered')
    Object.assign(chain.flags, { offline: false, lag: false, mutate: null })
  }
  assert.equal((await buyer(path + '/verify')).status, 'delivered')
  await confirm(path, 'refund')
  await buyer(skill + '/file', undefined, 403)
})

test('ME file · a late delivery response cannot restore a refunded download or roll the ledger back', async t => {
  const { chain, buyer, skill, publish, buy, confirm } = await shop(t)
  await publish()
  const path = pathFor(await buy())
  for (const step of ['buy', 'claim', 'deliver']) await confirm(path, step)
  const read = chain.meNetwork.order
  const waiting = Promise.withResolvers(), release = Promise.withResolvers()
  chain.meNetwork.order = async order => {
    chain.meNetwork.order = read
    const stale = await read(order)
    waiting.resolve()
    await release.promise
    return stale
  }
  const lateDownload = buyer(skill + '/file', undefined, 409)
  await waiting.promise
  try { await confirm(path, 'refund') }
  finally { release.resolve() }
  await lateDownload
  assert.equal((await buyer(path)).status, 'refunded')
  await buyer(skill + '/file', undefined, 403)
})

test('ME file · retirement leaves paid orders valid, release and return require separate transactions after expiry', async t => {
  for (const delivered of [false, true]) {
    const { chain, buyer, seller, skill, publish, buy, confirm } = await shop(t)
    await publish()
    const path = pathFor(await buy())
    await confirm(path, 'buy')
    chain.execute(await prepare(seller, skill, 'retire'))
    assert.equal((await seller(skill + '/me-sync')).status, 'retired')
    assert.equal((await buyer('skills')).items.length, 0)
    await buy({}, 409)
    await confirm(path, 'claim')
    if (delivered) await confirm(path, 'deliver')
    const action = delivered ? 'release' : 'return_funds'
    await prepare(seller, path, action, {}, 409)
    chain.advance(86400001)
    const o = await buyer(path + '/verify')
    assert.equal(o.status, delivered ? 'delivered' : 'running')
    if (delivered) await prepare(buyer, path, 'refund', {}, 409)
    const result = await confirm(path, action)
    assert.equal(result.status, delivered ? 'completed' : 'refunded')
    assert.equal(result.me.history.at(-1).recipient, delivered ? sellerAddress : buyerAddress)
  }
})
