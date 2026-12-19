#!/usr/bin/env node
// 只生成临时账号、合成规则、测试签名和无正文的离线重放样例。无生产地址、钱包或网络节点。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { environment } from '../apps/studio/test/exchange-fixture.mjs'
import { agentOrder, example, release, rule } from '../apps/studio/test/skill-sale-fixture.mjs'
import { verifyLocalReceipt } from '../packages/exchange/messages.mjs'
import { replayPlan, verifyPlan } from '../packages/exchange/replay.mjs'

const cleanup = []
const t = { after: fn => cleanup.unshift(fn) }
async function checkME(plan, docs) {
  const { bech32 } = await import('bech32')
  const { MsgExecuteContract } = await import('cosmjs-types/cosmwasm/wasm/v1/tx')
  const { prepareME, skillStatements } = await import('../packages/exchange/me.mjs')
  const address = (n, len = 20) => bech32.encode('me', bech32.toWords(Buffer.alloc(len, n)))
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const verifier = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64')
  const target = { author: address(1), buyer: address(2), contract: address(3, 32), codeId: '1',
    chainId: plan.chainId, wasmSha256: plan.wasmSha256, verifier }
  const signed = msg => sign(null, Buffer.from(msg, 'base64'), privateKey).toString('base64')
  const orders = docs.map((doc, i) => {
    assert.throws(() => prepareME(doc, { ...target, verifier: doc.terms.skill.verifier,
      certificate: doc.terms.certificate, receipt: doc.order.delivery.receipt }))
    const bytes = skillStatements(doc, target)
    const preview = prepareME(doc, { ...target, certificate: signed(bytes.publish), receipt: signed(bytes.deliver) })
    const calls = preview.steps.map(({ unsigned, transfers }, j) => {
      const tx = MsgExecuteContract.decode(Buffer.from(unsigned.value, 'base64'))
      assert.equal(tx.contract, target.contract)
      const msg = JSON.parse(Buffer.from(tx.msg).toString('utf8'))
      return { sender: tx.sender, msg, funds: tx.funds, transfers, timeNs: plan.orders[i].calls[j].timeNs }
    })
    return { calls, verifier, contract: target.contract, query: preview.query.order,
      state: { ...preview.state, deadline: doc.contract.state.deadline } }
  })
  const binary = new URL('../packages/exchange/contract/target/checker/release/praxis-replay', import.meta.url)
  execFileSync(fileURLToPath(binary), [], { input: JSON.stringify({ ...plan, orders }), stdio: ['pipe', 'inherit', 'inherit'] })
  console.log('ME 合成身份、独立签名和未签名 protobuf 解码重放通过。')
}

try {
  const env = await environment(t, { privateSkills: true })
  const { seller, buyer } = env
  const path = await example(seller)
  const first = await release(seller, path)
  const a = await agentOrder(t, env, first, 'stdio')
  await seller(path + '/edit', { field: 'logic', value: rule(120) })
  await seller(path + '/scope', { scope: 'private' })
  const second = await release(seller, path)
  const b = await agentOrder(t, env, second, 'http')
  const docs = []
  for (const [index, deal] of [a, b].entries()) {
    const { agent, send, order } = deal
    await agent('dispatch_task', { ...send, passport: index ? first.passport : second.passport }, true)
    const result = await agent('dispatch_task', send)
    assert.ok(result.skillVerification.execution && result.skillVerification.passportPinned && result.skillVerification.inputPinned)
    assert.match(result.report, index ? /快速复核/ : /主管复核/)
    if (index === 0) await buyer(order + '/accept', { confirmed: true, reportHash: result.reportHash, receipt: result.skillVerification.receipt })
    else await buyer(order + '/refund', { reason: '合成退款演练' })
    const doc = await buyer(order + '/receipt')
    assert.ok(verifyLocalReceipt(doc, first.proof.verifier))
    docs.push(doc)
    console.log('110 元退货 · Skill 第 ' + result.terms.skill.serial + ' 版 · ' + result.report + ' · ' + (index ? '已退款' : '已签收'))
  }
  const plan = replayPlan(docs)
  assert.deepEqual(verifyPlan(plan).map(o => o.phase), ['completed', 'refunded'])
  const data = JSON.stringify(plan, null, 2) + '\n'
  assert.doesNotMatch(data, /ZEBRA|criteria\.json|SKILL\.md|凭证|快速复核|主管复核|inputSalt|reportSalt|privateKey|studio_|trade_/)
  if (process.argv.includes('--check-me')) await checkME(plan, docs)
  const output = new URL('../target/exchange-demo/', import.meta.url)
  mkdirSync(output, { recursive: true, mode: 0o700 })
  writeFileSync(new URL('skill-plan.json', output), data, { mode: 0o600 })
  console.log('通过。仅保存无正文的合成重放样例 target/exchange-demo/skill-plan.json。')
} finally {
  for (const close of cleanup) await close()
}
