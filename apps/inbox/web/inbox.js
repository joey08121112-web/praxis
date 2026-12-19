'use strict'
const $ = id => document.getElementById(id)
const ticket = location.hash.slice(1)
let key = ticket || sessionStorage.getItem('reviewSession')
if (location.hash) history.replaceState(null, '', '/')
sessionStorage.removeItem('reviewKey')
if (ticket) sessionStorage.removeItem('reviewSession')

let current
function message(text) {
  $('status').textContent = text
  if (text) $('status').scrollIntoView({ block: 'nearest' })
}
async function api(action, body = {}) {
  const res = await fetch('/api/' + action, {
    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), redirect: 'error'
  })
  if (res.status === 401) {
    sessionStorage.removeItem('reviewSession')
    current = key = null
    PraxisHandoff.cancel()
    $('workspace').hidden = true
    $('queue').replaceChildren()
    $('detail').replaceChildren()
    throw Error('请登录 Praxis 并从「我的经验」重新打开草稿箱。')
  }
  const value = await res.json()
  if (!res.ok) throw Error(value.error || '请求失败，请刷新后重试。')
  return value
}
function run(fn) {
  return () => fn().catch(e => message(e.message === 'Failed to fetch' ? '连接中断，请重新打开本机草稿箱。' : e.message))
}
function el(type, text) {
  const element = document.createElement(type)
  element.textContent = text
  return element
}
function show(draft, labels) {
  PraxisHandoff.cancel()
  message('')
  current = draft
  const { check, draftId, revision } = draft
  const ref = { draftId, revision }
  for (const row of $('queue').children) row.setAttribute('aria-current', String(row.dataset.id === draftId))
  $('detail').hidden = false
  for (const field of ['title', 'source', 'situation', 'limits']) $(field).textContent = draft[field]
  $('meta').textContent = [draft.channel, new Date(draft.created).toLocaleString('zh-CN'), '第 ' + revision + ' 版'].join('   /   ')
  $('steps').replaceChildren(...draft.steps.map(s => el('li', s)))
  $('examples').replaceChildren(...draft.examples.map(item => {
    const box = document.createElement('div')
    box.append(el('p', item.example), el('p', '结果 · ' + item.outcome))
    return box
  }))
  if (!draft.examples.length) $('examples').textContent = '尚未添加案例。'
  $('verdict').textContent = check.canRequestExport ? '与比赛模板匹配 · 等待你确认' : '保留在草稿箱'
  $('reason').textContent = check.canRequestExport ? '只导出下面四句。案例、来源与其他字段不会写入文件。' : check.reasons.join(' ')
  $('ready').hidden = !check.canRequestExport
  $('preview').textContent = draft.preview || ''
  $('confirm').checked = false
  $('download').disabled = true
  $('sendField').disabled = true
  $('sendField').onclick = () => PraxisHandoff.sendToField(draft, { current: () => current, $, message, api })
  $('confirm').onchange = () => {
    if (!$('confirm').checked) { PraxisHandoff.cancel(); message('') }
    $('sendField').disabled = $('download').disabled = !$('confirm').checked
  }
  $('download').onclick = run(async () => {
    if (!$('confirm').checked) return
    const { markdown } = await api('export', { ...ref, confirmed: true })
    if (markdown !== draft.preview) throw Error('导出内容与预览不符，请刷新。')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
    a.download = 'praxis-' + draftId.slice(0, 8) + '.md'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    message('已生成本地试跑文件。尚未上传、登记或上架。')
  })
  document.querySelector('details').open = false
  $('note').replaceChildren(...Object.entries(labels).map(([id, text]) => new Option(text, id)))
  $('shared').textContent = draft.shared ? '已分享 · ' + labels[draft.shared] : '还没有分享意见。'
  $('share').onclick = run(async () => {
    const { shared } = await api('share', { ...ref, note: $('note').value })
    draft.shared = shared
    if (current === draft) $('shared').textContent = '已分享 · ' + labels[shared]
  })
  $('remove').onclick = run(async () => {
    if (!window.confirm('确认删除此草稿及其案例？已导出的文件不受影响。')) return
    PraxisHandoff.cancel()
    await api('remove', { ...ref, confirmed: true })
    await load()
  })
}
async function load() {
  PraxisHandoff.cancel()
  $('workspace').hidden = true
  $('detail').hidden = true
  const { drafts, feedback } = await api('list')
  $('count').textContent = drafts.length + ' 份'
  $('workspace').hidden = drafts.length === 0
  $('queue').replaceChildren(...drafts.map(d => {
    const row = document.createElement('button')
    row.dataset.id = d.draftId
    row.append(el('strong', d.title), el('small', d.source + ' · ' + (d.check.canRequestExport ? '待核对' : '仅草稿')))
    row.onclick = () => show(d, feedback)
    return row
  }))
  if (!drafts.length) return message('还没有草稿。让已连接的 Agent 提交一份脱敏经验，或运行 npm run demo 体验虚构案例。')
  show(drafts.find(d => d.draftId === current?.draftId) || drafts[0], feedback)
}
$('reload').onclick = run(load)
run(async () => {
  if (ticket) {
    const session = await api('session')
    key = session.token
    sessionStorage.setItem('reviewSession', key)
  }
  await load()
})()
window.addEventListener('pageshow', e => { if (e.persisted) run(load)() })
window.addEventListener('focus', () => { if (key && current) run(async () => { await api('list') })() })
