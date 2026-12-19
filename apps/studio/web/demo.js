import { h } from './ui.js'

// 只控制界面。接口权限由服务端独立检查。
export const onlineDemo = document.documentElement.dataset.onlineDemo === 'true'

export function demoNotice() {
  return h('p', { class: 'notice' }, h('strong', {}, '在线演示 · 模拟结算'),
    '请只用虚构资料和独立的测试密码。服务重启后数据可能清空。')
}
