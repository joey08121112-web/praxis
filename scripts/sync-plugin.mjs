// Claude Code 安装插件时只复制插件目录，所以采购连接器要在插件里放一份原样副本。
// 修改 apps/studio/agent-client/shop.mjs 后运行本脚本，测试会检查两份字节一致。
import { copyFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../apps/studio/agent-client/shop.mjs', import.meta.url))
const target = fileURLToPath(new URL('../plugins/praxis/mcp/shop.mjs', import.meta.url))
copyFileSync(source, target)
if (!readFileSync(source).equals(readFileSync(target))) throw Error('插件副本与采购连接器不一致')
console.log('已同步 plugins/praxis/mcp/shop.mjs')
