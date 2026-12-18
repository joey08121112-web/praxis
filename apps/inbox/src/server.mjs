import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { openInbox, Refused, feedback } from './drafts.mjs'
import { makeServer } from './mcp.mjs'
import { dataDir, origin, port, localKey } from './paths.mjs'

const inbox = openInbox(dataDir + '/inbox.sqlite')
if (process.argv[2] === '--local') serveLocal()
else {
  const channel = process.env.PRAXIS_CHANNEL || 'local'
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(channel)) throw Error('无效的本地通道名')
  await makeServer(inbox, 'stdio/' + channel).connect(new StdioServerTransport())
}

function serveLocal() {
  const agent = localKey('agent'), author = localKey('author')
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
        return send(200, { proof: createHmac('sha256', author).update(url).digest('hex') })
      }
      if (method !== 'POST') {
        res.setHeader('Allow', 'POST')
        return reject(405, '仅支持 POST')
      }
      if (!allowed(url === '/mcp' ? agent : author)) return reject(401, '需要本机凭证')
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
      if (url === '/mcp') {
        const server = makeServer(inbox, 'http/local')
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
        res.on('close', () => void server.close())
        await server.connect(transport)
        return await transport.handleRequest(req, res, body)
      }
      if (!body || Array.isArray(body) || typeof body !== 'object') return reject(400, '无效参数')
      const { draftId, revision, confirmed, note } = body
      if (url === '/api/list') return send(200, { drafts: inbox.list(), feedback })
      if (url === '/api/stop') {
        send(200, {})
        http.close(() => process.exit(0))
        return
      }
      if (typeof draftId !== 'string' || !Number.isInteger(revision)) return reject(400, '缺少草稿编号或版本')
      if (url === '/api/share') return send(200, inbox.share(draftId, revision, note))
      if (url === '/api/export') return send(200, inbox.export(draftId, revision, confirmed))
      if (url === '/api/remove' && confirmed === true) return send(200, inbox.remove(draftId, revision))
      return reject(404, '未找到')
    } catch (e) {
      if (res.headersSent) res.end()
      else if (e instanceof Refused) reject(409, e.message)
      else reject(500, '本地请求失败')
    }
  })
  http.listen(port, '127.0.0.1', () => console.error('Praxis 私有草稿箱已启动 ' + origin))
}
