// 和 AI 对话生成技能：说一个想沉淀的经验，AI 逐个追问；结束后本人确认字段，编译器生成技能包（SKILL.md 与规则文件），原样上架。
import { h, btn, svg, toast, dialog } from '../ui.js'
import { api } from '../api.js'
import { onlineDemo } from '../demo.js'
import { upload } from './skill.js'

const NONE = '以上都不符合，我有其他考虑'
const GLM = 'glm-5.3-flash'
const LAYER = { 2: '回到具体情境', 3: '换个角度', 4: '如果条件变了', 5: '给你几个方向' }
// [字段, 名称, 提示, 是否多条, 是否选填]：与编译器接受的字段一致。
const FIELDS = [
  ['scenario', '适用场景', '什么时候、对谁有用', false],
  ['signals', '关键信号', '你最先看哪些信息', true],
  ['logic', '决策逻辑', '怎样一步步做出判断', true],
  ['exceptions', '例外情况', '哪些情况要换做法', true],
  ['steps', '执行步骤', '别人照着做时的操作', true, true],
  ['basis', '判断依据', '为什么这样判断', false, true]
]

export function startChat() {
  return dialog(close => {
    const topic = h('input', { type: 'text', maxlength: 60, 'aria-label': '想沉淀的经验', placeholder: '比如：怎么判断一个需求值不值得做' })
    const go = btn('开始对话', async () => {
      const title = topic.value.trim()
      if (title.length < 2) throw Error('用一句话说说想聊的经验')
      const iv = await api('interviews', { type: 'topic', title })
      close(true)
      location.hash = '#/create/' + iv.id
    }, { kind: 'primary' })
    topic.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) go.click() })
    setTimeout(() => topic.focus(), 30)
    return h('div', { class: 'dlg' },
      h('h2', {}, '和 AI 对话生成技能'),
      h('p', { class: 'muted' }, 'AI 会一次问一个问题，帮你把做过的判断说清楚：当时看了什么信号、怎么判断、有哪些例外。聊完整理成字段，你确认后编译成技能包，定价上架。'),
      onlineDemo ? h('p', { class: 'notice' }, '在线演示：只用虚构资料，回答会暂存在演示服务器上。') : null,
      h('label', { class: 'field' }, h('span', {}, '你想把哪方面的经验变成技能？'), topic),
      h('footer', {}, btn('取消', () => close(false), { kind: 'quiet' }), go))
  })
}

// 「我的技能」里的未完成对话。
export async function drafts() {
  const list = (await api('interviews')).filter(i => !i.capabilityId && !i.listedSkill && ['active', 'paused', 'review'].includes(i.status))
  if (!list.length) return null
  return h('section', {}, h('h2', {}, 'AI 对话草稿'),
    h('div', { class: 'list' }, list.map(i => h('div', { class: 'item' },
      h('span', { class: 'badge' }, 'AI'),
      h('a', { class: 'grow', href: '#/create/' + i.id }, h('div', { class: 'title' }, i.title),
        h('div', { class: 'muted' }, (i.status === 'review' ? '已整理好，待确认并编译' : '聊到 ' + i.filled + ' / ' + i.total + ' 个环节') + ' · ' + i.answered + ' 次回答')),
      h('a', { class: 'btn quiet', href: '#/create/' + i.id }, i.status === 'review' ? '确认并上架' : '继续聊'),
      btn('删除', async () => {
        if (!confirm('删除「' + i.title + '」这次对话？')) return
        await api('interviews/' + i.id + '/abandon', {})
        window.dispatchEvent(new Event('praxis:refresh'))
      }, { kind: 'quiet' })))))
}

export default async function create(id) {
  let iv = await api('interviews/' + id)
  document.title = '和 AI 对话 · ' + iv.topic.title
  const thread = h('div', { class: 'chat-thread', role: 'log', 'aria-live': 'polite' })
  const composer = h('div', { class: 'composer' })
  const meter = h('span', { class: 'muted' })
  const body = h('div', { class: 'chat-body' })
  const root = h('div', { class: 'page chat' },
    h('a', { class: 'crumb', href: '#/mine' }, '← 我的技能'),
    h('div', { class: 'head' }, h('div', {}, h('p', { class: 'eyebrow' }, '和 AI 对话生成技能'), h('h1', {}, iv.topic.title), meter)),
    body)
  let busy = false, glm = false, pending

  // 智谱追问只在在线演示版、本人每次确认后启用，离开页面即关闭。
  const cloud = () => onlineDemo && iv.cloudAI?.engine === GLM
  const glmButton = btn('开启智谱追问', async () => {
    if (glm) return stopGlm()
    if (busy || composer.querySelector('textarea')?.value.trim()) {
      toast('请先完成当前回答')
      return
    }
    const ok = await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, '本次对话启用智谱追问？'),
      h('p', { class: 'muted' }, '请只用虚构资料。每次追问时，演示服务器会把你上一条回答的前 160 字和本轮目标发送给智谱 GLM-5.3-Flash。仅本次对话有效，可随时关闭，离开页面自动关闭。追问失败时保留规则问题。'),
      h('footer', {}, btn('取消', () => close(false), { kind: 'quiet' }), btn('本次启用', () => close(true), { kind: 'primary' }))))
    if (!ok || !root.isConnected || busy) return
    glm = true
    for (const event of leaveEvents) window.addEventListener(event, stopGlm)
    glmButton.textContent = '关闭智谱追问'
    // btn 会锁住尚未结束的点击操作。先释放按钮，首轮追问也要能随时停止。
    if (iv.cloudAI?.eligible) {
      busy = true
      renderComposer()
      void showNextQuestion(iv)
    }
  }, { kind: 'quiet' })
  const leaveEvents = ['hashchange', 'pagehide', 'praxis:refresh']
  function stopGlm() {
    glm = false
    for (const event of leaveEvents) window.removeEventListener(event, stopGlm)
    pending?.abort()
    glmButton.textContent = '开启智谱追问'
  }
  async function showNextQuestion(next) {
    const result = await followUp(next)
    busy = false
    if (root.isConnected) update(result)
  }
  async function followUp(next) {
    if (!glm || !root.isConnected || !cloud() || !next.cloudAI?.eligible || next.status !== 'active') return next
    const request = new AbortController()
    pending = request
    try {
      const r = await api('interviews/' + id + '/question', { turnVersion: next.turnVersion, confirmed: true, cloudConsent: GLM }, { signal: request.signal })
      if (request.signal.aborted || !root.isConnected) return next
      if (!r.changed) toast('本轮保留规则问题')
      return r.interview
    } catch {
      if (request.signal.aborted || !root.isConnected) return next
      toast('智谱追问未完成，已保留规则问题')
      return await api('interviews/' + id).catch(() => next)
    } finally { pending = null }
  }

  function update(next) {
    iv = next
    const filled = iv.progress.filter(p => p.status === 'filled').length
    meter.textContent = iv.status === 'review' ? '对话已结束，确认内容后编译技能包' : '已聊到 ' + filled + ' / ' + iv.progress.length + ' 个环节，随时可以结束并生成'
    if (iv.status === 'review') {
      stopGlm()
      return review()
    }
    thread.replaceChildren(...iv.turns.filter(t => t.kind !== 'summary').map(turn))
    const last = iv.turns.at(-1)
    if (iv.status === 'active' && last?.kind === 'question' && last.options?.length) thread.append(options(last))
    body.replaceChildren(thread, composer)
    renderComposer()
    requestAnimationFrame(() => thread.lastElementChild?.scrollIntoView({ block: 'nearest' }))
  }

  function turn(t) {
    if (t.role === 'ai') return h('div', { class: 'msg ai' + (t.kind === 'note' ? ' note' : '') }, h('span', { class: 'av av3 sm', 'aria-hidden': 'true' }, 'AI'),
      h('div', { class: 'say' }, t.text,
        t.engine === GLM ? h('span', { class: 'layer' }, '智谱追问') : t.kind === 'question' && LAYER[t.layer] ? h('span', { class: 'layer' }, LAYER[t.layer]) : null))
    return h('div', { class: 'msg me' }, h('div', { class: 'say' + (['text', 'choice'].includes(t.kind) ? '' : ' meta') }, t.text))
  }

  function options(q) {
    const picked = new Set()
    const ok = btn('确定', () => send({ type: 'choice', choices: [...picked] }, [...picked].join('；')), { kind: 'primary', disabled: true })
    const buttons = q.options.map(o => h('button', { type: 'button', class: 'opt', 'aria-pressed': 'false', onclick: e => {
      const on = !picked.has(o)
      if (!q.multi || o === NONE) picked.clear()
      picked.delete(NONE)
      if (on) picked.add(o)
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(picked.has(q.options[i]))))
      ok.disabled = !picked.size
      e.currentTarget.blur()
    } }, o))
    return h('div', { class: 'opts' }, h('p', { class: 'hint' }, q.multi ? '可以多选，也可以直接在下面用自己的话回答。' : '选一个最接近的，也可以直接在下面用自己的话回答。'), h('div', { class: 'opt-list' }, buttons), ok)
  }

  async function send(input, echo) {
    if (busy) return
    busy = true
    thread.querySelector('.opts')?.remove()
    thread.append(h('div', { class: 'msg me' }, h('div', { class: 'say' + (['text', 'choice'].includes(input.type) ? '' : ' meta') }, echo)),
      h('div', { class: 'msg ai' }, h('span', { class: 'av av3 sm', 'aria-hidden': 'true' }, 'AI'), h('div', { class: 'say typing', 'aria-label': '正在思考' }, '…')))
    renderComposer()
    try {
      const next = await api('interviews/' + id + '/answer', { ...input, turnVersion: iv.turnVersion })
      await showNextQuestion(next)
    } catch (e) {
      busy = false
      toast(e.message, 'error')
      update(await api('interviews/' + id).catch(() => iv))
    }
  }

  function renderComposer() {
    if (iv.status === 'paused') {
      composer.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'grow muted' }, '这次对话暂停了，聊过的内容都还在。'),
        btn('继续聊', async () => update(await api('interviews/' + id + '/resume', {})), { kind: 'primary' })))
      return
    }
    const ta = h('textarea', { rows: 2, maxlength: 2000, 'aria-label': '你的回答', placeholder: onlineDemo ? '只填写虚构资料… Enter 发送' : '说说你的想法… Enter 发送，Shift + Enter 换行', disabled: busy })
    const go = h('button', { type: 'button', class: 'send', 'aria-label': '发送', disabled: true }, svg('send'))
    ta.addEventListener('input', () => { go.disabled = !ta.value.trim() })
    const submit = () => { const text = ta.value.trim(); if (text) send({ type: 'text', text }, text) }
    go.addEventListener('click', submit)
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } })
    const assist = (label, type) => btn(label, () => send({ type }, label), { kind: 'quiet', disabled: busy })
    composer.replaceChildren(
      h('div', { class: 'compose' }, ta, go),
      h('div', { class: 'row wrap' }, assist('我说不清', 'stuck'), assist('换个问法', 'rephrase'), assist('跳过', 'skip'),
        cloud() && iv.cloudAI?.available ? glmButton : null,
        h('span', { class: 'grow' }),
        btn('结束并生成技能', async () => update(await api('interviews/' + id + '/finish', {})), { kind: 'primary', disabled: busy, icon: 'spark' })))
    if (!busy) setTimeout(() => ta.focus(), 30)
  }

  // 确认页：对话整理出的字段由本人逐项核对、补全，再交给编译器生成技能包。
  async function review() {
    const doc = await api('interviews/' + id + '/skill')
    window.scrollTo(0, 0)
    const open = iv.progress.some(p => ['skipped', 'open', 'pending'].includes(p.status))
    const inputs = {}
    const form = h('div', { class: 'fields-form' }, FIELDS.map(([key, label, hint, list, optional]) => {
      const value = doc.fields[key]
      const ta = h('textarea', { rows: list ? 3 : 2, maxlength: list ? 16 * 2000 : 2000, 'aria-label': label,
        placeholder: hint + (list ? '，每行一条' : ''), value: list ? value.join('\n') : value })
      inputs[key] = ta
      const blank = list ? !value.length : !value
      const tag = optional ? h('small', { class: 'muted' }, ' 选填') : blank ? h('small', { class: 'need-tag' }, ' 还没聊到，请补上') : null
      const box = h('label', { class: 'field' + (blank && !optional ? ' need' : '') }, h('span', {}, label, tag), ta, h('p', { class: 'error', hidden: true }))
      if (blank && !optional) ta.addEventListener('input', () => {
        const still = !ta.value.trim()
        box.classList.toggle('need', still)
        tag.hidden = !still
      })
      return box
    }))
    const result = h('div')
    const read = () => Object.fromEntries(FIELDS.map(([key, , , list]) => [key, list ? inputs[key].value.split('\n') : inputs[key].value]))
    const showPackage = pkg => result.replaceChildren(h('div', { class: 'card pad skill-doc' },
      h('div', { class: 'row' }, h('span', { class: 'badge' }, 'ZIP'), h('b', { class: 'grow' }, pkg.name + '.zip'),
        h('span', { class: 'muted' }, '编译摘要 ', h('span', { class: 'mono' }, pkg.digest.slice(0, 12)))),
      h('p', { class: 'hint' }, '包里有 ' + Object.keys(pkg.files).join('、') + '。买家下载后可以直接作为 Agent Skill 使用；摘要会写入上架版本的合约承诺。'),
      h('pre', { class: 'md' }, pkg.files['SKILL.md']),
      h('details', {}, h('summary', {}, '查看规则文件 references/criteria.json'), h('pre', { class: 'md' }, pkg.files['references/criteria.json'])),
      iv.listedSkill ? h('a', { class: 'btn', href: '#/skill/' + iv.listedSkill }, '已上架，查看技能')
        : h('div', { class: 'row wrap' }, btn('上架这个技能包', async () => {
          if (await upload({ title: doc.title, summary: doc.summary, interview: id, package: pkg })) location.hash = '#/mine'
        }, { kind: 'primary', icon: 'plus' }), h('span', { class: 'hint' }, '改了上面的字段，需要重新编译'))))
    const compileBtn = btn('确认字段并编译技能包', async () => {
      form.querySelectorAll('.error').forEach(e => { e.hidden = true; e.textContent = '' })
      const r = await api('interviews/' + id + '/package', { fields: read() })
      if (r.issues.length) {
        for (const issue of r.issues) {
          const box = inputs[issue.field]?.parentElement.querySelector('.error')
          if (box) { box.textContent = issue.message; box.hidden = false } else toast(issue.message, 'error')
        }
        result.replaceChildren()
        inputs[r.issues.find(i => inputs[i.field])?.field]?.focus()
        toast('还有 ' + r.issues.length + ' 处需要修改', 'error')
        return
      }
      iv.package = r.package
      showPackage(r.package)
      result.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, { kind: 'primary', icon: 'spark', disabled: !!iv.listedSkill })
    body.replaceChildren(h('div', { class: 'card pad skill-doc' },
      h('div', {}, h('h2', {}, '确认这份技能的内容'),
        h('p', { class: 'muted' }, '下面是从你的回答里整理出的内容，可以直接修改。确认后由编译器生成技能包：只收你确认过的字段，会拦下敏感信息、网址和对 AI 的指令，案例原文不会进包。')),
      form,
      h('div', { class: 'row wrap' }, compileBtn,
        open && !iv.listedSkill ? btn('继续聊，补充内容', async () => update(await api('interviews/' + id + '/reopen', {})), { kind: '' }) : null)),
      result)
    if (iv.package) showPackage(iv.package)
  }

  update(iv)
  return root
}
