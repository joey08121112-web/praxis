// 只控制界面。接口权限由服务端独立检查。
export const onlineDemo = document.documentElement.dataset.onlineDemo === 'true'
export const hosted = onlineDemo || location.protocol === 'https:'
