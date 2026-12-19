import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { openAccounts } from '../src/accounts.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { fileURLToPath } from 'node:url'

const file = fileURLToPath(new URL('../src/server.mjs', import.meta.url))
export async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'praxis-test-'))
  const sock = createServer().listen(0, '127.0.0.1')
  await once(sock, 'listening')
  const { port } = sock.address()
  sock.close()
  await once(sock, 'close')
  const base = 'http://127.0.0.1:' + port
  const env = { PRAXIS_DATA: dir, PRAXIS_PORT: String(port) }
  const accounts = openAccounts(dir)
  const { token } = await accounts.authenticate('register', { username: 'test-author', password: randomUUID() })
  const actor = accounts.session(token)
  const grants = new Map()
  function grant(name) {
    if (!grants.has(name)) grants.set(name, accounts.createGrant(actor, { name, days: 1, confirmed: true, permission: 'draft_only' }).token)
    return grants.get(name)
  }
  const author = accounts.delegate(actor, 'review')
  const proc = spawn(process.execPath, [file, '--local'], { env, stdio: ['ignore','ignore','pipe'] })
  const clients = []
  t.after(async () => {
    await Promise.all(clients.map(c => c.close()))
    if (proc.exitCode === null && proc.signalCode === null) {
      proc.kill()
      await once(proc, 'exit')
    }
    accounts.close()
    rmSync(dir, { recursive: true, force: true })
  })
  await Promise.race([once(proc.stderr, 'data'), wait(4500, null, { ref: false })])
  for (let i=0; i<60; i++) {
    if (existsSync(join(dir, 'control.key')) && await fetch(base).then(r=>r.ok).catch(()=>false)) break
    await wait(50)
  }
  const key = name => name === 'author' ? author : name === 'ticket' ? accounts.delegate(actor, 'ticket') : grant('http')
  const auth = name => ({ Authorization: 'Bearer ' + key(name) })
  const post = (path, data = {}, who = 'author', headers = {}) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(who ? auth(who) : {}), ...headers },
    body: JSON.stringify(data)
  })
  async function connect(channel = 'demo', credentials) {
    const client = new Client({ name: 'test', version: '1' })
    clients.push(client)
    await client.connect(channel === 'http'
      ? new StreamableHTTPClientTransport(new URL('/mcp', base), { requestInit: { headers: auth('agent') } })
      : new StdioClientTransport({ command: process.execPath, args: [file], stderr: 'ignore',
        env: { ...env, ...(credentials ?? { PRAXIS_MCP_TOKEN: grant(channel) }) } }))
    const call = (name, args) => client.callTool({ name: 'praxis_' + name, arguments: args })
    const data = async (name, args) => {
      const result = await call(name, args)
      if (result.isError) throw Error(result.content[0].text)
      return result.structuredContent
    }
    return { client, call, data }
  }
  return { connect, dir, base, post, key }
}
