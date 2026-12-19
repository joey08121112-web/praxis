// 上架技能（上传文件或直接写）与下载。两个页面共用。
import { h, btn, svg, dialog, toast, size } from '../ui.js'
import { api } from '../api.js'

const FILE_MAX = 5 * 1024 * 1024
const CATEGORIES = ['产品', '工程', '设计', '运营增长', '销售', '投资', '职场', '生活', '其他']

const readBase64 = file => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).split(',')[1] || '')
  r.onerror = () => reject(Error('文件读取失败'))
  r.readAsDataURL(file)
})

// prefill：AI 对话编译好的 { title, summary, interview, package }。技能包由服务端原样上架，这里只填名称、简介、分类和价格。
export function upload(prefill) {
  if (prefill instanceof Event) prefill = null
  return dialog(close => {
    const title = h('input', { type: 'text', maxlength: 60, required: true, placeholder: '比如：需求验证三步法', value: prefill?.title })
    const summary = h('textarea', { rows: 3, maxlength: 500, required: true, placeholder: '它解决什么问题、适合谁用', value: prefill?.summary })
    const category = h('select', { required: true }, CATEGORIES.map(c => h('option', { value: c }, c)))
    category.value = '其他'
    const price = h('input', { type: 'number', min: '0.01', max: '10', step: '0.01', value: '1.00', required: true })
    const text = h('textarea', { 'aria-label': '技能内容', rows: 8, maxlength: 200000, placeholder: '直接写下你的经验，支持 Markdown' })
    const input = h('input', { type: 'file', class: 'sr', 'aria-label': '技能文件' })
    const fileHint = '支持 PDF、Markdown、TXT、Word 等任意文件，最大 5 MB'
    const picked = h('span', { class: 'muted' }, fileHint)
    let file = null, mode = 'file'
    const pick = f => {
      // 换文件时先撤销之前的选择，避免校验失败后仍然上架旧文件。
      file = null
      input.value = ''
      picked.textContent = fileHint
      if (!f) return
      if (!f.size || f.size > FILE_MAX) { toast('请选择非空且不超过 5 MB 的文件', 'error'); return }
      if (f.name.length > 120) { toast('请将文件名缩短到 120 个字符以内', 'error'); return }
      file = f
      picked.replaceChildren(h('b', {}, f.name), ' · ' + size(f.size))
      if (!title.value) title.value = f.name.replace(/\.[^.]+$/, '').slice(0, 60)
    }
    input.addEventListener('change', () => pick(input.files[0]))
    const drop = h('label', { class: 'drop' }, svg('upload'), h('span', {}, '拖入文件，或点击选择'), picked, input)
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over') })
    drop.addEventListener('dragleave', () => drop.classList.remove('over'))
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]) })
    const tabs = h('div', { class: 'seg', role: 'group', 'aria-label': '内容来源' })
    const body = h('div')
    const setMode = m => {
      mode = m
      tabs.replaceChildren(...[['file', '上传文件'], ['text', '直接写']].map(([k, l]) =>
        h('button', { type: 'button', 'aria-pressed': String(k === m), onclick: () => setMode(k) }, l)))
      body.replaceChildren(m === 'file' ? drop : text)
    }
    if (prefill?.package) {
      mode = 'package'
      body.replaceChildren(h('div', { class: 'file' }, h('span', { class: 'file-icon' }, 'ZIP'),
        h('div', { class: 'grow' }, h('div', { class: 'title' }, prefill.package.name + '.zip'),
          h('div', { class: 'muted' }, '编译好的技能包 · 摘要 ', h('span', { class: 'mono' }, prefill.package.digest.slice(0, 12))))))
    } else setMode('file')
    const submit = btn('上架', async () => {
      const cents = Math.round(Number(price.value) * 100)
      if (title.value.trim().length < 2) throw Error('请填写 2–60 字的名称')
      if (summary.value.trim().length < 4) throw Error('请写一句简介（至少 4 个字）')
      if (!(cents >= 1 && cents <= 1000)) throw Error('价格需要在 0.01–10.00 之间')
      const payload = { title: title.value.trim(), summary: summary.value.trim(), price: cents, category: category.value }
      if (mode === 'package') payload.interview = prefill.interview
      else if (mode === 'file') {
        if (!file) throw Error('请选择一个文件')
        payload.file = { name: file.name, data: await readBase64(file) }
      } else {
        if (text.value.trim().length < 10) throw Error('内容至少 10 个字')
        payload.text = text.value
      }
      await api('skills', payload)
      close(true)
      toast('已上架到技能市场')
      window.dispatchEvent(new Event('praxis:refresh'))
    }, { kind: 'primary' })
    return h('div', { class: 'dlg' },
      h('h2', {}, '上架技能'), h('p', { class: 'muted' }, '买家会在市场里看到名称、简介、分类和价格，买家付款进入合约托管后才能下载内容，确认收货或 24 小时期满后结算给你。'),
      h('label', { class: 'field' }, h('span', {}, '名称'), title),
      h('label', { class: 'field' }, h('span', {}, '简介'), summary),
      h('div', { class: 'pair' }, h('label', { class: 'field' }, h('span', {}, '分类'), category),
        h('label', { class: 'field' }, h('span', {}, '价格（测试 MEC / 份）'), price)),
      h('div', { class: 'field' }, h('span', {}, '内容'), mode === 'package' ? null : tabs, body),
      h('footer', {}, btn('取消', () => close(false), { kind: 'quiet' }), submit))
  })
}

export async function download(id) {
  const { name, data } = await api('skills/' + id + '/file')
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
  const a = h('a', { href: url, download: name })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
