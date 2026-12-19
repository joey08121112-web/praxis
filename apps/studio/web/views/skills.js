import { h, btn, svg, section, toast, when, more, empty, confirmBox, prov } from '../ui.js'
import { subPage } from '../nav.js'
import { api } from '../api.js'
import { trialPanel } from './trial.js'
import { offerSkill } from './skill-sale.js'

const label = { scenario: '适用场景', signals: '关键信号', logic: '决策逻辑', exceptions: '例外情况', steps: '执行步骤', basis: '个人理由' }
const state = { empty: '待生成', active: '可试用', stale: '需重新生成', revoked: '已撤回', replaced: '已替换' }
const path = id => 'capabilities/' + id + '/skill'
const href = id => '#/skill/' + id
const source = id => '#/capability/' + id
const link = (title, url, kind = '') => h('a', { class: 'btn ' + kind, href: url }, title)
const refresh = () => window.dispatchEvent(new Event('praxis:refresh'))
const privateNote = '仅当前账号可用。原始案例、实际结果和采访记录不会打包。'
const revision = n => '内容修订 ' + n
const policyNote = p => p.id === 'guide' ? '按信号逐项核对，保留需要本人权衡的判断。'
  : p.id === 'choice' ? '如果' + p.condition + '，就' + p.yes + '，否则' + p.no + '。' + (p.note ? p.note + '。' : '')
    : p.quotes.join('。') + '。'

function fields({ criteria, origins }) {
  return h('dl', { class: 'skill-fields' }, Object.entries(criteria).map(([key, value]) =>
    h('div', {}, h('dt', {}, label[key], origins ? prov(origins[key]) : null),
      h('dd', {}, [].concat(value).map(s => h('p', {}, s))))))
}

function generate(id, preview, title) {
  return btn(title, async () => {
    try {
      await api(path(id) + '/generate', { reviewId: preview.reviewId, confirmed: true })
      toast('个人 Skill 已保存，现在可以试用了')
      if (location.hash === href(id)) refresh()
      else location.hash = href(id)
    } catch (e) { refresh(); throw e }
  }, { kind: 'primary', icon: 'spark' })
}

// 本人确认后的第一屏就能完成默认范围的生成，预览和批准使用同一张会话票据。
export async function skillEntry(c) {
  const s = c.skill
  if (!s || c.status === 'candidate' || c.scope !== 'private' || c.listing) return null
  const box = h('section', { class: 'skill-entry', 'aria-label': '个人 Skill' })
  const active = s.state === 'active'
  const title = active ? '个人 Skill · 第 ' + s.serial + ' 版' : s.serial ? '个人 Skill · ' + state[s.state] : '把这次经验变成个人 Skill'
  box.append(h('h3', {}, svg('lock'), title))
  if (active) {
    box.append(h('p', {}, '用一个新情况试试你的判断方法。试用记录不会计入校准。'),
      h('div', { class: 'row-actions' }, link('试用个人 Skill', href(c.id), 'primary'),
        c.check.canSell ? btn('核验并出售这版 Skill', () => offerSkill(c.id)) : null))
    return box
  }
  if (c.check.open) {
    box.append(h('p', {}, '校准中出现了不同意见。先在下方处理分歧，再生成个人 Skill。'))
    return box
  }
  const options = { includeSteps: !!c.steps?.length, includeBasis: false }
  let preview
  try { preview = await api(path(c.id) + '/preview', { contentRevision: c.contentRevision, grantEpoch: c.grantEpoch, serial: s.serial, options }) }
  catch (e) {
    box.append(h('p', {}, e.message), btn('刷新', refresh, { small: true }))
    return box
  }
  if (preview.issues.length) {
    box.append(h('p', {}, '还需要你核对以下内容。'), h('div', { class: 'row-actions' },
      preview.issues.map(x => x.field ? btn(x.message, () => {
        const el = document.getElementById('cap-' + x.field)
        el?.querySelector('button')?.click()
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }, { small: true }) : h('p', {}, x.message)), link('调整生成范围', href(c.id) + '/review', 'quiet small')))
    return box
  }
  box.append(h('p', {}, preview.policy.label + ' · ' + privateNote),
    more('核对将使用的 ' + Object.keys(preview.criteria).length + ' 项内容', fields(preview)),
    h('div', { class: 'row-actions' },
      generate(c.id, preview, '一键生成并试用'), link('调整生成范围', href(c.id) + '/review', 'quiet small')))
  return box
}

export async function skillList() {
  const caps = (await api('capabilities')).filter(c => c.skill && (c.scope === 'private' || c.skill.serial))
  const page = subPage('mine', 'skills', { lead: '个人 Skill 默认仅自己试用。完成校准后，可单独核验并授权某一版按次出售。',
    action: link('从采访开始', '#/mine/create', 'primary') })
  const active = caps.filter(c => c.skill.state === 'active')
  const rest = caps.filter(c => c.skill.state !== 'active')
  if (!caps.length) page.append(h('div', { class: 'list' }, empty('还没有个人 Skill', '从一次具体的经历开始，聊聊你当时看到了什么、为什么这样判断。', link('开始采访', '#/mine/create'))))
  const rows = list => h('div', { class: 'list' }, list.map(c => {
    const live = c.skill.state === 'active'
    const revise = c.scope !== 'private' || c.status === 'candidate' || c.check.open
    const tag = c.listing?.skill ? '按次出售中' : c.scope !== 'private' ? '需调整授权' : c.status === 'candidate' ? '待确认' : c.check.open ? '有分歧' : state[c.skill.state]
    return h('div', { class: 'item wrap' }, h('span', { class: 'icon' }, svg(live ? 'lock' : 'file')),
      h('div', { class: 'grow' }, h('div', { class: 'title' }, h('a', { href: source(c.id) }, c.name), h('span', { class: 'chip' }, tag)),
        h('div', { class: 'sub' }, (live ? '第 ' + c.skill.serial + ' 版 · ' : '') + revision(c.contentRevision) + (c.scenario ? ' · ' + c.scenario : ''))),
      link(live ? '试用' : revise ? '打开能力' : '核对并生成', revise ? source(c.id) : href(c.id), live ? 'primary small' : 'small'))
  }))
  if (active.length) page.append(section('我的 Skill · ' + active.length, null, rows(active)))
  if (rest.length) page.append(section('从已有能力生成', null, rows(rest)))
  return page
}

function download(d) {
  return btn('下载 Skill 包', async () => {
    if (!await confirmBox('保存一份私有副本？', 'ZIP 包包含你选中的个人判断。下载后会离开账号保护，撤回 Skill 无法删除已下载的文件。请仅在可信环境中手动使用。', { ok: '确认下载' })) return
    const result = await api(path(d.id) + '/download', { versionId: d.versionId, confirmed: true }).catch(e => {
      if ([404, 409].includes(e.status)) refresh()
      throw e
    })
    const bytes = Uint8Array.from(atob(result.data), s => s.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
    const a = h('a', { href: url, download: result.filename })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }, { small: true, icon: 'file' })
}

function revoke(d) {
  return btn('撤回 Skill', async () => {
    if (!await confirmBox('撤回这个版本？', '当前账号中的 Skill 文件将删除，所有页面都将停止试用。保留原能力和生成记录，已经下载的副本不受影响。', { ok: '确认撤回', danger: true })) return
    try {
      await api(path(d.id) + '/revoke', { versionId: d.versionId ?? d.revocableVersionId, confirmed: true })
      toast('已撤回，原能力已保留')
    } finally { refresh() }
  }, { kind: 'danger', small: true })
}

function inspect(d) {
  const actions = h('div', { class: 'row-actions' }, download(d),
    link('调整生成范围', href(d.id) + '/review', 'small'), revoke(d))
  return h('section', { class: 'panel skill-package' },
    h('div', { class: 'skill-split' }, h('h3', {}, '私有文件 · ' + Object.keys(d.files).length), actions),
    h('p', { class: 'note' }, '只保存在这个账号。下载的包不会自动安装。'),
    ...Object.entries(d.files).map(([file, content]) => more(file, h('pre', { class: 'skill-code' }, content))))
}

async function review(d) {
  const opts = { ...d.options }, panel = h('section', { class: 'panel skill-review' })
  const preview = h('div', { 'aria-live': 'polite' })
  const selectors = []
  function toggle(k, title) {
    const checkbox = h('input', { type: 'checkbox', checked: opts[k], onchange: async () => {
      opts[k] = checkbox.checked
      await update()
    } })
    selectors.push(checkbox)
    return h('label', { class: 'skill-check' }, checkbox, title)
  }
  panel.append(h('h2', {}, '核对生成范围'), h('p', { class: 'note' }, privateNote),
    h('div', { class: 'row-actions' }, d.hasSteps ? toggle('includeSteps', '包含执行步骤') : null, d.hasBasis ? toggle('includeBasis', '包含个人理由') : null), preview)
  async function update() {
    selectors.forEach(el => { el.disabled = true })
    preview.replaceChildren(h('p', { class: 'note' }, '正在核对当前版本…'))
    try {
      const p = await api(path(d.id) + '/preview', { contentRevision: d.contentRevision, grantEpoch: d.grantEpoch, serial: d.serial, options: opts })
      if (p.issues.length) {
        preview.replaceChildren(h('div', { class: 'skill-issues' }, p.issues.map(x => h('p', {}, x.message))),
          link('回到能力页修改', source(d.id), 'primary'))
        return
      }
      preview.replaceChildren(fields(p),
        h('div', { class: 'skill-method' }, h('b', {}, '试用方式 · ' + p.policy.label), h('p', {}, policyNote(p.policy))),
        h('p', { class: 'note' }, '仅生成个人试用版。请核对上面的内容，删除个人标识和未经核实的效果承诺。' +
          (p.replacing && !p.unchanged ? '确认后会替换当前私有包。' : '')),
        h('div', { class: 'row-actions' }, p.unchanged ? link('返回当前版本', href(d.id), 'primary') : generate(d.id, p, p.replacing ? '确认替换并试用' : '一键生成并试用'),
          link('编辑原能力', source(d.id), 'quiet')))
    } catch (e) { preview.replaceChildren(h('p', {}, e.message), btn('刷新', refresh, { small: true })) }
    finally { selectors.forEach(el => { el.disabled = false }) }
  }
  await update()
  return panel
}

export async function skillPage(id, mode) {
  const d = await api(path(id))
  const live = d.state === 'active' && mode !== 'review'
  const page = h('div', { class: 'page skill-page' + (live ? ' wide' : ''), 'data-title': '个人 Skill' },
    h('a', { class: 'crumb', href: '#/mine/skills' }, svg('back'), '个人 Skill'),
    h('div', { class: 'head' },
      h('div', {}, h('div', { class: 'skill-kicker' }, svg('lock'), live ? '仅自己使用 · 第 ' + d.serial + ' 版' : state[d.state], ' · ', revision(d.contentRevision)),
        h('h1', {}, d.title), live ? h('p', {}, d.criteria.scenario) : null),
      link('查看原能力', source(id), 'small')))
  if (live) {
    page.dataset.skillId = id
    page.dataset.version = d.versionId
    const c = await api('capabilities/' + id)
    page.append(trialPanel(d, path(id) + '/trial'), inspect(d),
      h('section', { class: 'panel skill-split' },
        h('div', {}, h('h3', {}, '授权按次出售'), h('p', { class: 'note' }, c.check.canSell ?
          '核对本版输出与公开范围后，再决定是否发布。' : c.check.reasons[0] || '请先在原能力完成校准。')),
        c.check.canSell ? btn('核验并出售这版 Skill', () => offerSkill(id, d)) : link('回原能力校准', source(id))))
  } else {
    if (d.state === 'stale') page.append(h('div', { class: 'skill-issues' }, '旧版本已停用。请重新核对本次内容和授权范围。', d.revocableVersionId ? revoke(d) : null))
    page.append(await review(d))
  }
  if (d.history.length) page.append(more('生成与撤回记录', h('ul', { class: 'timeline' }, d.history.slice().reverse().map(e =>
    h('li', {}, h('b', {}, '第 ' + e.serial + ' 版　'), (e.state === 'active' ? '已生成' : state[e.state]) + ' · ' + revision(e.revision),
      h('small', {}, when(e.at)), e.fields ? h('p', { class: 'note' }, e.fields.map(k => label[k]).join('、')) : null)))))
  return page
}

// 回到试用页时只检查当前版本。没有变化就保留输入，撤回或改版时清除页面里的旧文件和结果。
async function checkVisibleSkill() {
  const page = document.querySelector('main [data-skill-id]')
  if (document.hidden || !page) return
  try {
    const latest = await api(path(page.dataset.skillId))
    if (page.isConnected && page.dataset.version !== latest.versionId) refresh()
  } catch (e) {
    if (page.isConnected && [403, 404, 409].includes(e.status)) refresh()
  }
}
document.addEventListener('visibilitychange', checkVisibleSkill)
window.addEventListener('focus', checkVisibleSkill)
