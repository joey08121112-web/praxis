import { onlineDemo } from '../demo.js'
import { api } from '../api.js'
import { proofPanel } from './skill-sale.js'
import { h, btn, section, dialog, confirmBox, toast, more, money, simulated } from '../ui.js'
const field = (label, control) => h('label', { class: 'field' }, h('span', {}, label), control)
const opt = (value, label) => h('option', { value }, label)
const date = ms => new Date(ms).toLocaleString('zh-CN', { hour12: false })
const refresh = () => window.dispatchEvent(new Event('praxis:refresh'))
const execution = {
  manual: '作者核对后交付',
  rules: onlineDemo ? '按关键词自动交付' : '本机卖方 Agent 自动交付',
  ...(onlineDemo ? {} : { external: '另行授权的外部 Agent 交付' })
}

function ruleEditor() {
  const entries = [], box = h('div', { class: 'trade-rules' })
  function add() {
    const input = h('input', { type: 'text', maxlength: 60, placeholder: '如「报表」' })
    const answer = h('textarea', { rows: 3, maxlength: 1200, placeholder: '只写可以原样交给买家的建议与复验方法，至少 10 字。' })
    const entry = { input, answer }
    const row = h('div', { class: 'trade-rule' }, field('问题包含', input), field('允许交付的答案', answer),
      btn('移除这条规则', () => {
        entries.splice(entries.indexOf(entry), 1)
        row.remove()
      }, { small: true, kind: 'quiet' }))
    entries.push(entry)
    box.append(row)
  }
  add()
  return {
    node: h('div', {}, h('p', { class: 'note' }, '按文字匹配，不会理解所有语义。只有一条规则命中才可自动交付。多条、未命中或识别出不确定表达时，由你接手。每条答案都可能被买家收到。'),
      box, btn('添加规则', () => entries.length < 8 ? add() : toast('最多 8 条'), { small: true, icon: 'plus' })),
    read() {
      const rules = entries.map(({ input, answer }) => ({ contains: input.value.trim(), answer: answer.value.trim() }))
      if (!rules.length || rules.some(r => !r.contains || r.answer.length < 10)) throw Error('请补全规则，每条答案至少 10 字')
      return rules
    }
  }
}

export function publishDialog(c) {
  return dialog(close => {
    const title = h('input', { type: 'text', value: c.name, maxlength: 100 })
    const problem = h('textarea', { value: c.scenario, rows: 2, maxlength: 400 })
    const limits = h('textarea', { value: '仅供本次任务参考，具体适用条件请向作者确认。', rows: 2, maxlength: 300 })
    const price = h('input', { type: 'number', min: '0.01', max: '10', step: '0.01', value: ((c.listing?.price || 2) / 100).toFixed(2) })
    const mode = h('select', {}, Object.entries(execution).map(([k, v]) => opt(k, v)))
    const editor = ruleEditor(), detail = h('div', {})
    const consent = h('input', { type: 'checkbox' }), authorizes = h('input', { type: 'checkbox' })
    const show = () => {
      authorizes.checked = false
      detail.replaceChildren()
      if (mode.value === 'manual') return
      if (mode.value === 'rules') detail.append(editor.node)
      else detail.append(h('p', { class: 'note' }, '发布后，在「个人中心 → Agent 授权」为此版本签发卖方授权。被授权的客户端能看到交接的问题并直接交付，调价后须重新授权。'))
      detail.append(h('label', { class: 'check' }, authorizes, mode.value === 'rules'
        ? (onlineDemo ? '允许演示服务器按以上规则自动交付，无需逐单确认。' : '允许本机 Agent 无需逐单确认，按以上规则交付。') : '同意将本版本的任务交给另行授权的客户端。'))
    }
    mode.addEventListener('change', show)
    const picks = c.cases.map((entry, i) => ({ entry, i, box: h('input', { type: 'checkbox' }) }))
    const steps = [...(c.logic || []), ...(c.steps || [])].slice(0, 8)
    return h('div', { class: 'dlg trade-dialog' }, h('h2', {}, '发布到共享市场'),
      h('p', { class: 'muted' }, onlineDemo ? '其他演示账号可见商品说明、标价、作者 DID、版本、交付方式和校准统计。请只填写虚构资料。' : '同一台服务器上的其他账号和买方 Agent 可见以下商品说明、标价、作者 DID、版本、交付方式和校准统计。'),
      field('公开名称', title), field('适用场景', problem), field('不适用的情况', limits),
      h('div', { class: 'form-line' }, field('每次价格（测试 MEC）', price), field('交付方式', mode)),
      detail, h('br'),
      more('核对仅提交到私有草稿箱的内容',
        h('b', {}, c.name), h('p', {}, c.scenario), h('ol', {}, steps.map(s => h('li', {}, s))),
        h('p', {}, (c.exceptions || []).join('；')),
        picks.length ? h('p', {}, onlineDemo ? '勾选后附加到服务器上的私有草稿箱，买家不可见。' : '勾选后附加到本机草稿箱，买家不可见。') : null,
        picks.map(({ entry, box }) => h('label', { class: 'check' }, box, h('span', {}, entry.text, h('br'), entry.result)))),
      h('label', { class: 'check' }, consent, onlineDemo ? '同意按以上条件模拟出售，并将核对过的摘要提交到演示服务器的私有草稿箱。' : '已核对并脱敏，同意按以上条件出售，摘要提交至本机私有草稿箱。'),
      h('p', { class: 'note' }, '单次使用 · ', simulated(), ' · 暂不上链。交付和验收各限 24 小时。签收或验收期满未拒收时全额给作者，交付前和验收期限内买家可以退款。'),
      h('footer', {}, btn('取消', () => close(), { kind: 'quiet' }), btn('确认发布', async () => {
        if (!consent.checked) throw Error('请先核对并勾选发布授权')
        if (mode.value !== 'manual' && !authorizes.checked) throw Error('请单独确认交付授权')
        if (!price.checkValidity() || !price.value) throw Error('请输入 0.01 到 10.00 之间的价格，最多两位小数')
        const policy = { mode: mode.value }
        if (mode.value !== 'manual') policy.confirmed = true
        if (mode.value === 'rules') policy.rules = editor.read()
        await api('capabilities/' + c.id + '/submit', {
          confirmed: true, revision: c.versions.at(-1).v, price: Math.round(Number(price.value) * 100),
          cases: picks.filter(p => p.box.checked).map(p => p.i),
          publication: { title: title.value, problem: problem.value, limits: limits.value, execution: policy }
        })
        close()
        toast('已发布，其他账号可以询价购买')
        refresh()
      }, { kind: 'primary' })))
  })
}

export function tradingGrants(clients, offers) {
  const name = h('input', { type: 'text', maxlength: 48, placeholder: '例如 Claude Desktop', autocomplete: 'off' })
  const permission = h('select', {}, opt('buyer_agent', '买方 · 搜索与询价'), opt('seller_tasks', '卖方 · 处理指定版本'))
  const days = h('select', {}, [1, 7, 30].map(n => opt(String(n), n + ' 天')))
  const version = h('select', {}, offers.map(o => opt(o.passport.hash, o.title + ' · v' + o.passport.version)))
  const scope = h('div')
  function update() {
    scope.replaceChildren()
    if (permission.value === 'seller_tasks') scope.append(offers.length ? field('授权的在售版本', version) :
      h('p', { class: 'note' }, '先发布一项选择「外部 Agent 交付」的能力。'))
    scope.append(h('p', { class: 'note' }, permission.value === 'buyer_agent'
      ? '可查公开市场、询价并交接你已确认的订单。只能查看该授权发起的任务与交付，不能签名、付款或签收。'
      : '可读取此版本已交接的任务并代表你交付结果。不会获得原始经验、规则、草稿或账本。'))
  }
  update()
  permission.addEventListener('change', update)
  async function issue() {
    const label = name.value.trim()
    if (!label) throw Error('请填写交易客户端名')
    const seller = permission.value === 'seller_tasks'
    if (seller && !version.value) throw Error('请先选择可交付的版本')
    const selected = offers.find(o => o.passport.hash === version.value)
    const data = { permission: permission.value, days: Number(days.value), confirmed: true, name: label, ...(seller ? { passport: version.value } : {}) }
    const scopeText = seller ? '可处理「' + selected.title + '」v' + selected.passport.version + ' 的问题并直接交付。' : '可询价和交接本授权下你逐单确认的任务，并读取结果。'
    if (!await confirmBox('授权给 ' + label + '？', scopeText + '授权期 ' + data.days + ' 天，可随时撤销。', { ok: '确认交易授权' })) return
    const g = await api('trade/grants', data)
    await dialog(close => h('div', { class: 'dlg' }, h('h2', {}, '保存' + (seller ? '卖方' : '买方') + '授权'),
      h('p', { class: 'muted' }, '仅显示一次，请存入客户端的安全凭据管理器。不要在聊天中发送。'),
      h('pre', { class: 'secret-box', 'aria-label': '交易令牌' }, g.token),
      h('footer', {}, btn('复制令牌', async () => { await navigator.clipboard.writeText(g.token); toast('已复制') }),
        btn('保存好了', () => close(true), { kind: 'primary' }))))
    refresh()
  }
  return section('交易 Agent 授权', null, h('div', { class: 'panel' },
    h('div', { class: 'form-line' }, field('交易客户端名', name), field('用途', permission), field('交易授权期限', days)),
    scope, h('br'), btn('创建交易授权', issue, { kind: 'primary' }),
    more('接入 Codex、Claude 或独立 Agent',
      h('p', {}, '买方 MCP 地址（Streamable HTTP）'), h('code', {}, location.origin + '/mcp/buyer'),
      h('p', {}, 'stdio 启动命令为 node apps/studio/scripts/buyer-mcp.mjs，PRAXIS_TRADE_TOKEN_FILE 指向权限为 0600 的独立令牌文件。'),
      h('p', {}, 'A2A 1.0 发现地址'), h('code', {}, location.origin + '/.well-known/agent-card.json'),
      h('p', {}, 'HTTP 请求使用独立交易令牌作为 Bearer 凭据。不要使用草稿令牌。'))),
    clients.length ? h('div', { class: 'list note-list' }, clients.map(c => h('div', { class: 'setting' },
      h('div', { class: 'identity-text' }, h('b', {}, c.name), h('p', {}, c.permission === 'buyer_agent' ? '买方' : '卖方 · ' + c.passport.slice(0, 10),
        ' · ', c.active ? date(c.expires) + ' 到期' : c.revoked ? '已撤销' : '已过期')),
      c.active ? btn('撤销交易授权', async () => {
        if (!await confirmBox('撤销 ' + c.name + '？', '此客户端将不能再访问相关任务。已托管的订单可由本人继续处理。', { ok: '确认撤销', danger: true })) return
        await api('trade/grants/' + c.id + '/revoke', {})
        refresh()
      }, { small: true, kind: 'danger' }) : null))) : null)
}

export function quoteTerms(q) {
  return h('dl', { class: 'kv trade-terms' },
    h('dt', {}, '提供者'), h('dd', {}, q.item.author),
    h('dt', {}, '能力版本'), h('dd', {}, 'v' + q.item.passport.version + ' · ' + q.item.passport.short),
    h('dt', {}, '许可'), h('dd', {}, '限本单使用一次 · ' + (q.item.terms.skill ?
      'Skill 第 ' + q.item.terms.skill.serial + ' 版' : execution[q.item.execution])),
    h('dt', {}, '本次报价'), h('dd', {}, money(q.price) + (onlineDemo ? ' · 模拟托管' : ' · 本机模拟托管')),
    h('dt', {}, '有效期至'), h('dd', {}, date(q.expires)),
    h('dt', {}, '交付和验收'), h('dd', {}, '各 24 小时。交付前逾期退回买家，验收期限内可拒收，期满未拒收结算给作者。'))
}

export function revokeRelease(id, passport, version, skill) {
  return btn('撤销本版许可', async () => {
    const which = skill ? 'Skill 第 ' + skill.serial + ' 版' : 'v' + version
    if (!await confirmBox('撤销 ' + which + ' 的所有使用许可？',
      (skill ? '包括本版调价前后的全部订单。' : '') +
      '将停止这个版本的全部任务，未结算订单会原路退款，已结算订单不受影响。无法撤回已经被读取的内容。若只想停止接新单，请选择下架。',
      { ok: '撤销并退回托管款', danger: true })) return
    const data = await api('capabilities/' + id + '/revoke', { passport, confirmed: true, build: skill?.build })
    toast('已撤销，退回 ' + data.refunded + ' 笔托管款')
    refresh()
  }, { kind: 'danger', small: true })
}

export async function verifyOrder(o) {
  const result = await api('orders/' + o.id + '/verify')
  if (result.id !== o.id || result.status !== o.status || result.mode !== 'offline' ||
      result.state.report !== (o.delivery?.hash ?? null) || result.wasmSha256 !== o.escrow.wasmSha256) throw Error('订单有更新，请刷新后核验')
  const actions = { publish: '登记', buy: '托管', claim: '领取', deliver: '交付', accept: '签收放款',
    revoke: '撤销', refund: '退款', return_funds: '原路退款', release: '逾期结算' }
  const state = result.state
  if (o.item.skill && (!result.releaseVerified || result.skill?.build !== o.item.skill.build ||
      state.receipt !== o.delivery?.receipt || result.executionVerified !== !!o.delivery)) throw Error('Skill 回执不符')
  return dialog(close => h('div', { class: 'dlg' },
    h('h2', {}, onlineDemo ? '演示合约重放通过' : '本地合约重放通过'),
    result.skill ? proofPanel(result.skill, state.receipt) : null,
    h('p', { class: 'muted' }, '已逐步执行同一份 Wasm，核对版本、问题摘要、订单状态和转账指令。没有向 ME 网络广播。'),
    h('dl', { class: 'kv trade-terms' },
      h('dt', {}, '本单流程'), h('dd', {}, result.steps.map(s => actions[s]).join(' → ')),
      h('dt', {}, '托管金额'), h('dd', {}, state.price + ' umec'),
      h('dt', {}, '收款方'), h('dd', {}, result.recipient || (onlineDemo ? '仍在模拟托管中' : '仍在本地合约中')),
      h('dt', {}, '剩余调用'), h('dd', {}, String(state.remaining) + ' 次'),
      h('dt', {}, '订单编号'), h('dd', {}, o.id),
      h('dt', {}, 'Wasm SHA-256'), h('dd', { class: 'mono' }, result.wasmSha256),
      h('dt', {}, '问题摘要'), h('dd', { class: 'mono' }, state.task),
      state.report ? h('dt', {}, '交付摘要') : null, state.report ? h('dd', { class: 'mono' }, state.report) : null),
    h('p', { class: 'note' }, onlineDemo ? '演示核验不能证明链上付款或交付质量。导出凭证后可离线重放。' : '本机核验无法证明链上付款或交付质量。导出凭证后可在另一台电脑离线重放。'),
    h('footer', {}, btn('完成', () => close(), { kind: 'primary' }))))
}
