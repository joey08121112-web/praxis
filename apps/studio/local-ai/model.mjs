// 可选的离线提问器与文字技能执行器。正式应用只认固定目录，浏览器不能指定命令、模型、服务地址或指令。
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, lstatSync, mkdtempSync, realpathSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import files from './files.json' with { type: 'json' }

export const home = fileURLToPath(new URL('../../../.run/studio-mlx', import.meta.url))
const script = fileURLToPath(new URL('./ask.py', import.meta.url))
const skillScript = fileURLToPath(new URL('./skill.py', import.meta.url))
const policy = fileURLToPath(new URL('./inference.sb', import.meta.url))

export async function verifyModel(dir) {
  if (readdirSync(dir).length !== Object.keys(files).length) throw Error('请检查本机模型目录')
  for (const [file, expected] of Object.entries(files)) {
    const path = join(dir, file)
    if (!lstatSync(path).isFile()) throw Error('请检查本机模型文件')
    const hash = createHash('sha256')
    for await (const bytes of createReadStream(path, { highWaterMark: 1048576 })) hash.update(bytes)
    if (hash.digest('hex') !== expected) throw Error('模型文件不匹配 ' + file)
  }
}

function infer(base, payload, signal, skill = false) {
  const program = skill ? skillScript : script
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'praxis-question-')))
  const venv = join(base, 'venv'), weights = join(base, 'model')
  // 模型独占临时 HOME。每次提问一个短进程，退出后清理；禁网，不跨会话复用对话或 KV 缓存。
  const args = ['-D', 'VENV=' + venv, '-D', 'WEIGHTS=' + weights, '-D', 'TMP=' + tmp, '-D', 'PROGRAM=' + program,
    '-f', policy, join(venv, 'bin/python'), '-I', '-B', program, weights]
  return new Promise(resolve => {
    const proc = execFile('/usr/bin/sandbox-exec', args, {
      signal, cwd: tmp, maxBuffer: 16384, timeout: skill ? 45000 : 20000, killSignal: 'SIGKILL',
      env: { HOME: tmp, TMPDIR: tmp + '/', PATH: '/usr/bin:/bin', HF_HUB_OFFLINE: '1',
        HF_HUB_DISABLE_TELEMETRY: '1', TRANSFORMERS_OFFLINE: '1', TOKENIZERS_PARALLELISM: 'false' }
    }, (error, stdout) => {
      if (error) return resolve(null)
      try { resolve(JSON.parse(stdout)[skill ? 'result' : 'question']) } catch { resolve(null) }
    })
    proc.stdin?.on('error', () => {}).end(JSON.stringify(payload))
  }).finally(() => rmSync(tmp, { recursive: true, force: true }))
}

function openModel(dir, skill) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') return null
  try {
    const st = lstatSync(dir)
    if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o077)) return null
    const base = realpathSync(dir)
    for (const part of ['venv', 'model']) if (!lstatSync(join(base, part)).isDirectory()) return null
    let verified = false, busy = false
    return async (payload, signal = AbortSignal.timeout(60000)) => {
      if (busy || signal.aborted) return null
      busy = true
      try {
        if (!verified) { await verifyModel(join(base, 'model')); verified = true }
        if (signal.aborted) return null
        return await infer(base, payload, signal, skill)
      } catch { return null }
      finally { busy = false }
    }
  } catch { return null }
}

export const openLocalModel = (dir = home) => openModel(dir, false)
// 只有站点进程选择固定模型。卖家无法提供模型、网络地址或脚本路径。
export const openSkillModel = () => openModel(home, true)

// A persistent marketplace may restart with old listings and a missing interpreter or damaged weights.
// Run only a fixed synthetic task before accepting payment for a Markdown release.
export async function probeSkillModel(model = openSkillModel()) {
  if (!model) return null
  try {
    const result = await model({ method: 'For a health check, reply with the single word READY.', task: 'Health check' })
    return typeof result === 'string' && /^READY[.!]?$/i.test(result.trim()) ? model : null
  } catch { return null }
}
