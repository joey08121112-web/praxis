// 读 Word（.docx）正文：docx 是 ZIP 包，只解压 word/document.xml 和 word/styles.xml，不执行任何内容。
// 输出与 Markdown 同样的结构：标题样式 → #，编号或项目符号段落 → -，其余按段落换行，交给同一套规则摘取字段。
// 防压缩炸弹：单个文件解压后不超过 20 MB；加密、ZIP64 或分卷的包直接拒绝。
import { inflateRawSync } from 'node:zlib'
import { Refused } from './errors.mjs'

const UNZIPPED_MAX = 20 * 1024 * 1024
const bad = message => new Refused(message, 422)

// 读出 ZIP 里指定名字的文件；没有这个文件时返回 null。
export function unzipEntry(buf, wanted) {
  const min = Math.max(0, buf.length - 65557)
  let eocd = -1
  for (let i = buf.length - 22; i >= min; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw bad('这个 Word 文件读不了，可能已损坏')
  const count = buf.readUInt16LE(eocd + 10), size = buf.readUInt32LE(eocd + 12), start = buf.readUInt32LE(eocd + 16)
  if (count === 0xffff || start === 0xffffffff || start + size > eocd) throw bad('这个 Word 文件太大或格式不受支持')
  let p = start
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw bad('这个 Word 文件读不了，可能已损坏')
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10)
    const compressed = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    p += 46 + nameLen + extraLen + commentLen
    if (name !== wanted) continue
    if (flags & 1) throw bad('这个 Word 文件设置了密码，请先解除密码再上传')
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw bad('这个 Word 文件读不了，可能已损坏')
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(from, from + compressed)
    if (data.length !== compressed) throw bad('这个 Word 文件读不了，可能已损坏')
    if (method === 0) return data.length > UNZIPPED_MAX ? null : data
    if (method !== 8) throw bad('这个 Word 文件的压缩方式不受支持')
    try { return inflateRawSync(data, { maxOutputLength: UNZIPPED_MAX }) } catch { throw bad('这个 Word 文件太大或已损坏') }
  }
  return null
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const decode = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (m, hex, dec, name) => {
  const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : null
  return code === null ? ENTITIES[name.toLowerCase()] : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
})
const attr = (xml, tag) => xml.match(new RegExp('<w:' + tag + '\\b[^>]*\\bw:val="([^"]*)"'))?.[1]

// 样式表里的标题级别：中文版 Word 的样式编号常是「1」「2」，要看样式名或大纲级别。
function headingStyles(xml) {
  const levels = new Map()
  for (const [, id, body] of xml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const name = (attr(body, 'name') || '').toLowerCase()
    const outline = attr(body, 'outlineLvl')
    if (name === 'title') levels.set(id, 0)
    else if (/^heading \d$/.test(name)) levels.set(id, Number(name.slice(-1)))
    else if (outline !== undefined && Number(outline) < 9) levels.set(id, Number(outline) + 1)
  }
  return levels
}
function levelOf(style, styles) {
  if (!style) return null
  if (styles.has(style)) return styles.get(style)
  if (/^title$/i.test(style)) return 0
  const m = style.match(/^heading\s?(\d)$/i)
  return m ? Number(m[1]) : null
}

export function readDocx(buf) {
  const doc = unzipEntry(buf, 'word/document.xml')
  if (!doc) throw bad('这个文件不是有效的 Word 文档（.docx）')
  const stylesXml = unzipEntry(buf, 'word/styles.xml')
  const styles = stylesXml ? headingStyles(stylesXml.toString('utf8')) : new Map()
  const xml = doc.toString('utf8')
    .replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '') // 修订里删掉的文字不算
    .replace(/<w:(?:footnoteReference|endnoteReference|commentReference)\b[^>]*\/>/g, '')
  const body = xml.slice(xml.indexOf('<w:body'))
  const paras = []
  for (const [p] of body.matchAll(/<w:p\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:p>)/g)) {
    const props = p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? ''
    let text = ''
    for (const [, t, tab, br] of p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab)\/>|<w:(br|cr)\b[^>]*\/>/g)) text += t !== undefined ? decode(t) : tab ? '\t' : '\n'
    // 有的导出工具把编号或项目符号写成「1⇥」「•⇥」这样的文字，去掉并当作列表条目。
    const literal = /^\s*(?:\d{1,3}[.)、]?|[a-z][.)]|[•·▪◦●○\-–])\t/i.test(text)
    if (literal) text = text.replace(/^\s*\S+\t/, '')
    text = text.replace(/[ \t]+/g, ' ').trim()
    if (!text) { paras.push(''); continue }
    const outline = attr(props, 'outlineLvl')
    const level = levelOf(attr(props, 'pStyle'), styles) ?? (outline !== undefined && Number(outline) < 9 ? Number(outline) + 1 : null)
    paras.push({ text, level, list: literal || /<w:numPr>/.test(props) })
  }
  // 有「标题」样式时它就是文档名，其余标题整体降一级，避免和一级小节混在一起。
  const titled = paras.some(x => x?.level === 0)
  return paras.map(x => {
    if (!x) return ''
    if (x.level !== null && [...x.text].length <= 60) return '#'.repeat(Math.min(6, x.level + (titled ? 1 : 0)) || 1) + ' ' + x.text
    return x.list ? '- ' + x.text : x.text
  }).join('\n').replace(/\n{3,}/g, '\n\n')
}
