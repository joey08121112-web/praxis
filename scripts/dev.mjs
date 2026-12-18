#!/usr/bin/env node
// Praxis 正式开发启动器（macOS 优先）。
//   npm run dev        启动 Field(18761) + 草稿箱(18762)，数据在 .run/，并打开草稿箱
//   npm start          同上，不打开浏览器
//   npm run stop       停止两个服务（保留数据）
//   npm run status     查看运行状态
//   npm run seed       向正式数据目录提交两份虚构草稿（重复执行复用记录）
// Field 进程环境只含 PATH/HOME/LANG/LOCALAPPDATA/PRAXIS_*，不传付费模型密钥变量。
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync, lstatSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { connect } from 'node:net'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const RUN = join(root, '.run')
const FIELD_DIR = join(root, 'apps/field')
const FIELD_ENTRY = join(FIELD_DIR, 'team-server.js')
const INBOX_ENTRY = join(root, 'apps/inbox/src/server.mjs')
const HOST = '127.0.0.1'
const FIELD_PORT = 18761
const INBOX_PORT = 18762
const FIELD_URL = 'http://' + HOST + ':' + FIELD_PORT + '/'
const INBOX_URL = 'http://' + HOST + ':' + INBOX_PORT + '/'

const log = (...m) => console.log(...m)
process.umask(0o077)

function verifyField() {
  const lines = readFileSync(join(FIELD_DIR, 'MANIFEST.sha256'), 'utf8').trim().split('\n')
  for (const line of lines) {
    const idx = line.indexOf('  ')
    const digest = line.slice(0, idx), name = line.slice(idx + 2)
    const file = join(FIELD_DIR, name)
    if (lstatSync(file).isSymbolicLink()) throw Error('与清单不符（符号链接）：' + name)
    if (createHash('sha256').update(readFileSync(file)).digest('hex') !== digest) throw Error('与清单不符，请先核对 ' + name)
  }
}

function portBusy(port) {
  return new Promise(resolve => {
    const s = connect({ port, host: HOST })
    s.once('connect', () => { s.destroy(); resolve(true) })
    s.once('error', () => resolve(false))
  })
}

// 与 local.py 相同的进程判定：PID 文件 + ps 命令行 + 端口监听三重核对。
function fieldRunning() {
  const state = join(RUN, 'field.json')
  if (!existsSync(state)) return 0
  const { pid, cmd } = JSON.parse(readFileSync(state, 'utf8'))
  if (pid <= 1) throw Error('进程记录无效。')
  const ps = execFileSync('/bin/ps', ['-ww', '-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).trim()
  if (ps !== cmd) return 0
  const lsof = execFileSync('/usr/sbin/lsof', ['-nP', '-a', '-p', String(pid), '-iTCP:' + FIELD_PORT, '-sTCP:LISTEN'], { encoding: 'utf8' })
  return lsof.includes(HOST + ':' + FIELD_PORT + ' (LISTEN)') ? pid : 0
}

// 草稿箱健康检查：/health/<随机> 的 HMAC 证明必须来自当前数据目录的 author.key。
async function inboxOnline() {
  const path = '/health/' + randomBytes(16).toString('hex')
  let response
  try {
    response = await fetch(INBOX_URL.slice(0, -1) + path, { signal: AbortSignal.timeout(1200), redirect: 'error' })
  } catch (e) {
    if (e.cause?.code === 'ECONNREFUSED') return false
    throw e
  }
  const keyPath = join(inboxDataDir(), 'author.key')
  if (!existsSync(keyPath)) return false
  const key = readFileSync(keyPath, 'utf8')
  const proof = (await response.json()).proof
  if (proof !== createHmac('sha256', key).update(path).digest('hex')) {
    throw Error('18762 端口被其他服务占用，请勿继续。')
  }
  return true
}

const inboxDataDir = () => process.env.PRAXIS_DATA || join(RUN, 'inbox')

async function startField() {
  if (fieldRunning()) return log('Field 已在运行', FIELD_URL)
  if (await portBusy(FIELD_PORT)) {
    throw Error(FIELD_PORT + ' 端口被其他进程占用。启动器不会停止占用方，请先自行处理。')
  }
  verifyField()
  const data = join(RUN, 'field')
  mkdirSync(data, { recursive: true, mode: 0o700 })
  const db = join(data, 'Praxis/Gate4/hub.sqlite')
  const fresh = !existsSync(db)
  if (!fresh && existsSync(db + '.key')) {
    if (!existsSync(db)) throw Error('缺少原数据库，请检查本地备份。没有覆盖已有数据。')
  }
  if (fresh && existsSync(db + '.key')) throw Error('数据库缺失但密钥仍在，未覆盖已有数据。')
  // 最小环境：显式排除付费模型密钥等变量。
  const env = {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin',
    HOME: process.env.HOME,
    LANG: 'en_US.UTF-8',
    LOCALAPPDATA: data,
    PRAXIS_HOST: HOST,
    PRAXIS_PORT: String(FIELD_PORT)
  }
  const logFile = openSync(join(data, 'service.log'), 'a')
  const proc = spawn(process.execPath, [FIELD_ENTRY], {
    cwd: FIELD_DIR, env, stdio: ['pipe', 'pipe', logFile]
  })
  try {
    const lines = createInterface({ input: proc.stdout })
    const timer = setTimeout(() => lines.close(), 15000)
    let pin = '', invited = false
    try {
      for await (const line of lines) {
        const urlLine = line.includes(FIELD_URL)
        const pinLine = /Local Ed25519 issuer pin ([a-f0-9]{64})/.exec(line)
        if (pinLine) pin = pinLine[1]
        if (line.includes('invitation')) invited = true
        if (urlLine && pin && invited) break
      }
    } finally { clearTimeout(timer) }
    if (!pin || !invited) throw Error('启动失败，请查看 .run/field/service.log')
    if (fresh) await enrollAccounts(proc, lines, pin)
    writeFileSync(join(RUN, 'field.json'), JSON.stringify({ pid: proc.pid, cmd: process.execPath + ' ' + FIELD_ENTRY }))
    if (fieldRunning() !== proc.pid) throw Error('未确认监听地址，已停止本次启动。')
    log('Field 已启动', FIELD_URL, '（数据目录 .run/field）')
  } catch (error) {
    if (proc.exitCode === null) proc.kill()
    throw error
  }
}

// 首次启动时创建四个演示角色（buyer/author/reviewer/witness），账号即角色名。
async function enrollAccounts(proc, lines, pin) {
  const roles = ['buyer', 'author', 'witness', 'reviewer']
  const names = join(RUN, 'field-accounts.txt')
  const out = ['Praxis · 仅本机模拟，请勿转发或粘贴到其他网站。', FIELD_URL, '',
    '账号    初始密码（改密后请自行保存新值）', '']
  for (const role of roles) {
    proc.stdin.write(role + '\n')
    const line = await once(lines, 'line')
    const parts = String(line).trim().split(/\s+/)
    if (parts[0] !== role || parts.length !== 2) throw Error('邀请未成功：' + role)
    const password = randomBytes(12).toString('hex')
    const res = await fetch(FIELD_URL + 'hub/enroll', {
      method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: role, invite: parts[1], password })
    })
    if (!res.ok) throw Error('注册失败：' + role)
    out.push(role + '    ' + password)
  }
  out.push('', '本地凭证核对用的公钥指纹', pin)
  writeFileSync(names, out.join('\n') + '\n', { mode: 0o600 })
  log('已创建演示账号，初始密码在 .run/field-accounts.txt')
}

async function startInbox() {
  if (await inboxOnline()) return log('草稿箱已在运行', INBOX_URL)
  if (await portBusy(INBOX_PORT)) {
    throw Error(INBOX_PORT + ' 端口被其他进程占用。启动器不会停止占用方，请先自行处理。')
  }
  const data = inboxDataDir()
  mkdirSync(data, { recursive: true, mode: 0o700 })
  const logFile = openSync(join(data, 'service.log'), 'a')
  const proc = spawn(process.execPath, [INBOX_ENTRY, '--local'], {
    env: {
      PRAXIS_DATA: data,
      PRAXIS_PORT: String(INBOX_PORT),
      PRAXIS_CHANNEL: process.env.PRAXIS_CHANNEL || 'local',
      PATH: process.env.PATH,
      HOME: process.env.HOME
    },
    stdio: ['ignore', 'ignore', logFile], detached: true
  })
  proc.unref()
  let online = false
  for (let i = 0; i < 50 && !online; i++) {
    await new Promise(r => setTimeout(r, 120))
    online = await inboxOnline().catch(() => false)
  }
  if (!online) throw Error('草稿箱启动失败，请查看 ' + join(data, 'service.log'))
  writeFileSync(join(RUN, 'inbox.json'), JSON.stringify({ pid: proc.pid, port: INBOX_PORT }))
  log('草稿箱已启动', INBOX_URL, '（数据目录 ' + data + '）')
}

async function stopInbox() {
  if (await inboxOnline()) {
    const key = readFileSync(join(inboxDataDir(), 'author.key'), 'utf8')
    const res = await fetch(INBOX_URL.slice(0, -1) + '/api/stop', {
      method: 'POST', redirect: 'error', body: '{}',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }
    })
    if (!res.ok) throw Error('停止失败')
  }
  rmSync(join(RUN, 'inbox.json'), { force: true })
  log('草稿箱已停止，数据保留。')
}

async function stopField() {
  const pid = fieldRunning()
  if (!pid) {
    rmSync(join(RUN, 'field.json'), { force: true })
    log('没有找到本启动器启动的 Field。')
    return
  }
  process.kill(pid, 'SIGTERM')
  for (let i = 0; i < 50 && fieldRunning(); i++) {
    await new Promise(r => setTimeout(r, 100))
  }
  if (fieldRunning()) throw Error('请复核进程，未强制退出。')
  rmSync(join(RUN, 'field.json'), { force: true })
  log('Field 已停止，数据保留。')
}

// 通过 MCP stdio 客户端向正式数据目录提交两份虚构草稿。
function seed() {
  const data = inboxDataDir()
  mkdirSync(data, { recursive: true, mode: 0o700 })
  execFileSync(process.execPath, [join(root, 'apps/inbox/examples/demo.mjs')], {
    stdio: 'inherit',
    env: { ...process.env, PRAXIS_DATA: data, PRAXIS_CHANNEL: 'demo' }
  })
  log('虚构草稿已就绪。刷新草稿箱即可看到。')
}

async function status() {
  const field = fieldRunning()
  const inbox = await inboxOnline().catch(e => { log('草稿箱异常：' + e.message); return false })
  log('Field   ', field ? '运行中 PID ' + field + '  ' + FIELD_URL : '未运行')
  log('草稿箱  ', inbox ? '运行中  ' + INBOX_URL : '未运行')
  if (!field && !inbox) log('用 npm run dev 启动。')
}

const command = process.argv[2] || 'status'
const open = process.argv.includes('--open')
mkdirSync(RUN, { recursive: true, mode: 0o700 })
if (command === 'start') {
  await startField()
  await startInbox()
  if (open) {
    const key = readFileSync(join(inboxDataDir(), 'author.key'), 'utf8')
    execFileSync('/usr/bin/open', [INBOX_URL + '#' + key])
    log('已打开草稿箱（作者身份）。Field 作者密码在 .run/field-accounts.txt。')
  }
} else if (command === 'stop') {
  await stopInbox()
  await stopField()
} else if (command === 'status') {
  await status()
} else if (command === 'seed') {
  if (await portBusy(INBOX_PORT)) log('草稿箱端口被占用：草稿会写入同一数据目录，服务无需重启。')
  seed()
} else {
  log('用法：node scripts/dev.mjs start [--open] | stop | status | seed')
}
