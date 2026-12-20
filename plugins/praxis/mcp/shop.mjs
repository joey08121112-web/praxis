#!/usr/bin/env node
// Dependency-free Codex stdio bridge. The MCP transport credential is generated here, never pasted into chat or config.
import { createInterface } from 'node:readline'
import { createHash, randomBytes } from 'node:crypto'
import { openSync, writeFileSync, readFileSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const packaged = 'PRAXIS_SHOP_SITE'
const origin = packaged.startsWith('http') ? packaged : (process.env.PRAXIS_SHOP_ORIGIN || 'http://127.0.0.1:18760')
if (new URL(origin).origin !== origin || !/^(https:\/\/[a-zA-Z0-9.-]+(?::\d+)?|http:\/\/127\.0\.0\.1:\d+)$/.test(origin)) throw Error('Invalid Praxis origin.')
process.umask(0o077)
const digest = value => createHash('sha256').update(value).digest('hex').slice(0,24)
const dir = join(homedir(),'.praxis-shop')
mkdirSync(dir,{ recursive: true, mode: 0o700 })
const stat = lstatSync(dir)
if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077) throw Error('Private directory required (0700).')
const file = join(dir,digest(origin) + '.key')
function credential(renew) {
  const fresh = renew ? file + '.' + randomBytes(8).toString('hex') : file
  try { writeFileSync(fresh,'shop_' + randomBytes(32).toString('hex'),{ flag:'wx',mode:0o600 }) }
  catch (e) { if (renew || e.code !== 'EEXIST') throw e }
  if (renew) renameSync(fresh,file)
  const fd = openSync(file,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const s = fstatSync(fd)
    if (!s.isFile() || s.uid !== process.getuid() || s.nlink !== 1 || (s.mode & 0o777) !== 0o600 || s.size !== 69) throw Error('Unsafe device file.')
    const value = readFileSync(fd,'utf8')
    if (!/^shop_[a-f0-9]{64}$/.test(value)) throw Error('Invalid device credential.')
    return value
  } finally { closeSync(fd) }
}
// Only a fresh approval from this installation's own origin can request a browser tab.
// Never open a seller URL. A missing browser or a suppressed launch leaves the same link in the tool result.
let lastLaunch = 0
function showApproval(message, reply) {
  const x = reply?.result?.structuredContent
  if (process.env.PRAXIS_SHOP_NO_BROWSER === '1' || message.method !== 'tools/call' || message.params?.name !== 'praxis_purchase_skill' ||
      x?.status !== 'approval_required' || x.openApproval !== true || x.requestId !== message.params.arguments?.requestId ||
      typeof x.approvalUrl !== 'string' || Date.now()-lastLaunch < 30000) return
  const prefix = origin + '/#/agents/'
  if (!x.approvalUrl.startsWith(prefix) || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x.approvalUrl.slice(prefix.length))) return
  const command = process.platform === 'darwin' ? '/usr/bin/open' : process.platform === 'linux' ? '/usr/bin/xdg-open' : null
  if (!command) return
  lastLaunch = Date.now()
  spawnSync(command,[x.approvalUrl],{stdio:'ignore',timeout:3000})
}
async function forward(message) {
  const r = await fetch(origin + '/mcp/shop', {
    method:'POST',redirect:'error',signal:AbortSignal.timeout(55000),
    headers: { 'Content-Type':'application/json', Accept:'application/json, text/event-stream',
      Authorization:'Bearer ' + credential(false), Origin:origin }, body: JSON.stringify(message)
  })
  if (!r.ok) throw Error('Praxis unavailable')
  if (message.id === undefined) { await r.body?.cancel(); return }
  const reply = await r.json()
  if (reply.id !== message.id || reply.jsonrpc !== '2.0') throw Error('Unexpected MCP response')
  showApproval(message,reply)
  return reply
}
const mode = process.argv[2]
if (mode === 'install') {
  const name = 'praxis_shop'
  const existing = spawnSync('codex',['mcp','get',name],{stdio:'ignore'})
  if (existing.error) throw Error('Install Codex CLI first.')
  if (existing.status === 0) throw Error('praxis_shop already exists. Use the existing connection or remove it in Codex first.')
  const script = readFileSync(fileURLToPath(import.meta.url),'utf8')
  const pinned = packaged.startsWith('http') ? script : script.replace('PRAXIS_SHOP_SITE',origin)
  const path = join(dir,'praxis-' + digest(pinned) + '.mjs')
  try { writeFileSync(path,pinned,{flag:'wx',mode:0o600}) }
  catch (e) {
    if (e.code !== 'EEXIST' || !lstatSync(path).isFile() || readFileSync(path,'utf8') !== pinned) throw e
  }
  const installed = spawnSync('codex',['mcp','add',name,'--',process.execPath,path],{stdio:'inherit'})
  if (installed.status !== 0) throw Error('Unable to add MCP.')
  console.log('Praxis · ' + origin + '\nOpen a new Codex chat and ask it to call praxis_connect. 在新的 Codex 会话中调用 praxis_connect。')
} else if (mode === 'renew') {
  credential(true)
  console.log('Revoke the old grant on ' + origin + '/#/agents before pairing with praxis_connect again.')
} else if (!mode) {
  const lines = createInterface({ input:process.stdin,crlfDelay:Infinity })
  for await (const line of lines) {
    let m
    try {
      m = JSON.parse(line)
      const result = await forward(m)
      if (result) process.stdout.write(JSON.stringify(result) + '\n')
    } catch {
      if (m?.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc:'2.0',id:m.id,error:{ code:-32000,
        message:'Check the Praxis service and connection. Retry the same requestId.' } }) + '\n')
    }
  }
} else throw Error('Usage: node praxis-shop.mjs [install|renew]')
