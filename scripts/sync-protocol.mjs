// 把 canonical 协议文件同步到两个应用的副本位置。
// npm install（postinstall）与测试前都会运行。
import { copyFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const canonical = readFileSync(root + 'packages/shared/handoff-protocol.js')
const targets = [
  'apps/field/handoff-protocol.js',
  'apps/inbox/web/handoff-protocol.js'
]
for (const target of targets) {
  copyFileSync(root + 'packages/shared/handoff-protocol.js', root + target)
}
console.log('protocol synced')
