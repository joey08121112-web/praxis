import { onlineDemo } from '../demo.js'
import { h, btn, section, toast, confirmBox, dialog, autosize, when } from '../ui.js'
import { api, signOut } from '../api.js'
import { begin } from './parts.js'

const refresh = () => window.dispatchEvent(new Event('praxis:refresh'))
const field = (label, input, extra = '') => h('label', { class: 'field ' + extra }, h('span', {}, label), input)
const text = (label, value) => h('p', { class: 'identity-text' }, label, h('span', { class: 'hash' }, value))
const date = ms => new Date(ms).toLocaleString('zh-CN', { hour12: false })

export function security(user) {
  async function change() {
    const password = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 128 })
    const next = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 128 })
    const repeat = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 128 })
    await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, '修改密码'),
      h('p', { class: 'muted' }, onlineDemo ? '请使用独立的测试密码。修改后会退出此账号的所有会话。' : '此账号的所有登录会话会结束，已有 MCP 授权也会同时撤销。'),
      field('当前密码', password), field('新密码（12–128 位）', next), field('确认新密码', repeat),
      h('footer', {}, btn('取消', () => close(null), { kind: 'quiet' }), btn('确认修改并退出', async () => {
        if (next.value !== repeat.value) throw Error('两次新密码不一致')
        await signOut({ password: password.value, next: next.value })
      }, { kind: 'primary' }))))
  }
  return section('账号与安全', null, h('div', { class: 'list' },
    h('div', { class: 'setting' }, h('div', { class: 'identity-text' }, h('b', {}, user.username), text('账号 ID', user.id)),
      h('div', { class: 'account-controls' }, btn('修改密码', change, { small: true }), btn('退出登录', () => signOut(), { small: true }))),
    h('div', { class: 'setting' }, h('div', {}, h('b', {}, onlineDemo ? '演示账号' : '仅在本机登录'),
      h('p', {}, onlineDemo ? '退出后服务器仍会暂存账号与内容，请勿填写真实资料。' : '每次登录最长持续 8 小时。退出时，当前会话及关联的草稿箱会关闭。已授权的 MCP 客户端可独立使用至到期或撤销。')))))
}

export function identity(user) {
  const agent = user.agent
  const input = h('input', { type: 'text', value: agent.name, maxlength: 48, autocomplete: 'off' })
  return section('我的 Personal Agent', null, h('div', { class: 'panel' },
    h('div', { class: 'form-line' }, field('Agent 名称', input),
      btn('保存名称', async () => {
        const updated = await api('agent', { name: input.value.trim() })
        input.value = updated.name
        toast('Agent 名称已保存')
      })),
    h('p', { class: 'note' }, '当前账号为 ' + user.username + '。记忆与经验只在本账号内使用。'),
    h('details', { class: 'identity-text' }, h('summary', {}, '查看账号和空间编号'),
      text('账号 ID', user.id), text('Agent ID', agent.id), text('记忆空间 ID', user.memorySpaceId))))
}

export function grants(user, items) {
  const enabled = user.agent.enabled
  const name = h('input', { type: 'text', maxlength: 48, placeholder: '例如 Codex', autocomplete: 'off' })
  const days = h('select', {}, [1, 7, 30, 90].map(n => h('option', { value: String(n), selected: n === 7 }, n + ' 天')))
  async function issue() {
    const label = name.value.trim()
    if (!label) { name.focus(); throw Error('请填写客户端名称') }
    if (!await confirmBox('授权给 ' + label + '？', '仅允许提交脱敏草稿、补充案例和核对本授权提交的内容。授权期 ' + days.value + ' 天，不能读取记忆、发布或交易。', { ok: '确认授权' })) return
    const created = await api('mcp/grants', { name: label, days: Number(days.value), permission: 'draft_only', confirmed: true })
    await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, '请保存这枚授权令牌'),
      h('p', { class: 'muted' }, '只显示这一次。请存到本机凭据管理器，切勿粘贴到对话、代码或共享配置。'),
      h('pre', { class: 'secret-box', 'aria-label': 'MCP 令牌' }, created.token),
      h('footer', {}, btn('复制令牌', async () => { await navigator.clipboard.writeText(created.token); toast('令牌已复制') }),
        btn('关闭', () => close(true), { kind: 'primary' }))))
    refresh()
  }
  async function revoke(item) {
    if (!await confirmBox('撤销 ' + item.name + ' 的授权？', '此客户端将无法再用这枚令牌访问草稿。已保存的内容会保留。', { danger: true, ok: '确认撤销' })) return
    await api('mcp/grants/' + item.id + '/revoke', {})
    refresh()
  }
  return section('MCP 客户端授权', null, h('div', { class: 'panel' },
    enabled ? h('div', { class: 'form-line issue-grant' }, field('客户端名称', name), field('有效期', days, 'short-field'), btn('新建授权', issue, { kind: 'primary' }))
      : h('p', {}, 'Agent 草稿已关闭。请到', h('a', { href: '#/intel/memory' }, '我的记忆'), '开启。'),
    h('p', { class: 'note' }, '每个客户端单独授权，只能访问自己提交的草稿。权限为 draft_only。')),
    items.length ? h('div', { class: 'list note-list' }, items.map(g => h('div', { class: 'setting' },
      h('div', { class: 'identity-text' }, h('b', {}, g.name), h('p', {}, '创建于 ' + date(g.created) + ' · ' + (g.revoked ? '已撤销' : g.active ? date(g.expires) + ' 到期' : '已过期'))),
      g.active ? btn('撤销', () => revoke(g), { small: true, kind: 'danger' }) : null))) : null)
}

export function notes(items) {
  const note = autosize(h('textarea', { rows: 2, maxlength: 400, placeholder: '写下当时的情境和你的判断…', 'aria-label': '记忆内容' }))
  const add = btn('保存到我的记忆', async () => {
    if (!note.value.trim()) { note.focus(); throw Error('请先写下要保存的记忆') }
    await api('memories', { confirmed: true, text: note.value.trim() })
    refresh()
  }, { kind: 'primary', small: true })
  async function remove(item) {
    if (!await confirmBox('删除这条记忆？', '会从本账号的记忆列表永久移除，已经生成的采访与经验仍然保留。', { ok: '删除记忆', danger: true })) return
    await api('memories/' + item.id + '/delete', { confirmed: true })
    refresh()
  }
  return section('我的记忆笔记', null,
    h('div', { class: 'panel' }, h('p', { class: 'note' }, onlineDemo ? '只填写虚构笔记。内容会暂存在演示服务器上，开始采访时会复制到采访记录中。' : '仅保存在本账号。选择一条记忆开始采访时，文字会复制到该次采访中。'),
      field('新增记忆（最多 400 字）', note), add),
    items.length ? h('div', { class: 'list note-list' }, items.map(item => h('div', { class: 'item' },
      h('div', { class: 'grow' }, item.text, h('div', { class: 'sub' }, when(item.createdAt))),
      h('div', { class: 'row-actions' }, btn('开始采访', () => begin({ type: 'memory', memoryId: item.id }), { small: true }),
        btn('删除', () => remove(item), { kind: 'quiet', small: true }))))) : null)
}
