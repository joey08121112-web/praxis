#!/usr/bin/env node
// Praxis 正式开发启动器（macOS 优先）。
//   npm run dev        启动 Studio(18760) + Field(18761) + 草稿箱(18762)，打开账号登录页
//   npm start          同上，不打开浏览器
//   npm run stop       停止三个服务（保留数据）
//   npm run status     查看运行状态
//   node scripts/dev.mjs restart-studio  只重启本仓库启动的 Studio，保留数据
//   npm run seed       向正式数据目录提交两份虚构草稿（重复执行复用记录）
// Field 进程环境只含 PATH/HOME/LANG/LOCALAPPDATA/PRAXIS_*，不传付费模型密钥变量。
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { createHash, createHmac, createPublicKey, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const RUN = join(root, '.run')
const FIELD_DIR = join(root, 'apps/field')
const FIELD_ENTRY = join(FIELD_DIR, 'team-server.js')
const INBOX_ENTRY = join(root, 'apps/inbox/src/server.mjs')
const STUDIO_ENTRY = join(root, 'apps/studio/src/server.mjs')
const HOST = '127.0.0.1'
const FIELD_PORT = 18761
const INBOX_PORT = 18762
const STUDIO_PORT = 18760
const FIELD_URL = 'http://' + HOST + ':' + FIELD_PORT + '/'
const INBOX_URL = 'http://' + HOST + ':' + INBOX_PORT + '/'
const STUDIO_URL = 'http://' + HOST + ':' + STUDIO_PORT + '/'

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
// ps/lsof 对「进程不存在/无监听」会返回非零退出码，必须当作「未运行」而不是抛错。
function fieldRunning() {
  const state = join(RUN, 'field.json')
  if (!existsSync(state)) return 0
  let pid, cmd
  try { ({ pid, cmd } = JSON.parse(readFileSync(state, 'utf8'))) } catch { return 0 }
  if (pid <= 1) throw Error('进程记录无效。')
  let ps = '', lsof = ''
  try { ps = execFileSync('/bin/ps', ['-ww', '-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).trim() } catch { return 0 }
  if (ps !== cmd) return 0
  try {
    lsof = execFileSync('/usr/sbin/lsof', ['-nP', '-a', '-p', String(pid), '-iTCP:' + FIELD_PORT, '-sTCP:LISTEN'], { encoding: 'utf8' })
  } catch { return 0 }
  return lsof.includes(HOST + ':' + FIELD_PORT + ' (LISTEN)') ? pid : 0
}

// 草稿箱健康检查：/health/<随机> 的 HMAC 证明必须来自当前数据目录的 control.key。
// （改版后草稿箱的作者凭证改为账号会话制，control.key 只用于本机管理与停止。）
async function inboxOnline() {
  const path = '/health/' + randomBytes(16).toString('hex')
  let response
  try {
    response = await fetch(INBOX_URL.slice(0, -1) + path, { signal: AbortSignal.timeout(1200), redirect: 'error' })
  } catch (e) {
    if (e.cause?.code === 'ECONNREFUSED') return false
    throw e
  }
  const keyPath = join(inboxDataDir(), 'control.key')
  if (!existsSync(keyPath)) return false
  const key = readFileSync(keyPath, 'utf8')
  const proof = (await response.json()).proof
  if (proof !== createHmac('sha256', key).update(path).digest('hex')) {
    throw Error('18762 端口被其他服务占用，请勿继续。')
  }
  return true
}

const inboxDataDir = () => process.env.PRAXIS_DATA || join(RUN, 'inbox')
const studioDataDir = () => join(RUN, 'studio')

// Praxis 主应用健康检查：与草稿箱相同，HMAC 证明必须来自 .run/studio/control.key。
async function studioOnline() {
  const path = '/health/' + randomBytes(16).toString('hex')
  let response
  try {
    response = await fetch(STUDIO_URL.slice(0, -1) + path, {
      headers: { Connection: 'close' }, signal: AbortSignal.timeout(1200), redirect: 'error'
    })
  } catch (e) {
    if (e.cause?.code === 'ECONNREFUSED') return false
    throw e
  }
  const keyPath = join(studioDataDir(), 'control.key')
  if (!existsSync(keyPath)) return false
  const proof = await response.json().then(j => j.proof, () => null)
  if (proof !== createHmac('sha256', readFileSync(keyPath, 'utf8')).update(path).digest('hex')) {
    throw Error(STUDIO_PORT + ' 端口被其他服务占用，请勿继续。')
  }
  return true
}

async function startStudio() {
  if (await studioOnline()) return log('Praxis 已在运行', STUDIO_URL)
  if (await portBusy(STUDIO_PORT)) {
    throw Error(STUDIO_PORT + ' 端口被其他进程占用。启动器不会停止占用方，请先自行处理。')
  }
  const data = studioDataDir()
  mkdirSync(data, { recursive: true, mode: 0o700 })
  const logFile = openSync(join(data, 'service.log'), 'a')
  const proc = spawn(process.execPath, [STUDIO_ENTRY], {
    env: {
      PRAXIS_STUDIO_PORT: String(STUDIO_PORT),
      PRAXIS_ME_SKILL_CONTRACT: process.env.PRAXIS_ME_SKILL_CONTRACT,
      PRAXIS_ME_SKILL_VERIFIER: process.env.PRAXIS_ME_SKILL_VERIFIER,
      PRAXIS_PRIVATE_SKILLS: process.env.PRAXIS_PRIVATE_SKILLS === '0' ? '0' : '1',
      PRAXIS_FILE_SALES: process.env.PRAXIS_FILE_SALES === '1' ? '1' : '0',
      PRAXIS_LOCAL_INTERVIEW: process.env.PRAXIS_LOCAL_INTERVIEW === '1' ? '1' : '0',
      PRAXIS_STUDIO_DATA: data,
      PRAXIS_DATA: inboxDataDir(),
      PRAXIS_INBOX_URL: INBOX_URL.slice(0, -1),
      PRAXIS_FIELD_URL: FIELD_URL.slice(0, -1),
      PATH: process.env.PATH,
      HOME: process.env.HOME
    },
    stdio: ['ignore', 'ignore', logFile], detached: true
  })
  proc.unref()
  let online = false
  for (let i = 0; i < 50 && !online; i++) {
    await new Promise(r => setTimeout(r, 120))
    online = await studioOnline().catch(() => false)
  }
  if (!online) throw Error('Praxis 启动失败，请查看 ' + join(data, 'service.log'))
  writeFileSync(join(RUN, 'studio.json'), JSON.stringify({ pid: proc.pid, port: STUDIO_PORT }))
  log('Praxis 已启动', STUDIO_URL, '（数据目录 .run/studio）')
}

async function stopStudio() {
  if (await studioOnline()) {
    const key = readFileSync(join(studioDataDir(), 'control.key'), 'utf8')
    const res = await fetch(STUDIO_URL.slice(0, -1) + '/api/stop', {
      method: 'POST', redirect: 'error', body: '{}',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, Connection: 'close' }
    })
    if (!res.ok) throw Error('停止失败')
    await res.arrayBuffer()
  }
  rmSync(join(RUN, 'studio.json'), { force: true })
  log('Praxis 已停止，数据保留。')
}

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
  // 子进程 stdout/stderr 都进日志文件：父进程不解析子进程 stdout（在本机环境下管道读取偶发不可靠），
  // 就绪判定改为轮询 HTTP，邀请码改为写 stdin 后从日志文件读取。见下方 startField 就绪与注册逻辑。
  const proc = spawn(process.execPath, [FIELD_ENTRY], {
    cwd: FIELD_DIR, env, stdio: ['pipe', logFile, logFile], detached: true
  })
  try {
    // 就绪判定：直接轮询本机 HTTP（服务已验证会在此监听），最多等 20 秒。
    let ready = false
    const probe = async () => {
      const r = await fetch(FIELD_URL, { redirect: 'error', signal: AbortSignal.timeout(1000) })
      return r.ok && (await r.text()).includes('Praxis')
    }
    for (let i = 0; i < 64 && !ready; i++) {
      await new Promise(r => setTimeout(r, 300))
      ready = await probe().catch(() => false)
    }
    if (!ready) throw Error('Field 启动超时（20 秒），请查看 ' + join(data, 'service.log'))
    if (fresh) await enrollAccounts(proc, data)
    const pin = signingPin(data)
    // 注册完成后：关闭 stdin（team-server 的邀请接口随之关闭），并解除与父进程的生命周期绑定。
    proc.stdin.end()
    proc.unref()
    writeFileSync(join(RUN, 'field.json'), JSON.stringify({ pid: proc.pid, cmd: process.execPath + ' ' + FIELD_ENTRY }))
    if (fieldRunning() !== proc.pid) throw Error('未确认监听地址，已停止本次启动。')
    log('Field 已启动', FIELD_URL, '（数据目录 .run/field）')
  } catch (error) {
    if (proc.exitCode === null) proc.kill()
    // 只清理本次新建、还没来得及保存账号的数据，避免下次启动跳过注册；日志保留用于排查。
    if (fresh && !existsSync(join(RUN, 'field-accounts.txt'))) rmSync(join(data, 'Praxis'), { recursive: true, force: true })
    throw error
  }
}

// 首次启动时创建四个演示角色（buyer/author/reviewer/witness），账号即角色名。
// team-server 把邀请码打印到 stdout（本启动器已把 stdout 重定向到 service.log），
// 所以流程是：向子进程 stdin 写角色名 → 轮询日志文件拿「角色 邀请码」行。
async function enrollAccounts(proc, data) {
  // 与原版 local.py 一致：账号名与邀请角色是两回事，witness 账号用的是 buyer 角色的邀请。
  const roles = [['buyer', 'buyer'], ['author', 'author'], ['reviewer', 'reviewer'], ['witness', 'buyer']]
  const names = join(RUN, 'field-accounts.txt')
  const logPath = join(data, 'service.log')
  const out = ['Praxis · 仅本机模拟，请勿转发或粘贴到其他网站。', FIELD_URL, '',
    '账号    初始密码（改密后请自行保存新值）', '']
  for (const [name, role] of roles) {
    const offset = existsSync(logPath) ? readFileSync(logPath, 'utf8').length : 0
    proc.stdin.write(role + '\n')
    let invited = null
    for (let i = 0; i < 34 && !invited; i++) {
      await new Promise(r => setTimeout(r, 300))
      const added = readFileSync(logPath, 'utf8').slice(offset)
      invited = new RegExp('^' + role + ' ([a-f0-9]{32,})$', 'm').exec(added)?.[1]
    }
    if (!invited) throw Error('邀请码未返回（10 秒），请查看 ' + logPath)
    const password = randomBytes(12).toString('hex')
    const res = await fetch(FIELD_URL + 'hub/enroll', {
      method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, invite: invited, password })
    })
    if (!res.ok) throw Error('注册失败：' + name)
    out.push(name + '    ' + password)
  }
  out.push('', '本地凭证核对用的公钥指纹', signingPin(data))
  writeFileSync(names, out.join('\n') + '\n', { mode: 0o600 })
  log('已创建演示账号，初始密码在 .run/field-accounts.txt')
}

// 与 apps/field/signer.js 相同的算法：从 signing-key 文件推导公钥指纹，不依赖子进程 stdout。
function signingPin(data) {
  const pem = readFileSync(join(data, 'Praxis/Gate4/hub.sqlite.signing-key'))
  const der = createPublicKey(pem).export({ type: 'spki', format: 'der' })
  return createHash('sha256').update(der).digest('hex')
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
    const key = readFileSync(join(inboxDataDir(), 'control.key'), 'utf8')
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
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PRAXIS_DATA: data,
      PRAXIS_MCP_TOKEN: process.env.PRAXIS_MCP_TOKEN, PRAXIS_MCP_TOKEN_FILE: process.env.PRAXIS_MCP_TOKEN_FILE }
  })
  log('虚构草稿已就绪。刷新草稿箱即可看到。')
}

async function status() {
  const field = fieldRunning()
  const inbox = await inboxOnline().catch(e => { log('草稿箱异常：' + e.message); return false })
  const studio = await studioOnline().catch(e => { log('Praxis 异常：' + e.message); return false })
  log('Praxis  ', studio ? '运行中  ' + STUDIO_URL : '未运行')
  log('Field   ', field ? '运行中 PID ' + field + '  ' + FIELD_URL : '未运行')
  log('草稿箱  ', inbox ? '运行中  ' + INBOX_URL : '未运行')
  if (!field && !inbox && !studio) log('用 npm run dev 启动。')
}

const command = process.argv[2] || 'status'
const open = process.argv.includes('--open')
mkdirSync(RUN, { recursive: true, mode: 0o700 })
if (command === 'start') {
  await startField()
  await startInbox()
  await startStudio()
  if (open) {
    execFileSync('/usr/bin/open', [STUDIO_URL])
    log('已打开 Praxis 主应用。Field 作者密码在 .run/field-accounts.txt（交易台登录用）。')
  }
} else if (command === 'restart-studio') {
  // Studio 缓存浏览器模块。仅重载本项目实例，不影响交易台与草稿箱。
  if (await studioOnline()) {
    const { pid, port } = JSON.parse(readFileSync(join(RUN, 'studio.json'), 'utf8'))
    if (!Number.isSafeInteger(pid) || pid < 2 || port !== STUDIO_PORT) throw Error('Studio 进程记录无效')
    const cmd = execFileSync('/bin/ps', ['-ww', '-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).trim()
    const listen = execFileSync('/usr/sbin/lsof', ['-nP', '-a', '-p', String(pid), '-iTCP:' + STUDIO_PORT, '-sTCP:LISTEN'], { encoding: 'utf8' })
    if (!cmd.endsWith(' ' + STUDIO_ENTRY) || !listen.includes(HOST + ':' + STUDIO_PORT + ' (LISTEN)')) throw Error('请先核对 Studio 进程归属')
    await stopStudio()
    // 等旧监听和已有的 HTTP 连接一起退出，避免把它误判成刚启动的服务。
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 100))
      if (!await portBusy(STUDIO_PORT)) break
    }
    if (await portBusy(STUDIO_PORT)) throw Error('Studio 端口仍在使用，未启动新进程')
  }
  await startStudio()
} else if (command === 'stop') {
  await stopStudio()
  await stopInbox()
  await stopField()
} else if (command === 'status') {
  await status()
} else if (command === 'seed') {
  // 需要一个 MCP 授权令牌（Studio 个人中心创建，或 PRAXIS_MCP_TOKEN_FILE 指向的 0600 文件）。
  if (!process.env.PRAXIS_MCP_TOKEN && !process.env.PRAXIS_MCP_TOKEN_FILE) {
    log('未提供 MCP 授权：请先在 Praxis 个人中心创建授权，然后设置 PRAXIS_MCP_TOKEN 再运行。')
    log('也可以用 npm run sandbox 体验完整流程（临时数据，自动预置示例）。')
    process.exit(2)
  }
  if (await portBusy(INBOX_PORT)) log('草稿箱端口被占用：草稿会写入同一账号数据库，服务无需重启。')
  seed()
  if (open && await studioOnline()) execFileSync('/usr/bin/open', [STUDIO_URL])
} else {
  log('用法：node scripts/dev.mjs start [--open] | restart-studio | stop | status | seed')
}
