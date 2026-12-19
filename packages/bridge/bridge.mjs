// Praxis 联调启动器：把两个正式应用复制到一次性临时目录，换端口后运行完整流程。
// 用于 E2E 测试与手动演示。正式开发请用 `npm run dev`（scripts/dev.mjs，不复制、不打补丁）。
// 由 Praxis-Bridge 的 demo.mjs 演进而来：集成已永久合入两应用源码，这里只做端口重定向。
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { randomBytes, randomUUID } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { sample, example, product, productCase } from '../../apps/inbox/examples/sample.mjs'
import { openAccounts } from '../../apps/inbox/src/accounts.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const mcp = join(root, 'apps/inbox')
const source = resolve(process.env.PRAXIS_FIELD_APP || join(root, 'apps/field'))
const require = createRequire(join(mcp, 'package.json'))
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
const host = '127.0.0.1'

// 在临时副本中把协议常量替换为随机端口。替换失败即抛错，绝不静默降级。
function retarget(file, replacements) {
  let text = readFileSync(file, 'utf8')
  for (const [from, to] of replacements) {
    if (!text.includes(from)) throw Error('retarget 失败（' + file + ' 缺少 ' + from + '）')
    text = text.replaceAll(from, to)
  }
  writeFileSync(file, text)
}

async function listen(server) {
  server.listen(0, host)
  await once(server, 'listening')
  return server.address().port
}

export async function startDemo() {
  const rootDir = mkdtempSync(join(tmpdir(), 'praxis-bridge-'))
  const field = join(rootDir, 'field'), inbox = join(rootDir, 'inbox'), data = join(rootDir, 'data')
  const probe = createServer()
  let server, proc, client, accounts, closed = false
  async function close() {
    if (closed) return
    closed = true
    if (probe.listening) probe.close()
    if (client) await client.close().catch(() => {})
    if (proc?.pid && proc.exitCode === null && proc.signalCode === null) {
      const exited = once(proc, 'exit')
      proc.kill()
      await exited
    }
    if (server?.listening) {
      const done = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await done
    }
    accounts?.close()
    rmSync(rootDir, { recursive: true, force: true })
  }

  try {
    // 按交付清单复制发布文件（不含运行时数据与清单文件本身）。
    for (const line of readFileSync(join(source, 'MANIFEST.sha256'), 'utf8').trim().split('\n')) {
      const name = line.slice(66).trim()
      if (name === 'contract/me-contract.schema.json' || /^[\w.-]+\.(js|cjs|json|css|html)$/.test(name)) cpSync(join(source, name), join(field, name))
    }
    for (const dir of ['src', 'web']) cpSync(join(mcp, dir), join(inbox, dir), { recursive: true })
    symlinkSync(join(root, 'node_modules'), join(inbox, 'node_modules'), 'dir')
    const port = await listen(probe)
    const inboxOrigin = 'http://' + host + ':' + port
    retarget(join(field, 'handoff-protocol.js'), [["'http://127.0.0.1:18762'", "'" + inboxOrigin + "'"]])
    server = require(join(field, 'server.js'))(':memory:', undefined, { hub: true, product: true })
    // 联调环境只放行登录与试跑。注册、付费提炼、登记与交易一律 403。
    const [handle] = server.listeners('request')
    let enrolling = true
    server.removeListener('request', handle)
    server.on('request', (req, res) => {
      const allowed = ['/hub/login', '/v1/sessions', '/v1/trials', '/lab/logout']
      if (req.method === 'GET' || (req.method === 'POST' &&
          (allowed.includes(req.url) || (enrolling && req.url === '/hub/enroll')))) return handle(req, res)
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ code: '联调仅开放本地试跑' }))
    })
    const fieldOrigin = 'http://' + host + ':' + await listen(server)
    const username = 'demo_author', password = randomBytes(12).toString('hex')
    const enrolled = await fetch(fieldOrigin + '/hub/enroll', {
      method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: username, password, invite: server.invite('author') })
    })
    enrolling = false
    if (!enrolled.ok) throw Error('未能创建临时作者')
    await enrolled.text()
    retarget(join(inbox, 'web/handoff-protocol.js'), [["'http://127.0.0.1:18761'", "'" + fieldOrigin + "'"]])

    // 演示标记：页面明显区分于正式版。
    const page = join(field, 'product.html')
    writeFileSync(page, readFileSync(page, 'utf8')
      .replace('模拟结算 · umec', '临时联调 · 仅试跑')
      .replace('作者提炼经验 · 评审独立核对 · 买家选购与验收', '请用联调终端中的临时密码登录，勿输入原版账号。')
      .replace('id="name"', 'id="name" value="demo_author"'))
    const ui = join(field, 'product.js')
    writeFileSync(ui, readFileSync(ui, 'utf8').replace('el.onclick=()=>act(fn);parent.append(el)', `
 if (['授权 Qwen 提炼','授权登记并提交评审'].includes(label)) {
  el.disabled=true
  el.textContent=label+'（联调未开放）'
 }
 el.onclick=()=>act(fn);parent.append(el)`))
    const html = join(inbox, 'web/index.html')
    writeFileSync(html, readFileSync(html, 'utf8').replace('仅本机可见', '临时联调 · 仅用虚构数据'))

    const entry = join(inbox, 'src/server.mjs')
    const env = { PRAXIS_DATA: data, PRAXIS_PORT: String(port) }
    accounts = openAccounts(data)
    const login = await accounts.authenticate('register', { username, password: randomUUID() })
    const actor = accounts.session(login.token)
    const grant = accounts.createGrant(actor, { name: 'synthetic', days: 1, confirmed: true, permission: 'draft_only' })
    client = new Client({ name: 'praxis-bridge-demo', version: '0.1.0' })
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry], env: { ...env, PRAXIS_MCP_TOKEN: grant.token } }))
    async function call(name, args) {
      const result = await client.callTool({ name: 'praxis_' + name, arguments: args })
      if (result.isError) throw Error('虚构数据提交失败')
      return result.structuredContent
    }
    async function seed(draft, evidence) {
      const { draftId } = await call('create_draft', draft)
      await call('add_evidence', { ...evidence, draftId })
      return draftId
    }
    await seed(product, productCase)
    const draftId = await seed(sample, example)
    async function addEvidence() {
      await call('add_evidence', { ...example, draftId, requestId: randomUUID(), outcome: '第二个虚构案例，未重复写入。' })
    }
    async function seedSecond() {
      const title = '报名超时 · 最多补试两次'
      await seed({ ...sample, requestId: randomUUID(), title,
        steps: sample.steps.map(s => s.replace('1次', '2次')) }, { ...example, requestId: randomUUID() })
      return title
    }
    probe.close()
    await once(probe, 'close')
    proc = spawn(process.execPath, [entry, '--local'], { env, stdio: ['ignore', 'ignore', 'pipe'] })
    const lines = createInterface({ input: proc.stderr })
    const timer = setTimeout(() => lines.close(), 8000)
    let ready = false
    try {
      for await (const line of lines) {
        if (line.includes('已启动 ' + inboxOrigin)) { ready = true; break }
      }
    } finally { clearTimeout(timer) }
    if (!ready) throw Error('草稿箱启动失败，请重试')
    const inboxUrl = inboxOrigin + '/#' + accounts.delegate(actor, 'ticket')
    return { inboxUrl, fieldOrigin, username, password, close, addEvidence, seedSecond }
  } catch (error) {
    await close()
    throw error
  }
}

// 手动演示入口：node packages/bridge/bridge.mjs
// 保留终端窗口；退出时按 Control + C，临时目录与临时账号一并清理。
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const demo = await startDemo()
  try {
    if (process.argv.includes('--check')) {
      for (const url of [demo.fieldOrigin, new URL(demo.inboxUrl).origin]) {
        const response = await fetch(url, { redirect: 'error' })
        if (!response.ok || !(await response.text()).includes('临时联调')) throw Error('临时页面检查失败')
      }
      console.log('临时草稿箱与 Field 作者登录页均已通过启动检查。')
    } else {
      console.log('临时联调已就绪。请保留此终端，退出时按 Control + C。')
      console.log('在草稿箱核对四句，点「送到 Field 试跑」。在新窗口登录后点「接收草稿箱的四句」。')
      console.log('本次 Field 临时账号', demo.username, '   临时密码', demo.password)
      console.log('两边均使用虚构数据。请勿使用原版账号，关闭后临时账号与草稿失效。')
      execFileSync('/usr/bin/open', [demo.inboxUrl])
      await new Promise(resolve => {
        for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, resolve)
      })
    }
  } finally { await demo.close() }
}
