import { onlineDemo } from '../demo.js'
import { h, btn, svg, sample, prov, chip, toast, autosize, confirmBox, more } from '../ui.js'
import { api } from '../api.js'

const NONE = '以上都不符合，我有其他考虑'
const caseLabel = onlineDemo ? '演示案例' : '真实案例'
const LAYER = { 2: '回到具体情境', 3: '换个对比的角度', 4: '如果条件变了', 5: '给你几个可能的方向' }
const FIELD_ORDER = [
  ['scenario', '适用场景'], ['signals', '关键信号'], ['logic', '决策逻辑'], ['basis', '判断依据'],
  ['steps', '执行步骤'], ['exceptions', '例外情况']
]
const LIST = new Set(['signals', 'logic', 'steps', 'exceptions'])
const wait = ms => new Promise(r => setTimeout(r, ms))
const cloudEngine = 'glm-5.3-flash'
const modelLabel = onlineDemo ? '智谱追问' : '本机 AI 追问'
function modelInfo(state) {
  if (!onlineDemo) return state.localAI
  if (state.cloudAI?.engine === cloudEngine && ['open', 'topic', 'discovery'].includes(state.origin?.type)) return state.cloudAI
}

export default async function interview(id) {
  let iv = await api('interviews/' + id)
  if (iv.status === 'done' && iv.capabilityId) { location.hash = '#/capability/' + iv.capabilityId; return h('div') }

  const root = h('div', { class: 'iv', 'data-title': '采访' })
  const side = h('aside', { class: 'iv-side', 'aria-label': '正在整理的经验' })
  const progressBtn = h('button', { class: 'iv-mobile-progress', type: 'button', 'aria-expanded': 'false', onclick: () => {
    side.style.top = progressBtn.getBoundingClientRect().bottom + 'px'
    const open = side.classList.toggle('open')
    progressBtn.setAttribute('aria-expanded', String(open))
    progressBtn.lastChild.textContent = open ? '收起' : '查看'
  } })
  const thread = h('div', { class: 'iv-thread', role: 'log', 'aria-live': 'polite' })
  const scroller = h('div', { class: 'iv-scroll' }, thread)
  const composer = h('div', { class: 'composer' })
  const chat = h('section', { class: 'iv-chat' }, scroller, composer)
  const body = h('div', { class: 'iv-body' })
  let shown = 0, sending = false, enabled = false, pending
  // 授权只随当前采访页面存活，不写入会话或账号偏好。
  const modelButton = modelInfo(iv)?.available ? btn('开启' + modelLabel, async () => {
    if (enabled) return stopQuestions()
    if (sending || composer.querySelector('textarea')?.value.trim()) { toast('请先完成当前回答'); return }
    const notice = onlineDemo
      ? '请只用虚构资料。每次追问时，演示服务器会把上一条回答的前 160 字和本轮目标发送给智谱 GLM-5.3-Flash。仅本次采访有效，可随时关闭，离开页面自动关闭。追问失败时保留规则问题。'
      : '每次只向这台 Mac 上的 Qwen3 提供上一条本人回答的前 160 字和本轮目标。问题保存在本次采访中。你可随时关闭，离开页面后也会关闭。'
    if (!await confirmBox('本次采访启用' + modelLabel + '？', notice, { ok: '本次启用' }) || !root.isConnected) return
    enabled = true
    window.addEventListener('hashchange', stopQuestions)
    window.addEventListener('pagehide', stopQuestions)
    window.addEventListener('praxis:refresh', stopQuestions)
    updateButton()
    if (!modelInfo(iv)?.eligible) return
    sending = true
    renderComposer(true)
    // 按钮需要立刻恢复可用，等待第一次追问时也能停止。
    void personalize(iv).then(next => update(next, { full: true })).finally(() => {
      sending = false
      renderComposer()
    })
  }, { kind: 'quiet', small: true }) : null
  const cloudHint = onlineDemo && modelButton ? h('span') : null
  const modelControl = cloudHint ? h('div', { class: 'cloud-questions' }, cloudHint, modelButton) : modelButton
  updateButton()
  function stopQuestions() {
    enabled = false
    window.removeEventListener('hashchange', stopQuestions)
    window.removeEventListener('pagehide', stopQuestions)
    window.removeEventListener('praxis:refresh', stopQuestions)
    pending?.abort()
    updateButton()
  }
  function updateButton() {
    if (!modelButton) return
    modelButton.textContent = pending && enabled ? '追问中 · 停止' : (enabled ? '关闭' : '开启') + modelLabel
    modelButton.setAttribute('aria-pressed', String(enabled))
    if (cloudHint) cloudHint.textContent = enabled ? '追问时向智谱发送至多 160 字及目标' : '默认按规则提问 · 仅用虚构资料'
  }
  async function personalize(next) {
    const info = modelInfo(next)
    if (!enabled || !info?.available || !info.eligible || !root.isConnected) return next
    const request = new AbortController()
    pending = request
    updateButton()
    try {
      const body = { turnVersion: next.turnVersion, confirmed: true }
      if (onlineDemo) body.cloudConsent = cloudEngine
      const result = await api('interviews/' + id + '/question', body, { signal: request.signal })
      if (request.signal.aborted) return next
      if (!result.changed && root.isConnected) toast('本轮保留原来的问题')
      return result.interview
    } catch {
      if (!root.isConnected || (onlineDemo && request.signal.aborted)) return next
      if (!request.signal.aborted) toast(onlineDemo ? '智谱追问未完成，已保留规则问题' : '本机追问未完成，已保留原问题')
      return await api('interviews/' + id).catch(() => next)
    } finally {
      pending = null
      updateButton()
    }
  }

  const top = h('header', { class: 'iv-top' },
    btn('', () => { location.hash = '#/home' }, { kind: 'quiet', icon: 'back', small: true, title: '返回首页（采访会自动保存）' }),
    h('div', { class: 'topic' }, h('small', { class: 'muted' }, '正在探索'), h('b', {}, iv.topic.title)),
    h('div', { class: 'row-actions' },
      btn('暂停', async () => { await api('interviews/' + id + '/pause', {}); toast('已暂停。首页会提醒你回来继续'); location.hash = '#/home' }, { kind: 'quiet', small: true, icon: 'pause' }),
      btn('结束并整理', async () => {
        if (!await confirmBox('现在结束这次采访？', '我会用已经聊到的内容生成草稿，没聊到的部分会标出来，之后还可以补充。', { ok: '结束并整理' })) return
        update(await api('interviews/' + id + '/finish', {}))
      }, { kind: 'quiet', small: true })))
  root.append(top, progressBtn, body)

  function update(next, { full } = {}) {
    const wasReview = iv.status === 'review'
    iv = next
    if (iv.status === 'review') { renderReview(); return }
    if (wasReview || !body.contains(chat)) {
      body.replaceChildren(chat, side); body.classList.remove('reviewing'); full = true
      progressBtn.hidden = false; top.querySelector('.row-actions').hidden = false
      top.querySelector('.topic small').textContent = '正在探索'
    }
    if (full) { thread.replaceChildren(); shown = 0 }
    thread.querySelectorAll('.temp').forEach(n => n.remove())
    thread.querySelector('.options')?.remove()
    for (const t of iv.turns.slice(shown)) thread.append(turnNode(t))
    shown = iv.turns.length
    const last = iv.turns.at(-1)
    if (iv.status === 'active' && last?.kind === 'question' && last.options?.length) thread.append(optionsNode(last))
    renderSide(); renderComposer()
    requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight })
  }

  function turnNode(t) {
    if (t.role === 'ai') {
      return h('div', { class: 'turn ai' + (t.kind === 'note' ? ' note' : '') },
        h('span', { class: 'ava', 'aria-hidden': 'true' }, 'P'),
        h('div', { class: 'say' }, t.text,
          t.engine === cloudEngine ? h('span', { class: 'layer' }, '智谱追问') : null,
          t.engine === 'qwen3-local' ? h('span', { class: 'layer' }, '本机 AI 追问') : null,
          t.kind === 'question' && LAYER[t.layer] ? h('span', { class: 'layer' }, LAYER[t.layer]) : null))
    }
    const meta = t.kind !== 'text' && t.kind !== 'choice'
    const bubble = h('div', { class: 'bubble' + (meta ? ' meta' : '') }, t.text, t.edited ? h('span', { class: 'edited' }, '已修改') : null)
    if (t.kind === 'text' && ['active', 'paused'].includes(iv.status)) {
      bubble.prepend(btn('', () => editTurn(t, bubble), { kind: 'quiet', small: true, icon: 'edit', title: '修改这条回答' }))
      bubble.firstChild.classList.add('edit')
    }
    return h('div', { class: 'turn user' }, bubble)
  }

  function editTurn(t, bubble) {
    const ta = autosize(h('textarea', { value: t.text, 'aria-label': '修改回答', maxlength: '2000' }))
    const box = h('div', { class: 'bubble' }, ta, h('div', { class: 'row-actions' },
      btn('保存', async () => { update(await api('interviews/' + id + '/edit', { turn: t.i, text: ta.value, turnVersion: iv.turnVersion }), { full: true }); toast('已修改，整理中的内容也同步更新了') }, { kind: 'primary', small: true }),
      btn('取消', () => box.replaceWith(bubble), { kind: 'quiet', small: true })))
    bubble.replaceWith(box); ta.focus()
  }

  function optionsNode(q) {
    const picked = new Set()
    const other = autosize(h('textarea', { placeholder: '也可以直接写下你的考虑（可选）', 'aria-label': '我的其他考虑', maxlength: '600', hidden: true }))
    const buttons = q.options.map(o => {
      const b = h('button', { type: 'button', class: 'opt' + (q.multi ? '' : ' radio'), 'aria-pressed': 'false' }, h('span', { class: 'box' }), h('span', {}, o))
      b.addEventListener('click', () => {
        const on = !picked.has(o)
        if (o === NONE || !q.multi) picked.clear()
        if (o !== NONE) picked.delete(NONE)
        if (on) picked.add(o)
        buttons.forEach((x, i) => x.setAttribute('aria-pressed', String(picked.has(q.options[i]))))
        other.hidden = !picked.has(NONE)
        if (other.hidden) other.value = ''
        if (!other.hidden) other.focus()
        ok.disabled = !picked.size
      })
      return b
    })
    const ok = btn('确定', () => send({ type: 'choice', choices: [...picked], other: other.value.trim() }, [...picked].filter(x => x !== NONE).concat(other.value.trim() ? [other.value.trim()] : []).join('；') || NONE), { kind: 'primary', small: true, disabled: true })
    return h('div', { class: 'options' }, h('p', { class: 'note' }, q.multi ? '可以多选，也可以在下方直接用自己的话回答。' : '选一个最接近的，也可以在下方直接用自己的话回答。'), buttons, other, h('div', {}, ok))
  }

  async function send(input, echo) {
    if (sending) return
    sending = true
    thread.querySelector('.options')?.remove()
    thread.append(h('div', { class: 'turn user temp' }, h('div', { class: 'bubble' + (input.type === 'text' || input.type === 'choice' ? '' : ' meta') }, echo)))
    const dots = h('div', { class: 'thinking temp', 'aria-label': '正在思考' }, h('i'), h('i'), h('i'))
    thread.append(dots)
    scroller.scrollTop = scroller.scrollHeight
    renderComposer(true)
    try {
      const [next] = await Promise.all([api('interviews/' + id + '/answer', { ...input, turnVersion: iv.turnVersion }), wait(520)])
      update(await personalize(next))
    } catch (e) {
      thread.querySelectorAll('.temp').forEach(n => n.remove())
      toast(e.message, 'error')
      update(await api('interviews/' + id).catch(() => iv), { full: true })
    } finally { sending = false; renderComposer() }
  }

  function renderComposer(busy) {
    if (iv.status === 'paused') {
      composer.replaceChildren(h('div', { class: 'composer-in' }, h('div', { class: 'callout' },
        h('div', {}, h('b', {}, '这次采访已暂停'), h('p', {}, '已经聊到的内容都保存好了。')),
        btn('继续聊', async () => update(await api('interviews/' + id + '/resume', {})), { kind: 'primary' }))))
      return
    }
    const ta = autosize(h('textarea', { placeholder: onlineDemo ? '只填写虚构资料…' : '说说你的想法…', 'aria-label': '你的回答', rows: '1', maxlength: '2000', disabled: busy }))
    const go = h('button', { class: 'send', type: 'button', title: '发送', 'aria-label': '发送', disabled: true }, svg('send'))
    ta.addEventListener('input', () => { go.disabled = !ta.value.trim() })
    const submit = () => { const text = ta.value.trim(); if (text) send({ type: 'text', text }, text) }
    go.addEventListener('click', submit)
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } })
    const mic = h('button', { class: 'mic', type: 'button', title: '语音回答', 'aria-label': '语音回答' }, svg('mic'))
    mic.addEventListener('click', () => toast('语音回答即将支持：会在本机转写，不上传录音'))
    const assist = (label, type) => btn(label, () => send({ type }, label), { kind: 'quiet', small: true, disabled: busy })
    composer.replaceChildren(h('div', { class: 'composer-in' },
      h('div', { class: 'compose-box' }, ta, onlineDemo ? null : mic, go),
      h('div', { class: 'assists' }, assist('我说不清', 'stuck'), assist('换个问法', 'rephrase'), assist('跳过这个问题', 'skip'),
        modelControl || h('span', { class: 'hint' }, onlineDemo ? '仅用虚构资料 · 回答暂存在服务器上' : 'Enter 发送 · Shift + Enter 换行'))))
    if (!busy) setTimeout(() => ta.focus(), 30)
  }

  function renderSide() {
    const done = iv.progress.filter(p => p.status === 'filled').length
    progressBtn.replaceChildren(h('span', {}, '已整理 ' + done + ' / ' + iv.progress.length), h('span', { class: 'bar' }, (() => { const i = h('i'); i.style.width = (done / iv.progress.length * 100) + '%'; return i })()), h('span', {}, side.classList.contains('open') ? '收起' : '查看'))
    const isSample = iv.origin?.sample
    side.replaceChildren(...[
      h('h4', {}, '正在整理的经验'),
      h('ul', { class: 'slots' }, iv.progress.map(p => h('li', { class: ['slot', p.status, p.provenance, p.current && 'current'].filter(Boolean).join(' ') },
        h('span', { class: 'mk', 'aria-hidden': 'true' }, p.status === 'filled' ? '✓' : ''),
        h('div', {},
          h('b', {}, p.key === 'case' ? caseLabel : p.label, p.status === 'filled' ? prov(p.provenance) : p.current ? h('span', { class: 'prov' }, '正在聊') : p.status === 'skipped' ? h('span', { class: 'prov' }, '已跳过') : p.status === 'open' ? h('span', { class: 'prov' }, '先放一放') : null),
          h('p', {}, p.preview || (onlineDemo && p.key === 'case' ? '一个虚构的具体情境' : p.hint)))))),
      iv.context?.length ? h('div', {}, h('h4', {}, '相关经历 ', isSample ? sample() : null), h('ul', { class: 'ctx' }, iv.context.map(c => h('li', {}, h('b', {}, c.label), c.text)))) : null,
      iv.origin?.excerpt ? h('div', {}, h('h4', {}, '参考资料'), h('ul', { class: 'ctx' }, h('li', {}, h('b', {}, iv.origin.label), iv.origin.excerpt))) : null,
      iv.origin?.type === 'agent-draft' ? h('div', {}, h('h4', {}, '参考资料'), h('ul', { class: 'ctx' }, h('li', {}, h('b', {}, 'Personal Agent 草稿'), iv.origin.label))) : null,
      h('h4', {}, '出处说明'),
      h('div', { class: 'legend' }, ['self', 'guided', 'source', 'inferred'].map(prov)),
      h('p', { class: 'note' }, h('br'), '你的原话会原样保存。只有你选中的候选答案才会标为「引导后确认」，AI 不会把自己的推测写成你的经验。')].filter(Boolean))
  }

  // ───────── 总结与本人确认 ─────────
  function renderReview(editing = false) {
    const d = iv.draft, check = iv.check
    const edits = {}
    const field = (key, label) => {
      const value = d[key], p = d.provenance?.[key]
      const has = Array.isArray(value) ? value.length : !!value
      let content
      if (editing) {
        const ta = autosize(h('textarea', { value: Array.isArray(value) ? value.join('\n') : value || '', 'aria-label': label, placeholder: LIST.has(key) ? '每行一条' : '' }))
        ta.addEventListener('input', () => { edits[key] = LIST.has(key) ? ta.value.split('\n') : ta.value })
        content = ta
      } else if (!has) content = h('p', { class: 'missing' }, '这次还没有聊到。')
      else content = Array.isArray(value) ? h('ul', {}, value.map(v => h('li', {}, v))) : h('p', {}, value)
      return h('div', { class: 'f' }, h('header', {}, h('h4', {}, label), has ? prov(p) : null), content)
    }
    const nameIn = h('input', { type: 'text', value: d.name, 'aria-label': '能力名称', maxlength: '80' })
    nameIn.addEventListener('input', () => { edits.name = nameIn.value })
    const descIn = autosize(h('textarea', { value: d.description, 'aria-label': '能力描述' }))
    descIn.addEventListener('input', () => { edits.description = descIn.value })
    const note = autosize(h('textarea', { placeholder: '哪里理解错了？写下来，之后整理时会参考（可选）', 'aria-label': '哪里理解错了' }))
    const save = verdict => async () => {
      const cap = await api('interviews/' + id + '/save', { verdict, edits, note: note.value, turnVersion: iv.turnVersion })
      toast(cap.status === 'confirmed' ? '已保存为你的能力' : '已保存为候选能力，随时可以继续完善')
      location.hash = '#/capability/' + cap.id
    }
    const sources = [h('li', {}, '本次采访 · ' + iv.turns.filter(t => t.role === 'user' && ['text', 'choice'].includes(t.kind)).length + ' 次回答')]
    if (iv.origin?.label) sources.push(h('li', {}, ({ discovery: '发现', 'agent-draft': 'Personal Agent 草稿', memory: '记忆笔记', material: '导入资料', topic: '话题' })[iv.origin.type] + ' · ' + iv.origin.label, iv.origin.sample ? [' ', sample()] : null))

    const doc = h('article', { class: 'doc' },
      h('div', { class: 'titleline' }, h('span', { class: 'eyebrow' }, '我发现了你的一项潜在能力'), chip('candidate')),
      editing ? h('label', { class: 'field' }, h('span', {}, '能力名称'), nameIn) : h('h1', {}, d.name),
      editing ? h('label', { class: 'field' }, h('span', {}, '能力描述'), descIn) : h('p', { class: 'desc' }, d.description),
      editing ? null : h('div', { class: 'row-actions' }, prov('inferred'), h('span', { class: 'note' }, '名称和描述由 AI 起草，请你确认或修改')),
      h('div', { class: 'fields' },
        FIELD_ORDER.map(([k, l]) => field(k, l)),
        h('div', { class: 'f' }, h('header', {}, h('h4', {}, caseLabel), d.cases?.length ? prov(d.provenance.cases) : null),
          d.cases?.length ? d.cases.map(c => h('div', { class: 'case' }, h('p', {}, c.text), c.result ? h('p', { class: 'res' }, '结果 · ' + c.result) : null)) : h('p', { class: 'missing' }, '这次还没有聊到。')),
        h('div', { class: 'f' }, h('header', {}, h('h4', {}, '经验来源')), h('ul', {}, sources))),
      h('div', { class: 'state' }, h('b', {}, '当前状态　'), '待本人确认，尚未通过独立案例验证。',
        check.missing.length ? h('span', {}, '　还缺少：' + check.missing.map(k => ({ cases: caseLabel, signals: '关键信号', logic: '决策逻辑', basis: '判断依据' })[k] || k).join('、') + '。') : null),
      editing ? h('label', { class: 'field' }, h('span', {}, '备注'), note) : null,
      h('div', { class: 'decide' }, editing
        ? [btn('改好了，符合我的想法', save('accurate'), { kind: 'primary', large: true }), btn('先保存为候选', save('wrong'), { large: true }), btn('取消', () => renderReview(false), { kind: 'quiet', large: true })]
        : [btn('符合我的想法', save('accurate'), { kind: 'primary', large: true, icon: 'check' }),
          btn('继续完善', async () => {
            const open = iv.progress.some(p => ['skipped', 'open', 'pending'].includes(p.status))
            if (open) update(await api('interviews/' + id + '/reopen', {}), { full: true })
            else { toast('每个环节都聊到了，你可以直接修改任何一项'); renderReview(true) }
          }, { large: true }),
          btn('理解有误', () => renderReview(true), { kind: 'quiet', large: true })]),
      more('回看这次对话', h('div', {}, iv.turns.filter(t => t.kind !== 'summary').map(t => h('p', {}, h('b', {}, t.role === 'ai' ? 'AI　' : '你　'), t.text)))))
    body.replaceChildren(h('div', { class: 'review-wrap' }, doc))
    body.classList.add('reviewing')
    progressBtn.hidden = true
    top.querySelector('.row-actions').hidden = true
    top.querySelector('.topic small').textContent = '整理完成 · 请你确认'
  }

  update(iv, { full: true })
  return root
}
