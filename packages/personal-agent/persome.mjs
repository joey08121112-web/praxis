import { execFile } from 'node:child_process'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { DAY, WINDOW, discoverPatterns, workPaths } from './patterns.mjs'

const run = promisify(execFile)
const fail = () => { throw Error('Persome 暂不可用') }

// Only reuse the existing, local Persome registration. Neither the browser nor
// an MCP response can supply a command, path, arguments or environment.
const validName = name => typeof name === 'string' && /^persome(?:-[a-z0-9_-]{1,48})?$/.test(name)
export function localTransport(cfg, name = 'persome') {
  const t = cfg?.transport
  if (!validName(name) || cfg?.name !== name || cfg.enabled !== true || t?.type !== 'stdio' ||
      typeof t.command !== 'string' || !isAbsolute(t.command) ||
      !['Persome Helper', 'persome'].includes(basename(t.command)) ||
      !Array.isArray(t.args) || t.args.length !== 1 || t.args[0] !== 'mcp') fail()
  const env = {}
  for (const k of ['PERSOME_ROOT', 'PERSOME_CHANNEL', 'PERSOME_CONNECTION_ID']) {
    if (typeof t.env?.[k] === 'string') env[k] = t.env[k]
  }
  return { command: t.command, args: ['mcp'], env, stderr: 'ignore' }
}

async function registration(signal, name) {
  if (!validName(name)) fail()
  const binary = join(homedir(), '.local', 'bin', 'codex')
  const { stdout } = await run(existsSync(binary) ? binary : 'codex', ['mcp', 'get', name, '--json'],
    { cwd: homedir(), signal, timeout: 3000, maxBuffer: 65536 })
  return localTransport(JSON.parse(stdout), name)
}

// 目录按设备号、inode 判重，别名或软链接也只允许一个账号使用。库中不存路径或连接原文。
const hash = value => createHash('sha256').update(value).digest('hex')
export function describeSource(server, transport) {
  const { PERSOME_ROOT: root, PERSOME_CHANNEL: channel, PERSOME_CONNECTION_ID: connection } = transport.env
  if (!validName(server) || !root || !isAbsolute(root)) fail()
  const path = realpathSync(root)
  const dir = statSync(path, { bigint: true })
  if (!dir.isDirectory() || dir.uid !== BigInt(process.getuid())) fail()
  const rootKey = hash(String(dir.dev) + '/' + String(dir.ino))
  const connectionKey = connection ? hash(connection) : null
  const fingerprint = hash(JSON.stringify([server, transport.command, path, rootKey, channel, connectionKey]))
  return { server, rootKey, connectionKey, fingerprint }
}

export async function registeredSource(name) {
  return describeSource(name, await registration(AbortSignal.timeout(4000), name))
}

function unpack(res) {
  if (res.isError) fail()
  const body = res.structuredContent?.result ?? res.structuredContent ?? res.content?.[0]?.text
  if (typeof body === 'string') {
    if (body.length > 1_000_000) fail()
    return JSON.parse(body)
  }
  return body
}

// No raw captures, screenshots, conversations or general searches. The second
// call looks only in the exact, scoped, non-sensitive skill summaries above.
export async function collectPatterns(call, now = Date.now()) {
  const model = unpack(await call('behavior_patterns', {}))
  if (!Array.isArray(model?.skills)) fail()
  const paths = workPaths(model.skills)
  if (!paths.length) return []
  const scoped = unpack(await call('search', {
    paths, query: 'work verification study task decision', top_k: 32,
    since: new Date(now - WINDOW * DAY).toISOString(), include_superseded: false
  }))
  if (!Array.isArray(scoped?.results)) fail()
  return discoverPatterns(model.skills, scoped.results.filter(x => paths.includes(x?.path)), now)
}

export async function readPatterns({ signal, now = Date.now(), binding } = {}) {
  if (!binding?.fingerprint || !validName(binding.server)) fail()
  const client = new Client({ name: 'praxis-personal-agent', version: '0.1.0' })
  const timer = AbortSignal.timeout(12_000)
  const limit = signal ? AbortSignal.any([timer, signal]) : timer
  try {
    const config = await registration(limit, binding.server)
    if (describeSource(binding.server, config).fingerprint !== binding.fingerprint) fail()
    const transport = new StdioClientTransport(config)
    limit.throwIfAborted()
    await client.connect(transport, { timeout: 6000, signal: limit })
    return await collectPatterns((name, args) => {
      limit.throwIfAborted()
      return client.callTool({ name, arguments: args }, undefined, { timeout: 6000, signal: limit })
    }, now)
  } catch {
    // Do not propagate SDK diagnostics, configuration or memory fragments.
    fail()
  } finally { await client.close().catch(() => {}) }
}
