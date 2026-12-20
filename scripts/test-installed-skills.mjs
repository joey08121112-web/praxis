#!/usr/bin/env node
// Optional macOS integration. No agent task or model call, no user data, no network for either native CLI.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { environment } from '../apps/studio/test/exchange-fixture.mjs'
import { exampleClient, unpackClient } from '../apps/studio/test/agent-install-fixture.mjs'

const after = []
const fixture = { after: fn => after.unshift(fn) }

async function discover(name, args, home, env, queries) {
  const cli = execFileSync('/usr/bin/which', [name], { encoding: 'utf8' }).trim()
  const proc = spawn('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network-outbound)', cli, ...args], {
    cwd: home, stdio: ['pipe', 'pipe', 'ignore'], timeout: 30000,
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, LANG: 'en_US.UTF-8', ...env }
  })
  const ended = once(proc, 'exit')
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
  try {
    let answer
    for (const [request, matches] of queries) {
      proc.stdin.write(JSON.stringify(request) + '\n')
      if (!matches) continue
      for (;;) {
        const line = await lines.next()
        assert(!line.done, name + ' returned no local skill list')
        const msg = JSON.parse(line.value)
        if (matches(msg)) { answer = msg; break }
      }
    }
    return answer
  } finally {
    proc.stdin.end()
    proc.kill('SIGTERM')
    const stop = setTimeout(() => proc.kill('SIGKILL'), 1500)
    await ended.finally(() => clearTimeout(stop))
  }
}

async function codex({ home, name }) {
  const dir = join(home, '.codex')
  mkdirSync(dir)
  writeFileSync(join(dir, 'config.toml'), ['cli_auth_credentials_store = "file"', 'mcp_oauth_credentials_store = "file"',
    'check_for_update_on_startup = false', 'web_search = "disabled"', '[analytics]', 'enabled = false'].join('\n'))
  const reply = await discover('codex', ['app-server', '--stdio'], home,
    { CODEX_HOME: dir, OPENAI_BASE_URL: 'http://127.0.0.1:1' }, [
      [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'praxis-test', title: 'Praxis', version: '1.0' } } }, msg => msg.id === 1],
      [{ jsonrpc: '2.0', method: 'initialized', params: {} }],
      [{ jsonrpc: '2.0', id: 2, method: 'skills/list', params: { cwds: [home], forceReload: true } }, msg => msg.id === 2]
    ])
  assert(reply.result?.data.some(item => item.skills.some(s => s.name === name && s.enabled !== false)), 'Codex did not discover the installed skill')
  console.log('Codex skills/list found the installed Praxis skill.')
}

async function claude({ home, name }) {
  const reply = await discover('claude', ['--strict-mcp-config', '--no-session-persistence', '--print', '--verbose',
    '--input-format', 'stream-json', '--output-format', 'stream-json'], home, {
    CLAUDE_CONFIG_DIR: join(home, '.claude'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1', ANTHROPIC_API_KEY: 'synthetic-offline-test', ANTHROPIC_BASE_URL: 'http://127.0.0.1:1'
  }, [[{ type: 'control_request', request_id: 'test', request: { subtype: 'initialize' } },
    msg => msg.type === 'control_response' && msg.response?.request_id === 'test']])
  assert(reply.response.response?.commands?.some(c => c.name === name), 'Claude Code did not discover the installed skill')
  console.log('Claude Code commands include the installed Praxis skill.')
}

assert.equal(process.platform, 'darwin', 'The optional network-isolated discovery test requires macOS sandbox-exec')
try {
  const { seller, buyer } = await environment(fixture)
  const x = await exampleClient(seller)
  const device = unpackClient(fixture, await buyer('skills/' + x.id + '/client'))
  await device.run(null, 'install', 'both')
  await codex(device)
  await claude(device)
} finally { for (const fn of after) await fn() }
