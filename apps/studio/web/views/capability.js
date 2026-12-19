import { onlineDemo, scopeOptions } from '../demo.js'
import { h, btn, svg, sample, prov, chip, toast, autosize, confirmBox, dialog, when, more, META, money, simulated, closed } from '../ui.js'
import { api } from '../api.js'
import { publishDialog } from './exchange.js'
import { backup } from './experience.js'
import { passportPanel } from './parts.js'
import { skillEntry } from './skills.js'
import { selectSale } from './skill-sale.js'

const FIELDS = [
  ['scenario', '适用场景'], ['signals', '关键信号'], ['logic', '决策逻辑'], ['basis', '判断依据'],
  ['steps', '执行步骤'], ['exceptions', '例外情况']
]
const LIST = new Set(['signals', 'logic', 'steps', 'exceptions'])
const LABEL = Object.fromEntries([...FIELDS, ['name', '能力名称'], ['description', '能力描述'], ['cases', '真实案例'], ['results', '实际结果']])
const STAGES = ['candidate', 'confirmed', 'calibrating', 'verified', 'published']
const STATUS_NOTE = {
  candidate: '来自一次采访，等待你确认 AI 的理解是否准确。',
  confirmed: '你确认了 AI 的理解。用新场景校准后，它会更可靠。',
  calibrating: '正在用新场景检验。至少两个新场景与你的判断一致，且没有未处理的差异，就会变为已验证。',
  verified: onlineDemo ? '已在新场景中与你的判断一致。可以继续自己使用或授权模拟出售。' : '已在新场景中与你本人的判断一致。可以决定是否分享或授权出售。',
  published: '已按授权范围进入分享或出售流程。'
}

export function asPrompt(c) {
  const list = (t, xs) => xs?.length ? '\n## ' + t + '\n' + xs.map(x => '- ' + x).join('\n') + '\n' : ''
  const one = (t, x) => x ? '\n## ' + t + '\n' + x + '\n' : ''
  return '# ' + c.name + '\n\n' + c.description + '\n' + one('适用场景', c.scenario) + list('关键信号', c.signals) + list('决策逻辑', c.logic) +
    one('判断依据', c.basis) + list('执行步骤', c.steps) + list('例外情况', c.exceptions) +
    '\n请按以上方式帮我分析接下来的问题。遇到例外情况时先提醒我；信息不足时先问我，不要替我补充没有提到的判断。\n'
}

export default async function capability(id, action) {
  const c = await api('capabilities/' + id)
  const reload = () => window.dispatchEvent(new Event('praxis:refresh'))
  const page = h('div', { class: 'page wide', 'data-title': c.name })
  const live = c.status === 'published' && c.listing
  page.append(h('a', { class: 'crumb', href: live ? '#/mine/published' : '#/intel/calibrate' }, svg('back'), live ? '已发布能力' : '能力校准'))

  // ───── 字段（可逐项修改） ─────
  function field(key, label) {
    const value = c[key], has = Array.isArray(value) ? value.length : !!value
    const wrap = h('div', { class: 'f', id: 'cap-' + key })
    const show = () => wrap.replaceChildren(
      h('header', {}, h('h4', {}, label), h('div', { class: 'tools' }, has ? prov(c.provenance?.[key]) : null, btn('', edit, { kind: 'quiet', small: true, icon: 'edit', title: '修改' + label }))),
      !has ? h('p', { class: 'missing' }, '还没有内容。点右侧的笔可以直接补充。') : Array.isArray(value) ? h('ul', {}, value.map(v => h('li', {}, v))) : h('p', {}, value))
    const edit = () => {
      const ta = autosize(h('textarea', { value: Array.isArray(value) ? value.join('\n') : value || '', 'aria-label': label, placeholder: LIST.has(key) ? '每行一条' : '' }))
      wrap.replaceChildren(h('header', {}, h('h4', {}, label)), ta, h('p', { class: 'note' }, '保存后生成新修订，旧校准移入历史。' + (c.skill?.state === 'active' ? '现有个人 Skill 会停用，需要重新生成。' : '')),
        h('div', { class: 'row-actions' },
          btn('保存', async () => { await api('capabilities/' + id + '/edit', { field: key, value: LIST.has(key) ? ta.value.split('\n') : ta.value, contentRevision: c.contentRevision }); toast('已保存为新版本'); reload() }, { kind: 'primary', small: true }),
          btn('取消', show, { kind: 'quiet', small: true })))
      ta.focus()
    }
    show()
    return wrap
  }

  const stage = STAGES.indexOf(c.status)
  const doc = h('article', { class: 'doc' },
    h('div', { class: 'titleline' }, h('div', { class: 'row-actions' }, chip(c.status), h('span', { class: 'chip' }, META.scope[c.scope])),
      btn('复制为提示词', async () => { await navigator.clipboard.writeText(asPrompt(c)); toast('已复制。粘贴到任何 AI 对话里，它就会按你的方式判断') }, { kind: 'quiet', small: true, icon: 'copy' })),
    h('h1', {}, c.name),
    h('p', { class: 'desc' }, c.description),
    h('div', { class: 'row-actions' }, prov(c.provenance?.name), btn('修改名称和描述', () => editHeader(), { kind: 'quiet', small: true })),
    h('div', { class: 'lifecycle', 'aria-hidden': 'true' }, STAGES.map((s, i) => h('span', { class: i <= stage ? 'on' : '' }))),
    h('div', { class: 'lifecycle-labels' }, STAGES.map((s, i) => i === stage ? h('b', {}, META.status[s]) : h('span', {}, META.status[s]))),
    h('p', { class: 'note' }, STATUS_NOTE[c.status]),
    await skillEntry(c),
    nextStep(),
    h('div', { class: 'fields' },
      FIELDS.map(([k, l]) => field(k, l)),
      casesBlock()),
    tabs())
  page.append(h('div', { class: 'detail' }, doc, rail()))
  // 从「能力校准」「授权管理」跳转过来时，直接打开对应的对话框。
  if (action === 'calibrate' && c.status !== 'candidate') setTimeout(calibrate, 60)
  if (action === 'publish' && c.scope === 'sale' && c.check.canSell && !live) setTimeout(submit, 60)
  if (action) history.replaceState(null, '', '#/capability/' + id)
  return page

  function editHeader() {
    return dialog(close => {
      const name = h('input', { type: 'text', value: c.name, maxlength: '80' })
      const desc = autosize(h('textarea', { value: c.description }))
      return h('div', { class: 'dlg' }, h('h2', {}, '名称和描述'), h('p', { class: 'muted' }, '用别人一看就懂的话描述：这项能力能帮谁解决什么问题。'),
        h('label', { class: 'field' }, h('span', {}, '能力名称'), name), h('label', { class: 'field' }, h('span', {}, '能力描述'), desc),
        h('footer', {}, btn('取消', () => close(), { kind: 'quiet' }), btn('保存', async () => {
          let contentRevision = c.contentRevision
          if (name.value.trim() !== c.name) contentRevision = (await api('capabilities/' + id + '/edit', { field: 'name', value: name.value, contentRevision })).contentRevision
          if (desc.value.trim() !== c.description) await api('capabilities/' + id + '/edit', { field: 'description', value: desc.value, contentRevision })
          close(); reload()
        }, { kind: 'primary' })))
    })
  }

  function nextStep() {
    const k = c.check
    if (c.status === 'candidate') {
      return h('div', { class: 'callout warm' }, h('div', {}, h('b', {}, '下一步：确认 AI 的理解'), h('p', {}, k.canConfirm ? '读一遍下面的内容。不准确的地方直接修改，然后确认。' : k.reasons[0])),
        btn('内容准确，确认', async () => { await api('capabilities/' + id + '/confirm', { contentRevision: c.contentRevision }); toast('已确认'); reload() }, { kind: 'primary', disabled: !k.canConfirm }))
    }
    if (['confirmed', 'calibrating'].includes(c.status) || (c.status === 'published' && !k.verified)) {
      return h('div', { class: 'callout cap-calibration' }, h('div', {}, h('b', {}, '用新场景校准'), h('p', {}, '示例推演已一致 ' + k.matched + ' / 2 次' + (k.open ? '，还有 ' + k.open + ' 个差异待处理' : '') + '。')),
        btn('开始校准', calibrate, { kind: c.skill ? '' : 'primary' }))
    }
    if (c.status === 'verified' && c.scope === 'sale') {
      return h('div', { class: 'callout' }, h('div', {}, h('b', {}, '下一步：定价并发布到能力市场'), h('p', {}, '发布后，其他人可以按次购买；你在订单中心交付，买家签收后收益进入钱包。')),
        btn('定价并发布', submit, { kind: 'primary' }))
    }
    if (c.status === 'verified') {
      return h('div', { class: 'callout' }, h('div', {}, h('b', {}, '下一步：决定如何使用'), h('p', {}, onlineDemo ? '在授权范围里选择仅自己使用或授权出售。' : '这项能力已经过校准。可以只自己用，也可以分享、开放调用或授权出售。')),
        btn('再校准一次', calibrate, { small: true }))
    }
    if (live) {
      return h('div', { class: 'callout' }, h('div', {}, h('b', {}, '已发布到能力市场 · 每次 ' + money(c.listing.price)), h('p', {}, '有人购买后，会出现在订单中心的「我出售的」。')),
        h('div', { class: 'row-actions' }, h('a', { class: 'btn small', href: '#/market/item/cap-' + c.id }, '市场页'), h('a', { class: 'btn small quiet', href: '#/orders/sold' }, '我出售的')))
    }
    return null
  }

  function casesBlock() {
    const wrap = h('div', { class: 'f' })
    const form = () => {
      const t = autosize(h('textarea', { placeholder: onlineDemo ? '虚构一个情境，写下你的判断' : '发生了什么？你当时怎么判断的？' }))
      const r = autosize(h('textarea', { placeholder: onlineDemo ? '虚构案例的结果怎样？' : '结果怎样？（只写已经发生的）' }))
      wrap.append(h('div', {}, h('label', { class: 'field' }, h('span', {}, '经历'), t), h('label', { class: 'field' }, h('span', {}, '结果'), r),
        h('div', { class: 'row-actions' }, btn('保存案例', async () => { await api('capabilities/' + id + '/case', { text: t.value, result: r.value, contentRevision: c.contentRevision }); toast('已补充'); reload() }, { kind: 'primary', small: true }))))
      t.focus()
    }
    wrap.append(h('header', {}, h('h4', {}, onlineDemo ? '演示案例' : '真实案例'), h('div', { class: 'tools' }, c.cases?.length ? prov(c.provenance?.cases) : null, btn('补充案例', () => form(), { kind: 'quiet', small: true, icon: 'plus' }))),
      ...(c.cases?.length ? c.cases.map(x => h('div', { class: 'case' }, h('p', {}, x.text), x.result ? h('p', { class: 'res' }, '结果 · ' + x.result) : null)) : [h('p', { class: 'missing' }, '还没有案例。')]))
    return wrap
  }

  function tabs() {
    const box = h('div')
    const views = {
      validations: () => c.validations.length ? c.validations.map((v, i) => h('div', { class: 'valid' },
        h('div', { class: 'row-actions' }, h('span', { class: 'verdict ' + (v.match ? 'ok' : 'no') }, v.match ? '与本人判断一致' : '与本人判断不一致'), h('span', { class: 'faint' }, when(v.at)), v.resolved ? h('span', { class: 'chip' }, '已处理') : null),
        h('p', {}, (v.evidence === 'sample' ? '示例题 · ' : '手写反馈 · ') + v.scenario),
        h('p', { class: 'muted' }, '推演：' + v.prediction),
        v.own ? h('p', {}, '你的判断：' + v.own) : null,
        !v.match && !v.resolved ? h('div', { class: 'row-actions' },
          btn('补充为例外情况', async () => { await api('capabilities/' + id + '/resolve', { index: i, validationId: v.id, asException: true }); toast('已补充到例外情况，请重新校准'); reload() }, { small: true }),
          btn('保留原规则', async () => { await api('capabilities/' + id + '/resolve', { index: i, validationId: v.id, asException: false }); reload() }, { kind: 'quiet', small: true })) : null))
        : [h('p', { class: 'muted' }, '还没有校准记录。确认能力之后，用新场景检验它是否真的符合你的做法。')],
      versions: () => [h('ul', { class: 'timeline' }, [...c.versions].reverse().map(v => h('li', {}, h('b', {}, 'v' + v.v + '　'), v.note, h('small', {}, new Date(v.at).toLocaleString('zh-CN')),
        v.change ? h('div', { class: 'diff' }, h('del', {}, [].concat(v.change.before || '（空）').join('；')), ' → ', h('ins', {}, [].concat(v.change.after || '（空）').join('；'))) : null)))],
      sources: () => [h('ul', { class: 'timeline' }, c.sources.map(s => h('li', {}, s.label, s.sample ? [' ', sample()] : null, s.at ? h('small', {}, new Date(s.at).toLocaleString('zh-CN')) : null,
        s.type === 'interview' ? h('div', {}, h('a', { href: '#/interview/' + s.ref, onclick: e => { e.preventDefault(); showTranscript(s.ref) } }, '回看采访记录')) : null))),
        h('p', { class: 'note' }, '出处：', ['self', 'guided', 'source', 'inferred'].map(p => [prov(p), '　']))]
    }
    const labels = { validations: '校准记录 ' + c.validations.length, versions: '成长记录 v' + c.versions.at(-1).v, sources: '经验来源' }
    if (c.validationHistory?.length) {
      labels.history = '历史校准'
      views.history = () => [h('p', { class: 'note' }, '这些记录仅供回顾，不计入当前修订。'),
        ...c.validationHistory.slice().reverse().map(group => more((group.revision ? '内容修订 ' + group.revision : '早期记录') + ' · v' + group.version + ' · ' + group.validations.length + ' 次',
          group.validations.map(v => h('div', { class: 'valid' }, h('b', {}, v.match ? '一致' : '不一致'), h('p', {}, v.scenario), h('p', { class: 'muted' }, v.prediction), v.own && h('p', {}, v.own)))))]
    }
    const bar = h('div', { class: 'tabs', role: 'tablist' })
    const pick = k => {
      bar.replaceChildren(...Object.entries(labels).map(([key, l]) => h('button', { role: 'tab', 'aria-selected': String(key === k), onclick: () => pick(key) }, l)))
      box.replaceChildren(...views[k]())
    }
    pick('validations')
    return h('div', {}, bar, box)
  }

  async function showTranscript(ivId) {
    const iv = await api('interviews/' + ivId)
    dialog(close => h('div', { class: 'dlg' }, h('h2', {}, '采访记录'), h('p', { class: 'muted' }, iv.topic.title),
      h('div', { class: 'fields' }, iv.turns.filter(t => t.kind !== 'summary').map(t => h('p', {}, h('b', {}, t.role === 'ai' ? 'AI　' : '你　'), t.text))),
      h('footer', {}, btn('关闭', () => close(), { kind: 'primary' }))))
  }

  async function calibrate() {
    const next = await api('capabilities/' + id + '/scenario')
    await dialog(close => {
      const sc = autosize(h('textarea', { value: next.scenario || '', maxlength: 400, placeholder: '描述一个这项能力没有见过的新情况' }))
      const own = autosize(h('textarea', { placeholder: '你本人会怎么判断？哪里和推演不同？', hidden: true, maxlength: 400 }))
      let verdict = null, active = next
      const prediction = h('p', { 'aria-live': 'polite' }, next.prediction || '先写一个场景。')
      const type = h('small', { class: 'muted' })
      const pick = v => { verdict = v; own.hidden = v !== 'differ'; yes.setAttribute('aria-pressed', String(v === 'match')); no.setAttribute('aria-pressed', String(v === 'differ')); go.disabled = false; if (v === 'differ') own.focus() }
      const yes = h('button', { type: 'button', class: 'opt radio', 'aria-pressed': 'false', onclick: () => pick('match') }, h('span', { class: 'box' }), h('span', {}, '一致，我也会这样判断'))
      const no = h('button', { type: 'button', class: 'opt radio', 'aria-pressed': 'false', onclick: () => pick('differ') }, h('span', { class: 'box' }), h('span', {}, '不一致，我会有不同的做法'))
      const go = btn('记录校准结果', async () => {
        const r = await api('capabilities/' + id + '/calibrate', { scenario: sc.value, ticket: active.ticket, verdict, own: verdict === 'differ' ? own.value : '' })
        close(); toast(r.status === 'verified' ? '已通过校准，这项能力现在是「已验证」' : '已记录'); reload()
      }, { kind: 'primary', disabled: true })
      const preview = btn('重新推演', async () => {
        const scenario = sc.value.trim()
        const result = await api('capabilities/' + id + '/scenario', { scenario, contentRevision: c.contentRevision })
        if (sc.value.trim() === scenario) present(result)
      }, { small: true })
      function present(result) {
        active = result
        verdict = null
        go.disabled = true
        for (const b of [yes, no]) { b.setAttribute('aria-pressed', 'false'); b.disabled = !active.ticket }
        own.hidden = true
        own.value = ''
        prediction.textContent = active.prediction || '场景已变化，请先重新推演。'
        type.textContent = active.sample ? '这道系统示例题可计入校准。' : '自填场景只记录反馈，不能累计一致次数。'
        preview.hidden = !!active.ticket
        preview.disabled = !sc.value.trim()
      }
      sc.addEventListener('input', () => present({}))
      present(next)
      return h('div', { class: 'dlg' }, h('h2', {}, '用一个新场景校准'),
        h('p', { class: 'muted' }, (onlineDemo ? '演示服务器按能力摘要生成示例推演，请对照自己的判断。' : '本机按能力摘要生成示例推演，供你对照自己的判断。') + (c.skill?.state === 'active' ? '记录分歧会停用现有个人 Skill。' : '')),
        h('label', { class: 'field' }, h('span', {}, '新场景'), sc),
        h('div', { class: 'row-actions' }, type, preview),
        h('div', { class: 'predict' }, h('b', {}, '按这项能力的推演　'), sample('示例推演'), prediction),
        h('p', {}, h('b', {}, '你本人会怎么判断？')),
        h('div', { class: 'options' }, yes, no), own,
        h('footer', {}, btn('取消', () => close(), { kind: 'quiet' }), go))
    })
  }

  async function openLink(target) {
    const { url } = await api('links/' + target, {})
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  function rail() {
    const k = c.check
    const scopes = scopeOptions.map(([s, label]) => {
      const blocked = s === 'sale' && !k.canSell && c.scope !== 'sale'
      return h('button', { type: 'button', 'aria-pressed': String(c.scope === s), disabled: blocked || c.status === 'published',
        onclick: async () => {
          if (s === 'sale' && !await selectSale(c)) return
          await api('capabilities/' + id + '/scope', { scope: s, contentRevision: c.contentRevision, grantEpoch: c.grantEpoch })
          toast('授权范围已更新')
          reload()
        } },
        h('b', {}, label), h('span', {}, { private: '只有你能看到和使用。默认选项。', shared: '对方可以阅读，不能转售。', callable: '你授权的 Agent 可以按次调用。', sale: '其他人可以按次购买使用，你获得收益。' }[s]))
    })
    const panels = [
      h('div', { class: 'panel' }, h('h4', {}, '授权范围'), h('div', { class: 'scope' }, scopes),
        !k.canSell && c.status !== 'published' ? more('为什么还不能授权出售？', h('ul', {}, k.reasons.map(r => h('li', {}, r)))) : null),
      h('div', { class: 'panel' }, h('h4', {}, '自己使用'), h('p', { class: 'note' }, '复制成提示词，粘贴到你常用的 AI 里，它会按你的方式帮你判断。'), h('br'),
        btn('复制为提示词', async () => { await navigator.clipboard.writeText(asPrompt(c)); toast('已复制') }, { small: true, icon: 'copy' }))
    ]
    if (['shared', 'callable'].includes(c.scope)) {
      panels.push(h('div', { class: 'panel' }, h('h4', {}, META.scope[c.scope], ' ', sample('原型')), h('p', { class: 'note' }, '已记录你的授权意向。分享链接与 Agent 调用通道正在建设中，开通前不会有任何人看到这项能力。')))
    }
    if (c.scope === 'sale' || c.listing) {
      const steps = [
        ['定价', !!c.listing, c.listing ? '每次 ' + money(c.listing.price) : '按次收费，0.01–10.00 测试 MEC'],
        ['摘要提交到草稿箱留档', !!c.publish?.draftId, onlineDemo ? '经你确认的摘要将暂存在演示服务器的私有草稿箱。' : '通过与 Personal Agent 相同的 MCP 接口提交脱敏摘要，只在本机。'],
        ['出现在能力市场', !!live, live && !c.listing.shared ? '旧版本仅本人可见，下架后重新发布即可共享。' : onlineDemo ? '其他演示账号可以按次购买，按你授权的方式交付。' : '同机账号可按次购买，按你授权的方式交付。']
      ]
      if (c.passport) panels.push(passportPanel(c.passport, { extra: [['价格', money(c.listing.price)]] }))
      panels.push(h('div', { class: 'panel' }, h('h4', {}, '发布到市场 ', simulated()),
        h('ul', { class: 'timeline' }, steps.map(([t, ok, n]) => h('li', {}, h('b', {}, (ok ? '✓ ' : '') + t), h('small', {}, n))),
          h('li', {}, h('b', {}, '独立评审 '), closed(), h('small', {}, '评审需要评审资格认证，暂未开放。'))),
        live ? h('div', { class: 'row-actions' }, h('a', { class: 'btn small', href: '#/mine/access' }, '调价或下架'), !onlineDemo && btn('打开草稿箱', () => openLink('inbox'), { small: true, kind: 'quiet', icon: 'out' }))
          : btn('定价并发布', submit, { kind: 'primary', small: true, disabled: !k.canSell })))
    }
    panels.push(h('div', { class: 'row-actions' }, backup(c), btn('删除这项能力', async () => {
      if (!await confirmBox('删除「' + c.name + '」？', onlineDemo ? '将从演示账号中删除能力、校准与版本记录，无法恢复。已提交的草稿和已有订单不受影响。' : '能力、校准与版本记录会从这台电脑上删除，无法恢复。已提交到草稿箱的内容和已有订单不受影响。', { ok: '删除', danger: true })) return
      await api('capabilities/' + id + '/delete', { confirmed: true, revision: c.versions.at(-1).v }); toast('已删除'); location.hash = '#/mine/published'
    }, { kind: 'quiet danger', small: true })))
    return h('aside', { class: 'rail' }, panels)
  }

  function submit() { return publishDialog(c) }
}
