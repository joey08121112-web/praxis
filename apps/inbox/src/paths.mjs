import { mkdirSync, readFileSync, writeFileSync, lstatSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'

process.umask(0o077)
export const dataDir = resolve(process.env.PRAXIS_DATA || fileURLToPath(new URL('../.local', import.meta.url)))
mkdirSync(dataDir, { recursive: true, mode: 0o700 })
const dir = lstatSync(dataDir)
if (!dir.isDirectory() || (dir.mode & 0o077) || dir.uid !== process.getuid()) throw Error('数据目录须由当前用户独占，权限为 0700')
export const port = Number(process.env.PRAXIS_PORT || 18762)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('端口无效')
export const origin = 'http://127.0.0.1:' + port
export function localKey(role) {
  const path = resolve(dataDir, role + '.key')
  try { writeFileSync(path, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }) }
  catch (error) { if (error.code !== 'EEXIST') throw error }
  const key = readFileSync(path, 'utf8')
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('本机凭证格式无效')
  return key
}
