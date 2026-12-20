// 我的技能：上架、我在卖的、我买到的。
import { h, btn, money, MEC, kind } from '../ui.js'
import { api } from '../api.js'
import { categoryLabel, t } from '../i18n.js'
import { sampleView } from '../samples.js'
import { upload, download } from './skill.js'
import { statusChip } from './orders.js'
import { meTag } from './me-wallet.js'
import { perUse, unit } from './call.js'
import { openCall } from './call-publish.js'
import { startChat, drafts } from './create.js'

export default async function mine() {
  const [{ selling, bought, wallet, perCall, fileSales, markdown }, chats] = await Promise.all([api('skills/mine'), drafts()])
  // 默认只开放按次出售；文件上架入口仅在站点开启文件出售时出现。
  const sell = fileSales ? upload : () => openCall(null, markdown)
  const title = t('My skills', '我的技能')
  // AI 对话是主入口；模板或 SKILL.md 是不走 AI 的手动入口。两者最终都按次出售。
  const chatButton = () => btn(t('Draft a skill with AI', '和 AI 对话生成技能'), startChat, { kind: 'primary', icon: 'spark' })
  const manualButton = () => btn(t('List from a template or SKILL.md', '用模板或 SKILL.md 上架'), () => openCall(null, markdown), { icon: 'chain' })
  document.title = title + ' · Praxis'
  return h('div', { class: 'page' },
    h('div', { class: 'head' }, h('h1', {}, title), h('div', { class: 'row wrap' }, chatButton(),
      fileSales ? btn(t('List a skill', '上架技能'), upload, { icon: 'plus' }) : null,
      perCall ? manualButton() : null)),
    h('p', { class: 'hint' }, t('These totals cover simulated credits only. View testnet transfers in Orders.', '以下统计只含模拟额度。ME 测试网转账请在订单中查看。')),
    h('div', { class: 'stats' },
      stat(money(wallet.available), t('Available · ', '可用余额 · ') + MEC),
      stat(money(wallet.held), t('Purchases in escrow', '托管中（我买的）')),
      stat(money(wallet.incoming), t('Pending sales', '待结算（我卖的）')),
      stat(money(wallet.earned), t('Earnings received', '已结算收入'))),
    h('section', {}, h('h2', {}, t('My listings', '我在卖')),
      selling.length ? h('div', { class: 'list' }, selling.map(listing))
        : h('div', { class: 'empty' },
          h('p', {}, fileSales
            ? t('Upload a file or write a guide, then set your price. Not sure how to put it? Chat with AI, or attach your notes (PDF, Word, Markdown, TXT) and it will read them first and only ask what’s missing.', '把你的经验整理成文件或文字，定个价就能上架。说不清楚？和 AI 聊一聊，也可以直接把现成的文档（PDF、Word、Markdown、TXT）发给它，AI 先读一遍，只问资料里没写到的部分。')
            : t('Your rules stay on the server. Buyers pay each time they get a recommendation. Not sure how to put it? Chat with AI, or attach your notes (PDF, Word, Markdown, TXT) and it will read them first and only ask what’s missing.', '你的规则留在服务端，买家每用一次付一次。说不清楚？和 AI 聊一聊，也可以直接把现成的文档（PDF、Word、Markdown、TXT）发给它，AI 先读一遍，只问资料里没写到的部分。')),
          h('div', { class: 'row wrap' }, chatButton(), fileSales ? btn(t('List your first skill', '上架第一个技能'), sell, { icon: 'plus' }) : perCall ? manualButton() : null))),
    chats,
    h('section', {}, h('h2', {}, t('Purchases', '我买到的')),
      bought.length ? h('div', { class: 'list' }, bought.map(purchase))
        : h('div', { class: 'empty' }, h('p', {}, t('You haven’t bought any skills yet.', '还没有购买技能。')), h('a', { class: 'btn', href: '#/' }, t('Browse marketplace', '去技能市场')))))
}

const stat = (value, label) => h('div', {}, h('b', {}, value), h('span', {}, label))

function purchase(o) {
  const item = sampleView(o.item)
  return h('div', { class: 'item' },
    h('span', { class: 'badge' }, o.call ? perUse(o.call) : kind(item.file.name)),
    h('a', { class: 'grow', href: '#/order/' + o.id }, h('div', { class: 'title' }, item.title, o.me ? meTag() : null), h('div', { class: 'muted' }, (item.authorName ?? item.author) + (o.call ? '' : ' · ' + item.file.name))),
    statusChip(o.status),
    h('span', { class: 'price' }, money(o.price), h('small', {}, MEC)),
    o.call ? h('a', { class: 'btn quiet', href: '#/order/' + o.id }, o.pack?.remaining ? t(o.pack.remaining+' uses left', '还可用 '+o.pack.remaining+' 次') : t('View result', '查看结果')) : btn(t('Download', '下载'), () => download(item.skillId), { kind: 'quiet', icon: 'down' }))
}

function listing(s) {
  return h('div', { class: 'item' + (s.removed ? ' off' : '') },
    h('span', { class: 'badge' }, s.call ? perUse(s.call) : kind(s.file.name)),
    h('a', { class: 'grow', href: '#/skill/' + s.id }, h('div', { class: 'title' }, s.title, s.me ? meTag() : null), h('div', { class: 'muted' }, categoryLabel(s.category) + (s.call ? '' : ' · ' + s.file.name))),
    h('span', { class: 'price' }, money(s.paid ?? s.price), h('small', {}, s.call ? unit(s.call) : MEC)),
    h('span', { class: 'muted' }, t(s.sales + ' sold', '已售 ' + s.sales)),
    s.call ? null : btn(t('Download', '下载'), () => download(s.id), { kind: 'quiet' }),
    s.me ? h('a', { class: 'btn', href: '#/skill/' + s.id }, s.me.status === 'pending' ? t('Sign listing', '签名上架') : t('On-chain details', '链上详情')) :
    s.removed ? h('span', { class: 'tag' }, t('Unlisted', '已下架')) : btn(t('Unlist', '下架'), async () => {
      if (!confirm(s.call ? t('Stop accepting new orders for this version?', '停止接受这个版本的新订单？') : t('Unlist “' + s.title + '”? Existing buyers can still download it.', '下架「' + s.title + '」？已购买的人仍可下载。'))) return
      await api('skills/' + s.id + '/unlist', s.call ? { passport: s.passport } : {})
      window.dispatchEvent(new Event('praxis:refresh'))
    }, { kind: 'quiet' }))
}
