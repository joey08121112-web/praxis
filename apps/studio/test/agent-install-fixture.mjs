// Temporary accounts and temporary HOME only. No Studio, Codex or Claude user configuration.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { publishCall, quoteCall } from './call-fixture.mjs'

export async function exampleClient(seller, extra = {}) {
  return publishCall(seller, { source: { kind: 'returns', limit: 7346 },
    title: '退货复核测试版', summary: '判断普通商品的退货复核方式', limits: '不适用危险品', category: '运营增长', price: 1, ...extra })
}
export const clientFacts = { applies: true, exception: 'none', gate: true, value: 450 }
export async function purchaseClient(buyer, x) {
  const o = await buyer('skills/' + x.id + '/buy', await quoteCall(buyer, x, clientFacts))
  assert.equal(o.status, 'delivered')
  return o
}

export function unpackClient(t, pkg) {
  const home = mkdtempSync(join(tmpdir(), 'praxis-client-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const name = pkg.name.slice(0, -4)
  assert.match(name, /^praxis-call-returns-[a-f0-9]{16}$/)
  const file = join(home, pkg.name)
  writeFileSync(file, Buffer.from(pkg.data, 'base64'), { mode: 0o600 })
  const files = execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(files.sort(), ['SKILL.md', 'manifest.json', 'scripts/invoke.mjs'].map(f => name + '/' + f))
  execFileSync('unzip', ['-q', file, '-d', home])
  const path = folder => join(home, ...(folder ? [folder, 'skills'] : []), name)
  const exec = async (folder, args, input) => {
    const proc = promisify(execFile)(process.execPath, ['scripts/invoke.mjs', ...args], {
      cwd: path(folder), encoding: 'utf8', env: { HOME: home, PATH: process.env.PATH }, timeout: 15000
    })
    proc.child.stdin.end(input)
    const { stdout } = await proc
    return JSON.parse(stdout)
  }
  const run = (folder, ...args) => exec(folder, args)
  const suggest = (folder, facts) => exec(folder, ['start', '--facts'], JSON.stringify(facts))
  return { home, name, path, run, suggest }
}
