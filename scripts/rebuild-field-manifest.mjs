// 重建 apps/field/MANIFEST.sha256。
// 原交付清单（209 文件，清单自身 SHA-256 = e19b8549b679cca60eaa233f9376051166f3b3f81498452ad485cf47ca5c0cc1）
// 对应提交 18b0754「feat: import original field application」。每次修改 apps/field 后必须重建清单，
// 使 dev 启动器的完整性校验继续生效。原版基线始终可通过该提交回溯。
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, relative, sep } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = join(root, 'apps/field')
const files = []
function walk(current) {
  for (const name of readdirSync(current)) {
    if (name === '.mimosa' || name === '.DS_Store') continue
    const full = join(current, name)
    if (statSync(full).isDirectory()) walk(full)
    else files.push(relative(dir, full).split(sep).join('/'))
  }
}
walk(dir)
files.sort()
const lines = files.filter(f => f !== 'MANIFEST.sha256').map(f =>
  createHash('sha256').update(readFileSync(join(dir, f))).digest('hex') + '  ' + f)
writeFileSync(join(dir, 'MANIFEST.sha256'), lines.join('\n') + '\n')
console.log('manifest rebuilt:', lines.length, 'files')
