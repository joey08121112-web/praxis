#!/usr/bin/env node
// 一次性体验环境：在临时目录里启动 Studio + 草稿箱 + 交易台（内存），随机端口，退出即删除。
// 账号与业务数据独立于 .run/，使用随机端口。sandbox:ai 只复用项目内已准备的模型与解释器。
//   node apps/studio/scripts/sandbox.mjs            启动并打印访问地址（Control + C 退出）
//   PRAXIS_SANDBOX_SEED=0 …                          不预置 Agent 草稿
import { mkdtempSync, rmSync, chmodSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { start } from '../src/server.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const require = createRequire(import.meta.url)

async function freePort() {
  const s = createServer().listen(0, '127.0.0.1')
  await once(s, 'listening')
  const { port } = s.address()
  s.close(); await once(s, 'close')
  return port
}

export async function sandbox({ seed = true, quiet = false, fixture = quiet, demoOrigin, studioPort, patternSource, fieldUrl, clock,
  privateSkills = process.env.PRAXIS_PRIVATE_SKILLS !== '0', localInterview = !quiet && process.env.PRAXIS_LOCAL_INTERVIEW === '1',
  questionModel, skillModel, sampleSkills = false, fileSales = false, meNetwork, meCalls, shopRelay } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'praxis-studio-'))
  chmodSync(dir, 0o700)
  const inboxData = join(dir, 'inbox'), studioData = join(dir, 'studio')
  const inboxPort = await freePort()
  const inboxUrl = 'http://127.0.0.1:' + inboxPort
  const env = { PRAXIS_DATA: inboxData, PRAXIS_PORT: String(inboxPort), PATH: process.env.PATH, HOME: process.env.HOME }
  function seedExamples(accounts, actor) {
    const grant = accounts.createGrant(actor, { name: '示例数据', days: 1, permission: 'draft_only', confirmed: true })
    try {
      execFileSync(process.execPath, [join(root, 'apps/inbox/examples/demo.mjs')], {
        env: { ...env, PRAXIS_MCP_TOKEN: grant.token }, stdio: 'ignore', timeout: 15000
      })
    } finally { accounts.revoke(actor, grant.id) }
  }
  const inbox = spawn(process.execPath, [join(root, 'apps/inbox/src/server.mjs'), '--local'], { env, stdio: ['ignore', 'ignore', 'pipe'] })
  // Node 的实验性特性警告也会写 stderr，不能把首行输出当作监听成功。
  if (demoOrigin) {
    const ready = await new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), 15000)
      let output = ''
      inbox.once('error', () => { clearTimeout(timer); resolve(false) })
      inbox.once('exit', () => { clearTimeout(timer); resolve(false) })
      inbox.stderr.setEncoding('utf8').on('data', chunk => {
        output = (output + chunk).slice(-512)
        if (output.includes('Praxis 私有草稿箱已启动 ' + inboxUrl)) { clearTimeout(timer); resolve(true) }
      })
    })
    if (!ready) {
      inbox.kill()
      rmSync(dir, { recursive: true, force: true })
      throw Error('体验版草稿箱未启动')
    }
  } else await once(inbox.stderr, 'data')

  let field = null
  if (!fieldUrl && !demoOrigin) {
    field = require(join(root, 'apps/field/server.js'))(':memory:', undefined, { hub: true, product: true })
    field.listen(0, '127.0.0.1'); await once(field, 'listening')
    fieldUrl = 'http://127.0.0.1:' + field.address().port
  }
  const port = studioPort || await freePort()
  const launch = () => {
    const instance = start({ port, demoOrigin, data: studioData, inboxData, inboxUrl, fieldUrl, privateSkills, localInterview, sampleSkills, fileSales }, {
      quiet: true, patternSource, clock, questionModel, skillModel, meNetwork, meCalls, shopRelay, onRegister: seed ? seedExamples : undefined
    })
    // 本地沙盒会原端口重启。避免同进程的 fetch 复用上一次运行留下的 A2A 连接。
    if (!demoOrigin) instance.server.maxRequestsPerSocket = 1
    return instance
  }
  let studio = launch()
  await once(studio.server, 'listening')
  await studio.seeding
  const url = studio.origin + '/'
  let closed = false
  async function stopStudio() {
    if (studio.demo?.listening) {
      const stopped = once(studio.demo, 'close')
      studio.demo.close()
      await stopped
    }
    const done = once(studio.server, 'close')
    studio.server.close()
    studio.server.closeAllConnections()
    await done
  }
  async function restartStudio() {
    if (closed) throw Error('沙盒已关闭')
    await stopStudio()
    studio = launch()
    await once(studio.server, 'listening')
    await studio.seeding
  }
  async function close() {
    if (closed) return
    closed = true
    await stopStudio()
    if (field) { field.close(); field.closeAllConnections() }
    if (inbox.exitCode === null && inbox.signalCode === null) { const done = once(inbox, 'exit'); inbox.kill(); await done }
    rmSync(dir, { recursive: true, force: true })
  }
  if (!quiet) {
    console.log('Praxis 体验环境已启动（临时数据，退出即删除）')
    if (localInterview) console.log(studio.localInterview
      ? '普通采访中可点「开启本机 AI 追问」，首次使用时校验模型。'
      : '本机追问不可用，已保留规则采访。请检查个人 Skill 开关和 npm run setup:interviewer 的安装结果。')
    console.log('  打开：' + url)
    console.log('  草稿箱：' + inboxUrl + '   交易台：' + fieldUrl)
    console.log('按 Control + C 退出')
  }
  // 集成测试通过真实注册接口取得普通会话，浏览器仍从登录页进入。
  let key
  if (fixture) {
    const res = await fetch(url + 'api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sandbox-' + randomUUID().slice(0, 8), password: randomUUID() }) })
    if (!res.ok) { await close(); throw Error('创建临时测试账号失败') }
    key = (await res.json()).token
  }
  // restartStudio 会重建监听器，重新监听时必须使用当前实例及其数据库。
  return { url, origin: studio.origin, get demo() { return studio.demo }, key, inboxUrl, fieldUrl, inboxData, studioData, localInterview: studio.localInterview, restartStudio, close }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = await sandbox({ seed: process.env.PRAXIS_SANDBOX_SEED !== '0', studioPort: Number(process.env.PRAXIS_STUDIO_PORT) || undefined,
    fileSales: process.env.PRAXIS_FILE_SALES === '1' })
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await env.close(); process.exit(0) })
}
