// 领取本人的 Agent 提交的经验：输入配对码 → 核对全文 → 存进「我的技能」的私有草稿，或者拒绝。
// 配对码和内容都不写进存储或地址栏。保存后进入对话页，继续修改、生成技能包、定价和上架。
import { h, btn } from '../ui.js'
import { api } from '../api.js'
import { t } from '../i18n.js'

const AGENTS = { 'claude-code': 'Claude Code', codex: 'Codex' }
const LABELS = {
  scenario: ['When it applies', '适用场景'], signals: ['What to look at first', '关键信号'], logic: ['How to decide', '决策逻辑'],
  exceptions: ['Exceptions', '例外情况'], steps: ['Steps to follow', '执行步骤'], basis: ['Why it works', '判断依据']
}
const tag = id => id.slice(0, 8).toUpperCase()

export function agentSkill(id) {
  const root = h('div', { class: 'agent-connect' })
  const page = h('div', { class: 'page' }, root)
  let pairing = ''

  function codeForm() {
    const code = h('input', { id: 'agent-code', type: 'text', inputmode: 'numeric', autocomplete: 'off',
      pattern: '[0-9]{8}', required: true, maxlength: 8, placeholder: '00000000' })
    const message = h('p', { class: 'error', role: 'alert' })
    const go = btn(t('Review the draft', '核对内容'), null, { kind: 'primary', type: 'submit' })
    const form = h('form', { class: 'card login' },
      h('h1', {}, t('Save experience from your agent', '收下 Agent 整理的经验')),
      h('p', { class: 'muted' }, t('Submission ', '提交编号 ') + tag(id) + ' · Claude Code / Codex'),
      h('p', { class: 'notice' }, t('Only enter the code your own agent just showed you. Nothing is saved until you review it, and nothing is listed for sale.',
        '只输入你自己的 Agent 刚刚显示的配对码。核对之前不会保存任何内容，也不会上架出售。')),
      h('label', { class: 'field' }, h('span', {}, t('8-digit pairing code', '8 位配对码')), code),
      h('p', { class: 'hint' }, t('Submissions expire 30 minutes after your agent sends them.', '提交后 30 分钟内有效。')),
      message, go, h('a', { class: 'crumb', href: '#/mine' }, t('Back to My skills', '返回我的技能')))
    form.addEventListener('submit', async e => {
      e.preventDefault()
      if (go.disabled) return
      go.disabled = true
      try {
        const draft = await api('skills/agent-submission', { id, code: code.value })
        if (!form.isConnected) return
        pairing = code.value
        review(draft)
      } catch (err) { message.textContent = err.message; code.select() }
      finally { go.disabled = false }
    })
    root.replaceChildren(form)
    setTimeout(() => code.focus(), 30)
  }

  function review(draft) {
    const agent = AGENTS[draft.source] ?? t('Your agent', '你的 Agent')
    const message = h('p', { class: 'error', role: 'alert' })
    const section = key => {
      const value = draft.fields[key]
      if (Array.isArray(value) ? !value.length : !value) return null
      return h('div', { class: 'agent-field' }, h('h3', {}, t(...LABELS[key])),
        Array.isArray(value) ? h('ul', {}, value.map(v => h('li', {}, v))) : h('p', {}, value))
    }
    const act = (label, path, body, opts) => btn(label, async () => {
      message.textContent = ''
      try {
        const r = await api(path, { id, code: pairing, ...body })
        pairing = ''
        if (r.interviewId) location.hash = '#/create/' + r.interviewId
        else root.replaceChildren(h('div', { class: 'card login' }, h('h1', {}, t('Declined', '已拒绝')),
          h('p', { class: 'muted' }, t('Nothing was saved. Your agent will see that you declined.', '没有保存任何内容。Agent 查询时会看到你拒绝了。')),
          h('a', { class: 'btn', href: '#/mine' }, t('Back to My skills', '返回我的技能'))))
      } catch (err) { message.textContent = err.message }
    }, opts)
    root.replaceChildren(h('div', { class: 'card agent-review' },
      h('p', { class: 'eyebrow' }, t('From ', '来自 ') + agent),
      h('h1', {}, draft.title),
      h('p', { class: 'notice' }, t(`${agent} drafted this from experience you confirmed with it. Check that every line is yours and contains no names, customers or private details.`,
        `${agent} 根据你和它确认过的经验整理了这份内容。请确认每一条都是你自己的做法，并且不含人名、客户或其他隐私信息。`)),
      ...Object.keys(LABELS).map(section),
      h('p', { class: 'hint' }, t('Saving adds a private draft to My skills. You can still edit it, then build the skill package, set a price and list it yourself.',
        '保存后会成为「我的技能」里的私有草稿。你还可以继续修改，再自己生成技能包、定价和上架。')),
      message,
      h('div', { class: 'row wrap' },
        act(t('Decline', '不要了'), 'skills/agent-submission-decline', {}, { kind: 'quiet' }),
        h('span', { class: 'grow' }),
        act(t('Save to My skills', '保存到我的技能'), 'skills/agent-submission-accept', { confirmed: true }, { kind: 'primary', icon: 'plus' }))))
  }

  codeForm()
  page.onLanguageChange = () => codeForm()
  return page
}
