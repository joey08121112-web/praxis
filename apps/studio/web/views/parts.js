import { onlineDemo } from '../demo.js'
import { h, btn, svg, sample, chip, META, toast, when, autosize, money } from '../ui.js'
import { api } from '../api.js'

export async function begin(from) {
  const iv = await api('interviews', from)
  location.hash = '#/interview/' + iv.id
}

export function discoveryCard(d, { onChange, compact } = {}) {
  const act = action => async () => {
    await api('discoveries/' + d.id, { action })
    toast(action === 'snooze' ? '好的，明天再提醒你' : action === 'dismiss' ? '已忽略，这类话题会少出现' : '已恢复')
    onChange?.()
  }
  const snoozed = d.status === 'snoozed', started = d.status === 'started'
  return h('article', { class: 'discovery' },
    h('div', { class: 'kicker' }, h('span', { class: 'bulb' }, svg('spark')), d.headline, h('span', { class: 'faint' }, '· ' + (META.mode[d.mode] || '')), d.sample ? sample('示例观察') : null),
    h('p', { class: 'body' }, d.body),
    h('h3', {}, d.ask),
    d.value ? h('p', { class: 'value' }, d.value) : null,
    !compact && d.evidence?.length ? h('ul', { class: 'evidence', 'aria-label': '依据' }, d.evidence.map(e => h('li', {}, h('b', {}, e.label), e.text))) : null,
    h('div', { class: 'row-actions' },
      started && d.interviewId
        ? btn('继续这次采访', () => { location.hash = '#/interview/' + d.interviewId }, { kind: 'primary' })
        : btn('聊一聊', () => begin({ type: 'discovery', id: d.id }), { kind: 'primary', icon: 'chat' }),
      snoozed ? h('span', { class: 'note' }, '已设为稍后提醒') : (!started ? btn('稍后提醒', act('snooze'), { kind: 'quiet' }) : null),
      !started ? (snoozed ? btn('现在恢复', act('restore'), { kind: 'quiet' }) : btn('忽略', act('dismiss'), { kind: 'quiet' })) : null))
}

export function capRow(c) {
  const meta = [c.cases?.length ? c.cases.length + ' 个案例' : null, c.validations?.length ? c.validations.length + ' 次校准' : null, 'v' + c.versions.at(-1).v].filter(Boolean).join(' · ')
  return h('a', { class: 'item', href: '#/capability/' + c.id },
    h('div', { class: 'grow' },
      h('div', { class: 'title' }, c.name, chip(c.status), c.scope !== 'private' ? h('span', { class: 'chip' }, META.scope[c.scope]) : null),
      h('div', { class: 'sub' }, c.description)),
    h('div', { class: 'meta' }, meta, h('br'), when(c.updatedAt)),
    h('span', { class: 'chev' }, svg('chev')))
}

export function interviewRow(i, origin) {
  const done = i.status === 'done'
  const label = { active: '进行中', paused: '已暂停', review: '等待你确认', done: '已整理成能力' }[i.status] || i.status
  return h('a', { class: 'item', href: done && i.capabilityId ? '#/capability/' + i.capabilityId : '#/interview/' + i.id },
    h('span', { class: 'icon' }, svg('chat')),
    h('div', { class: 'grow' },
      h('div', { class: 'title' }, i.title, h('span', { class: 'chip ' + (i.status === 'review' ? 'candidate' : done ? 'confirmed' : '') }, label)),
      h('div', { class: 'sub' }, [origin, '已整理 ' + i.filled + ' / ' + i.total + ' 个环节', i.answered + ' 次回答'].filter(Boolean).join(' · '))),
    h('div', { class: 'meta' }, when(i.updatedAt)),
    h('span', { class: 'chev' }, svg('chev')))
}

// 首页与发现页共用的「从一次对话开始」。
export function starter({ question = '最近一次让你觉得「这件事我有把握」的判断，是什么事？', placeholder = '比如：上周我拦下了一个看起来很完整的开发方案，因为……' } = {}) {
  if (onlineDemo) {
    question = '用一个虚构案例试试。你当时做了什么判断？'
    placeholder = '例如，顾客想退一件 80 元的商品。我先核对凭证，再判断能否快速处理。'
  }
  const ta = autosize(h('textarea', { placeholder, 'aria-label': question, maxlength: '2000' }))
  const go = btn('开始聊', async () => {
    const text = ta.value.trim()
    if (!text) { ta.focus(); toast('先用一句话说说这件事'); return }
    await begin({ type: 'open', opening: text })
  }, { kind: 'primary' })
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go.click() })
  return h('div', { class: 'starter' },
    h('div', { class: 'q' }, h('span', { class: 'ava' }, 'P'), h('span', {}, question)),
    ta,
    h('footer', {}, h('small', { class: 'muted' }, onlineDemo ? '仅用虚构情节 · 采访记录暂存在服务器上，可随时暂停' : '普通采访 · 约 5 分钟 · 开始后会在本机保存采访记录，可随时暂停'), go))
}

// 校准一致度：例如 5/6，用小格子表示。
export function score(matched = 0, checks = 0) {
  const n = Math.max(checks, matched, 1)
  return h('span', { class: 'score', title: '在 ' + checks + ' 个新场景中与作者本人判断一致 ' + matched + ' 次' },
    h('i', {}, Array.from({ length: Math.min(n, 8) }, (_, k) => h('em', { class: k < matched ? '' : 'off' }))), matched + '/' + checks)
}

// 能力凭证卡（市场、首页推荐共用）：上半部是能力本身，虚线以下是交易与可信信息。
export function itemCard(x) {
  const pp = x.passport || {}
  return h('a', { class: 'pp', href: '#/market/item/' + x.id },
    h('div', { class: 'top' },
      h('div', { class: 'meta' }, x.mine ? h('span', { class: 'chip published' }, '你发布的') : h('span', { class: 'chip' }, x.shared && x.execution !== 'manual' ? 'Agent 交付' : x.domain), x.sample ? sample() : null, h('span', {}, '· v' + (pp.version || 1))),
      h('h3', {}, x.title),
      h('p', { class: 'sub' }, x.problem)),
    h('div', { class: 'tear', 'aria-hidden': 'true' }),
    h('div', { class: 'foot' },
      h('span', { class: 'price' }, (x.price / 100).toFixed(2), h('small', {}, ' 测试 MEC / 次')),
      h('span', { class: 'hash', title: '能力凭证哈希 ' + (pp.hash || '') }, '#' + (pp.short || '')),
      h('div', { class: 'trust' },
        score(x.matched, x.checks),
        h('span', {}, svg('shield'), '托管'),
        h('span', {}, (x.calls || 0) + ' 次成交'))))
}

// 能力凭证面板：链上会记录的字段。状态如实显示「待上链」。
export function passportPanel(pp, { title = '能力凭证', extra = [] } = {}) {
  const copy = text => h('button', { class: 'copy', type: 'button', onclick: async () => { await navigator.clipboard.writeText(text); toast('已复制') } }, '复制')
  return h('div', { class: 'pp-panel' },
    h('h4', {}, title, h('small', {}, 'CAPABILITY PASSPORT')),
    h('dl', {},
      h('dt', {}, '凭证哈希'), h('dd', {}, pp.short, ' ', copy(pp.hash)),
      h('dt', {}, '版本'), h('dd', {}, 'v' + pp.version),
      h('dt', {}, '作者'), h('dd', {}, pp.author),
      h('dt', {}, '网络'), h('dd', {}, pp.chainName + ' · ' + pp.chain),
      ...extra.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]),
      h('dt', {}, '状态'), h('dd', {}, pp.status === 'sample' ? h('span', { class: 'state' }, '示例凭证') : h('span', { class: 'state' }, onlineDemo ? '模拟 · 未上链' : '待上链'))),
    h('p', {}, '下单时记录版本与条款摘要。共享商品另绑定作者私有版本的加盐摘要，不能据此判断建议质量。' + (onlineDemo ? '演示交易未广播到 ME。' : '本机交易未广播到 ME。')))
}
