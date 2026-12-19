import { onlineDemo } from './demo.js'

// 每个标签页只持有本次登录的随机会话。永远不从 URL 接收账号、通用密钥或登录令牌。
const slot = 'praxis.session'
sessionStorage.removeItem('praxisKey')
if (location.hash.startsWith('#k=')) history.replaceState(null, '', '/')
const key = sessionStorage.getItem(slot)
export const hasKey = () => !!key
export class AuthError extends Error {}
const sessions = new BroadcastChannel('praxis.session.changed')
let leaving = false
function leave() {
  if (leaving) return
  leaving = true
  sessionStorage.removeItem(slot)
  document.body.replaceChildren()
  history.replaceState(null, '', '/')
  location.reload()
}

export async function api(path, body, { signal } = {}) {
  const entry = path === 'auth/register' || path === 'auth/login'
  if (!entry && !key) throw new AuthError('请先登录')
  let res
  try {
    res = await fetch('/api/' + path, {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit', signal,
      headers: { ...(!entry ? { Authorization: 'Bearer ' + key } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  } catch { throw Error(onlineDemo ? '暂时无法连接演示服务器，请稍后重试。' : '连接中断，请确认 Praxis 仍在运行（npm run dev）') }
  if (res.status === 401 && !entry) { leave(); throw new AuthError('请重新登录') }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(Error(data.error || '请求失败'), { status: res.status })
  return data
}

export async function signIn(action, username, password) {
  const { token } = await api('auth/' + action, { username, password })
  sessionStorage.setItem(slot, token)
  const deep = /^#\/(?:quote|order)\/[0-9a-f-]{36}$/.test(location.hash)
  history.replaceState(null, '', deep ? '/' + location.hash : '/')
  location.reload()
}
export async function signOut(passwordChange) {
  if (passwordChange) await api('auth/password', passwordChange)
  else await api('auth/logout', {})
  sessions.postMessage('check')
  leave()
}
export function watchSession(expires) {
  setTimeout(leave, Math.max(0, expires - Date.now()))
  const check = () => { if (!leaving) void api('auth/me').catch(() => {}) }
  sessions.onmessage = check
  window.addEventListener('pageshow', e => { if (e.persisted) check() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check() })
}
