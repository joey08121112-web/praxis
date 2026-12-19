// 个人中心：我的钱包、我的收益、Agent 授权、隐私设置、评审认证
import { onlineDemo, eventLabel } from '../demo.js'
import { h, btn, svg, sample, section, toast, toggle, confirmBox, more, money, simulated, closed, when, ORDER, empty } from '../ui.js'
import { api } from '../api.js'
import { subPage } from '../nav.js'
import { tradingGrants } from './exchange.js'
import { openBackup } from './experience.js'
import { security, identity, grants } from './account.js'

const open = target => async () => { const { url } = await api('links/' + target, {}); window.open(url, '_blank', 'noopener,noreferrer') }
const row = (title, text, control) => h('div', { class: 'setting' }, h('div', {}, h('b', {}, title), text ? h('p', {}, text) : null), control || null)

export async function wallet() {
  const [w, link] = await Promise.all([api('wallet'), onlineDemo ? null : api('integrations')])
  const page = subPage('me', 'wallet', { lead: '买和卖都用同一个钱包。购买时付款先进入托管；出售的收益在买家签收后到账。', action: simulated('演示额度 · 模拟结算') })
  page.append(h('div', { class: 'id-card' },
    h('p', { class: 'label' }, onlineDemo ? '跨账号可用 · 演示额度' : '跨账号可用 · 本机额度'), h('p', { class: 'balance' }, money(w.available)),
    w.balance !== w.available ? h('p', { class: 'label' }, '含模拟买家收益的演示余额 ' + money(w.balance) + '，模拟收益不能用于跨账号购买。') : null,
    h('p', { class: 'label' }, onlineDemo ? '我的演示身份（DID，买卖共用）' : '我的身份（本机 DID，买卖共用）'), h('p', { class: 'did' }, w.identity),
    h('div', { class: 'row-actions' },
      btn('复制身份', async () => { await navigator.clipboard.writeText(w.identity); toast('已复制') }, { small: true }),
      h('span', { class: 'label' }, w.chain.name + ' · ' + w.chain.id + ' · 钱包未连接'))),
    h('p', { class: 'note' }, h('br'), '初始演示额度 ' + money(w.start) + '。不涉及真实资金，不能充值或提现。' + (onlineDemo ? '演示 DID 不能接收转账。' : '本机 DID 不是钱包地址，不能接收转账。')))
  page.append(h('br'), h('div', { class: 'stats' },
    h('div', {}, h('b', {}, money(w.held)), h('span', {}, '我付款、在托管中')),
    h('div', {}, h('b', {}, money(w.incoming)), h('span', {}, '买家付款、待我交付或待签收')),
    h('div', {}, h('b', {}, money(w.spent)), h('span', {}, '累计购买支出')),
    h('div', {}, h('b', {}, money(w.earned)), h('span', {}, '累计出售收入'))))
  page.append(section('收支明细', null, w.ledger.length
    ? h('div', { class: 'list' }, w.ledger.map(e => h('a', { class: 'item', href: '#/order/' + e.order },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, e.title), h('div', { class: 'sub' }, eventLabel(e.text))),
      h('div', { class: 'meta' }, h('span', { class: 'price' }, money(e.amount, true)), h('br'), when(e.at)))))
    : h('div', { class: 'list' }, empty('还没有收支', '购买或出售一项能力后，明细会出现在这里。'))))
  page.append(section('链上钱包', null, h('div', { class: 'list' },
    row(['Meta Earth 钱包 ', closed('未连接')], onlineDemo ? '跨账号订单在演示服务器上运行 ME 合约。可在订单页核验并导出凭证。交易未广播到测试网。' : '跨账号订单在本地运行 ME 测试网合约。可从订单页核验合约、导出凭证。未广播到测试网。'),
    !onlineDemo && row('交易台', link.field.online ? '运行中。链上托管验证版的订单、退款与测试网授权在这里。' : '未运行。运行 npm run dev 启动。',
      link.field.online ? btn('打开交易台', open('field'), { small: true, icon: 'out' }) : null))))
  page.append(more('钱是怎么流转的？', h('p', {}, '买家付款后，钱先进入托管，作者和平台都拿不到。作者交付后，买家可以独立复验：满意就签收，钱结算给作者；不满意或作者未交付，买家可以退款。已经结算的订单不能再退款。'),
    h('p', {}, '原始经验、私有规则和交付内容都留在链下；接入链上结算后，链上只保存地址、版本、价格、状态和摘要。')))
  return page
}

export async function earnings() {
  const e = await api('earnings')
  const page = subPage('me', 'earnings', { lead: '你的能力被谁用了、创造了多少价值。数字来自你在订单中心的出售订单。', action: simulated() })
  page.append(h('div', { class: 'stats' },
    h('div', {}, h('b', {}, money(e.total)), h('span', {}, '累计收益')),
    h('div', {}, h('b', {}, money(e.month)), h('span', {}, '本月')),
    h('div', {}, h('b', {}, money(e.pending)), h('span', {}, '待交付或待签收')),
    h('div', {}, h('b', {}, e.count), h('span', {}, '出售订单'))))
  if (!e.count) {
    page.append(h('br'), h('div', { class: 'list' }, empty('还没有收益', '把一项已校准的能力定价发布。其他用户签收后就会在这里看到收益。',
      h('a', { class: 'btn primary', href: '#/orders/sold' }, '去我出售的'))))
    return page
  }
  const max = Math.max(1, ...e.trend)
  const bars = h('div', { class: 'bars', 'aria-label': '最近 7 天结算的收益' }, e.trend.map(n => { const s = h('span', { title: money(n) }); s.style.height = Math.max(2, n / max * 100) + '%'; return s }))
  page.append(section('最近 7 天', null, h('div', { class: 'panel' }, bars)))
  page.append(section('按能力', null, h('div', { class: 'list' }, e.byCap.map(c => h('a', { class: 'item', href: '#/capability/' + c.capId },
    h('div', { class: 'grow' }, h('div', { class: 'title' }, c.title), h('div', { class: 'sub' }, c.orders + ' 笔订单')), h('div', { class: 'price' }, money(c.earned)))))))
  page.append(section('出售记录', h('a', { href: '#/orders/sold' }, '订单中心'), h('div', { class: 'list' }, h('table', { class: 'records' },
    h('thead', {}, h('tr', {}, ['时间', '买家', '能力', '金额', '状态'].map(t => h('th', {}, t)))),
    h('tbody', {}, e.records.map(r => h('tr', {}, h('td', {}, when(r.at)), h('td', {}, r.who), h('td', {}, h('a', { href: '#/order/' + r.id }, r.what)), h('td', { class: 'price' }, money(r.amount)), h('td', {}, ORDER[r.status]))))))))
  return page
}

export async function agent() {
  const [link, { user }, clients, trades, market] = await Promise.all([api('integrations'), api('auth/me'), api('mcp/grants'), api('trade/grants'), api('market')])
  const page = subPage('me', 'agent', { lead: '你的 Personal Agent 可以做什么、不能做什么，都由你决定。' })
  page.append(identity(user), tradingGrants(trades, market.items.filter(o => o.mine && o.execution === 'external')), grants(user, clients))
  page.append(section('Agent 的权限', null, h('div', { class: 'list' },
    row(['提交经验摘要 ', h('span', { class: 'chip' }, link.inbox.online ? '逐次确认' : '当前不可用')], '每次先核对四项摘要，确认后才存入本机私有草稿箱。'),
    row(['用 Praxis 的方式采访你 ', h('span', { class: 'chip live' }, '可用')], '加载 skills/praxis-interview/SKILL.md 后，Agent 用与这里相同的规则采访你：一次一问、不诱导、最后由你确认。'),
    row(['交接已托管的订单 ', h('span', { class: 'chip live' }, '可用')], '使用独立交易授权。买家确认报价后，Agent 可以提交这笔订单并接收结果。'),
    row(['替你购买、定价、签名或付款 ', h('span', { class: 'chip' }, '永不开放')], 'Agent 不提供登记、上架、签名、付款类工具。这些操作只能由你本人在 Praxis 中完成。'))))
  page.append(section('接入方式（MCP）', null, h('div', { class: 'list' },
    row('经验草稿箱', link.inbox.online ? '运行中。Agent 提交的经验先进入这里，由你核对。' : (link.inbox.reason || '未运行') + '。运行 npm run dev 启动。',
      h('div', { class: 'row-actions' }, h('span', { class: 'dot' + (link.inbox.online ? '' : ' off') }), link.inbox.online ? btn('打开', open('inbox'), { small: true }) : null)),
    h('div', { class: 'setting' }, h('div', {}, h('b', {}, '在 AI 客户端中添加'),
      h('p', {}, 'HTTP 地址为 ', h('code', {}, link.mcp.inboxUrl), '，使用客户端的 Bearer 令牌设置。'),
      h('p', {}, '使用 stdio 时，在项目目录运行 node apps/inbox/src/server.mjs。通过 PRAXIS_MCP_TOKEN_FILE 指向仅本人可读写的令牌文件（0600），也可用 PRAXIS_MCP_TOKEN 注入。'))))))
  return page
}

export async function privacy() {
  const [s, { user }] = await Promise.all([api('settings'), api('auth/me')])
  const save = patch => api('settings', patch)
  const page = subPage('me', 'privacy', { lead: onlineDemo ? '你可以管理演示账号，查看哪些内容会向其他用户公开。' : '你的采访和能力只保存在这台电脑上。AI 什么时候可以来找你聊，也由你决定。' })
  page.append(security(user))
  const name = h('input', { type: 'text', value: s.profile.name, placeholder: onlineDemo ? '输入虚构昵称' : '怎么称呼你', maxlength: '40' })
  page.append(section('个人资料', null, h('div', { class: 'list' },
    row('称呼', '只用于首页问候，不会出现在你的能力或订单里。', h('div', { class: 'row-actions' }, name, btn('保存', async () => { await save({ profile: { name: name.value.trim() } }); toast('已保存') }, { small: true }))))))
  const seg = (values, cur, label, patch) => h('div', { class: 'seg' }, values.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(cur === v), onclick: async e => {
    await save(patch(v)); [...e.target.parentNode.children].forEach(b => b.setAttribute('aria-pressed', String(b === e.target)))
  } }, l)))
  page.append(section(onlineDemo ? '首页偏好' : 'AI 什么时候可以来找你', null, h('div', { class: 'list' },
    !onlineDemo && row('日常观察', '在授权的记忆里发现反复出现的判断时，在首页轻轻提示一次。', toggle(s.interview.daily, v => save({ interview: { daily: v } }), '日常观察')),
    !onlineDemo && row('提醒频率', null, seg([['weekly', '每周'], ['daily', '每天']], s.interview.frequency, '提醒频率', v => ({ interview: { frequency: v } }))),
    !onlineDemo && row('关键决策时邀请', '在 Codex 里纠正建议或改变方案后，个人 Agent 可在任务收尾时根据相关记忆邀请你。', toggle(s.interview.moments, v => save({ interview: { moments: v } }), '关键决策时邀请')),
    !onlineDemo && row('任务结束后复盘', 'Codex 在相关工作或学习任务结束时检查线索。与首页共用提醒频率。', toggle(s.interview.review, v => save({ interview: { review: v } }), '任务结束后复盘')),
    row('首页同时显示的发现卡', '越少越不打扰。', seg([[1, '1 张'], [2, '2 张'], [3, '3 张']], s.interview.maxCards, '发现卡', v => ({ interview: { maxCards: v } }))))))
  page.append(section(onlineDemo ? '数据存储与公开范围' : '什么会离开这台电脑', null, h('div', { class: 'list' },
    row('采访记录与能力全文', onlineDemo ? '记录会发送到演示服务器，默认不会在市场公开。请勿填写个人信息或工作机密。' : '只保存在本机（.run/studio），不会上传。'),
    onlineDemo && row('可选的智谱追问', '默认关闭。普通采访中若有「开启智谱追问」按钮，只有你确认本次启用后，演示服务器才会把上一条回答的前 160 字和本轮目标发送给智谱 GLM-5.3-Flash。请只用虚构资料。可随时关闭，离开采访页面后自动关闭。'),
    row('发布到市场的内容', '其他账号可见你核对过的公开说明、作者 DID、价格、版本、交付方式和校准统计。' + (onlineDemo ? '交易双方可查看订单中的问题与交付内容。' : '订单问题与交付仅对双方及获授权的客户端开放。')),
    !onlineDemo && row('记忆来源', h('span', {}, '在「', h('a', { href: '#/intel/memory' }, '我的记忆'), '」里逐项授权，可以随时关闭。')))))
  page.append(section('数据', null, h('div', { class: 'list' },
    row('私有经验包', '在能力详情页可单独导出加密经验包。在这里可以离线打开，仅在当前浏览器中解密。', openBackup()),
    row('导出本账号数据', '记忆笔记、采访记录、能力、校准、版本、订单与设置导出为 JSON。请妥善保管文件。', btn('导出', async () => {
      const data = await api('export')
      const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: 'praxis-export.json' })
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    }, { small: true })),
    row('清空本账号的 Studio 数据', onlineDemo ? '需先处理进行中的共享订单。删除笔记、采访、能力、示例订单和设置后，已结束的共享订单和草稿仍会保留。' : '删除笔记、采访、能力、示例订单和设置，撤销草稿与交易授权。需先处理进行中的共享订单。已结束的共享订单、问题、报告及收支仍由双方保留。', btn('删除', async () => {
      if (!await confirmBox('清空当前账号的 Studio 数据？', onlineDemo ? '删除后无法恢复。已提交的草稿和跨账号订单、明细仍会保留。' : '将删除本机私有内容并撤销客户端授权。保留跨账号订单、交易明细、草稿箱与交易台数据。建议先导出备份。', { ok: '永久删除', danger: true })) return
      await api('wipe', { confirmed: true }); toast('已删除'); location.hash = '#/home'
    }, { kind: 'danger', small: true })))))
  return page
}

export async function review() {
  const page = subPage('me', 'review', { lead: '同一个账号可以买、可以卖，也可以成为评审。评审需要先通过资格认证。', action: closed('认证未开放') })
  page.append(h('div', { class: 'callout warm' },
    h('div', {}, h('b', {}, '评审资格认证暂未开放'), h('p', {}, '我们还没有能力为评审做可信的资格认证。开放前，市场中的能力只显示作者本人的校准结果，不显示独立评审结论。')),
    btn('申请认证', null, { disabled: true })))
  page.append(section('评审做什么', null, h('div', { class: 'list' },
    row('独立复验能力', '在作者没有参与的新场景里检验这项能力的判断，给出「通过 / 不通过」和理由。'),
    row('核对适用范围', '检查能力写明的不适用情况是否完整，避免买家在不适用的情况下使用。'),
    row('来源与重复检查', '确认能力来自作者本人的经验，没有重复登记或抄袭。'))))
  page.append(section('认证要求（规划中）', null, h('div', { class: 'list' },
    row('领域经验', '在对应领域至少有一项「已验证」的能力。'),
    row('利益回避', '不能评审自己或有利益关系的作者的能力。'),
    row('评审记录可追溯', '每一次评审结论都记录在能力的版本历史里。'))))
  if (!onlineDemo) page.append(h('p', { class: 'note' }, '交易台中保留了原有的评审流程（仅「报名超时」模板），用于链上托管验证演示。'))
  return page
}
