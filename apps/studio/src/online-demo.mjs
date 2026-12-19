// 只有独立临时体验环境会创建此入口。与本机服务共享业务处理函数，不转发公网请求头。
import { createServer } from 'node:http'
import { z } from 'zod'

const allowed = /^\/api\/(?:auth\/(?:me|register|login|logout|password)|agent|home|agent-drafts|meta|chain|scan|settings|wallet|earnings|export|wipe|(?:memories|discoveries|interviews|capabilities|market|quotes|orders|skills|skill-orders)(?:\/[\w-]+)*)$/
const preferences = z.strictObject({
  profile: z.strictObject({ name: z.string().max(200) }).optional(),
  interview: z.strictObject({ maxCards: z.literal([1, 2, 3]) }).optional()
})

export function checkDemoInput(url, body) {
  if (url === '/api/settings' && !preferences.safeParse(body).success) return false
  if (url.endsWith('/submit') && body.publication?.execution?.mode === 'external') return false
  return true
}

// 全实例限额，不依赖访客可以伪造的转发 IP。注册和自动交付单独限制。
function budget() {
  let until = 0, requests, signups, jobs
  return (url, now) => {
    if (now >= until) {
      until = now + 60_000
      requests = 1800
      signups = 20
      jobs = 30
    }
    if (url === '/api/auth/register' && --signups < 0) return false
    if (/\/(?:buy|dispatch)$/.test(url) && --jobs < 0) return false
    return --requests >= 0
  }
}

export function demoServer({ origin, web, cloud, internal, serve }) {
  const host = new URL(origin).host
  const take = budget()
  let activeJobs = 0, nextProbe = 0, probe
  async function ready() {
    if (Date.now() >= nextProbe) {
      nextProbe = Date.now() + 2000
      probe = Promise.all(internal.map(async url => {
        const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(1500) })
        await res.body?.cancel()
        return res.ok
      })).then(results => results.every(Boolean), () => false)
    }
    return probe
  }
  return createServer({ requestTimeout: 20000, headersTimeout: 10000 }, async (req, res) => {
    const { method, url, headers } = req
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    res.setHeader('Permissions-Policy', 'microphone=(), camera=(), geolocation=()')
    const reject = (code, error) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error }))
    }
    // Render 的存活探测可能没有站点 Host。只返回状态，不返回内部端口或凭据。
    if (method === 'GET' && url === '/healthz') {
      res.writeHead(await ready() ? 200 : 503)
      return res.end()
    }
    if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin) ||
        (method === 'POST' && headers.origin !== origin)) return reject(403, '来源不允许')
    if (method !== 'GET' && method !== 'POST') return reject(405, '仅支持 GET 和 POST')
    if (!(method === 'GET' && web.has(url.split('?')[0]))) {
      const followUp = cloud && method === 'POST' && /^\/api\/interviews\/[a-f0-9-]{36}\/question$/.test(url)
      if (url.length > 256 || !allowed.test(url) || (url.endsWith('/question') && !followUp)) {
        return reject(404, '体验版未开放此功能')
      }
      if (!take(url, Date.now())) return reject(429, '体验人数较多，请稍后再试')
    }
    const job = method === 'POST' && /\/(?:buy|dispatch)$/.test(url)
    if (job && activeJobs >= 2) return reject(429, '交付繁忙，请稍后再试')
    if (job) activeJobs++
    try { await serve(req, res, true) }
    finally { if (job) activeJobs-- }
  })
}
