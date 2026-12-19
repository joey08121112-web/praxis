// 手动准备可选的本机提问器。Studio 启动、采访和试用均不会执行下载。
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { home, verifyModel } from './model.mjs'
import files from './files.json' with { type: 'json' }

const release = 'https://huggingface.co/mlx-community/Qwen3-4B-Instruct-2507-4bit/resolve/50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b/'
const lock = fileURLToPath(new URL('./requirements.txt', import.meta.url))
export async function install(dir, { cachedModel } = {}) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('本机提问器需要 Apple 芯片的 Mac')
  if (existsSync(dir)) throw Error('目录已存在，为保护现有安装，未覆盖任何文件')
  mkdirSync(dirname(dir), { recursive: true, mode: 0o700 })
  const parent = lstatSync(dirname(dir))
  if (!parent.isDirectory() || parent.uid !== process.getuid() || parent.mode & 0o077) throw Error('请先检查安装目录的权限')
  const temp = mkdtempSync(join(dirname(dir), 'prepare-mlx-'))
  const env = { PATH: process.env.PATH, HOME: temp, UV_CACHE_DIR: join(temp, 'cache') }
  const run = (file, args) => execFileSync(file, args, { env, cwd: temp, stdio: 'inherit', timeout: 1200_000 })
  try {
    const base = join(temp, 'installation'), venv = join(base, 'venv'), model = join(base, 'model')
    mkdirSync(model, { recursive: true, mode: 0o700 })
    run('uv', ['venv', '--relocatable', '--no-project', '--no-config', '--no-python-downloads', '--python', '3.13', venv])
    run('uv', ['pip', 'sync', '--no-config', '--only-binary', ':all:', '--require-hashes', '--python', join(venv, 'bin/python'),
      '--default-index', 'https://pypi.org/simple', lock])
    for (const file of Object.keys(files)) {
      console.log('准备 ' + file)
      if (cachedModel) copyFileSync(join(cachedModel, file), join(model, file))
      else run('/usr/bin/curl', ['-q', '--fail', '--location', '--proto', '=https', '--silent', '--show-error', '--retry', '2',
        '--max-time', '1100', '--output', join(model, file), release + file])
    }
    await verifyModel(model)
    if (existsSync(dir)) throw Error('安装目录已被占用')
    renameSync(base, dir)
  } finally { rmSync(temp, { recursive: true, force: true }) }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.umask(0o077)
  await install(home)
  console.log('已准备本机提问器。启动时设置 PRAXIS_LOCAL_INTERVIEW=1，再在普通采访中按需使用。')
}
