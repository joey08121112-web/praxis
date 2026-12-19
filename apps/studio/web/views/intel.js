// 个人智能中心：我的记忆 → 我的经验 → 能力提炼 → 能力校准
import { onlineDemo } from '../demo.js'
import { h, btn, svg, sample, section, toast, autosize, when, more, dialog, toggle, chip, empty, confirmBox } from '../ui.js'
import { api } from '../api.js'
import { subPage } from '../nav.js'
import { notes } from './account.js'
import { discoveryCard, starter, begin, interviewRow } from './parts.js'
import { personalPanel, memorySwitch, codexPanel } from './personal.js'

const reload = () => window.dispatchEvent(new Event('praxis:refresh'))
const openInbox = async e => { e?.preventDefault?.(); const { url } = await api('links/inbox', {}); window.open(url, '_blank', 'noopener,noreferrer') }

// ───── 我的记忆：授权了哪些来源，以及从资料里找判断 ─────
export async function memory() {
  const [s, agent, memories] = await Promise.all([api('settings'), onlineDemo ? null : api('agent-drafts'), api('memories')])
  const page = subPage('intel', 'memory', { lead: onlineDemo ? '用一条虚构笔记尝试采访，或在下方粘贴虚构资料，找出值得整理的判断。' : 'AI 只能从你授权的来源里发现能力。每个来源都可以随时关闭；关闭后，AI 不会再从这里提醒你。' })
  const save = patch => api('settings', patch)
  page.append(notes(memories))
  const row = (ic, title, text, control) => h('div', { class: 'item' }, h('span', { class: 'icon' }, svg(ic)), h('div', { class: 'grow' }, h('div', { class: 'title' }, title), h('div', { class: 'sub' }, text)), control)
  if (!onlineDemo) page.append(section('记忆来源', null, h('div', { class: 'list' },
    row('brain', 'Persome 个人记忆', s.persomeBound ? '允许个人 Agent 在本机检查近 30 天工作与学习的行为摘要。采访内容经你确认后才进草稿箱。' : '请先由本机管理员为此账号绑定独立的记忆目录。账号 ID 可在「个人中心 → 隐私设置」查看。', memorySwitch(s)),
    row('file', '导入的文件与文字', '你在下方主动导入的资料。只在本机读取，不上传。', toggle(s.memory.files, async v => { await save({ memory: { files: v } }); s.memory.files = v }, '导入的文件')),
    row('chat', '与 AI 的对话记录', '主动采访不读取原始聊天记录。', h('span', { class: 'chip' }, '未接入')),
    row('agent', 'Personal Agent 提交的经验', agent.online ? '已连接草稿箱，现有 ' + agent.drafts.length + ' 份经验。' : (agent.reason || '草稿箱未运行') + '。', toggle(s.memory.agentDrafts, async v => {
      if (!v && !await confirmBox('关闭 Agent 草稿？', '所有 MCP 授权会立即撤销，重新打开后需重新授权。已有草稿会保留。', { ok: '关闭并撤销', danger: true })) return reload()
      await save({ memory: { agentDrafts: v } }); reload()
    }, 'Agent 草稿')))))

  if (!onlineDemo && s.memory.persome) page.append(await codexPanel(), personalPanel({ enabled: true, daily: s.interview.daily }, { manage: true }))
  if (!onlineDemo) page.append(h('p', { class: 'note' }, '可以到', h('a', { href: '#/me/privacy' }, '隐私设置'), '调整每天或每周的邀请频率。关闭 Persome 后，两个入口都会停止寻找新线索。'))
  page.append(h('br'))

  const ta = autosize(h('textarea', { placeholder: onlineDemo ? '粘贴一段虚构资料，例如一则退货处理记录' : '粘贴一段工作笔记、复盘文档、项目总结……也可以选择一个 .md / .txt 文件', rows: '4', 'aria-label': '粘贴资料' }))
  const file = h('input', { type: 'file', accept: '.md,.txt,text/plain,text/markdown', 'aria-label': '选择文件', hidden: true })
  let name = '粘贴的文字'
  file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = ''
    if (!f) return
    if (f.size > 32768) { toast('文件超过 32 KB，请先截取相关段落', 'error'); return }
    ta.value = await f.text(); name = f.name; ta.dispatchEvent(new Event('input'))
    toast('已在浏览器读取「' + f.name + '」，还没有上传')
  })
  const results = h('div')
  const scan = btn('找出其中的判断', async () => {
    if (!s.memory.files) { toast('「导入的文件与文字」已关闭，请先在上方打开', 'error'); return }
    const { candidates } = await api('scan', { text: ta.value })
    results.replaceChildren(candidates.length
      ? h('div', {}, h('p', { class: 'note' }, '我在资料里注意到这些像是「判断」的句子。选一句，我们聊聊它背后的经历：'), h('br'),
        h('div', { class: 'list' }, candidates.map(c => h('button', { class: 'item', type: 'button', onclick: () => begin({ type: 'material', excerpt: c, name }) },
          h('div', { class: 'grow' }, h('div', {}, '「' + c + '」')), h('span', { class: 'text' }, '聊这句'), h('span', { class: 'chev' }, svg('chev'))))))
      : h('p', { class: 'note' }, '没有找到明显的判断句。可以直接去「能力提炼」和 AI 聊。'))
  }, { kind: 'primary', small: true })
  page.append(section('从资料中发现', null,
    h('div', { class: 'panel' },
      h('p', { class: 'note' }, onlineDemo ? '点击「找出其中的判断」会把全部文字发送到演示服务器。请勿粘贴真实资料。' : '资料只在本机读取，用本机规则识别其中的判断句，不会上传，也不会调用任何模型。'),
      h('label', { class: 'field' }, ta),
      h('div', { class: 'row-actions' }, scan, !onlineDemo && h('label', { class: 'btn small' }, '选择文件', file)),
      results)))
  return page
}

// ───── 我的经验：每一次采访、每一份 Agent 提交的经验 ─────
const ORIGIN = { open: '首页开场', discovery: 'AI 的发现', 'agent-draft': 'Agent 提交的经验', memory: '记忆笔记', material: '导入的资料', topic: '话题' }
export async function experience() {
  const [ivs, agent] = await Promise.all([api('interviews'), api('agent-drafts')])
  const page = subPage('intel', 'experience', { lead: onlineDemo ? '演示采访记录暂存在服务器上，服务休眠或重启后可能清空。' : '你讲过的每一段经历都保存在这里。采访记录是能力的出处，随时可以回看。' })
  page.append(section('采访记录', h('a', { href: '#/intel/extract' }, '聊一段新的经验'),
    ivs.length ? h('div', { class: 'list' }, ivs.map(i => interviewRow(i, ORIGIN[i.origin?.type])))
      : h('div', { class: 'list' }, empty('还没有采访记录', '和 AI 聊一次你最近做过的一个判断，通常 5 分钟。', btn('开始聊', () => { location.hash = '#/intel/extract' }, { kind: 'primary' })))))

  if (onlineDemo && !agent.drafts?.length) return page
  const agentBody = agent.disabled
    ? h('p', { class: 'note' }, 'Agent 草稿已关闭。', h('a', { href: '#/intel/memory' }, '管理记忆来源'))
    : !agent.online
    ? h('div', { class: 'list' }, h('div', { class: 'item' }, h('span', { class: 'dot off' }), h('div', { class: 'grow' }, h('div', { class: 'sub' }, (agent.reason || '草稿箱未运行') + '。运行 npm run dev 后，Agent 提交的经验会出现在这里。'))))
    : agent.drafts.length
      ? h('div', { class: 'list' }, agent.drafts.map(d => h('div', { class: 'item' },
        h('span', { class: 'icon' }, svg('agent')),
        h('div', { class: 'grow' }, h('div', { class: 'title' }, d.title, !onlineDemo && d.template ? h('span', { class: 'chip live' }, '可在交易台试跑') : null),
          h('div', { class: 'sub' }, d.source + ' · ' + when(d.created) + ' · ' + d.steps.length + ' 条步骤 · ' + d.examples + ' 个案例')),
        btn('补充采访', () => begin({ type: 'agent-draft', draftId: d.draftId }), { small: true }))))
      : h('div', { class: 'list' }, h('div', { class: 'empty' }, h('p', {}, '还没有 Agent 提交的经验。'), h('p', { class: 'note' }, h('a', { href: '#/me/agent' }, '查看接入方式'))))
  page.append(section(onlineDemo ? '示例经验' : 'Personal Agent 提交的经验', !onlineDemo && agent.online ? h('a', { href: '#', onclick: openInbox }, '打开草稿箱') : null,
    h('p', { class: 'note' }, onlineDemo ? '选择一份虚构的示例草稿，补充一次采访。' : '你常用的 AI 助手可以在征得你同意后，把经验摘要提交到 Praxis。补充一次简短采访，资料里已有的内容不会重复问。'), h('br'), agentBody))
  return page
}

// ───── 能力提炼：AI 主动采访 ─────
export async function extract() {
  const [found, ivs, s] = await Promise.all([api('discoveries'), api('interviews'), onlineDemo ? null : api('settings')])
  const page = subPage('intel', 'extract', { lead: 'AI 像一位研究员那样采访你：一次只问一个问题，说不清的地方换个角度帮你回忆，最后由你确认。' })
  page.append(starter({ question: '想聊哪一段经验？从一件具体的事说起就好。', placeholder: '比如：上个月我说服团队先不做那个大客户要的功能，因为……' }))

  const ongoing = ivs.filter(i => ['active', 'paused', 'review'].includes(i.status))
  if (ongoing.length) page.append(section('进行中的采访', null, h('div', { class: 'list' }, ongoing.map(i => interviewRow(i)))))

  const pending = found.filter(d => d.status !== 'started')
  if (!onlineDemo) page.append(personalPanel({ enabled: s.memory.persome, daily: s.interview.daily }, { manage: true }))
  page.append(section('体验示例采访', null,
    h('p', { class: 'note' }, '以下问题来自示例库。点「聊一聊」后会保存普通采访记录。'), h('br'),
    pending.length ? h('div', { class: 'stack' }, pending.map(d => [discoveryCard(d, { onChange: reload }), h('br')])) : h('div', { class: 'list' }, h('div', { class: 'empty' }, h('p', {}, '暂时没有新的发现。'))),
    !onlineDemo && more('如何使用真实记忆？', h('p', {}, '在「我的记忆」里启用 Persome。带有 Persome 标注的邀请只会在确认后提交脱敏摘要。'), h('p', {}, h('a', { href: '#/intel/memory' }, '管理记忆来源')))))

  page.append(section('其他方式', null, h('div', { class: 'list' },
    topicRow(),
    !onlineDemo && h('a', { class: 'item', href: '#/me/agent' }, h('span', { class: 'icon' }, svg('agent')), h('div', { class: 'grow' }, h('div', { class: 'title' }, '在你常用的 AI 里接受采访'), h('div', { class: 'sub' }, '给 Personal Agent 加载 praxis-interview Skill，它会用与这里完全相同的方式采访你。')), h('span', { class: 'chev' }, svg('chev'))))))
  return page
}

export function topicRow() {
  return h('button', { class: 'item', type: 'button', onclick: () => dialog(close => {
    const input = h('input', { type: 'text', maxlength: '60', placeholder: '比如：怎么判断一个候选人适不适合团队' })
    setTimeout(() => input.focus(), 30)
    return h('div', { class: 'dlg' }, h('h2', {}, '想整理哪方面的经验？'), h('p', { class: 'muted' }, '用一句话写下话题，我们从一次具体的经历聊起。'),
      h('label', { class: 'field' }, input),
      h('footer', {}, btn('取消', () => close(), { kind: 'quiet' }), btn('开始', async () => { if (input.value.trim()) { close(); await begin({ type: 'topic', title: input.value.trim() }) } }, { kind: 'primary' })))
  }) }, h('span', { class: 'icon' }, svg('plus')), h('div', { class: 'grow' }, h('div', { class: 'title' }, '从一个话题开始'), h('div', { class: 'sub' }, '写下一个话题，AI 从一次具体的经历问起。')), h('span', { class: 'chev' }, svg('chev')))
}

// ───── 能力校准：确认 AI 的理解，再用新场景检验 ─────
export async function calibrate() {
  const caps = await api('capabilities')
  const page = subPage('intel', 'calibrate', { lead: '一次采访得到的只是候选能力。由你确认，并在没见过的新场景里与你本人的判断一致至少 2 次，它才算「已验证」。' })
  const groups = [
    ['等你确认', caps.filter(c => c.status === 'candidate'), '确认 AI 的理解', c => '#/capability/' + c.id],
    ['正在校准', caps.filter(c => ['confirmed', 'calibrating'].includes(c.status)), '校准', c => '#/capability/' + c.id + '/calibrate'],
    ['已验证', caps.filter(c => ['verified', 'published'].includes(c.status)), '再校准一次', c => '#/capability/' + c.id + '/calibrate']
  ]
  if (!caps.length) {
    page.append(h('div', { class: 'list' }, empty('还没有需要校准的能力', '先在「能力提炼」里和 AI 聊一次。', btn('去能力提炼', () => { location.hash = '#/intel/extract' }, { kind: 'primary' }))))
    return page
  }
  for (const [title, list, action, href] of groups) {
    if (!list.length) continue
    page.append(section(title + ' ' + list.length, null, h('div', { class: 'list' }, list.map(c => {
      const k = c.check
      const progress = c.status === 'candidate' ? (k.canConfirm ? '关键环节已齐全，读一遍再确认' : k.reasons[0])
        : '与本人判断一致 ' + k.matched + ' / 2 次' + (k.open ? ' · ' + k.open + ' 个差异待处理' : '') + ' · ' + c.validations.length + ' 次校准'
      return h('div', { class: 'item' },
        h('div', { class: 'grow' }, h('div', { class: 'title' }, h('a', { href: '#/capability/' + c.id }, c.name), chip(c.status)), h('div', { class: 'sub' }, progress)),
        h('div', { class: 'meta' }, when(c.updatedAt)),
        h('a', { class: 'btn small' + (c.status === 'verified' || c.status === 'published' ? '' : ' primary'), href: href(c) }, action))
    }))))
  }
  page.append(h('p', { class: 'note' }, '校准时，AI 给出一个新情况和按这项能力的推演（目前是规则生成的示例推演），由你判断是否符合你的做法。不一致的地方可以补充为例外情况。'))
  return page
}
