import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readAttachment, extractByRules, startFromDocument, mergeDocument, attachInput, kindOf, ATTACH_URL } from '../src/attachments.mjs'
import { openDocReader, grounded } from '../src/doc-reader.mjs'
import { skillDraft, buildPackage } from '../src/ai-skill.mjs'
import { respond } from '../../../packages/interview/engine.mjs'
import { GLM } from '../src/glm.mjs'
import { deflateRawSync, crc32 } from 'node:zlib'

const NOW = '2026-12-20T08:00:00.000Z'
const b64 = s => Buffer.from(s).toString('base64')
const GUIDE = `# 新店选址判断

## 适用场景
开第一家社区餐饮小店、预算有限的老板，在签租约之前用。

## 先看哪些信号
- 工作日晚上 7 点门口的人流，而不是周末
- 500 米内同类店铺的数量和翻台情况

## 判断方法
1. 如果房租超过预计营业额的 15%，直接放弃。
2. 宁可位置差一点也要保证租期至少三年。

## 例外情况
- 商场里的店不适用这套人流算法。

## 执行步骤
1. 连续三个工作日晚上去门口数人。
2. 用房租和人流估算回本周期。
`
const NOTES = `为什么这样判断
社区小店的客人主要是下班回家的居民，工作日晚上的客流才是营业额的底盘。

注意
如果店主自己有物业，不用算房租占比。
`

// 一页只有一行文字的最小 PDF，交叉引用表按实际偏移生成。
function tinyPdf(text) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  let out = '%PDF-1.4\n'
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1').toString('base64')
}

test('只接受 PDF、Word、Markdown 和 TXT；按扩展名和文件头判断，拒绝伪装与非 UTF-8', async () => {
  assert.equal(kindOf('a.MD'), 'Markdown')
  assert.equal(kindOf('a.docx'), 'Word')
  assert.equal(kindOf('a.doc'), null)
  assert.ok(ATTACH_URL.test('/api/interviews/attach') && ATTACH_URL.test('/api/interviews/' + randomUUID() + '/attach'))
  assert.ok(!ATTACH_URL.test('/api/interviews/' + randomUUID() + '/answer'))
  await assert.rejects(readAttachment({ name: 'x.exe', data: b64('hello world') }), { code: 415 })
  await assert.rejects(readAttachment({ name: 'fake.pdf', data: b64('not a pdf at all, just text') }), { code: 415 })
  await assert.rejects(readAttachment({ name: 'bin.txt', data: Buffer.from([0x68, 0, 0x69]).toString('base64') }), { code: 415 })
  await assert.rejects(readAttachment({ name: 'gbk.txt', data: Buffer.from([0xc4, 0xe3, 0xba, 0xc3, 0xb0, 0xa1, 0xc4, 0xe3, 0xba, 0xc3, 0xb0, 0xa1]).toString('base64') }), { code: 415 })
  await assert.rejects(readAttachment({ name: 'empty.md', data: b64('   \n\n  ') }), { code: 422 })
  const md = await readAttachment({ name: 'guide.md', data: b64('\uFEFF' + GUIDE.replace(/\n/g, '\r\n')) })
  assert.equal(md.kind, 'Markdown')
  assert.ok(!md.text.includes('\r') && !md.text.startsWith('\uFEFF'))
  assert.throws(() => attachInput({ name: 'a.md', data: 'not base64!' }), { code: 400 })
  assert.throws(() => attachInput({ name: 'a.md', data: b64('ok'), cloudConsent: 'other-model' }), { code: 400 })
})

test('能读出 PDF 正文与页数；没有文字的 PDF 提示可能是扫描件', async () => {
  const pdf = await readAttachment({ name: 'rule.pdf', data: tinyPdf('If rent exceeds 15 percent of revenue, walk away.') })
  assert.equal(pdf.kind, 'PDF')
  assert.equal(pdf.pages, 1)
  assert.match(pdf.text, /rent exceeds 15 percent/)
  await assert.rejects(readAttachment({ name: 'scan.pdf', data: tinyPdf('') }), { code: 422 })
  await assert.rejects(readAttachment({ name: 'broken.pdf', data: b64('%PDF-1.4\ngarbage') }), { code: 422 })
})

test('按小节标题摘出技能字段；没有小节时按提示词归类；疑似敏感的句子不记', () => {
  const r = extractByRules(GUIDE, { name: 'guide.md' })
  assert.equal(r.title, '新店选址判断')
  assert.match(r.fields.scenario, /社区餐饮小店/)
  assert.deepEqual(r.fields.signals, ['工作日晚上 7 点门口的人流，而不是周末', '500 米内同类店铺的数量和翻台情况'])
  assert.equal(r.fields.logic.length, 2)
  assert.deepEqual(r.fields.exceptions, ['商场里的店不适用这套人流算法。'])
  assert.equal(r.fields.steps.length, 2)
  assert.equal(r.fields.basis, '')
  const notes = extractByRules(NOTES)
  assert.match(notes.fields.basis, /下班回家的居民/)
  assert.deepEqual(notes.fields.exceptions, ['如果店主自己有物业，不用算房租占比。'])
  const loose = extractByRules('平时我们都这么做。\n如果客户连续两周不回复，就先暂停跟进。\n除非对方主动提到预算，否则不要报价。\n联系我：13812345678，密码是 abc123456')
  assert.deepEqual(loose.fields.logic, ['如果客户连续两周不回复，就先暂停跟进。'])
  assert.deepEqual(loose.fields.exceptions, ['除非对方主动提到预算，否则不要报价。'])
  assert.ok(!JSON.stringify(loose.fields).includes('13812345678'))
})

test('从资料开始：预填为授权资料，先问一次真实经历；中途补资料只填空着的环节并接着问', () => {
  const extracted = extractByRules(GUIDE)
  const doc = { name: 'guide.md', kind: 'Markdown', chars: 200 }
  let s = startFromDocument({ id: randomUUID(), now: NOW, doc, extracted, language: 'zh', engine: 'rules' })
  assert.equal(s.origin.type, 'document')
  assert.equal(s.topic.title, '新店选址判断')
  assert.deepEqual(s.turns.slice(0, 2).map(t => t.kind), ['attach', 'note'])
  assert.deepEqual(s.turns[1].found.map(f => f.field), ['scenario', 'signals', 'logic', 'exceptions', 'steps'])
  assert.ok(!s.turns.some(t => /右侧/.test(t.text)))
  assert.equal(s.slots.signals.provenance, 'source')
  assert.equal(s.turns.at(-1).slot, 'case')
  s = respond(s, { type: 'text', text: '去年在小区门口选第二家面馆，周末人多但工作日晚上冷清，房租占了预计营业额的两成，最后没签。' }, { now: NOW })
  assert.equal(s.cursor.slot, 'basis')
  const before = s.turns.length
  s = mergeDocument(s, { doc: { name: 'notes.txt', kind: 'TXT', chars: 80 }, extracted: extractByRules(NOTES), engine: 'rules', now: NOW })
  const note = s.turns[before + 1]
  assert.deepEqual(note.found.map(f => f.field), ['exceptions', 'basis'])
  assert.equal(s.slots.basis.provenance, 'source')
  assert.equal(s.slots.exceptions.text.split('\n').length, 2)
  assert.notEqual(s.cursor.slot, 'basis', '依据已经由资料补上，接着问下一个环节')
  assert.equal(s.turns.at(-1).kind, 'question')
  assert.deepEqual(s.attachments.map(a => a.name), ["guide.md", "notes.txt"])
  // 本人说过的单值环节不被资料覆盖。
  const again = mergeDocument(s, { doc: { name: 'n2.txt', kind: 'TXT', chars: 10 }, extracted: { fields: { basis: '别的说法', signals: [], logic: [], exceptions: [], steps: [], scenario: '' }, dropped: 0 }, engine: 'rules', now: NOW })
  assert.match(again.slots.basis.text, /下班回家/)
  assert.match(again.turns.find((t, i) => i > s.turns.length && t.kind === 'note').text, /你已经说过了/)
})

test('资料生成的对话可以整理并编译成技能包；已上架后不能再加资料', () => {
  const extracted = extractByRules(GUIDE + '\n## 为什么\n工作日客流决定日常营业额，房租签了就改不了。\n')
  let s = startFromDocument({ id: randomUUID(), now: NOW, doc: { name: 'guide.md', kind: 'Markdown', chars: 300 }, extracted, language: 'zh', engine: 'rules' })
  s = respond(s, { type: 'text', text: '去年在小区门口选第二家面馆，周末人多但工作日晚上冷清，房租占了预计营业额的两成，最后没签。' }, { now: NOW })
  s = { ...s, status: 'review', cursor: null }
  const draft = skillDraft(s, NOW)
  assert.deepEqual(draft.missing, [])
  const { build, issues } = buildPackage(s, {}, NOW)
  assert.equal(issues, undefined)
  assert.ok(build.files['SKILL.md'].length > 100)
  assert.throws(() => mergeDocument({ ...s, listedSkill: 'x' }, { doc: { name: 'a.md', kind: 'Markdown' }, extracted, engine: 'rules', now: NOW }), { code: 409 })
})

test('智谱读资料：只留下能在原文里找到的条目，编造的丢掉；配额用完或失败时返回空', async () => {
  const text = GUIDE
  assert.ok(grounded('如果房租超过预计营业额的 15%，直接放弃', new Set(['如果', '果房', '房租', '租超', '超过', '过预', '预计', '计营', '营业', '业额', '额的', '直接', '接放', '放弃'])))
  const reply = { title: '新店选址', scenario: '开第一家社区餐饮小店、预算有限的老板', signals: ['工作日晚上 7 点门口的人流', '看老板的星座和运势'], logic: ['如果房租超过预计营业额的 15%，直接放弃'], exceptions: [], steps: [], basis: '' }
  let sent
  const request = async (url, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(reply) } }] })) }
  assert.equal(openDocReader({}), null)
  const read = openDocReader({ ZHIPU_API_KEY: 'test-key-not-real' }, { request, hourly: 1 })
  assert.equal(read.engine, GLM)
  const r = await read(text, { language: 'zh', userId: 'u1' })
  assert.equal(sent.model, GLM)
  assert.ok(sent.messages[1].content.startsWith('<document>'))
  assert.ok(!JSON.stringify(sent).includes('u1'), '供应商只拿到匿名编号')
  assert.deepEqual(r.fields.signals, ['工作日晚上 7 点门口的人流'])
  assert.deepEqual(r.fields.logic, ['如果房租超过预计营业额的 15%，直接放弃'])
  assert.equal(await read(text, { language: 'zh', userId: 'u1' }), null, '每小时配额用完')
  const broken = openDocReader({ ZHIPU_API_KEY: 'test-key-not-real' }, { request: async () => new Response('{"choices":[{"finish_reason":"stop","message":{"content":"not json"}}]}') })
  assert.equal(await broken(text, { language: 'zh', userId: 'u2' }), null)
})

// 最小 docx：ZIP（deflate）里放 document.xml 和 styles.xml。
function zip(files, { encrypt = false } = {}) {
  const locals = [], centrals = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), n = Buffer.from(name)
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(encrypt ? 1 : 0, 6)
    head.writeUInt16LE(8, 8); head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26)
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(encrypt ? 1 : 0, 8)
    cen.writeUInt16LE(8, 10); cen.writeUInt32LE(crc32(raw), 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(offset, 42)
    locals.push(head, n, data); centrals.push(cen, n)
    offset += 30 + n.length + data.length
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end]).toString('base64')
}
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const para = (text, { style, list } = {}) => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${list ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const STYLES = `<w:styles ${W}><w:style w:type="paragraph" w:styleId="a1"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style></w:styles>`
const DOCX = zip({
  'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>` + [
    para('新店选址判断', { style: 'a1' }),
    para('适用场景', { style: '1' }), para('开第一家社区餐饮小店的老板，签租约之前用。'),
    para('先看哪些信号', { style: '1' }), para('工作日晚上 7 点门口的人流', { list: true }), para('500 米内同类店 &amp; 翻台情况', { list: true }),
    para('判断方法', { style: 'Heading1' }), para('如果房租超过预计营业额的 15%，直接放弃。', { list: true }),
    '<w:p><w:r><w:t>宁可位置差一点</w:t></w:r><w:del><w:r><w:delText>（删掉的旧说法）</w:delText></w:r></w:del><w:r><w:t>也要保证租期至少三年。</w:t></w:r></w:p>',
    para('例外情况', { style: '1' }), '<w:p><w:r><w:t>1</w:t><w:tab/><w:t>商场里的店不适用这套人流算法。</w:t></w:r></w:p>'
  ].join('') + '</w:body></w:document>',
  'word/styles.xml': STYLES
})

test('能读 Word（.docx）：标题样式、编号列表、实体转义，跳过修订删除的文字', async () => {
  const d = await readAttachment({ name: '选址.docx', data: DOCX })
  assert.equal(d.kind, 'Word')
  assert.ok(!d.text.includes('删掉的旧说法'))
  const r = extractByRules(d.text)
  assert.equal(r.title, '新店选址判断')
  assert.match(r.fields.scenario, /社区餐饮小店/)
  assert.deepEqual(r.fields.signals, ['工作日晚上 7 点门口的人流', '500 米内同类店 & 翻台情况'])
  assert.deepEqual(r.fields.logic, ['如果房租超过预计营业额的 15%，直接放弃。', '宁可位置差一点也要保证租期至少三年。'])
  assert.deepEqual(r.fields.exceptions, ['商场里的店不适用这套人流算法。'])
})

test('Word：旧版 .doc、加密、缺正文或损坏的包都给出明确提示', async () => {
  await assert.rejects(readAttachment({ name: 'old.docx', data: b64('\xd0\xcf\x11\xe0 legacy word file content') }), { code: 415 })
  await assert.rejects(readAttachment({ name: 'x.docx', data: zip({ 'word/other.xml': '<x/>' }) }), { code: 422, message: /不是有效的 Word/ })
  await assert.rejects(readAttachment({ name: 'x.docx', data: zip({ 'word/document.xml': '<w:document/>' }, { encrypt: true }) }), { code: 422, message: /密码/ })
  const cut = Buffer.from(DOCX, 'base64').subarray(0, 200).toString('base64')
  await assert.rejects(readAttachment({ name: 'x.docx', data: cut }), { code: 422 })
})

test('Markdown 里有多个一级标题时，一级标题都是小节，不当作文档名', () => {
  const r = extractByRules('# 适用场景\n给第一次开店的人。\n# 例外情况\n- 商场里的店不适用。', { name: 'notes.md' })
  assert.equal(r.title, 'notes')
  assert.match(r.fields.scenario, /第一次开店/)
  assert.deepEqual(r.fields.exceptions, ['商场里的店不适用。'])
})
