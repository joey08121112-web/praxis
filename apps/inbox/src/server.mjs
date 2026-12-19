import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { openInbox, Refused, feedback } from './drafts.mjs'
import { makeServer } from './mcp.mjs'
import { dataDir, origin, port, localKey, clientToken } from './paths.mjs'
import { openAccounts, accountDatabase, AccountError } from './accounts.mjs'

const accounts = openAccounts(dataDir)
const empty = z.strictObject({})
const reviewed = z.strictObject({ draftId: z.uuid(), revision: z.int().positive() })
const reviewInputs = new Map([
  ['/api/list', empty], ['/api/session', empty], ['/api/stop', empty],
  ['/api/share', reviewed.extend({ note: z.enum(Object.keys(feedback)) })],
  ['/api/export', reviewed.extend({ confirmed: z.boolean().optional() })],
  ['/api/remove', reviewed.extend({ confirmed: z.literal(true) })]
])
function scopedMcp(value) {
  return makeServer(operation => accounts.withGrant(value, actor => {
    if (!actor) throw new Refused('MCP 授权无效、已撤销或已过期')
    const inbox = openInbox(accountDatabase(dataDir, actor.id, 'inbox.sqlite'))
    try { return operation(inbox, actor.channel) } finally { inbox.close() }
  }))
}
if (process.argv[2] === '--local') serveLocal()
else {
  const value = clientToken()
  if (!accounts.mcp(value)) throw Error('请先在个人中心申请独立的 MCP 授权，设置 PRAXIS_MCP_TOKEN 或 PRAXIS_MCP_TOKEN_FILE')
  await scopedMcp(value).connect(new StdioServerTransport())
}

function serveLocal() {
  const control = localKey('control')
  const files = new Map([['/', 'index.html', 'text/html'], ['/inbox.js', 'inbox.js', 'text/javascript'], ['/inbox.css', 'inbox.css', 'text/css'], ['/handoff-protocol.js', 'handoff-protocol.js', 'text/javascript']]
    .map(([url, file, mime]) => [url, [readFileSync(new URL('../web/' + file, import.meta.url)), mime]]))
  const http = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    const { url, method, headers } = req
    const allowed = key => {
      const token = Buffer.from(headers.authorization || '')
      const expected = Buffer.from('Bearer ' + key)
      return token.length === expected.length && timingSafeEqual(token, expected)
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    function send(code, value) {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    const reject = (code, error) => send(code, { error })
    try {
      if (headers.host !== '127.0.0.1:' + port || (headers.origin && headers.origin !== origin)) return reject(403, '来源不允许')
      if (method === 'GET' && files.has(url)) {
        const [blob, type] = files.get(url)
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
        return res.end(blob)
      }
      // Launcher verifies ownership of the port before sending credentials.
      if (method === 'GET' && /^\/health\/[a-f0-9]{32}$/.test(url)) {
        return send(200, { proof: createHmac('sha256', control).update(url).digest('hex') })
      }
      if (method !== 'POST') {
        res.setHeader('Allow', 'POST')
        return reject(405, '仅支持 POST')
      }
      const value = /^Bearer ([a-z]+_[a-f0-9]{64})$/.exec(headers.authorization || '')?.[1]
      const authorized = () => {
        if (url === '/api/stop') return allowed(control)
        if (url === '/mcp') return accounts.mcp(value)
        return accounts.session(value, url === '/api/session' ? 'ticket' : 'review')
      }
      if (!authorized()) return reject(401, '请重新授权')
      if (headers['content-type']?.split(';')[0].trim() !== 'application/json') return reject(415, '需要 JSON')
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 32768) return reject(413, '超过 32 KiB')
        chunks.push(chunk)
      }
      let body
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
      catch { return reject(400, '无效 JSON') }
      const actor = authorized()
      if (!actor) return reject(401, '请重新授权')
      if (url === '/mcp') {
        const server = scopedMcp(value)
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
        res.on('close', () => void server.close())
        await server.connect(transport)
        return await transport.handleRequest(req, res, body)
      }
      const schema = reviewInputs.get(url)
      if (!schema) return reject(404, '未找到')
      if (!schema.safeParse(body).success) return reject(400, '无效参数')
      if (url === '/api/session') return send(200, accounts.redeem(value))
      if (url === '/api/stop') {
        send(200, {})
        http.close(() => process.exit(0))
        return
      }
      const result = accounts.withReview(value, id => {
        const inbox = openInbox(accountDatabase(dataDir, id, 'inbox.sqlite'))
        try {
          const { draftId, revision, confirmed, note } = body
          if (url === '/api/list') return { drafts: inbox.list(), feedback }
          if (url === '/api/share') return inbox.share(draftId, revision, note)
          if (url === '/api/export') return inbox.export(draftId, revision, confirmed)
          if (url === '/api/remove') return inbox.remove(draftId, revision)
        } finally { inbox.close() }
      })
      return send(200, result)
    } catch (e) {
      if (res.headersSent) res.end()
      else if (e instanceof AccountError) reject(e.code, e.message)
      else if (e instanceof Refused) reject(409, e.message)
      else reject(500, '本地请求失败')
    }
  })
  http.listen(port, '127.0.0.1', () => console.error('Praxis 私有草稿箱已启动 ' + origin))
}
