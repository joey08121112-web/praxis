// 上架技能（上传文件或直接写）与下载。两个页面共用。
import { h, btn, svg, dialog, toast, size } from '../ui.js'
import { categoryKeys, categoryLabel, t } from '../i18n.js'
import { api } from '../api.js'
import { settlementField } from './me-listing.js'

const FILE_MAX = 5 * 1024 * 1024

const readBase64 = file => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).split(',')[1] || '')
  r.onerror = () => reject(Error(t('Couldn’t read the file.', '文件读取失败')))
  r.readAsDataURL(file)
})

// prefill：AI 对话编译好的 { title, summary, interview, package }。技能包由服务端原样上架，这里只填名称、简介、分类和价格。
export function upload(prefill) {
  if (prefill instanceof Event) prefill = null
  return dialog(close => {
    const title = h('input', { type: 'text', maxlength: 60, required: true, placeholder: t('e.g. How to test a product idea', '比如：需求验证三步法'), value: prefill?.title })
    const summary = h('textarea', { rows: 3, maxlength: 500, required: true, placeholder: t('What problem does it solve? Who is it for?', '它解决什么问题、适合谁用'), value: prefill?.summary })
    const category = h('select', { required: true }, categoryKeys.map(c => h('option', { value: c }, categoryLabel(c))))
    category.value = '其他'
    const price = h('input', { type: 'number', min: '0.01', max: '10', step: '0.01', value: '1.00', required: true })
    const text = h('textarea', { 'aria-label': t('Skill content', '技能内容'), rows: 8, maxlength: 200000, placeholder: t('Write your guide here. Markdown is supported.', '直接写下你的经验，支持 Markdown') })
    const input = h('input', { type: 'file', class: 'sr', 'aria-label': t('Skill file', '技能文件') })
    const fileHint = t('Any file type, including PDF, Markdown, TXT or Word. Up to 5 MB.', '支持 PDF、Markdown、TXT、Word 等任意文件，最大 5 MB')
    const picked = h('span', { class: 'muted' }, fileHint)
    let file = null, mode = 'file'
    const pick = f => {
      // 换文件时先撤销之前的选择，避免校验失败后仍然上架旧文件。
      file = null
      input.value = ''
      picked.textContent = fileHint
      if (!f) return
      if (!f.size || f.size > FILE_MAX) { toast(t('Choose a nonempty file up to 5 MB.', '请选择非空且不超过 5 MB 的文件'), 'error'); return }
      if (f.name.length > 120) { toast(t('Shorten the file name to 120 characters or fewer.', '请将文件名缩短到 120 个字符以内'), 'error'); return }
      file = f
      picked.replaceChildren(h('b', {}, f.name), ' · ' + size(f.size))
      if (!title.value) title.value = f.name.replace(/\.[^.]+$/, '').slice(0, 60)
    }
    input.addEventListener('change', () => pick(input.files[0]))
    const drop = h('label', { class: 'drop' }, svg('upload'), h('span', {}, t('Drop a file here or click to browse', '拖入文件，或点击选择')), picked, input)
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over') })
    drop.addEventListener('dragleave', () => drop.classList.remove('over'))
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]) })
    const tabs = h('div', { class: 'seg', role: 'group', 'aria-label': t('Content source', '内容来源') })
    const body = h('div')
    const setMode = m => {
      mode = m
      tabs.replaceChildren(...[['file', t('Upload a file', '上传文件')], ['text', t('Write here', '直接写')]].map(([k, l]) =>
        h('button', { type: 'button', 'aria-pressed': String(k === m), onclick: () => setMode(k) }, l)))
      body.replaceChildren(m === 'file' ? drop : text)
    }
    if (prefill?.package) {
      mode = 'package'
      body.replaceChildren(h('div', { class: 'file' }, h('span', { class: 'file-icon' }, 'ZIP'),
        h('div', { class: 'grow' }, h('div', { class: 'title' }, prefill.package.name + '.zip'),
          h('div', { class: 'muted' }, t('Skill package · Build digest ', '编译好的技能包 · 摘要 '), h('span', { class: 'mono' }, prefill.package.digest.slice(0, 12))))))
    } else setMode('file')
    const settlement = settlementField(live => { submit.textContent = live ? t('Create listing draft', '创建待签名版本') : t('Publish', '上架') })
    const alert = h('p', { class: 'error', role: 'alert' })
    const submit = btn(t('Publish', '上架'), async () => {
      alert.textContent = ''
      if (!price.reportValidity()) return
      const cents = Math.round(Number(price.value) * 100)
      if (title.value.trim().length < 2) throw Error(t('Enter a title of 2–60 characters.', '请填写 2–60 字的名称'))
      if (summary.value.trim().length < 4) throw Error(t('Enter a description of at least 4 characters.', '请写一句简介（至少 4 个字）'))
      if (!(cents >= 1 && cents <= 1000)) throw Error(t('Set a price between 0.01 and 10.00 test MEC.', '价格需要在 0.01–10.00 之间'))
      const payload = { title: title.value.trim(), summary: summary.value.trim(), price: cents, category: category.value }
      if (mode === 'package') payload.interview = prefill.interview
      else if (mode === 'file') {
        if (!file) throw Error(t('Choose a file.', '请选择一个文件'))
        payload.file = { name: file.name, data: await readBase64(file) }
      } else {
        if (text.value.trim().length < 10) throw Error(t('Write at least 10 characters.', '内容至少 10 个字'))
        payload.text = text.value
      }
      let item
      try { item = await api('skills', { ...payload, me: settlement.value() }) }
      catch (e) { alert.textContent = e.message; return }
      close(item)
      if (item.me) { location.hash = '#/skill/' + item.id; return }
      toast(t('Your skill is now on the marketplace.', '已上架到技能市场'))
      window.dispatchEvent(new Event('praxis:refresh'))
    }, { kind: 'primary' })
    return h('div', { class: 'dlg' },
      h('h2', {}, t('List a skill', '上架技能')), h('p', { class: 'muted' }, t('Buyers receive the full file and have 24 hours to review it. Files can be copied even after a refund.', '文件会完整交付，买家有 24 小时验收。退款也无法收回已下载的副本。')),
      h('label', { class: 'field' }, h('span', {}, t('Title', '名称')), title),
      h('label', { class: 'field' }, h('span', {}, t('Description', '简介')), summary),
      h('div', { class: 'pair' }, h('label', { class: 'field' }, h('span', {}, t('Category', '分类')), category),
        h('label', { class: 'field' }, h('span', {}, t('Price (test MEC per copy)', '价格（测试 MEC / 份）')), price)),
      settlement.node,
      h('div', { class: 'field' }, h('span', {}, t('Content', '内容')), mode === 'package' ? null : tabs, body), alert,
      h('footer', {}, btn(t('Cancel', '取消'), () => close(false), { kind: 'quiet' }), submit))
  })
}

export async function download(id) {
  const { name, data, sha256 } = await api('skills/' + id + '/file')
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  if (sha256) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    if ([...hash].map(x => x.toString(16).padStart(2, '0')).join('') !== sha256) {
      throw Error(t('The file hash does not match the verified delivery.', '下载文件与已核验的交付指纹不符。'))
    }
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
  const a = h('a', { href: url, download: name })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
