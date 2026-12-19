import { onlineDemo } from '../demo.js'
import { h, btn, more, svg, toast } from '../ui.js'
import { api } from '../api.js'
import { suggestedFacts } from './skill-facts.js'

// 表单直接表达已确认的事实。空值保留为未知，示例点击后走同一条服务端试用路径。
export function trialPanel(d, path) {
  const { policy: p, criteria: c, versionId } = d
  const guide = p.id === 'guide', choice = p.id === 'choice'
  const initial = () => ({
    applies: null, exception: 'unknown',
    ...(guide ? { known: c.signals.map(() => false) } : choice ? { condition: null } : { gate: null, value: null })
  })
  let facts = initial(), change = 0, example = false
  const form = h('div', { class: 'skill-facts' })
  const outcome = h('div', { class: 'skill-result', role: 'status', 'aria-live': 'polite', tabindex: '-1' })
  const warning = h('p', { class: 'skill-error', role: 'alert' })
  const submit = btn('运行试用', () => run(true), { kind: 'primary', icon: 'spark' })
  const picker = guide || choice ? null : quickInput()
  let number
  function quickInput() {
    const text = h('textarea', { rows: 2, maxlength: 180, autocomplete: 'off', spellcheck: 'false', 'aria-label': '新的情况',
      placeholder: p.id === 'qa' ? '图像清晰，外观瑕疵为 3 处' : '凭证齐全，商品金额为 66 元' })
    const note = h('p', { class: 'note', role: 'status' }, '原文只在本页使用，核对表单后再运行。')
    const box = more('从一句话填入条件', text, btn('填入条件', () => {
      const extracted = suggestedFacts(p.id, text.value)
      if (!extracted) {
        note.textContent = '没有识别出明确的条件。请按示例填写，或直接使用下方表单。'
        return
      }
      clear()
      facts = { ...initial(), ...extracted }
      draw()
      note.textContent = '已填到下方。请核对每一项，尤其是适用范围和例外。'
    }, { small: true }), note)
    text.addEventListener('input', () => {
      clear()
      facts = initial()
      draw()
      note.textContent = '原文留在本页。只提取明确的条件和整数，不推断适用范围和例外。'
    })
    return { box, empty() {
      text.value = ''
      note.textContent = '原文只在本页使用，核对表单后再运行。'
      box.open = false
    } }
  }
  function clear() {
    change++
    example = false
    warning.textContent = ''
    outcome.dataset.kind = 'idle'
    outcome.replaceChildren(h('h2', {}, '这次会怎么判断？'),
      h('p', {}, '选一个示例立即试跑，或填写你自己的情况。说不准的条件可以保留「未知」。'))
  }
  function group(key, title, choices) {
    const set = h('fieldset', { class: 'skill-question' }, h('legend', {}, title))
    const buttons = choices.map(([v, text]) => h('button', { type: 'button', 'aria-pressed': String(facts[key] === v),
      onclick: () => {
        clear()
        facts[key] = v
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(choices[i][0] === v)))
      } }, text))
    set.append(h('div', { class: 'skill-choices' }, buttons))
    return set
  }
  function draw() {
    number = null
    const scope = group('applies', '适用于上面的场景吗？', [[true, '适用'], [false, '不适用'], [null, '未知']])
    const exceptions = group('exception', '是否遇到了例外？', [['none', '没有'], ['unknown', '未知'], ...c.exceptions.map((e, i) => [i, e])])
    form.replaceChildren(scope, exceptions)
    if (guide) {
      form.append(h('fieldset', { class: 'skill-question' }, h('legend', {}, '勾选你已经核实的信号'),
        c.signals.map((signal, index) => {
          const input = h('input', { type: 'checkbox', checked: facts.known[index], onchange: () => {
            clear()
            facts.known[index] = input.checked
          } })
          return h('label', { class: 'skill-check' }, input, signal)
        })))
    } else if (choice) {
      form.append(group('condition', '「' + p.condition + '」是否成立？', [[true, '成立'], [false, '不成立'], [null, '未知']]))
    } else {
      number = h('input', { type: 'text', inputmode: 'numeric', maxlength: '16', placeholder: '不知道可留空',
        value: facts.value ?? '', autocomplete: 'off', oninput: clear })
      form.append(group('gate', p.gate + '？', [[true, p.id === 'qa' ? '清晰' : '齐全'], [false, p.id === 'qa' ? '模糊' : '不全'], [null, '未知']]),
        h('label', { class: 'field skill-number' }, h('span', {}, p.field + '（' + p.unit + '）'), number))
    }
  }
  async function run(focus) {
    warning.textContent = ''
    if (number) {
      const v = number.value.trim().normalize('NFKC')
      if (v && (!/^\d+$/.test(v) || !Number.isSafeInteger(Number(v)))) {
        warning.textContent = '请输入非负整数。信息不明时请留空。'
        number.focus()
        return
      }
      facts.value = v === '' ? null : Number(v)
    }
    const seq = ++change
    const old = () => seq !== change || !outcome.isConnected
    try {
      const r = await api(path, { versionId, input: facts })
      if (old()) return
      const status = { decision: '判断建议', ask: '需要补问', exception: '命中例外', guide: '个人建议', outside: '超出范围' }
      outcome.dataset.kind = r.kind
      const contents = [
        h('div', { class: 'skill-kicker' }, svg('spark'), example ? '示例试跑 · ' : '本次试用 · ', status[r.kind]),
        h('h2', {}, r.title), h('p', {}, r.reason)
      ]
      if (r.steps.length) contents.push(h('h4', {}, '你的执行步骤'), h('ol', {}, r.steps.map(s => h('li', {}, s))))
      if (c.basis && ['guide', 'decision'].includes(r.kind)) contents.push(more('当时的判断依据', h('p', {}, c.basis)))
      if (['guide', 'decision'].includes(r.kind)) contents.push(btn('复制建议', async () => {
        await navigator.clipboard.writeText([r.title, r.reason, ...r.steps].join('\n'))
        toast('已复制本次建议')
      }, { kind: 'quiet', small: true, icon: 'copy' }))
      outcome.replaceChildren(...contents)
      if (focus || window.matchMedia('(max-width: 960px)').matches) outcome.focus({ preventScroll: false })
    } catch (e) {
      if (old()) return
      if ([403, 404, 409].includes(e.status)) {
        toast(e.message, 'error')
        window.dispatchEvent(new Event('praxis:refresh'))
        return
      }
      outcome.replaceChildren(h('h3', {}, '本次未运行'), h('p', {}, e.message),
        btn('重新检查版本', () => window.dispatchEvent(new Event('praxis:refresh')), { small: true }))
      outcome.dataset.kind = 'ask'
    }
  }
  function reset() {
    clear()
    picker?.empty()
    facts = initial()
    draw()
  }
  const sample = (title, input) => btn(title, async () => {
    clear()
    picker?.empty()
    facts = { ...initial(), applies: true, exception: 'none', ...input }
    example = true
    draw()
    await run(false)
  }, { small: true })
  const demos = guide
    ? [sample('信息齐全', { known: c.signals.map(() => true) }), sample('少一项信号', { known: c.signals.map((_, i) => i > 0) })]
    : choice ? [sample('条件成立', { condition: true }), sample('条件不成立', { condition: false })]
      : [sample('刚好 ' + p.limit + p.unit, { gate: true, value: p.limit }), sample('超过上限', { gate: true, value: p.limit + 1 }),
          sample(p.id === 'qa' ? '清晰度未知' : '凭证未知', { gate: null, value: Math.floor(p.limit / 2) })]
  reset()
  return h('section', { class: 'panel skill-trial', 'aria-label': '试用个人 Skill' },
    h('div', { class: 'skill-split' }, h('h2', {}, '试用个人 Skill'), h('span', { class: 'skill-mode' }, p.label, onlineDemo ? ' · 服务器规则试算' : ' · 本机规则')),
    h('div', { class: 'row-actions skill-demos' }, h('span', { class: 'note' }, '用示例试跑'), demos, sample('遇到例外', { exception: 0 })),
    h('div', { class: 'skill-layout' },
      h('div', {}, picker?.box, form, warning, h('div', { class: 'row-actions' }, submit, btn('清空', reset, { kind: 'quiet' }))),
      h('div', { class: 'skill-output' }, outcome,
        h('p', { class: 'note' }, '输入和结果不保存，不计入校准。本版尚未独立评测。'),
        more('查看本版判断方法', h('ul', {}, c.logic.map(s => h('li', {}, s)))))))
}
