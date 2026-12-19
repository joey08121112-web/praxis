// 我的技能：上架、我在卖的、我买到的。
import { h, btn, money, MEC, kind } from '../ui.js'
import { api } from '../api.js'
import { categoryLabel, t } from '../i18n.js'
import { sampleView } from '../samples.js'
import { upload, download } from './skill.js'
import { statusChip } from './orders.js'
import { startChat, drafts } from './create.js'

export default async function mine() {
  const [{ selling, bought, wallet }, chats] = await Promise.all([api('skills/mine'), drafts()])
  const title = t('My skills', '我的技能')
  const chatButton = () => btn(t('Draft a skill with AI', '和 AI 对话生成技能'), startChat, { icon: 'spark' })
  document.title = title + ' · Praxis'
  return h('div', { class: 'page' },
    h('div', { class: 'head' }, h('h1', {}, title), h('div', { class: 'row wrap' }, chatButton(), btn(t('List a skill', '上架技能'), upload, { kind: 'primary', icon: 'plus' }))),
    h('div', { class: 'stats' },
      stat(money(wallet.available), t('Available · ', '可用余额 · ') + MEC),
      stat(money(wallet.held), t('Purchases in escrow', '托管中（我买的）')),
      stat(money(wallet.incoming), t('Pending sales', '待结算（我卖的）')),
      stat(money(wallet.earned), t('Earnings received', '已结算收入'))),
    h('section', {}, h('h2', {}, t('My listings', '我在卖')),
      selling.length ? h('div', { class: 'list' }, selling.map(listing))
        : h('div', { class: 'empty' },
          h('p', {}, t('Upload a file or write a guide, then set your price. You can also talk it through with AI to create a draft.', '把你的经验整理成文件或文字，定个价就能上架。说不清楚？让 AI 一问一答帮你整理。')),
          h('div', { class: 'row wrap' }, btn(t('List your first skill', '上架第一个技能'), upload, { kind: 'primary', icon: 'plus' }), chatButton()))),
    chats,
    h('section', {}, h('h2', {}, t('Purchases', '我买到的')),
      bought.length ? h('div', { class: 'list' }, bought.map(purchase))
        : h('div', { class: 'empty' }, h('p', {}, t('You haven’t bought any skills yet.', '还没有购买技能。')), h('a', { class: 'btn', href: '#/' }, t('Browse marketplace', '去技能市场')))))
}

const stat = (value, label) => h('div', {}, h('b', {}, value), h('span', {}, label))

function purchase(o) {
  const item = sampleView(o.item)
  return h('div', { class: 'item' },
    h('span', { class: 'badge' }, kind(item.file.name)),
    h('a', { class: 'grow', href: '#/order/' + o.id }, h('div', { class: 'title' }, item.title), h('div', { class: 'muted' }, item.author + ' · ' + item.file.name)),
    statusChip(o.status),
    h('span', { class: 'price' }, money(o.price), h('small', {}, MEC)),
    btn(t('Download', '下载'), () => download(item.skillId), { kind: 'quiet', icon: 'down' }))
}

function listing(s) {
  return h('div', { class: 'item' + (s.removed ? ' off' : '') },
    h('span', { class: 'badge' }, kind(s.file.name)),
    h('a', { class: 'grow', href: '#/skill/' + s.id }, h('div', { class: 'title' }, s.title), h('div', { class: 'muted' }, categoryLabel(s.category) + ' · ' + s.file.name)),
    h('span', { class: 'price' }, money(s.paid ?? s.price), h('small', {}, MEC)),
    h('span', { class: 'muted' }, t(s.sales + ' sold', '已售 ' + s.sales)),
    btn(t('Download', '下载'), () => download(s.id), { kind: 'quiet' }),
    s.removed ? h('span', { class: 'tag' }, t('Unlisted', '已下架')) : btn(t('Unlist', '下架'), async () => {
      if (!confirm(t('Unlist “' + s.title + '”? Existing buyers can still download it.', '下架「' + s.title + '」？已购买的人仍可下载。'))) return
      await api('skills/' + s.id + '/unlist', {})
      window.dispatchEvent(new Event('praxis:refresh'))
    }, { kind: 'quiet' }))
}
