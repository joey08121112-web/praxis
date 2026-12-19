// 用隔离的 HOME、本地注册表替身和两个合成 stdio MCP 来源走正式绑定与读取路径。
// 整个测试从不调用真实 Codex、Persome 或用户的配置。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
test('两个独立的合成 Persome MCP 来源分别绑定和读取，来源被替换时拒绝读取', { timeout: 30000 }, async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'praxis-sources-')))
  const bin = join(home, '.local', 'bin')
  const entry = join(bin, 'codex')
  const helper = join(bin, 'persome')
  const mock = join(home, 'registrations.json')
  const one = join(home, 'first'), two = join(home, 'second')
  for (const path of [bin, one, two]) mkdirSync(path, { recursive: true, mode: 0o700 })
  symlinkSync(join(root, 'node_modules'), join(home, 'node_modules'))
  const executable = (path, source) => writeFileSync(path, '#!' + process.execPath + '\n' + source, { mode: 0o700 })
  executable(entry, [
    "const fs = require('node:fs')",
    "if(process.argv.slice(2,4).join(' ') !== 'mcp get' || process.argv[5] !== '--json') process.exit(1)",
    "const name = process.argv[4]",
    "const root = JSON.parse(fs.readFileSync(" + JSON.stringify(mock) + ", 'utf8'))[name]",
    "console.log(JSON.stringify({ name, enabled: true, transport: { type: 'stdio', command: " + JSON.stringify(helper) +
      ",args: ['mcp'], env: { PERSOME_ROOT: root, PERSOME_CONNECTION_ID: name } } }))"
  ].join('\n'))
  executable(helper, [
    "const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js')",
    "const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js')",
    "const { basename } = require('node:path')",
    "const name = basename(process.env.PERSOME_ROOT)",
    "if(!['first','second'].includes(name) || process.argv[2] !== 'mcp') process.exit(2)",
    "const server = new McpServer({ name: 'synthetic', version: '1' })",
    "const evidence = [1,2].map(n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10)+' 11:00').join('; ')",
    "const description = name==='first'?'核对源码与说明':'上线前检查发布风险'",
    "const result = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }] })",
    "server.registerTool('behavior_patterns', {}, () => result({skills:[{ path: 'skills/skill-'+name+'.md', description, playbook: '**Evidence**: '+evidence+'\\n**Confidence**: high' }]}))",
    "server.registerTool('search', {}, () => result({results:[]}))",
    "server.connect(new StdioServerTransport())"
  ].join('\n'))
  const registrations = (a, b) => writeFileSync(mock, JSON.stringify({ persome: a, 'persome-beta': b }))
  registrations(one, two)
  const sock = createServer().listen(0, '127.0.0.1')
  await once(sock, 'listening')
  const port = sock.address().port
  sock.close(); await once(sock, 'close')
  const origin = 'http://127.0.0.1:' + port
  const env = {
    PATH: bin, HOME: home, PRAXIS_STUDIO_PORT: String(port), PRAXIS_STUDIO_DATA: join(home, 'studio'),
    PRAXIS_DATA: join(home, 'inbox'), PRAXIS_INBOX_URL: origin, PRAXIS_FIELD_URL: origin
  }
  const child = spawn(process.execPath, [join(root, 'apps/studio/src/server.mjs')], { env, cwd: home, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { const end = once(child, 'exit'); child.kill(); await end }
    rmSync(home, { recursive: true, force: true })
  })
  await once(child.stderr, 'data')
  async function api(token, endpoint, body, code = 200) {
    const response = await fetch(origin + '/api/' + endpoint, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
    })
    assert.equal(response.status, code, endpoint)
    return response.json()
  }
  const accounts = ['local-alpha', 'local-beta'].map(username => ({ username, password: randomUUID() }))
  const [a, b] = await Promise.all(accounts.map(body => api(null, 'auth/register', body)))
  const bind = (user, name) => execFileSync(process.execPath, [join(root, 'scripts/bind-persome.mjs'), user.id, name], { env, cwd: home, timeout: 8000, stdio: 'ignore' })
  bind(a.user, 'persome')
  assert.throws(() => bind(b.user, 'persome'))
  bind(b.user, 'persome-beta')
  const discover = actor => api(actor.token, 'personal/discover', { manual: true })
  for (const actor of [a, b]) {
    assert.equal((await discover(actor)).status, 'disabled')
    await api(actor.token, 'settings', { memory: { persome: true } })
  }
  const result = await Promise.all([discover(a), discover(b)])
  assert.deepEqual(result.map(x => x.status), ['invite', 'invite'])
  assert.deepEqual(result.map(x => x.card.id), ['verify', 'quality'])
  registrations(two, two)
  const again = await api(null, 'auth/login', accounts[0])
  assert.equal((await discover(again)).status, 'offline')
  bind(a.user, '--remove')
  assert.equal((await discover(a)).status, 'disabled')
  assert.equal((await discover(b)).card.id, 'quality')
})
