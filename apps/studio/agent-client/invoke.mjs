// Shipped unchanged in every Praxis call client. No dependencies or payment capabilities.
import { createHash, randomBytes } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync,
  readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const digest = input => createHash('sha256').update(input).digest('hex')
const idPattern = /^[0-9a-f]{32}$/
const secretPattern = /^[0-9a-f]{64}$/
const fail = message => { throw new ClientError(message) }
class ClientError extends Error {}

function configuration() {
  const m = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
  const { version, skillId, passport, origin, kind, name } = m
  const scope = digest(JSON.stringify([origin, skillId, passport]))
  if (version !== 1 || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(skillId) ||
      !secretPattern.test(passport) || !['choice', 'qa', 'returns', 'guide', 'markdown'].includes(kind) ||
      name !== 'praxis-call-' + kind + '-' + scope.slice(0, 16) ||
      new URL(origin).origin !== origin ||
      !(origin.startsWith('https://') || /^http:\/\/127\.0\.0\.1:\d+$/.test(origin))) fail('Invalid Praxis client manifest.')
  return { name, origin, skillId, passport, kind, scope }
}

function directory(path, privateOnly = false) {
  try { mkdirSync(path, { mode: 0o700 }) } catch (error) { if (error.code !== 'EEXIST') throw error }
  const s = lstatSync(path)
  if (!s.isDirectory() || s.uid !== process.getuid() || (s.mode & (privateOnly ? 0o077 : 0o022))) {
    fail('A local directory is unsafe. Use a private, user-owned directory without symbolic links.')
  }
  return path
}

// Never merge with or overwrite an existing skill. Repeating a verified install is safe.
function install({ name }, client) {
  const base = directory(join(homedir(), client === 'codex' ? '.agents' : '.claude'))
  const skills = directory(join(base, 'skills'))
  const target = join(skills, name)
  const files = ['manifest.json', 'scripts/invoke.mjs', 'SKILL.md']
  const sources = files.map(file => readFileSync(join(root, file)))
  try { mkdirSync(target, { mode: 0o700 }) }
  catch (error) {
    if (error.code !== 'EEXIST') throw error
    const safe = path => {
      const s = lstatSync(path)
      return s.uid === process.getuid() && s.isDirectory() && !(s.mode & 0o022)
    }
    if (safe(target) && safe(join(target, 'scripts')) && readdirSync(target).length === 3 &&
        readdirSync(join(target, 'scripts')).length === 1 && files.every((file, i) => {
          const path = join(target, file), s = lstatSync(path)
          return s.isFile() && s.uid === process.getuid() && s.nlink === 1 && !(s.mode & 0o022) &&
            s.size === sources[i].length && readFileSync(path).equals(sources[i])
        })) return { client, status: 'already-installed' }
    fail('The target skill folder already exists and differs. No existing files were changed.')
  }
  const created = []
  try {
    mkdirSync(join(target, 'scripts'), { mode: 0o700 })
    for (const [i, file] of files.entries()) {
      writeFileSync(join(target, file), sources[i], { mode: 0o600, flag: 'wx' })
      created.push(file)
    }
  } catch (err) {
    for (const file of created) unlinkSync(join(target, file))
    rmdirSync(join(target, 'scripts'))
    rmdirSync(target)
    throw err
  }
  return { client, status: 'installed' }
}

async function request(origin, action, body, secret) {
  let res
  try {
    res = await fetch(origin + '/api/skills/agent-' + action, {
      method: 'POST', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(30000),
      headers: { Origin: origin, 'Content-Type': 'application/json',
        ...(secret ? { Authorization: 'Bearer claim_' + secret } : {}) },
      body: JSON.stringify(body)
    })
  } catch { fail('Cannot reach Praxis. Check the original server and retry. Never send your sign-in credentials.') }
  if (res.status === 410) return { status: 'closed' }
  if (res.status === 429) fail('Too many requests. Try again later.')
  if (!res.ok) fail('Praxis could not verify this request. Review the order on the original site.')
  return res.json()
}

function pendingDirectory() {
  const dir = directory(join(homedir(), '.praxis-requests'), true)
  // The server also checks expiry. Remove only stale private tickets created by this helper.
  for (const file of readdirSync(dir)) {
    if (!idPattern.test(file)) continue
    const path = join(dir, file)
    try {
      const s = lstatSync(path)
      if (s.isFile() && s.uid === process.getuid() && s.nlink === 1 && !(s.mode & 0o077) &&
          Date.now() - s.mtimeMs > 3600000) unlinkSync(path)
    } catch (err) { if (err.code !== 'ENOENT') throw err }
  }
  return dir
}

async function readSuggestion(kind) {
  if (kind === 'guide' || kind === 'markdown' || process.stdin.isTTY) fail('Use start without --facts or pipe only the supported JSON fields.')
  let data = ''
  process.stdin.setEncoding('utf8')
  for await (const part of process.stdin) {
    data += part
    if (data.length > 256) fail('The prefill input must be a short JSON object.')
  }
  let x
  try { x = JSON.parse(data) } catch { fail('Expected a JSON object on stdin.') }
  if (x && typeof x === 'object') {
    if (kind === 'choice' && Object.keys(x).length === 1 && typeof x.condition === 'boolean') return x
    if (kind !== 'choice' && Object.keys(x).length === 2 &&
      ((x.gate === false && x.value === null) || (x.gate === true && Number.isSafeInteger(x.value) && x.value >= 0))) return x
  }
  fail('Use only the boolean and whole number fields supported by this skill.')
}

async function start({ scope, origin, skillId, passport, kind }, prefill) {
  const suggestion = prefill ? await readSuggestion(kind) : undefined
  const dir = pendingDirectory()
  const proof = randomBytes(32).toString('hex')
  const { id, code, expires } = await request(origin, 'start', { skillId, passport, challenge: digest(proof), suggestion })
  if (!idPattern.test(id) || !/^\d{8}$/.test(code) || !Number.isSafeInteger(expires)) fail('Invalid pairing response.')
  const path = join(dir, id)
  writeFileSync(path, JSON.stringify({ scope, proof }), { mode: 0o600, flag: 'wx' })
  return { status: 'pair', id, approvalUrl: origin + '/#/agent/' + id, pairingCode: code, expires }
}

async function result({ scope, origin, skillId, passport }, id) {
  if (!idPattern.test(id)) fail('Use the request ID from start.')
  const path = join(pendingDirectory(), id)
  let fd
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const s = fstatSync(fd)
    if (!s.isFile() || s.uid !== process.getuid() || s.nlink !== 1 || (s.mode & 0o077) || s.size > 256) {
      fail('Unsafe local ticket. Start a new request.')
    }
    const ticket = JSON.parse(readFileSync(fd, 'utf8'))
    if (ticket.scope !== scope || !secretPattern.test(ticket.proof)) fail('This ticket belongs to a different client.')
    const data = await request(origin, 'result', { id, skillId, passport }, ticket.proof)
    if (data.status === 'pending') return { status: 'pending', id }
    if (data.status !== 'closed' && (data.status !== 'ready' || data.skillId !== skillId || data.passport !== passport ||
        !secretPattern.test(data.report) || typeof data.result !== 'string' || data.result.length > 4000)) fail('Invalid result.')
    try { unlinkSync(path) } catch (err) { if (err.code !== 'ENOENT') throw err }
    return data.status === 'closed' ? { status: 'closed' } : {
      status: 'ready', report: data.report, result: data.result, ...(data.inputAdjusted === true ? { inputAdjusted: true } : {})
    }
  } catch (err) {
    if (err.code === 'ENOENT') fail('No local ticket. Start a request on this device.')
    throw err
  } finally { if (fd !== undefined) closeSync(fd) }
}

async function run([action, arg, ...extra]) {
  if (Number(process.versions.node.split('.')[0]) < 22 || !process.getuid || !constants.O_NOFOLLOW) {
    fail('Use Node.js 22 or newer on macOS, Linux or WSL.')
  }
  const client = configuration()
  if (!extra.length) {
    if (action === 'install' && ['codex', 'claude', 'both'].includes(arg)) {
      const targets = arg === 'both' ? ['codex', 'claude'] : [arg]
      return { name: client.name, installs: targets.map(target => install(client, target)) }
    }
    if (action === 'start' && (!arg || arg === '--facts')) return start(client, arg === '--facts')
    if (action === 'result' && arg) return result(client, arg)
  }
  fail('Use install codex|claude|both, start [--facts], or result <request-id>.')
}

try { console.log(JSON.stringify(await run(process.argv.slice(2)))) }
catch (err) {
  console.error(JSON.stringify({ error: err instanceof ClientError ? err.message : 'Cannot use the client. Check the original package and private folder permissions.' }))
  process.exitCode = 1
}
