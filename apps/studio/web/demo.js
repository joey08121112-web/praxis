import { h, META } from './ui.js'

// 只控制界面。接口权限由服务端独立检查。
export const onlineDemo = document.documentElement.dataset.onlineDemo === 'true'
export const scopeOptions = Object.entries(META.scope)
  .filter(([scope]) => !onlineDemo || scope === 'private' || scope === 'sale')

export function demoNotice() {
  return h('p', { class: 'demo-notice' },
    h('strong', {}, '在线演示 · 模拟结算'),
    '请只用虚构资料和独立的测试密码。账号与内容暂存在服务器上，服务休眠或重启后可能清空。')
}

// 订单事件同时用于钱包和订单时间线。只翻译系统事件，保留用户原文。
const demoEvents = new Map([
  ['买家确认报价，本机额度进入托管', '买家确认报价，演示额度进入托管'],
  ['本机托管额度已退回买家', '演示托管额度已退回买家'],
  ['你 · 本机托管额度已退回买家', '你 · 演示托管额度已退回买家'],
  ['买家 · 本机托管额度已退回买家', '买家 · 演示托管额度已退回买家']
])
export const eventLabel = text => onlineDemo ? demoEvents.get(text) ?? text : text
