// Claude Code 插件只复制插件目录：两个 MCP 服务器必须自带、无第三方依赖，采购连接器与 Codex 版字节一致。
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { environment } from './exchange-fixture.mjs'

const root = fileURLToPath(new URL('../../../plugins/praxis/', import.meta.url))
const read = path => readFileSync(join(root, path))

test('插件清单：卖方和采购两个 MCP 服务器都指向插件内自带、只用 Node 内置模块的脚本', () => {
  const plugin = JSON.parse(read('.claude-plugin/plugin.json'))
  assert.equal(plugin.name, 'praxis')
  const { mcpServers } = JSON.parse(read('.mcp.json'))
  assert.deepEqual(Object.keys(mcpServers).sort(), ['praxis', 'praxis_shop'])
  for (const [name, file] of [['praxis', 'server.mjs'], ['praxis_shop', 'shop.mjs']]) {
    const s = mcpServers[name]
    assert.equal(s.command, 'node')
    assert.deepEqual(s.args, ['${CLAUDE_PLUGIN_ROOT}/mcp/' + file])
    const source = read('mcp/' + file).toString()
    const imports = [...source.matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1])
    assert.ok(imports.length && imports.every(m => m.startsWith('node:')), name + ' 只能依赖 Node 内置模块')
  }
  // 两个服务器连接同一个 Praxis 站点
  assert.equal(mcpServers.praxis.env.PRAXIS_ORIGIN, mcpServers.praxis_shop.env.PRAXIS_SHOP_ORIGIN)
  for (const skill of ['praxis-capture', 'praxis-shop']) assert.ok(existsSync(join(root, 'skills', skill, 'SKILL.md')))
  const market = JSON.parse(readFileSync(new URL('../../../.claude-plugin/marketplace.json', import.meta.url)))
  assert.equal(market.plugins.find(p => p.name === 'praxis').source, './plugins/praxis')
})

test('插件里的采购连接器与 Codex 连接器字节一致（修改后运行 node scripts/sync-plugin.mjs）', () => {
  const codex = readFileSync(new URL('../agent-client/shop.mjs', import.meta.url))
  assert.ok(read('mcp/shop.mjs').equals(codex))
})

test('从插件目录启动采购连接器：列出五个采购工具，首次连接只返回配对码', async t => {
  const { origin } = await environment(t)
  const home = mkdtempSync(join(tmpdir(), 'praxis-plugin-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const proc = spawn(process.execPath, [join(root, 'mcp/shop.mjs')], {
    env: { PATH: process.env.PATH, HOME: home, PRAXIS_SHOP_ORIGIN: origin, PRAXIS_SHOP_NO_BROWSER: '1' }, stdio: ['pipe', 'pipe', 'inherit']
  })
  t.after(() => proc.kill())
  const waiting = new Map()
  createInterface({ input: proc.stdout }).on('line', line => {
    const msg = JSON.parse(line)
    waiting.get(msg.id)?.(msg)
  })
  let next = 1
  const rpc = (method, params) => new Promise(resolve => {
    const id = next++
    waiting.set(id, resolve)
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code-test', version: '1' } })
  assert.equal(init.result.serverInfo.name, 'praxis-shop')
  proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
  const { tools } = (await rpc('tools/list', {})).result
  assert.deepEqual(tools.map(x => x.name).sort(),
    ['praxis_connect', 'praxis_get_purchase', 'praxis_purchase_skill', 'praxis_recent_purchases', 'praxis_search_skills', 'praxis_use_pack'])
  const connect = (await rpc('tools/call', { name: 'praxis_connect', arguments: {} })).result.structuredContent
  assert.equal(connect.status, 'pairing')
  assert.match(connect.code, /^[A-F0-9]{12}$/)
  // 设备凭据只写在本机私有目录，权限 0600
  const dir = join(home, '.praxis-shop')
  const keys = readdirSync(dir).filter(f => f.endsWith('.key'))
  assert.equal(keys.length, 1)
  assert.equal(statSync(join(dir, keys[0])).mode & 0o777, 0o600)
  assert.match(readFileSync(join(dir, keys[0]), 'utf8'), /^shop_[a-f0-9]{64}$/)
})
