import { onlineDemo } from '../demo.js'
import { api } from '../api.js'
import { h, btn, dialog, more, toast, money } from '../ui.js'

const field = (label, control) => h('label', { class: 'field' }, h('span', {}, label), control)
const check = () => h('input', { type: 'checkbox' })
const agree = (input, label) => h('label', { class: 'check' }, input, h('span', {}, label))
const prefix = id => 'capabilities/' + id + '/skill'
const back = close => btn('取消', () => close(), { kind: 'quiet' })
const names = { guide: '步骤提示', choice: '条件判断', returns: '退货复核', qa: '外观质检' }

export function describeFacts(skill, facts) {
  const q = skill.questions
  if (skill.kind === 'guide') return '已核实 ' + facts.known.filter(Boolean).length + ' / ' + q.length + ' 项'
  if (skill.kind === 'choice') return q[0] + (facts.condition ? ' · 成立' : ' · 不成立')
  return q[0] + (facts.gate ? ' · 是，' + q[1] + ' ' + facts.value : ' · 否')
}

export function proofPanel(s, receipt) {
  return h('div', { class: 'skill-proof' },
    h('b', {}, 'Skill 第 ' + s.serial + ' 版 · ' + names[s.kind]),
    h('p', {}, '作者核对过 ' + s.trials + ' 个试算结果。' + (receipt ? (onlineDemo ? '演示合约已验证本单执行回执。' : '本机合约已验证这笔订单的执行回执。') : '限本单执行，不提供源文件。')),
    h('p', { class: 'note' }, (onlineDemo ? '由演示服务签名。' : '由本机服务签名。') + '签名可核对版本与结果的关联，判断质量仍需你确认。'),
    more('查看版本凭证', h('dl', { class: 'kv trade-terms' },
      [['包指纹', s.build], ['核验记录摘要', s.validation], ['执行器摘要', s.executor],
        ['服务公钥', s.verifier], ['执行回执', receipt]].filter(([, v]) => v)
        .map(([k, v]) => [h('dt', {}, k), h('dd', { class: 'mono' }, v)]))))
}

// 能力页的通用「出售」仍可用于人工等交付。切换前说清会停用哪一版个人包。
export async function selectSale(c) {
  if (c.skill?.state !== 'active') return true
  const action = await dialog(close => h('div', { class: 'dlg skill-sale' },
    h('h2', {}, '要出售哪种服务？'),
    h('p', {}, '保留第 ' + c.skill.serial + ' 版的判断方式，买家可按单核验执行回执。'),
    btn('核验并出售这版 Skill', () => close('skill'), { kind: 'primary' }),
    h('p', { class: 'note' }, onlineDemo ? '选择其他方式会停用当前个人 Skill，需另行设置人工或关键词交付。' : '选择其他方式会停用当前个人 Skill，需另行设置人工、关键词或外部 Agent 交付。'),
    h('footer', {}, back(close), btn('停用并选择其他方式', () => close('other')))))
  if (action === 'skill') await offerSkill(c.id)
  return action === 'other'
}

export async function offerSkill(id, active) {
  const d = active ?? await api(prefix(id))
  if (d.state !== 'active') throw Error('请先生成并试用个人 Skill')
  return dialog(close => {
    const panel = h('div', { class: 'dlg trade-dialog skill-sale' })
    const title = h('input', { type: 'text', value: d.title, maxlength: 100 })
    const problem = h('textarea', { rows: 2, maxlength: 400, value: d.criteria.scenario })
    const limits = h('textarea', { rows: 2, maxlength: 300, placeholder: '用脱敏文字写明不适用的情况，买家据此排除例外' })
    const price = h('input', { type: 'number', min: '0.01', max: '10', step: '0.01', value: '0.02' })
    const start = () => {
      panel.replaceChildren(h('p', { class: 'skill-kicker' }, '1 / 2　公开说明'),
        h('h2', {}, '按次出售 Skill 第 ' + d.serial + ' 版'),
        h('p', {}, onlineDemo ? '其他演示账号可见以下说明、价格、作者 DID 和校准统计。请只填写虚构资料。' : '同机账号和买方 Agent 可查看以下说明、价格、作者 DID 和校准统计。请删去姓名、内部资料和私有规则。'),
        field('公开名称', title), field('适用场景', problem), field('不适用的情况', limits),
        field('每次价格（测试 MEC）', price),
        h('p', { class: 'note' }, '下一步将用此版本试算。核验前不会发布或提交草稿。'),
        h('footer', {}, back(close), btn('查看试算结果', async () => {
          if (!price.checkValidity() || !price.value) throw Error('请输入 0.01 到 10.00 之间的价格，最多两位小数')
          const review = await api(prefix(id) + '/sale-preview', { versionId: d.versionId,
            price: Math.round(Number(price.value) * 100), publication: { title: title.value, problem: problem.value, limits: limits.value } })
          show(review)
        }, { kind: 'primary' })))
    }
    function show(p) {
      const { review, publication, draft, serial } = p
      const rows = review.runs.map(r => ({ ...r, box: check() }))
      const consent = check(), summary = check()
      panel.replaceChildren(h('p', { class: 'skill-kicker' }, '2 / 2　核验与授权'),
        h('h2', {}, publication.title + ' · 第 ' + serial + ' 版'),
        h('p', {}, publication.problem), h('p', {}, publication.limits),
        h('p', { class: 'note' }, money(p.price) + ' / 次 · 当前修订校准一致 ' + p.matched + ' 次'),
        more('查看买家将收到的包指纹', h('p', { class: 'mono' }, p.build)),
        h('h3', {}, '对买家公开的输入项'), h('ul', {}, review.questions.map(q => h('li', {}, q))),
        h('h3', {}, '请逐项核对实际运行结果'),
        h('p', { class: 'note' }, '以下样例均适用且无例外。买家只收到本单对应的建议。' +
          (review.kind === 'guide' ? '缺项是拒绝下单的示例。齐全后只交付第一步。' : '')),
        ...rows.map(r => h('label', { class: 'check skill-run' }, r.box, h('span', {},
          h('small', {}, describeFacts(review, r.facts)), h('b', {}, r.text)))),
        more('核对提交到私有草稿箱的摘要', h('b', {}, draft.title), h('p', {}, draft.situation),
          h('ol', {}, draft.steps.map(s => h('li', {}, s))), h('p', {}, draft.limits)),
        agree(summary, onlineDemo ? '我已核对摘要，同意提交到演示服务器的私有草稿箱。' : '已核对脱敏内容，同意将上述摘要送入本机私有草稿箱。'),
        agree(consent, onlineDemo ? '我确认试算结果，授权公开上述信息，并允许演示服务器按订单执行这一版 Skill。' : '我确认这些结果符合我的判断，授权公开上述信息，并允许本机服务按订单自动执行这一版 Skill。'),
        h('p', { class: 'note' }, '确认后结束个人试用，在作者空间加密保留本版。下架只停止新单，撤销本版会退回未结算订单。交付前买家可随时退款，交付后可在 24 小时验收期限内拒收。买家签收或期满未拒收时，作者获得全部测试额度。'),
        h('footer', {}, btn('返回修改', start, { kind: 'quiet' }), btn('授权并发布', async () => {
          if (!rows.every(r => r.box.checked)) throw Error('请逐项核对本版的试算结果')
          if (!summary.checked || !consent.checked) throw Error('请确认私有摘要和本版出售授权')
          await api(prefix(id) + '/publish', { reviewId: p.reviewId, versionId: p.versionId, build: p.build,
            verified: true, authorizeSale: true, confirmed: true })
          close()
          toast('已发布，其他账号可以按次购买')
          location.hash = '#/market/item/cap-' + id
        }, { kind: 'primary' })))
      panel.closest('dialog')?.scrollTo(0, 0)
    }
    start()
    return panel
  })
}

export function buyerInputs(s) {
  const scope = check()
  const choose = (yes, no) => h('select', {}, h('option', { value: '' }, '请选择'),
    h('option', { value: 'yes' }, yes), h('option', { value: 'no' }, no))
  const container = h('div', { class: 'skill-sale' })
  let read
  if (s.kind === 'guide') {
    const boxes = s.questions.map(check)
    container.append(h('p', {}, '本单只提供第一步建议。请勾选已核实的项目，若有缺项请先补齐再下单。'),
      s.questions.map((q, i) => agree(boxes[i], q)))
    read = () => {
      if (boxes.some(b => !b.checked)) throw Error('请全部核实后再下单')
      return { known: boxes.map(b => b.checked) }
    }
  } else {
    const choice = s.kind === 'choice'
    const pick = choose(choice ? '成立' : '是', choice ? '不成立' : '否')
    container.append(field(s.questions[0], pick))
    const n = h('input', { type: 'number', min: 0, step: 1, inputmode: 'numeric' })
    if (!choice) {
      const numeric = field(s.questions[1], n)
      numeric.hidden = true
      pick.addEventListener('change', () => { numeric.hidden = pick.value !== 'yes' })
      container.append(numeric)
    }
    read = () => {
      if (!pick.value) throw Error('请确认判断条件')
      const gate = pick.value === 'yes'
      if (choice) return { condition: gate }
      if (gate && (!n.value || !n.checkValidity() || !Number.isSafeInteger(n.valueAsNumber))) throw Error('请输入非负整数')
      return { gate, value: gate ? n.valueAsNumber : null }
    }
  }
  container.append(agree(scope, '我已核对适用范围，确认本次没有命中例外。'))
  return { container, read() {
    if (!scope.checked) throw Error('请先确认适用范围和例外')
    return { applies: true, exception: 'none', ...read() }
  } }
}
