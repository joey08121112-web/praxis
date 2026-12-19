#!/usr/bin/env node
import { readFileSync, lstatSync } from 'node:fs'
import { verifyPlan, replayPlan } from './replay.mjs'
import { parseArgs } from 'node:util'

try {
  const { values, positionals: [file, ...other] } = parseArgs({
    options: { verifier: { type: 'string' }, passport: { type: 'string' } }, allowPositionals: true
  })
  const path = file ?? new URL('./examples/plan.json', import.meta.url)
  const stat = lstatSync(path)
  if (other.length || !stat.isFile() || stat.size > 262144) throw Error('invalid file')
  const doc = JSON.parse(readFileSync(path, 'utf8'))
  const plan = doc?.contract ? replayPlan([doc]) : doc
  if (values.passport !== undefined && (!doc.contract || !/^[a-f0-9]{64}$/.test(values.passport) ||
      plan.orders.some(o => o.state.terms !== values.passport))) throw Error('passport mismatch')
  if (values.verifier !== undefined && !values.verifier) throw Error('empty verifier')
  const result = verifyPlan(plan, values.verifier)
  console.log('本地预演通过，Wasm SHA-256 ' + plan.wasmSha256)
  if (plan.orders.some(o => o.state.skill)) {
    console.log(values.verifier || values.passport ? 'Skill 签名与指定的信任信息一致。' :
      '仅核验随附签名。请使用询价时保存的 --passport 或独立取得的 --verifier 核对来源。')
  }
  for (const item of result) console.log(item.calls + ' 次调用 · ' + item.phase + ' · ' + item.umec + ' umec')
  console.log('未联网。结果仅表示合约状态与转账指令一致，不能证明已上链或实际付款。')
} catch {
  console.error('未通过本地核验。请使用本单完整 JSON 回执或发布包内的离线重放样例。')
  process.exitCode = 1
}
