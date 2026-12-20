// 只为已校验的构建生成小型 ZIP。固定日期、只存储、不解包，不接触磁盘或用户提供的文件路径。
import { crc32 } from 'node:zlib'

const paths = new Set(['SKILL.md', 'references/criteria.json', 'references/policy.json', 'references/conversation.md'])
export function archive({ name, files }) {
  if (!/^praxis-(?:guide|choice|qa|returns)-[a-f0-9]{12}$/.test(name)) throw Error('无效的包名')
  return zip(name, files, paths)
}

// 按次客户端单独限定目录和文件，不能借此把卖家的规则、示例或自定义脚本带入安装包。
const clientPaths = new Set(['SKILL.md', 'manifest.json', 'scripts/invoke.mjs'])
export function clientArchive({ name, files }) {
  if (!/^praxis-call-(?:guide|choice|qa|returns|markdown)-[a-f0-9]{16}$/.test(name) ||
      Object.keys(files).length !== clientPaths.size) throw Error('无效的客户端包')
  return zip(name, files, clientPaths)
}

function zip(name, files, paths) {
  const local = [], index = []
  let offset = 0
  for (const path of Object.keys(files).sort()) {
    if (!paths.has(path)) throw Error('不支持的文件')
    const file = Buffer.from(name + '/' + path), data = Buffer.from(files[path])
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x21, 12) // 1980-01-01
    header.writeUInt32LE(crc32(data), 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(file.length, 26)
    local.push(header, file, data)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    header.copy(entry, 6, 4)
    entry.writeUInt32LE(offset, 42)
    index.push(entry, file)
    offset += header.length + file.length + data.length
  }
  const directory = Buffer.concat(index), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(index.length / 2, 8)
  end.writeUInt16LE(index.length / 2, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, directory, end])
}
