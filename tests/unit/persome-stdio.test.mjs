import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { registeredSource, readPatterns } from '../../packages/personal-agent/persome.mjs'

// Real MCP stdio transport to a separate synthetic provider, with an isolated
// Codex home. Both executables and the only candidate data are test fixtures.
test('Persome stdio 仅允许两次只读调用，注册指纹改变、会话撤销时不启动来源', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'praxis-local-source-'))
  const home = process.env.HOME
  t.after(() => {
    if (home === undefined) delete process.env.HOME
    else process.env.HOME = home
    rmSync(dir, { recursive: true, force: true })
  })
  const bin = join(dir, '.local/bin'), path = join(bin, 'Persome Helper')
  const register = join(bin, 'codex'), trace = join(dir, 'observed')
  for (const p of [bin, join(dir, 'a'), join(dir, 'b')]) mkdirSync(p, { recursive: true, mode: 0o700 })
  process.env.HOME = dir
  assert.equal(homedir(), dir)
  const fixture = name => {
    const cfg = { name: 'persome', enabled: true, transport: {
      type: 'stdio', command: path, args: ['mcp'], env: { PERSOME_ROOT: join(dir, name), PERSOME_CONNECTION_ID: 'test', EXTRA_FIELD: 'excluded' }
    } }
    writeFileSync(register, '#!/usr/bin/env node\nif (process.argv.slice(2).join(" ")!=="mcp get persome --json") process.exit(1)\n' +
      'console.log(' + JSON.stringify(JSON.stringify(cfg)) + ')\n', { mode: 0o700 })
  }
  const sdk = file => JSON.stringify(import.meta.resolve('@modelcontextprotocol/sdk/server/' + file + '.js'))
  writeFileSync(path, [
    '#!/usr/bin/env node',
    '(async function(){',
    'const {McpServer} = await import(' + sdk('mcp') + ')',
    'const {StdioServerTransport} = await import(' + sdk('stdio') + ')',
    'const {z} = await import(' + JSON.stringify(import.meta.resolve('zod')) + ')',
    'const {appendFileSync} = await import("node:fs")',
    'function log(name){ appendFileSync(' + JSON.stringify(trace) + ', name + "\\n") }',
    'log("start")',
    'if (process.argv[2]!=="mcp" || process.env.EXTRA_FIELD) process.exit(2)',
    'const server = new McpServer({name:"fixture",version:"1"})',
    'const result = data => ({content:[{type:"text",text:JSON.stringify(data)}]})',
    'const path = "skills/skill-release.md"',
    'server.registerTool("behavior_patterns", {inputSchema:z.strictObject({})}, () => {',
    ' log("behavior_patterns")',
    ' return result({skills:[{path,description:"Check release risk. HIDDEN_INPUT"}]})',
    '})',
    'server.registerTool("search", {inputSchema:z.strictObject({paths:z.array(z.literal(path)).length(1), query:z.string(), top_k:z.literal(32), since:z.string(), include_superseded:z.literal(false)})}, () => {',
    ' log("search")',
    ' const content = "**Evidence**: 2026-05-06 11:11; 2026-05-09 14:10.\\n**Confidence**: high"',
    ' return result({results:[{path,content}]})',
    '})',
    'await server.connect(new StdioServerTransport())',
    '})()'
  ].join('\n'), { mode: 0o700 })
  fixture('a')
  const binding = await registeredSource('persome')
  assert.ok(!JSON.stringify(binding).includes(dir))
  const options = { binding, now: new Date(2026, 4, 10, 16).getTime() }
  const cards = await readPatterns(options)
  assert.deepEqual(cards.map(c => c.id), ['quality'])
  assert.doesNotMatch(JSON.stringify(cards), /HIDDEN_INPUT|skills\//)
  await assert.rejects(readPatterns({ ...options, signal: AbortSignal.abort() }), /暂不可用/)
  fixture('b')
  await assert.rejects(readPatterns(options), /暂不可用/)
  assert.equal(readFileSync(trace, 'utf8'), 'start\nbehavior_patterns\nsearch\n')
})
