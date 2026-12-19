#!/usr/bin/env node
// 端到端验收。隔离端口、临时账号和合成内容，退出清理。无钱包、签名、外部节点依赖。
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdirSync, writeFileSync } from 'node:fs'
import { environment, publishExample, grant, rules, purchase, buyPath } from '../apps/studio/test/exchange-fixture.mjs'
import { openBuyer } from '../apps/studio/test/protocol-client.mjs'
import { replayPlan, verifyPlan } from '../packages/exchange/replay.mjs'

const output = new URL('../target/exchange-demo/', import.meta.url)
const cleanup = []
const after = fn => cleanup.unshift(fn)
const receipts = []

// 在打包时用合成公开地址走一遍 ME 适配器。独立虚拟机接收解码后的 protobuf，
// 防止只验证了本地 DID 的 JSON 消息，漏掉重绑地址、金额或消息编码上的差异。
async function checkME(plan) {
  const { bech32 } = await import('bech32')
  const { MsgExecuteContract } = await import('cosmjs-types/cosmwasm/wasm/v1/tx')
  const { prepareME } = await import('../packages/exchange/me.mjs')
  const address = (n, len = 20) => bech32.encode('me', bech32.toWords(Buffer.alloc(len, n)))
  const target = { author: address(1), buyer: address(2), contract: address(3, 32), codeId: '1',
    chainId: plan.chainId, wasmSha256: plan.wasmSha256 }
  const orders = receipts.map((receipt, i) => {
    const preview = prepareME(receipt, target)
    const calls = preview.steps.map(({ unsigned, transfers }, j) => {
      assert.equal(unsigned.typeUrl, MsgExecuteContract.typeUrl)
      const tx = MsgExecuteContract.decode(Buffer.from(unsigned.value, 'base64'))
      assert.equal(tx.contract, target.contract)
      const msg = JSON.parse(Buffer.from(tx.msg).toString('utf8'))
      return { sender: tx.sender, msg, funds: tx.funds, transfers, timeNs: plan.orders[i].calls[j].timeNs }
    })
    return { calls, query: preview.query.order, state: { ...preview.state, deadline: receipt.contract.state.deadline } }
  })
  const binary = new URL('../packages/exchange/contract/target/checker/release/praxis-replay', import.meta.url)
  execFileSync(fileURLToPath(binary), [], { input: JSON.stringify({ ...plan, orders }), stdio: ['pipe', 'inherit', 'inherit'] })
  console.log('ME 合成地址与未签名 protobuf 解码重放通过。')
}
try {
  const { seller, buyer, origin } = await environment({ after })
  const x = await publishExample(seller, rules)
  const token = (await buyer('trade/grants', grant('合成买方'))).token
  const client = await openBuyer({ after }, origin, token)
  const [hit] = (await client('search_market', { query: '报表', maxPrice: x.price })).items
  assert.equal(hit.id, x.itemId)
  console.log('独立账号 A 已发布，B 的 MCP 客户端已发现「' + hit.title + '」。本机合成场景，无网络广播。')
  for (const action of ['accept', 'refund']) {
    const q = await client('request_quote', { itemId: hit.id, passport: hit.passport.hash, maxPrice: hit.price, requestId: randomUUID() })
    // 模拟本人从报价页确认。买方 MCP 始终拿不到用户会话。
    const order = await buyer(buyPath(x), purchase(q.quote, { shareWithAgent: true }))
    assert.equal((await buyer('wallet')).held, x.price)
    const path = 'orders/' + order.id
    const result = await client('dispatch_task', { orderId: order.id, taskId: q.taskId, contextId: q.contextId, requestId: randomUUID() })
    assert.equal(result.integrityChecked, true)
    assert.equal(result.report, rules.rules[1].answer)
    assert.equal((await seller(path)).delivery.via, 'rules')
    console.log('A2A 1.0 交接及独立卖方交付成功，订单 ' + order.id)
    console.log('交付摘要 ' + result.reportHash)
    await buyer(path + '/' + action, action === 'accept' ? { confirmed:true, reportHash:result.reportHash } : { reason:'演习退款' })
    const receipt = await buyer(path + '/receipt')
    assert.deepEqual(await seller(path + '/receipt'), receipt)
    receipts.push(receipt)
    const a = await seller('wallet'), b = await buyer('wallet')
    assert.deepEqual([a.earned, a.incoming, b.held, a.balance + b.balance], [x.price,0,0,2000])
    console.log((action === 'accept' ? '签收放款' : '原路退款') + ' · A ' + (a.balance / 100).toFixed(2) +
      ' · B ' + (b.balance / 100).toFixed(2) + ' · 托管 0.00（本机测试 MEC）')
  }
  const plan = replayPlan(receipts)
  assert.deepEqual(verifyPlan(plan).map(o => o.phase), ['completed','refunded'])
  if (process.argv.includes('--check-me')) await checkME(plan)
  mkdirSync(output, { recursive:true, mode:0o700 })
  writeFileSync(new URL('plan.json', output), JSON.stringify(plan, null, 2) + '\n', { mode:0o600 })
  console.log('Wasm 状态和转账复验通过。可重放的合成样例保存在 target/exchange-demo/plan.json。')
} finally {
  for (const close of cleanup) await close()
}
