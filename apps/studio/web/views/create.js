// 和 AI 对话生成技能：直接进入对话。AI 一次问一个问题并接住你刚说的话；结束后 AI 在对话里复述它的理解，
// 你在对话里补充、修改或删掉条目，确认后由编译器生成技能包（SKILL.md 与规则文件），原样上架。没有表单。
import { h, btn, svg, toast } from '../ui.js'
import { api } from '../api.js'
import { t, plural } from '../i18n.js'
import { openingQuestion } from '/interview/engine.mjs'
import { englishLabels } from '/interview/packs.mjs'
import { onlineDemo } from '../demo.js'
import { upload } from './skill.js'
import { openCall } from './call-publish.js'

const GLM = 'glm-5.3-flash'
const LAYER = {
  2: ['Recall the moment', '回到具体情境'], 3: ['Another angle', '换个角度'],
  4: ['What if…', '如果条件变了'], 5: ['Some ideas', '给你几个方向']
}
const greeting = () => t(
  'Tell me about something you’ve learned from experience. I’ll ask one question at a time, then turn your answers into a skill you can review and list. Already have notes? Attach a PDF, Word, Markdown or text file and I’ll read it first, then only ask about what’s missing.',
  '你好，我们聊聊你的一段经验。我一次问一个问题，你用自己的话回答就好，聊完我把它整理成一份技能，你确认后就能上架。已经有现成的文档？点 📎 或直接拖进来（PDF、Word、Markdown、TXT），我先读一遍，只问资料里没写到的部分。')
// 对话附件：与服务端一致，只按扩展名判断，小于 5 MB。
const ATTACH_TYPES = /\.(?:pdf|docx|md|markdown|txt)$/i
const ATTACH_MAX = 5 * 1024 * 1024
const sizeOf = n => n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB'
function fileChip(file, meta) {
  return h('div', { class: 'msg me' }, h('div', { class: 'say file-chip' }, svg('file'),
    h('span', { class: 'grow' }, h('b', {}, file.name), h('small', {}, meta))))
}
function base64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(Error(t('Couldn’t read this file.', '读取文件失败')))
    reader.readAsDataURL(file)
  })
}
// [字段, 名称, 是否多条, 是否必填, 缺少时 AI 的追问]：与编译器接受的字段一致。
const fields = () => [
  ['scenario', t(englishLabels.scenario, '适用场景'), false, true, t('Who is this method for, and when should they use it?', '这套方法适合在什么情况下、给谁用？')],
  ['signals', t(englishLabels.signals, '关键信号'), true, true, t('What information do you look at first?', '做这个判断时，你最先看哪些信息？')],
  ['logic', t(englishLabels.logic, '决策逻辑'), true, true, t('How do you use that information to reach a decision?', '看到这些信息之后，你是怎么一步步做出判断的？')],
  ['exceptions', t(englishLabels.exceptions, '例外情况'), true, true, t('When would you do things differently?', '什么情况下你不会这么做，或者要换个做法？')],
  ['steps', t(englishLabels.steps, '执行步骤'), true, false],
  ['basis', t(englishLabels.basis, '判断依据'), false, false]
]
const lacking = values => fields().filter(([k, , list, required]) => required && (list ? !values?.[k]?.length : !values?.[k]))
// 智谱默认开启，本人可以随时关掉；同一次打开页面期间记住选择。
let cloudChoice = true

export function startChat() {
  location.hash = '#/create/new'
}

// 「我的技能」里的未完成对话。
export async function drafts() {
  const list = (await api('interviews')).filter(i => !i.capabilityId && !i.listedSkill && ['active', 'paused', 'review'].includes(i.status))
  if (!list.length) return null
  return h('section', {}, h('h2', {}, t('AI chat drafts', 'AI 对话草稿')),
    h('div', { class: 'list' }, list.map(i => h('div', { class: 'item' },
      h('span', { class: 'badge' }, 'AI'),
      h('a', { class: 'grow', href: '#/create/' + i.id }, h('div', { class: 'title' }, i.title),
        h('div', { class: 'muted' }, (i.status === 'review' ? t('Ready for review', '已整理好，等你确认') : t(`${i.filled} of ${i.total} topics`, '聊到 ' + i.filled + ' / ' + i.total + ' 个环节')) +
          t(` · ${i.answered} ${plural(i.answered, 'answer')}`, ' · ' + i.answered + ' 次回答'))),
      h('a', { class: 'btn quiet', href: '#/create/' + i.id }, i.status === 'review' ? t('Review', '去确认') : t('Resume chat', '继续聊')),
      btn(t('Delete', '删除'), async () => {
        if (!confirm(t(`Delete the chat “${i.title}”?`, '删除「' + i.title + '」这次对话？'))) return
        await api('interviews/' + i.id + '/abandon', {})
        window.dispatchEvent(new Event('praxis:refresh'))
      }, { kind: 'quiet' })))))
}

const avatar = () => h('span', { class: 'av av3 sm', 'aria-hidden': 'true' }, 'AI')
const ai = (...kids) => h('div', { class: 'msg ai' }, avatar(), h('div', { class: 'say' }, ...kids))
const me = (text, meta) => h('div', { class: 'msg me' }, h('div', { class: 'say' + (meta ? ' meta' : '') }, text))

export default async function create(id) {
  let iv = id === 'new' ? null : await api('interviews/' + id)
  const cloudAI = iv ? iv.cloudAI : (await api('interviews/ai').catch(() => ({}))).cloudAI
  const thread = h('div', { class: 'chat-thread', role: 'log', 'aria-live': 'polite' })
  const composer = h('div', { class: 'composer' })
  const heading = h('h1')
  const crumb = h('a', { class: 'crumb', href: '#/mine' })
  const eyebrow = h('p', { class: 'eyebrow' })
  const meter = h('span', { class: 'muted' })
  const root = h('div', { class: 'page chat' },
    crumb, h('div', { class: 'head' }, h('div', {}, eyebrow, heading, meter)),
    h('div', { class: 'chat-body' }, thread, composer))
  // 切换语言只重绘界面。对话记录、待发送的文字、已选选项和正在进行的请求保留原状。
  let busy = false, pending = null, target = null, echo = null, correction = '', issues = []
  const picked = new Set()
  root.onLanguageChange = () => {
    const unsent = composer.querySelector('textarea')?.value
    render(false)
    const next = composer.querySelector('textarea')
    if (next && unsent) {
      next.value = unsent
      next.dispatchEvent(new Event('input'))
    }
  }

  // 智谱只在云端服务中可用。开启时每轮把最近 50 轮对话和本轮目标发给智谱，回复经过语言与内容过滤，失败时保留规则回应。
  const cloud = () => onlineDemo && cloudAI?.engine === GLM && cloudChoice
  const stop = () => pending?.abort()
  window.addEventListener('hashchange', stop, { once: true })

  async function followUp(next) {
    if (!cloud() || !root.isConnected || !next.cloudAI?.eligible || next.status !== 'active') return next
    const request = new AbortController()
    pending = request
    try {
      const r = await api('interviews/' + next.id + '/question', { turnVersion: next.turnVersion, confirmed: true, cloudConsent: GLM, conversation: next.conversation }, { signal: request.signal })
      return request.signal.aborted ? next : r.interview
    } catch {
      return request.signal.aborted ? next : await api('interviews/' + next.id).catch(() => next)
    } finally { pending = null }
  }

  function update(next) {
    iv = next
    picked.clear()
    correction = ''
    issues = []
    render()
  }

  function render(focus = true) {
    document.title = t('Chat with AI · ', '和 AI 对话 · ') + (iv?.topic.title || 'Praxis')
    heading.textContent = iv?.topic.title || t('Share your experience', '和 AI 聊聊你的经验')
    crumb.textContent = t('← My skills', '← 我的技能')
    eyebrow.textContent = t('Create a skill with AI', '和 AI 对话生成技能')
    target = null
    const greet = !iv || iv.origin.type === 'open' ? [h('div', { class: 'msg ai note' }, avatar(), h('div', { class: 'say' }, greeting()))] : []
    const turns = iv ? iv.turns.filter(t => t.kind !== 'summary').map(turn) : [ai(openingQuestion(t('en', 'zh')))]
    thread.replaceChildren(...greet, ...turns)
    const last = iv?.turns.at(-1)
    if (!busy && iv?.status === 'active' && last?.kind === 'question' && last.options?.length) thread.append(options(last))
    if (iv?.status === 'review') thread.append(...summary())
    if (correction) thread.append(...pick(correction))
    if (issues.length) thread.append(issueCard())
    if (busy) {
      if (echo) thread.append(echo.node ?? me(echo.text, echo.meta))
      thread.append(h('div', { class: 'msg ai' }, avatar(), h('div', { class: 'say typing', 'aria-label': t('Thinking', '正在思考') }, '…')))
    }
    if (!iv) meter.textContent = ''
    else if (iv.status === 'review') meter.textContent = iv.listedSkill ? t('Listed', '已上架') : iv.package ? t('Package ready to list', '技能包已生成，可以上架') : t('Ready for review', '对话已整理好，等你确认')
    else {
      const count = iv.progress.filter(p => p.status === 'filled').length
      meter.textContent = t(`${count} of ${iv.progress.length} topics covered. You can finish anytime.`, `已聊到 ${count} / ${iv.progress.length} 个环节，随时可以结束`)
    }
    renderComposer(focus)
    if (focus) requestAnimationFrame(() => thread.lastElementChild?.scrollIntoView({ block: 'nearest' }))
  }

  function turn(item) {
    if (item.role === 'user' && item.kind === 'attach') {
      const f = item.file || {}
      return fileChip(f, [f.kind, f.pages ? t(`${f.pages} pages`, f.pages + ' 页') : null, f.chars ? t(`${f.chars.toLocaleString()} characters`, f.chars.toLocaleString() + ' 字') : null].filter(Boolean).join(' · '))
    }
    if (item.role === 'ai' && item.found) return h('div', { class: 'msg ai read-note' }, avatar(), h('div', { class: 'say' }, item.text,
      item.found.length ? h('div', { class: 'sum' }, item.found.map(({ field, items }) => h('div', { class: 'sum-item' },
        h('b', {}, fields().find(([k]) => k === field)?.[1] ?? field, h('span', { class: 'src' }, t('From your file', '来自资料'))),
        h('ul', {}, items.map(text => h('li', {}, text)))))) : null,
      item.engine === GLM ? h('span', { class: 'layer' }, t('Read with Zhipu AI', '智谱读取')) : h('span', { class: 'layer' }, t('Read by rules on this server', '按规则读取'))))
    if (item.role === 'ai') return h('div', { class: 'msg ai' + (item.kind === 'note' ? ' note' : '') }, avatar(),
      h('div', { class: 'say' }, item.text,
        item.engine === GLM ? h('span', { class: 'layer' }, t('Zhipu AI', '智谱')) : item.kind === 'question' && LAYER[item.layer] ? h('span', { class: 'layer' }, t(...LAYER[item.layer])) : null))
    return me(item.text, !['text', 'choice', 'revise'].includes(item.kind))
  }

  function options(q) {
    const none = q.options.at(-1)
    const ok = btn(t('Confirm', '确定'), () => send({ type: 'choice', choices: [...picked] }, [...picked].join(t('; ', '；'))), { kind: 'primary', disabled: !picked.size })
    const buttons = q.options.map(o => h('button', { type: 'button', class: 'opt', 'aria-pressed': String(picked.has(o)), onclick: e => {
      const on = !picked.has(o)
      if (!q.multi || o === none) picked.clear()
      picked.delete(none)
      if (on) picked.add(o)
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(picked.has(q.options[i]))))
      ok.disabled = !picked.size
      e.currentTarget.blur()
    } }, o))
    return h('div', { class: 'opts' }, h('p', { class: 'hint' }, q.multi ? t('Select any that apply or write your own answer below.', '可以多选，也可以直接在下面用自己的话回答。') : t('Choose the closest match or write your own answer below.', '选一个最接近的，也可以直接在下面用自己的话回答。')), h('div', { class: 'opt-list' }, buttons), ok)
  }

  // ── 对话阶段 ──
  async function run(message, request) {
    if (busy) return
    busy = true
    echo = message
    render()
    try {
      const next = await request()
      const shown = await followUp(next)
      busy = false
      if (root.isConnected) update(shown)
    } catch (e) {
      busy = false
      toast(e.message, 'error')
      if (iv) update(await api('interviews/' + iv.id).catch(() => iv))
      else render()
    }
  }
  function send(input, text) {
    return run({ text, meta: !['text', 'choice'].includes(input.type) }, async () => {
      if (iv) return api('interviews/' + iv.id + '/answer', { ...input, turnVersion: iv.turnVersion, ...(iv.conversation ? { conversation: iv.conversation } : {}) })
      // 第一句话就是这次的真实经历：此时才创建对话，地址换成对话编号，刷新后还能回来。
      const created = await api('interviews', { type: 'open', opening: input.text, language: t('en', 'zh') })
      if (root.isConnected) {
        const path = '/create/' + created.id
        history.replaceState(null, '', '#' + path)
        root.parentElement.dataset.path = path
      }
      return created
    })
  }

  // 附件：新对话从资料开始；进行中或整理阶段把资料补进对话。读后说明列出记下的条目，最后仍由本人确认。
  function canAttach() {
    return !busy && (!iv || ['active', 'review'].includes(iv.status)) && !iv?.package && !iv?.listedSkill
  }
  async function attachFile(file) {
    if (!file || !canAttach()) return
    if (!ATTACH_TYPES.test(file.name)) return toast(t('Attach a PDF, Word (.docx), Markdown (.md) or text (.txt) file.', '只支持 PDF、Word（.docx）、Markdown（.md）和纯文本（.txt）文件'), 'error')
    if (file.size > ATTACH_MAX) return toast(t('Files must be smaller than 5 MB.', '文件需要小于 5 MB'), 'error')
    if (!file.size) return toast(t('This file is empty.', '文件是空的'), 'error')
    const body = { name: file.name, ...(cloud() ? { cloudConsent: GLM } : {}) }
    return run({ node: fileChip(file, sizeOf(file.size) + ' · ' + t('Reading…', '正在读取…')) }, async () => {
      body.data = await base64(file)
      if (iv) return api('interviews/' + iv.id + '/attach', { ...body, turnVersion: iv.turnVersion })
      const created = await api('interviews/attach', { ...body, language: t('en', 'zh') })
      if (root.isConnected) {
        const path = '/create/' + created.id
        history.replaceState(null, '', '#' + path)
        root.parentElement.dataset.path = path
      }
      return created
    })
  }
  const picker = h('input', { type: 'file', accept: '.pdf,.docx,.md,.markdown,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/markdown,text/plain', hidden: true,
    onchange: e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; attachFile(f) } })
  root.append(picker)
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files')
  root.addEventListener('dragover', e => { if (!hasFiles(e) || !canAttach()) return; e.preventDefault(); root.classList.add('dropping') })
  root.addEventListener('dragleave', e => { if (!root.contains(e.relatedTarget)) root.classList.remove('dropping') })
  root.addEventListener('drop', e => {
    root.classList.remove('dropping')
    if (!hasFiles(e)) return
    e.preventDefault()
    attachFile(e.dataTransfer.files[0])
  })

  // ── 确认阶段：AI 复述它的理解，本人在对话里补充、修改或删掉 ──
  function summary() {
    const doc = iv.skill
    if (!doc) return []
    const items = fields().filter(([k, , list]) => list ? doc.fields[k].length : doc.fields[k]).map(([k, label, list]) =>
      h('div', { class: 'sum-item' }, h('b', {}, label),
        h('ul', {}, (list ? doc.fields[k] : [doc.fields[k]]).map((text, i) => h('li', {}, text,
          iv.listedSkill || iv.package ? null : h('button', { type: 'button', class: 'x', 'aria-label': t('Remove this item — ', '删掉这条：') + text, title: t('Remove this item', '删掉这条'),
            onclick: () => revise({ field: k, mode: 'remove', ...(list ? { index: i } : {}) }, null) }, '×'))))))
    const out = [ai(h('p', {}, t('Here’s what I took away from our chat. Did I get it right?', '谢谢你，我把刚才聊的整理了一下。看看我理解得对不对：')), h('div', { class: 'sum' }, items),
      iv.package || iv.listedSkill ? null : h('p', { class: 'hint' }, iv.attachments?.length
        ? t(`I’ve used only your answers and the files you attached. Click × to remove an item or tell me what to add. The package will also include all ${doc.answers ?? 0} of your answers as a full transcript.`, '只记了你说过的话和你上传的资料。哪条不对可以点 × 删掉，或者直接告诉我要补充什么。技能包还会附上这次对话的全部 ' + (doc.answers ?? 0) + ' 次回答。')
        : t(`I’ve used only your answers. Click × to remove an item or tell me what to add. The package will also include all ${doc.answers ?? 0} of your answers as a full transcript.`, '只记了你自己说过的话。哪条不对可以点 × 删掉，或者直接告诉我要补充什么。技能包还会附上这次对话的全部 ' + (doc.answers ?? 0) + ' 次回答。')))]
    const missing = lacking(doc.fields)
    if (iv.listedSkill) out.push(ai(t('This skill is already listed.', '这份技能已经上架了。'), h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/skill/' + iv.listedSkill }, t('View skill', '查看技能')))))
    else if (iv.package) out.push(packageCard(iv.package, doc))
    else if (missing.length) {
      const [k, label, , , ask] = missing[0]
      target = { field: k, mode: 'add' }
      out.push(ai(t(`Let’s add “${label}”. `, '还差「' + label + '」。') + ask))
    } else out.push(ai(t('If this looks right, build your skill package. Otherwise, tell me what to change.', '如果这样没问题，我就把它编译成技能包；哪里不对，直接告诉我。')))
    return out
  }

  // 没有指定项时，问本人这句话放在哪一项。
  function pick(text) {
    const chips = fields().map(([k, label, list]) => h('button', { type: 'button', class: 'opt', onclick: () =>
      revise({ field: k, mode: list ? 'add' : 'replace', text }, null) }, label))
    return [me(text), ai(t('Which section should this go in?', '这句话放在哪一项？'), h('div', { class: 'opt-list' }, chips))]
  }
  function revise(body, echo) {
    return run(echo ? { text: echo } : null, () => api('interviews/' + iv.id + '/revise', { ...body, turnVersion: iv.turnVersion }))
  }

  function issueMessage({ field, code, message }) {
    const label = englishLabels[field]
    return t({
      required: `Add “${label}”.`,
      origin: `Confirm the source of “${label}”.`,
      unsafe: `Shorten “${label}” and remove sensitive details, URLs or instructions for tools.`,
      pending: `Use only verified methods in “${label}”. Remove any unverified claims about results.`,
      private: `Keep only your method in “${label}”. Remove the original example or outcome.`,
      size: 'The content exceeds 32 KB. Shorten it and try again.'
    }[code] || 'Check your answers and try again.', message)
  }

  function issueCard() {
    const first = issues.find(i => i.field)
    if (first) target = { field: first.field, mode: 'replace' }
    const label = fields().find(([k]) => k === first?.field)?.[1]
    return ai(h('p', {}, t(`Please fix ${issues.length} ${plural(issues.length, 'issue')} before building the package.`, '编译器发现还有 ' + issues.length + ' 处要改：')),
      h('ul', {}, issues.map(i => h('li', {}, issueMessage(i)))),
      first ? h('p', {}, t(`Rewrite “${label}” below to replace that section, or click × to remove an item.`, '请重新说说「' + label + '」，我会用你的新说法替换原来的内容；也可以点上面的 × 删掉有问题的那条。')) : null)
  }

  async function compile() {
    const r = await api('interviews/' + iv.id + '/package', {})
    if (r.issues.length) {
      issues = r.issues
      render()
      return
    }
    update({ ...iv, package: r.package })
  }

  function packageCard(pkg, doc) {
    return ai(h('p', {}, t('Your skill package is ready.', '技能包编译好了。')),
      h('div', { class: 'skill-doc' },
        h('div', { class: 'row' }, h('span', { class: 'badge' }, 'ZIP'), h('b', { class: 'grow' }, pkg.name + '.zip'),
          h('span', { class: 'muted' }, t('Build digest ', '编译摘要 '), h('span', { class: 'mono' }, pkg.digest.slice(0, 12)))),
        h('p', { class: 'hint' }, pkg.fileSales
          ? t(`Includes ${Object.keys(pkg.files).join(', ')}. Buyers can use it as an Agent Skill. The contract records the build digest in the listing’s version commitment.`,
            '包里有 ' + Object.keys(pkg.files).join('、') + '。买家下载后可以直接作为 Agent Skill 使用；摘要会写入上架版本的合约承诺。')
          : t(`Includes ${Object.keys(pkg.files).join(', ')}. When sold per use, these files stay on the server and buyers receive one result per order.`,
            '包里有 ' + Object.keys(pkg.files).join('、') + '。按次出售时这些文件只留在服务端，买家每下一单只收到一条结果。')),
        h('details', {}, h('summary', {}, t('View SKILL.md', '查看 SKILL.md')), h('pre', { class: 'md' }, pkg.files['SKILL.md'])),
        h('details', {}, h('summary', {}, t('View rules in references/criteria.json', '查看规则文件 references/criteria.json')), h('pre', { class: 'md' }, pkg.files['references/criteria.json'])),
        pkg.files['references/conversation.md'] ? h('details', {}, h('summary', {}, t(`View the full transcript (${pkg.answers} ${plural(pkg.answers, 'answer')}) in references/conversation.md`, '查看完整对话 references/conversation.md（' + pkg.answers + ' 次回答）')), h('pre', { class: 'md' }, pkg.files['references/conversation.md'])) : null,
        pkg.perCall && pkg.fileSales ? h('p', { class: 'hint' }, t('Per use keeps rules private. Listing the package gives buyers the full ZIP.', '按次出售会保留私有规则。选择上架技能包会把完整 ZIP 交给买家。')) : null,
        h('div', { class: 'row wrap' },
          pkg.perCall ? btn(t('Sell per use', '按次出售'), () => openCall({ kind: 'interview', id: iv.id, digest: pkg.digest }), { kind: 'primary', icon: 'chain' }) : null,
          // 整包上架会把 ZIP 交给买家，默认停用，只保留按次出售。
          pkg.fileSales ? btn(t('List this package', '上架这个技能包'), async () => {
            const listed = await upload({ title: doc.title, summary: doc.summary, interview: iv.id, package: pkg })
            if (listed && !listed.me) location.hash = '#/mine'
          }, { icon: 'plus' }) : null)))
  }

  function renderComposer(focus) {
    if (iv?.status === 'paused') {
      composer.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'grow muted' }, t('This chat is paused. Your answers are saved.', '这次对话暂停了，聊过的内容都还在。')),
        btn(t('Resume chat', '继续聊'), async () => update(await api('interviews/' + iv.id + '/resume', {})), { kind: 'primary' })))
      return
    }
    const reviewing = iv?.status === 'review'
    // 技能包生成后内容就定了；要改先「改内容」作废这个包。
    if (reviewing && (iv.listedSkill || iv.package)) {
      composer.replaceChildren(iv.listedSkill ? '' : h('div', { class: 'row' }, h('span', { class: 'grow' }),
        btn(t('Edit content', '还要改内容'), () => { update({ ...iv, package: undefined }) }, { kind: 'quiet' })))
      return
    }
    const ta = h('textarea', { rows: 2, maxlength: 2000, 'aria-label': t('Your answer', '你的回答'), disabled: busy,
      placeholder: reviewing ? (target ? t('Type your answer… Press Enter to send', '直接说就好… Enter 发送') : t('What would you like to add or change? Press Enter to send.', '要补充或修改什么，直接告诉我… Enter 发送')) : t('Share your thoughts… Enter to send, Shift + Enter for a new line', '说说你的想法… Enter 发送，Shift + Enter 换行') })
    const go = h('button', { type: 'button', class: 'send', 'aria-label': t('Send', '发送'), disabled: true }, svg('send'))
    ta.addEventListener('input', () => { go.disabled = !ta.value.trim() })
    const submit = () => {
      const text = ta.value.trim()
      if (!text || busy) return
      if (!reviewing) return send({ type: 'text', text }, text)
      if (target) return revise({ ...target, text }, text)
      correction = text
      render()
    }
    go.addEventListener('click', submit)
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } })
    const row = h('div', { class: 'row wrap' })
    if (reviewing) {
      const open = iv.progress.some(p => ['skipped', 'open', 'pending'].includes(p.status))
      row.append(
        open ? btn(t('Resume chat', '继续聊'), async () => update(await api('interviews/' + iv.id + '/reopen', {})), { kind: 'quiet', disabled: busy }) : '',
        h('span', { class: 'grow' }),
        btn(t('Build skill package', '就是这样，生成技能包'), compile, { kind: 'primary', icon: 'spark', disabled: busy || lacking(iv.skill?.fields).length > 0 }))
    } else {
      const assist = (label, type) => btn(label, () => send({ type }, label), { kind: 'quiet', disabled: busy || !iv })
      row.append(assist(t('I’m not sure', '我说不清'), 'stuck'), assist(t('Rephrase', '换个问法'), 'rephrase'), assist(t('Skip', '跳过'), 'skip'), h('span', { class: 'grow' }),
        btn(t('Finish & review', '结束并整理'), async () => update(await api('interviews/' + iv.id + '/finish', {})), { kind: 'primary', disabled: busy || !iv, icon: 'spark' }))
    }
    const consent = onlineDemo && cloudAI?.engine === GLM && !reviewing
      ? h('label', { class: 'consent' },
        h('input', { type: 'checkbox', checked: cloudChoice, onchange: e => { cloudChoice = e.currentTarget.checked; if (!cloudChoice) stop() } }),
        h('span', {}, t('Use Zhipu AI for guided follow-ups. Each turn sends up to the last 50 rounds of this chat and the next question’s goal to Zhipu GLM-5.3-Flash. Answers that look personal or sensitive are left out. When you attach a file, the first 12,000 characters of its text are sent to Zhipu to pick out key points. Keep personal and confidential information out of your answers and files. Turn this off to use preset questions and rule-based reading.', '用智谱 AI 引导对话。开启时，每轮把这次对话最近 50 轮内容和本轮提问目标发给智谱 GLM-5.3-Flash，疑似含个人或敏感信息的回答不会发送；添加附件时把资料正文的前 12,000 字发给智谱摘取要点。请勿输入或上传个人信息、机密内容，关掉后按规则提问和读取资料。')))
      : null
    const clip = h('button', { type: 'button', class: 'attach', disabled: !canAttach(), 'aria-label': t('Attach a file (PDF, Word, Markdown, TXT)', '添加附件（PDF、Word、Markdown、TXT）'),
      title: t('Attach a file (PDF, Word, Markdown, TXT)', '添加附件（PDF、Word、Markdown、TXT）'), onclick: () => picker.click() }, svg('clip'))
    composer.replaceChildren(h('div', { class: 'compose' }, clip, ta, go), row, consent || '')
    if (!busy && focus) setTimeout(() => ta.focus(), 30)
  }

  if (iv) update(iv)
  else render()
  return root
}
