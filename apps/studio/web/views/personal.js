import { h, btn, svg, toast, toggle, confirmBox } from '../ui.js'
import { api } from '../api.js'
import { startInterview, respond, finishEarly, scriptedAdapter, SLOTS, NONE_OPTION } from '/interview/index.mjs'
import { draftTextAllowed } from '/interview/privacy.mjs'

const refresh = () => window.dispatchEvent(new Event('praxis:refresh'))
const memoryLink = () => h('a', { href: '#/intel/memory' }, '管理记忆来源')
const copy = {
  reviewing: 'Codex 中还有一份摘要等你核对。可在原对话中继续或取消。',
  quiet: '这次先不打扰你。两个入口共用提醒频率。',
  insufficient: '近 30 天的工作和学习记录中，还没有足够证据提出新问题。',
  offline: '暂时连不上 Persome。请确认本机 Persome 正在运行，Codex 中的 Persome MCP 已启用。',
  disabled: '记忆观察已关闭，不会读取 Persome。'
}

export function memorySwitch(prefs) {
  if (prefs.persomeBound === false) return h('span', { class: 'chip' }, '待绑定')
  return toggle(prefs.memory.persome, async enabled => {
    await api('settings', { memory: { persome: enabled } })
    refresh()
  }, 'Persome 个人记忆')
}

export async function codexPanel() {
  const box = h('section', { class: 'personal-prompt', 'aria-label': '本机 Codex 连接' })
  const title = h('div', { class: 'personal-caption' }, svg('agent'), '在 Codex 里复盘')
  const manage = h('a', { href: '#/me/agent' }, '查看 Agent 授权')
  box.append(title)
  let state
  try { state = await api('personal/codex') } catch { state = { status: 'offline' } }
  if (state.status === 'connected') {
    const until = new Date(state.expires).toLocaleDateString('zh-CN')
    box.append(h('p', { class: 'personal-detail' }, '本机授权有效至 ' + until + '。新开的 Codex 对话可在相关任务结束时邀请你复盘。'),
      h('div', { class: 'row-actions' }, btn('断开 Codex', async () => {
        if (!await confirmBox('断开本机 Codex？', '将撤销本次授权。首页邀请和已有私有草稿不受影响。', { ok: '断开' })) return
        await api('mcp/grants/' + state.grant + '/revoke', {})
        refresh()
      }, { small: true }), manage))
  } else if (state.status === 'available') {
    const period = h('select', { 'aria-label': 'Codex 授权期限' }, [1, 7, 30, 90].map(n => h('option', { value: n, selected: n === 30 }, n + ' 天')))
    box.append(h('p', { class: 'personal-detail' }, '相关工作或学习任务结束时，Codex 可用同一份授权检查重复线索。回答留在 Codex 对话中，只有确认后的摘要会提交到私有草稿箱。'),
      h('div', { class: 'row-actions' }, period, btn('连接本机 Codex', async () => {
        const days = Number(period.value)
        if (!await confirmBox('授权本机 Codex ' + days + ' 天？', '仅授权私有草稿，逐份确认后保存。本机将保存一份独立凭证，随时可撤销。请只在你自己的电脑上连接。', { ok: '确认连接' })) return
        await api('personal/codex', { days, permission: 'draft_only', confirmed: true })
        refresh()
      }, { small: true, kind: 'primary' })))
  } else {
    box.append(h('p', { class: 'note' }, '本机 Codex 需要绑定主 Persome 来源并开启 Agent 草稿。', manage))
  }
  return box
}

// Start the bounded check after the page is visible, without delaying the rest
// of Home. The sandbox uses its own injected source and never contacts Persome.
export function personalPanel(prefs, { manage = false } = {}) {
  const host = h('section', { class: 'personal-prompt', 'aria-label': '个人 Agent 复盘', 'aria-live': 'polite' })
  const caption = (...items) => h('div', { class: 'personal-caption' }, svg('spark'), ...items)
  const notice = (message, ...buttons) => host.replaceChildren(h('div', { class: 'personal-line' },
    h('div', {}, caption(prefs.name || '个人 Agent'), h('p', { class: 'note' }, message)), h('div', { class: 'row-actions' }, buttons)))
  const manual = () => btn('主动查看', () => load(true), { small: true })
  if (!prefs.enabled) {
    notice('开启 Persome 后，我会在合适的时候，邀请你聊聊反复出现的做法。', memoryLink())
  } else if (manage || !prefs.daily) {
    notice(prefs.daily ? '可以随时查看线索。已忽略的主题会保持静默。' : '首页自动邀请已关闭。', manual())
  } else {
    notice('正在核对近期是否出现过相似的判断…')
    requestAnimationFrame(() => { if (host.isConnected) void load(false) })
  }

  async function load(manualRequest) {
    try {
      notice('正在查看 Persome 的工作与学习摘要…')
      const data = await api('personal/discover', { manual: manualRequest })
      if (!host.isConnected) return
      if (data.status !== 'invite') {
        notice(copy[data.status] || '暂时没有可用的线索。', data.status === 'offline' || manage ? manual() : memoryLink())
        return
      }
      const { card, ticket } = data
      const decline = async action => {
        await api('personal/decline', { ticket, action })
        notice(action === 'later' ? '已推迟一天。' : '这个话题会静默 30 天。', memoryLink())
      }
      const dates = card.dates.map(d => d.slice(5).replace('-', '/')).reverse().join('、')
      host.replaceChildren(caption((prefs.name || '个人 Agent') + ' 想听听你的判断', h('span', { class: 'personal-evidence' }, 'Persome · ' + card.basis)),
        h('h2', {}, card.question),
        h('p', { class: 'personal-detail' }, '线索来自' + (card.dayCount > 3 ? '最近的 ' : ' ') + dates + '，和「' + card.activity + '」有关。具体原因还需要你来讲。'),
        h('div', { class: 'row-actions' },
          btn('聊一聊', () => privateInterview(data, () => notice('已存为私有草稿。', h('a', { href: '#/intel/experience' }, '查看我的经验'))), { kind: 'primary', icon: 'chat' }),
          btn('明天再聊', () => decline('later'), { kind: 'quiet' }),
          btn('忽略 30 天', () => decline('dismiss'), { kind: 'quiet' }),
          h('span', { class: 'personal-safety' }, svg('shield'), '确认后才保存')))
    } catch { notice('暂时无法检查记忆来源。', manual()) }
  }
  return host
}

const summaryLabels = { title: '经验名称', situation: '适用场景', steps: '判断与做法', limits: '例外与停止条件' }
const plain = str => (str || '').replace(/\s+/gu, ' ').trim()
function summarize(iv) {
  const get = key => plain(iv.slots[key]?.text)
  const steps = [get('signals'), get('logic'), get('basis'),
    ...(iv.slots.steps?.text || '').split('\n').map(plain)]
  return { title: iv.topic.title, situation: get('scenario'), steps: [...new Set(steps.filter(Boolean))], limits: get('exceptions') }
}
async function checksum(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))
  return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('')
}

// No autosave, no localStorage, no server interview route. Answer text and any
// unsubmitted summary are referenced only by this dialog's closures.
function privateInterview({ ticket, card }, saved) {
  const adapter = { id: 'local', question: args => args.slot === 'case' && args.layer === 1
    ? { text: card.question } : scriptedAdapter.question(args) }
  let iv = startInterview({ id: ticket, topic: { pack: 'generic', title: card.title }, adapter })
  const dialog = h('dialog', { class: 'personal-dialog', 'aria-label': '个人 Agent 私密采访' })
  const content = h('div', { class: 'personal-body' })
  const error = h('p', { class: 'personal-error', role: 'alert' })
  let saving = false
  const discard = () => {
    if (saving) return
    dialog.close()
    dialog.remove()
    window.removeEventListener('hashchange', discard)
    window.removeEventListener('pagehide', discard)
  }
  const exit = btn('不保存并退出', () => {
    if ((iv.turns.some(t => t.role === 'user') || content.querySelector('textarea')?.value) &&
        !window.confirm('退出后，本次回答和未保存的摘要都会清除。确定退出吗？')) return
    discard()
  }, { kind: 'quiet', small: true })
  dialog.addEventListener('cancel', e => { e.preventDefault(); exit.click() })
  window.addEventListener('hashchange', discard)
  window.addEventListener('pagehide', discard)
  dialog.append(h('div', { class: 'personal-top' }, h('strong', {}, svg('spark'), '个人 Agent 采访'), exit), content, error)
  document.body.append(dialog)
  dialog.showModal()
  const replace = (...nodes) => { error.textContent = ''; content.replaceChildren(...nodes.filter(Boolean)); dialog.scrollTop = 0 }
  const history = []
  const revisions = {}
  function answer(input, finish = false) {
    try {
      const next = input ? respond(iv, input, { adapter }) : iv
      history.push({ state: iv, input })
      iv = finish ? finishEarly(next) : next
      render()
    } catch (e) { error.textContent = e.message }
  }
  function render(previous) {
    if (iv.status === 'review') return edit({ ...summarize(iv), ...revisions })
    const q = iv.turns.at(-1)
    const index = SLOTS.findIndex(x => x.key === q.slot)
    const field = h('textarea', { rows: 4, 'aria-label': '本次回答', maxlength: 2000, autocomplete: 'off', spellcheck: 'false', placeholder: '用自己的话讲，不用写姓名或其他身份信息。' })
    if (previous?.type === 'text') field.value = previous.text
    const selected = new Set(previous?.choices?.filter(s => s !== NONE_OPTION))
    const submit = finish => {
      const typed = field.value.trim()
      if (typed && selected.size) { error.textContent = '请保留自己的回答或选项中的一种。'; return }
      if (!typed && !selected.size && !finish) { error.textContent = '可以先说一句，或跳过这个问题。'; field.focus(); return }
      answer(typed ? { type: 'text', text: typed } : selected.size ? { type: 'choice', choices: [...selected] } : null, finish)
    }
    const pick = q.options?.map(option => {
      const multi = q.multi && option !== NONE_OPTION
      const b = btn(option, () => {
        if (!multi) return answer({ type: 'choice', choices: [option] })
        if (selected.has(option)) selected.delete(option)
        else selected.add(option)
        b.setAttribute('aria-pressed', String(selected.has(option)))
      }, { small: true })
      if (multi) b.setAttribute('aria-pressed', String(selected.has(option)))
      return b
    })
    replace(h('div', { class: 'personal-step' }, '第 ' + (index + 1) + ' / ' + SLOTS.length + ' 个环节 · ' + SLOTS[index].label),
      h('h2', {}, q.text), h('p', { class: 'note' }, '回答只在当前页使用。可跳过、回退或提前整理，刷新后不会保留。'),
      pick ? h('div', { class: 'personal-choices' }, pick) : null, field,
      h('div', { class: 'row-actions' },
        btn('继续', () => submit(false), { kind: 'primary' }),
        btn('跳过', () => answer({ type: 'skip' }), { kind: 'quiet' }),
        btn('我说不清', () => answer({ type: 'stuck' }), { kind: 'quiet' }),
        history.length ? btn('上一步', back, { kind: 'quiet' }) : null,
        btn('先整理', () => submit(true), { kind: 'quiet' })))
    if (!pick) field.focus({ preventScroll: true })
  }
  function back() {
    const { state, input } = history.pop()
    iv = state
    render(input)
  }

  function edit(summary) {
    const fields = {}
    const rows = Object.entries(summaryLabels).map(([key, label]) => {
      const el = fields[key] = h(key === 'title' ? 'input' : 'textarea', {
        'aria-label': label, type: key === 'title' ? 'text' : null, rows: key === 'steps' ? 5 : 2, autocomplete: 'off', spellcheck: 'false',
        value: key === 'steps' ? summary.steps.join('\n') : summary[key]
      })
      return h('label', { class: 'field' }, h('span', {}, label, key === 'steps' ? ' · 每行一条' : ''), el)
    })
    const values = () => ({ title: fields.title.value.trim(), situation: fields.situation.value.trim(),
      steps: fields.steps.value.split('\n').map(s => s.trim()).filter(Boolean), limits: fields.limits.value.trim() })
    const resume = () => {
      const auto = summarize(iv)
      for (const [key, value] of Object.entries(values())) {
        if (JSON.stringify(auto[key]) === JSON.stringify(value)) delete revisions[key]
        else revisions[key] = value
      }
      back()
    }
    const next = btn('核对最终内容', async () => {
      const payload = values()
      if (!payload.title || !payload.situation || !payload.steps.length || !payload.limits) {
        error.textContent = '请补全四项再核对。不确定的内容可以留待下次再聊。'; return
      }
      if (payload.title.length > 80 || payload.situation.length > 360 || payload.limits.length > 360 ||
        payload.steps.length > 8 || payload.steps.some(s => s.length > 220)) {
        error.textContent = '名称最多 80 字，场景和例外各 360 字，做法不超过 8 条且每条最多 220 字。'; return
      }
      for (const [key, value] of Object.entries(payload)) {
        if (![value].flat().every(draftTextAllowed)) {
          error.textContent = '请先从「' + summaryLabels[key] + '」移除疑似联系方式、网址、凭据或换行等控制字符。'
          fields[key].focus()
          error.scrollIntoView({ block: 'nearest' })
          return
        }
      }
      try {
        const digest = await checksum(payload)
        const { review } = await api('personal/review', { ticket, digest })
        if (dialog.open && next.isConnected) {
          if (JSON.stringify(payload) === JSON.stringify(values())) confirm(payload, review)
          else error.textContent = '刚才修改了摘要，请再次核对。'
        }
      } catch (e) { error.textContent = e.message }
    }, { kind: 'primary' })
    replace(h('div', { class: 'personal-step' }, '整理经验 · 尚未保存'),
      h('h2', {}, '这符合你的做法吗？'),
      h('p', { class: 'note' }, '名称由主题拟定，做法按信号、判断、依据和步骤整理。案例、结果和记忆线索不会自动带入。请删去可识别个人或客户的信息。'),
      Object.values(iv.slots).some(s => s.provenance === 'guided') ? h('p', { class: 'note' }, '含你选过的候选说法，请核对它们是否符合你的原意。') : null,
      Object.keys(revisions).length ? h('p', { class: 'note' }, '保留了你手动修改的部分，请结合刚才的回答一起核对。') : null,
      ...rows, h('div', { class: 'row-actions' }, next, history.length ? btn('回到采访', resume, { kind: 'quiet' }) : null))
  }
  function confirm(summary, review) {
    const checkbox = h('input', { type: 'checkbox', 'aria-label': '我确认只保存以上脱敏摘要' })
    const save = btn('存入私有草稿箱', async () => {
      if (!checkbox.checked || saving) return
      saving = true
      for (const el of [save, change, exit, checkbox]) el.disabled = true
      try {
        const result = await api('personal/save', { ticket, review, confirmed: true, summary })
        if (result.status !== 'private_draft') throw Error('未确认保存结果，请查看草稿箱。')
        saving = false
        discard()
        saved()
        toast('已保存这份私有草稿，未发布。')
      } catch (e) {
        error.textContent = e.message
        for (const el of [save, change, exit, checkbox]) el.disabled = false
        saving = false
      }
    }, { kind: 'primary', disabled: true })
    checkbox.addEventListener('change', () => { save.disabled = !checkbox.checked })
    const change = btn('返回修改', () => edit(summary), { kind: 'quiet' })
    replace(h('div', { class: 'personal-step' }, '最后确认 · 仅你可见'), h('h2', {}, summary.title),
      h('dl', {}, ...['situation', 'steps', 'limits'].flatMap(k => [
        h('dt', {}, summaryLabels[k]),
        h('dd', {}, k === 'steps' ? h('ol', {}, summary.steps.map(s => h('li', {}, s))) : summary[k])
      ])), h('p', { class: 'note' }, '来源为 Praxis 个人 Agent。只提交这四项到本机草稿箱，不保存对话或案例，不发布、不出售。'),
      h('label', { class: 'check' }, checkbox, '我确认只保存以上脱敏摘要'),
      h('div', { class: 'row-actions' }, save, change))
  }
  render()
}
