#!/usr/bin/env node
// 默认全离线。只有显式选择 read-testnet 才向白名单测试网节点读取已存在的交易。
import { lstatSync, readFileSync } from 'node:fs'
import { instantiateCode, prepareME, storeCode, skillStatements } from './me.mjs'
import { compareEvidence, readTestnet } from './chain-check.mjs'
const read = (path, max = 262144) => {
  if (!path?.endsWith('.json')) throw Error('expected JSON')
  const st = lstatSync(path)
  if (!st.isFile() || st.size > max) throw Error('unexpected size')
  return JSON.parse(readFileSync(path, 'utf8'))
}
try {
  const [, , op, config, file, snapshot, ...other] = process.argv
  if (other.length) throw Error('unknown parameter')
  const target = read(config, 4096)
  let result
  if (op === 'store' && !file) result = storeCode(target)
  else if (op === 'instantiate' && !file) result = instantiateCode(target)
  else if (op === 'skill-statements' && !snapshot) result = skillStatements(read(file), target)
  else if (op === 'order' && !snapshot) result = prepareME(read(file), target)
  else if (op === 'compare' && snapshot) result = compareEvidence(read(file),target,target.hashes,read(snapshot,4*1024*1024))
  else if (op === 'read-testnet' && !snapshot) result = await readTestnet(read(file),target,target.hashes)
  else throw Error('unknown action')
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
} catch {
  console.error('核对未通过或缺少输入。使用说明见 README.md。未签名、未广播。')
  process.exitCode = 1
}
