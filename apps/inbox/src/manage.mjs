import { spawn, execFileSync } from 'node:child_process'
import { randomBytes, createHmac } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { origin, localKey } from './paths.mjs'
const key = localKey('control')
async function online() {
  const path = '/health/' + randomBytes(16).toString('hex')
  let response
  try { response = await fetch(origin + path, { signal: AbortSignal.timeout(1200), redirect: 'error' }) }
  catch (e) { if (e.cause?.code === 'ECONNREFUSED') return false; throw e }
  const proof = (await response.json()).proof
  if (proof !== createHmac('sha256', key).update(path).digest('hex')) throw Error('端口被其他服务占用，请勿继续。')
  return true
}
const command = process.argv[2] || 'open'
let running = await online()
if (command === 'stop') {
  if (running) {
    const res = await fetch(origin + '/api/stop', {
      method: 'POST', redirect: 'error', body: '{}',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }
    })
    if (!res.ok) throw Error('停止失败')
  }
  console.log('本地草稿箱已停止，草稿保留。')
} else {
  if (!running) {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url)), '--local'],
      { stdio: 'ignore', detached: true })
    child.unref()
    for (let i = 0; i < 50 && !running; i++) { await sleep(120); running = await online() }
  }
  if (!running) throw Error('启动失败，运行 npm start 查看错误。')
  if (command === 'open') execFileSync('/usr/bin/open', ['http://127.0.0.1:18760/#/intel/experience'])
  console.log('本地草稿箱正在运行 ' + origin)
}
