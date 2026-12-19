import { h } from './ui.js'
import { onlineDemo, demoNotice } from './demo.js'

// 信息架构：六个板块，每个板块下若干子页面。路由为 #/<板块>/<子页面>。
export const GROUPS = [
  { id: 'home', label: '首页', short: '首页', icon: 'home', subs: [] },
  { id: 'intel', label: '个人智能中心', short: '智能中心', icon: 'brain', subs: [['memory', '我的记忆'], ['experience', '我的经验'], ['extract', '能力提炼'], ['calibrate', '能力校准']] },
  { id: 'market', label: '能力市场', short: '市场', icon: 'market', subs: [['discover', '发现能力'], ['search', '搜索能力'], ['buy', '购买能力']] },
  { id: 'mine', label: '我的能力', short: '我的能力', icon: 'mine', subs: [['create', '创建能力'], ['published', '已发布能力'], ['versions', '版本管理'], ['access', '授权管理']] },
  { id: 'orders', label: '订单中心', short: '订单', icon: 'orders', subs: [['bought', '我购买的'], ['sold', '我出售的']] },
  { id: 'me', label: '个人中心', short: '我的', icon: 'user', subs: [['wallet', '我的钱包'], ['earnings', '我的收益'], ...(onlineDemo ? [] : [['agent', 'Agent 授权']]), ['privacy', '隐私设置'], ['review', '评审认证']] }
]
export const groupHref = g => '#/' + g.id + (g.subs.length ? '/' + g.subs[0][0] : '')
export function enableSkills() {
  GROUPS.find(g => g.id === 'mine').subs.splice(1, 0, ['skills', '个人 Skill'])
}
export const skillsEnabled = () => GROUPS.find(g => g.id === 'mine').subs.some(([id]) => id === 'skills')

// 子页面的页头：标题、说明，以及（窄屏时显示的）子页面切换。
export function subPage(groupId, subId, { title, lead, action, wide } = {}) {
  const g = GROUPS.find(x => x.id === groupId)
  const label = g.subs.find(s => s[0] === subId)?.[1] || title
  const page = h('div', { class: 'page' + (wide ? ' wide' : ''), 'data-title': label })
  page.append(
    h('nav', { class: 'subnav', 'aria-label': g.label }, g.subs.map(([id, l]) => h('a', { href: '#/' + g.id + '/' + id, 'aria-current': id === subId ? 'page' : null }, l))),
    h('div', { class: 'head' }, h('div', {}, h('p', { class: 'eyebrow' }, g.label), h('h1', {}, title || label), lead ? h('p', {}, lead) : null), action || null))
  if (onlineDemo && groupId === 'me') page.append(demoNotice())
  return page
}
