// Praxis Studio：新的 Praxis 主应用（首页、发现、采访、我的能力、市场、收益、设置）。
// 本机多账号。管理密钥只用于进程健康验证和停止，业务接口以登录会话授权。
import { createServer } from 'node:http'
import { readFileSync, readdirSync, writeFileSync, lstatSync } from 'node:fs'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve, join } from 'node:path'
import { z } from 'zod'
import { GLM } from './glm.mjs'
import { checkDemoInput, demoServer } from './online-demo.mjs'
import { Refused } from './service.mjs'
import { interviewInput as input } from './interview-inputs.mjs'
import { parse } from './errors.mjs'
import { agentCard, handleRpc } from './exchange/a2a.mjs'
import { hash, search } from './exchange/catalog.mjs'
import { createRunner } from './exchange/runner.mjs'
import { handleBuyerMcp } from './exchange/mcp.mjs'
import { openGateway } from './exchange/db.mjs'
import { seedSampleSkills } from './sample-skills.mjs'
import { seedSampleCalls } from './sample-calls.mjs'
import { UPLOAD_BODY_MAX } from './file-skills.mjs'
import { ATTACH_URL, ATTACH_BODY_MAX, attachInput } from './attachments.mjs'
import { openDocReader } from './doc-reader.mjs'
import { CHAIN_RECORD } from './chain-record.mjs'
import { testnet } from '../../../packages/exchange/testnet.mjs'
import { meExecution } from './exchange/attestor.mjs'
import { workspaces } from './sessions.mjs'
import { agentRequests, clientPackage } from './agent-install.mjs'
import { handleShop } from './shop/mcp.mjs'
import { procurement } from './shop/requests.mjs'
import { agentSubmissions } from './agent-submissions.mjs'
import { openLocalModel, openSkillModel } from '../local-ai/model.mjs'
import { AccountError, openAccounts, privateDir } from '../../inbox/src/accounts.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
// 旧页面只传价格或空对象。新版页面同时传入自己看到的版本，避免旧标签页更改另一次发布。
const listingInput = z.strictObject({ passport: hash.optional() })
const priceInput = listingInput.extend({ price: z.int().min(1).max(1000) })
const deleteInput = z.strictObject({ confirmed: z.literal(true), revision: z.int().positive().optional() })

export function config(env = process.env) {
  const port = Number(env.PRAXIS_STUDIO_PORT || 18760)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('端口无效')
  return {
    port,
    privateSkills: env.PRAXIS_PRIVATE_SKILLS !== '0',
    // 文件商品会交付完整源文件，买家可任意转发。默认只开放按次出售，旧的文件流程需显式开启。
    fileSales: env.PRAXIS_FILE_SALES === '1',
    meCallContract: env.PRAXIS_ME_SKILL_CONTRACT,
    meCallVerifier: env.PRAXIS_ME_SKILL_VERIFIER,
    localInterview: env.PRAXIS_LOCAL_INTERVIEW === '1',
    data: resolve(env.PRAXIS_STUDIO_DATA || join(root, '.run/studio')),
    inboxData: resolve(env.PRAXIS_DATA || join(root, '.run/inbox')),
    inboxUrl: env.PRAXIS_INBOX_URL || 'http://127.0.0.1:18762',
    fieldUrl: env.PRAXIS_FIELD_URL || 'http://127.0.0.1:18761'
  }
}

function controlKey(dir) {
  const path = join(dir, 'control.key')
  try { writeFileSync(path, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }) }
  catch (error) { if (error.code !== 'EEXIST') throw error }
  const st = lstatSync(path)
  if (!st.isFile() || st.nlink !== 1 || (st.mode & 0o077) || st.uid !== process.getuid()) throw Error('进程凭证须由当前用户独占')
  const key = readFileSync(path, 'utf8')
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('本机凭证格式无效')
  return key
}

const MIME = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' }
function loadWeb(online = false, target) {
  const base = fileURLToPath(new URL('../web/', import.meta.url))
  const files = new Map()
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (lstatSync(full).isDirectory()) walk(full, prefix + name + '/')
      else if (MIME[name.split('.').pop()]) files.set('/' + prefix + name, [readFileSync(full), MIME[name.split('.').pop()]])
    }
  }
  walk(base, '')
  if (target) files.set('/me-target.js', [Buffer.from('export const skillTarget = ' + JSON.stringify(target)), MIME.js])
  // Only the browser-safe interview engine, never expose a filesystem route.
  for (const name of ['index', 'strategy', 'schema', 'packs', 'engine']) {
    const mod = name + '.mjs'
    files.set('/interview/' + mod, [readFileSync(join(root, 'packages/interview', mod)), MIME.js])
  }
  files.set('/interview/privacy.mjs', [readFileSync(join(root, 'apps/inbox/src/privacy.mjs')), MIME.js])
  if (online) {
    const [page, mime] = files.get('/index.html')
    const html = page.toString().replace('<html ', '<html data-online-demo="true" ')
    if (!html.includes('data-online-demo="true"')) throw Error('缺少体验版页面标记')
    files.set('/index.html', [Buffer.from(html), mime])
  }
  files.set('/', files.get('/index.html'))
  return files
}

function routesFor({ actor, svc, links, personal, device }, accounts, spaces, runner, live, shop) {
  async function dispatch(order) {
    if (!order.shared || order.status !== 'escrow') return order
    // 托管已经提交。交接故障时保留唯一订单，允许按原编号继续或退款。
    try { await runner.handoff(actor.user.id, order.id) }
    catch { return { ...svc.order(order.id), handoffPending: true } }
    return svc.order(order.id)
  }
  // 路由表：[方法, 路径正则, 处理函数(参数, 请求体)]
  return [
    ['POST', /^\/api\/skills\/([a-f0-9-]{36})\/call-close$/, ([id], b) => svc.calls.live.closeDraft(id, b, true)],
    ['POST', /^\/api\/skill-orders\/([a-f0-9-]{36})\/call-close$/, ([id], b) => svc.calls.live.closeDraft(id, b, false)],
    ['POST', /^\/api\/skills\/call-preview$/, (_, b) => svc.calls.preview(b)],
    ['POST', /^\/api\/skills\/call-publish$/, (_, b) => svc.calls.publish(b)],
    ['POST', /^\/api\/skill-orders\/call-lookup$/, (_, b) => svc.calls.live.lookup(b)],
    ['POST', /^\/api\/skill-orders\/([a-f0-9-]{36})\/execute$/, ([id], b) => svc.calls.live.execute(id, b)],
    ['GET', /^\/api\/skills$/, () => svc.files.market()],
    ['GET', /^\/api\/skills\/mine$/, () => svc.files.mine()],
    ['POST', /^\/api\/skills$/, (_, b) => svc.files.upload(b)],
    ['GET', /^\/api\/skills\/([a-f0-9-]{36})$/, ([id]) => svc.files.one(id)],
    ['POST', /^\/api\/skills\/([a-f0-9-]{36})\/buy$/, async ([id], b) => {
      const o = await svc.files.buy(id, b)
      if (o.execution !== 'skill' || o.settlement !== 'local') return o
      if (!o.agent) await dispatch(o)
      return svc.files.order(o.id)
    }],
    ['POST', /^\/api\/skills\/([a-f0-9-]{36})\/me-copy$/, ([id], b) => svc.files.copyToMe(id, b)],
    ['POST', /^\/api\/skills\/([a-f0-9-]{36})\/me-prepare$/, ([id], b) => svc.files.me.prepare(id, b, true)],
    ['GET', /^\/api\/skills\/([a-f0-9-]{36})\/me-sync$/, ([id]) => svc.files.me.refreshListing(id)],
    ['POST', /^\/api\/skill-orders\/([a-f0-9-]{36})\/me-prepare$/, async ([id], b) => {
      const request = await svc.files.me.prepare(id, b)
      const previous = shop.access.submitted(id,request.action)
      if (shop.signing(id,request.action) || (previous && BigInt(svc.files.order(id).me.height) <= BigInt(previous.height))) {
        throw new Refused('该笔委托仍可能入块，请先核验原单，勿重复签名')
      }
      return request
    }],
    ['GET', /^\/api\/skill-orders\/([a-f0-9-]{36})\/uses$/, ([id]) => svc.calls.packs.history(id)],
    ['POST', /^\/api\/skill-orders\/([a-f0-9-]{36})\/uses$/, ([id], body) => svc.calls.packs.use(id, body)],
    ['GET', /^\/api\/skill-orders$/, () => svc.files.orders()],
    ['POST', /^\/api\/skill-orders\/me-sync$/, (_, b) => svc.files.me.reconcile(b)],
    ['POST', /^\/api\/skill-orders\/me-lookup$/, (_, b) => svc.files.me.lookup(b)],
    ['GET', /^\/api\/skill-orders\/([a-f0-9-]{36})$/, ([id]) => svc.files.order(id)],
    ['POST', /^\/api\/skill-orders\/([a-f0-9-]{36})\/accept$/, ([id], b) => svc.files.accept(id, b)],
    ['POST', /^\/api\/skill-orders\/([a-f0-9-]{36})\/refund$/, ([id], b) => svc.files.refund(id, b)],
    ['GET', /^\/api\/skill-orders\/([a-f0-9-]{36})\/receipt$/, ([id]) => svc.files.receipt(id)],
    ['GET', /^\/api\/skill-orders\/([a-f0-9-]{36})\/verify$/, ([id]) => svc.files.verify(id)],
    ['GET', /^\/api\/chain$/, () => CHAIN_RECORD],
    ['POST', /^\/api\/skills\/([a-f0-9-]{36})\/unlist$/, ([id], b) => svc.files.unlist(id, b)],
    ['GET', /^\/api\/skills\/([a-f0-9-]{36})\/file$/, ([id]) => svc.files.download(id)],
    ['GET', /^\/api\/agent$/, () => ({ ...actor.user.agent, memorySpaceId: actor.user.memorySpaceId })],
    ['POST', /^\/api\/agent$/, (_, b) => accounts.rename(actor, b)],
    ['GET', /^\/api\/memories$/, () => svc.memories()],
    ['GET', /^\/api\/memories\/([\w-]{36})$/, ([id]) => svc.memory(id)],
    ['POST', /^\/api\/memories$/, (_, b) => svc.addMemory(b)],
    ['POST', /^\/api\/memories\/([\w-]{36})\/delete$/, ([id], b) => svc.deleteMemory(id, b)],
    ['GET', /^\/api\/mcp\/grants$/, () => accounts.grants(actor)],
    ['POST', /^\/api\/mcp\/grants$/, (_, b) => accounts.withStudio(actor, () => accounts.createGrant(actor, b))],
    ['POST', /^\/api\/mcp\/grants\/([\w-]{36})\/revoke$/, ([id], b) => {
      if (Object.keys(b).length) throw new Refused('请仅指定授权编号', 400)
      return accounts.revoke(actor, id)
    }],
    ['GET', /^\/api\/home$/, () => svc.home()],
    ['GET', /^\/api\/personal\/codex$/, () => device.status()],
    ['POST', /^\/api\/personal\/codex$/, (_, b) => device.pair(b)],
    ['POST', /^\/api\/personal\/discover$/, (_, b) => personal.discover(b)],
    ['POST', /^\/api\/personal\/decline$/, (_, b) => personal.decline(b)],
    ['POST', /^\/api\/personal\/review$/, (_, b) => personal.review(b)],
    ['POST', /^\/api\/personal\/save$/, (_, b) => personal.save(b)],
    ['GET', /^\/api\/meta$/, () => svc.meta],
    ['GET', /^\/api\/discoveries$/, () => svc.discoveries({ all: true })],
    ['POST', /^\/api\/discoveries\/([\w-]+)$/, ([id], b) => svc.actDiscovery(id, b.action)],
    ['GET', /^\/api\/agent-drafts$/, () => svc.agentDrafts()],
    ['POST', /^\/api\/scan$/, (_, b) => svc.scan(b.text)],
    ['GET', /^\/api\/interviews$/, () => svc.interviews()],
    ['GET', /^\/api\/interviews\/ai$/, () => svc.interviewAI()],
    ['POST', /^\/api\/interviews$/, (_, b) => svc.startFrom(input.start(b))],
    ['POST', /^\/api\/interviews\/attach$/, (_, b) => svc.startFromAttachment(attachInput(b), live())],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/attach$/, ([id], b) => svc.attach(id, attachInput(b), live())],
    ['GET', /^\/api\/interviews\/([\w-]{36})$/, ([id]) => svc.interview(id)],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/answer$/, ([id], b) => svc.answer(id, input.answer(b))],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/question$/, ([id], b) => svc.localQuestion(id, b, live())],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/edit$/, ([id], body) => {
      const b = input.edit(body)
      return svc.edit(id, b.turn, b.text, b.turnVersion)
    }],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/pause$/, ([id]) => svc.pause(id)],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/resume$/, ([id]) => svc.resume(id)],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/finish$/, ([id]) => svc.finish(id)],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/reopen$/, ([id]) => svc.reopen(id)],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/save$/, ([id], b) => svc.save(id, input.save(b))],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/abandon$/, ([id]) => svc.abandon(id)],
    ['GET', /^\/api\/interviews\/([\w-]{36})\/skill$/, ([id]) => svc.skillDraft(id)],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/package$/, ([id], b) => svc.compileSkill(id, b)],
    ['POST', /^\/api\/interviews\/([\w-]{36})\/revise$/, ([id], b) => svc.reviseSkill(id, b)],
    ['GET', /^\/api\/capabilities$/, () => svc.capabilities()],
    ['GET', /^\/api\/capabilities\/([\w-]{36})$/, ([id]) => svc.capability(id)],
    ['GET', /^\/api\/capabilities\/([\w-]{36})\/skill$/, ([id]) => svc.skills.detail(id)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/skill\/preview$/, ([id], b) => svc.skills.preview(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/skill\/generate$/, ([id], b) => svc.skills.generate(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/skill\/trial$/, ([id], b) => svc.skills.run(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/skill\/download$/, ([id], b) => svc.skills.download(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/skill\/revoke$/, ([id], b) => svc.skills.revoke(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/skill\/sale-preview$/, ([id], b) => svc.sale.preview(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/skill\/publish$/, ([id], b) => svc.sale.publish(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/edit$/, ([id], body) => {
      const b = input.update(body)
      return svc.editField(id, b.field, b.value, b.contentRevision)
    }],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/case$/, ([id], body) => {
      const b = input.addCase(body)
      return svc.addCase(id, b.text, b.result, b.contentRevision)
    }],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/confirm$/, ([id], b) => svc.confirm(id, input.confirm(b).contentRevision)],
    ['GET', /^\/api\/capabilities\/([\w-]{36})\/scenario$/, ([id]) => svc.nextScenario(id)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/scenario$/, ([id], b) => svc.nextScenario(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/calibrate$/, ([id], b) => svc.calibrate(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/resolve$/, ([id], body) => {
      const b = input.resolve(body)
      return svc.resolve(id, b.index, b.asException, b.validationId)
    }],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/scope$/, ([id], body) => {
      const b = input.scope(body)
      return svc.setScope(id, b.scope, b.contentRevision, b.grantEpoch)
    }],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/submit$/, ([id], b) => svc.submit(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/revoke$/, ([id], b) => svc.revokeRelease(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/archive$/, ([id], b) => svc.archive(id, b)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/delete$/, ([id], b) => {
      const data = parse(deleteInput, b, '请核对版本并确认删除')
      return svc.removeCapability(id, data.confirmed, data.revision)
    }],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/price$/, ([id], b) => {
      const data = parse(priceInput, b, '请核对发布凭证和价格')
      return svc.setPrice(id, data.price, data.passport)
    }],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/unlist$/, ([id], b) => svc.unlist(id, parse(listingInput, b).passport)],
    ['POST', /^\/api\/capabilities\/([\w-]{36})\/demo-order$/, ([id]) => svc.demoOrder(id)],
    ['GET', /^\/api\/market$/, () => svc.market()],
    ['POST', /^\/api\/market\/(cap-[\w-]{36})\/quote$/, ([id], b) => svc.shared.quote(id, b)],
    ['GET', /^\/api\/quotes\/([\w-]{36})$/, ([id]) => svc.shared.quoteView(id)],
    ['GET', /^\/api\/orders\/([\w-]{36})\/receipt$/, ([id]) => svc.shared.receipt(id)],
    ['GET', /^\/api\/orders\/([\w-]{36})\/verify$/, ([id]) => svc.shared.verify(id)],
    ['GET', /^\/api\/trade\/grants$/, () => accounts.market.list(actor)],
    ['POST', /^\/api\/trade\/grants$/, (_, b) => accounts.market.create(actor, b, svc.canServe)],
    ['POST', /^\/api\/trade\/grants\/([\w-]{36})\/revoke$/, ([id], b) => {
      if (Object.keys(b).length) throw new Refused('请仅指定授权编号', 400)
      const result = accounts.market.revoke(actor, id)
      shop.access.cleanup(actor.user.id)
      return result
    }],
    ['POST', /^\/api\/market\/([\w-]{1,48})\/buy$/, ([id], b) => {
      const order = svc.buy(id, b)
      return order.agent ? order : dispatch(order)
    }],
    ['POST', /^\/api\/orders\/([\w-]{36})\/dispatch$/, ([id], b) => {
      if (Object.keys(b).length) throw new Refused('交接时不能更改原订单', 400)
      const o = svc.order(id)
      if (!o.shared || o.side !== 'buy') throw new Refused('只能交接本人的跨账号购买订单', 403)
      return dispatch(o)
    }],
    ['GET', /^\/api\/orders$/, () => svc.orders()],
    ['GET', /^\/api\/orders\/([\w-]{36})$/, ([id]) => svc.order(id)],
    ['POST', /^\/api\/orders\/([\w-]{36})\/accept$/, ([id], b) => svc.accept(id, b)],
    ['POST', /^\/api\/orders\/([\w-]{36})\/refund$/, ([id], b) => svc.refund(id, b)],
    ['POST', /^\/api\/orders\/([\w-]{36})\/settle-expired$/, ([id], b) => svc.shared.settleExpired(id, b)],
    ['GET', /^\/api\/orders\/([\w-]{36})\/draft$/, ([id]) => svc.draftDelivery(id)],
    ['POST', /^\/api\/orders\/([\w-]{36})\/deliver$/, ([id], b) => svc.deliver(id, b)],
    ['POST', /^\/api\/orders\/([\w-]{36})\/demo-accept$/, ([id]) => svc.demoAccept(id)],
    ['GET', /^\/api\/wallet$/, () => svc.wallet()],
    ['GET', /^\/api\/earnings$/, () => svc.earnings()],
    ['GET', /^\/api\/integrations$/, () => svc.integrations()],
    ['GET', /^\/api\/settings$/, () => svc.settings()],
    ['POST', /^\/api\/settings$/, (_, b) => {
      const prefs = svc.updateSettings(b)
      if (b.memory || b.interview) spaces.invalidate(actor.user.id)
      return prefs
    }],
    ['GET', /^\/api\/export$/, () => svc.exportAll()],
    ['POST', /^\/api\/wipe$/, (_, b) => {
      const result = svc.wipe(b.confirmed)
      accounts.market.revokeAll(actor.user.id)
      shop.forget(actor.user.id)
      accounts.setEnabled(actor, false)
      spaces.invalidate(actor.user.id, { drop: true })
      return result
    }],
    // 一次性短票据，审核会话随父登录注销。
    ['POST', /^\/api\/links\/inbox$/, async () => { const url = await links.inboxLink(); if (!url) throw new Refused('草稿箱尚未初始化', 503); return { url } }],
    ['POST', /^\/api\/links\/field$/, () => ({ url: links.fieldLink() })]
  ]
}

export function start(cfg = config(), { clock, quiet, patternSource, onRegister, questionModel, skillModel = openSkillModel(), meNetwork = testnet(), meCalls, shopRelay } = {}) {
  if (cfg.siteOrigin && (cfg.demoOrigin || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/.test(cfg.siteOrigin) ||
    new URL(cfg.siteOrigin).origin !== cfg.siteOrigin)) throw Error('请设置唯一的 HTTPS 市场域名')
  const webOrigin = cfg.siteOrigin || cfg.demoOrigin
  if (questionModel?.engine === GLM && !cfg.demoOrigin) throw Error('仅体验版允许使用智谱追问')
  process.umask(0o077)
  const key = controlKey(privateDir(cfg.data))
  const accounts = openAccounts(cfg.inboxData)
  const gateway = openGateway(cfg.data)
  const model = cfg.privateSkills === false ? null : questionModel ?? (cfg.localInterview ? openLocalModel() : null)
  // 体验版开了智谱时，对话附件也可以在本人同意后交给智谱摘取字段；否则按规则摘取。
  if (model?.engine === GLM && !model.readDocument) model.readDocument = openDocReader(process.env)
  if (cfg.meCallContract || cfg.meCallVerifier) {
    if (cfg.demoOrigin) throw Error('按次合约需要持久的执行服务和数据目录')
    meCalls = meExecution(cfg.data, cfg.meCallContract, cfg.meCallVerifier)
  }
  const spaces = workspaces(cfg, accounts, { clock, patternSource, model, skillModel, meNetwork, meCalls })
  let web = loadWeb(!!cfg.demoOrigin, meCalls?.target)
  const origin = 'http://127.0.0.1:' + cfg.port
  const now = clock ?? (() => new Date().toISOString())
  const requests = agentRequests(accounts, spaces, now)
  const submissions = agentSubmissions(now)
  const shop = procurement({ db: gateway, accounts, cfg, net: meNetwork, meCalls, skillModel, clock: now, relay: shopRelay })
  const shopScript = readFileSync(new URL('../agent-client/shop.mjs', import.meta.url), 'utf8')
  // 仅在线体验版：首次启动时上架虚构卖家的示例技能，首页不是空的。
  // 默认上架按次示例；只有开启文件出售时才上架可下载的文件示例。
  const seeding = cfg.demoOrigin && cfg.sampleSkills
    ? cfg.fileSales ? Promise.resolve(seedSampleSkills(gateway, now)) : seedSampleCalls(cfg, now).catch(error => {
      if (!quiet) console.error('按次示例上架失败：' + error.message)
      return 0
    }) : Promise.resolve(0)
  const runner = createRunner(gateway, cfg.data, origin, now, cfg.privateSkills !== false, skillModel)
  async function serve(req, res, online = false) {
    const { method, headers } = req
    const url = req.url.split('?')[0]
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    const send = (code, value) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)) }
    try {
      if (!online && (headers.host !== '127.0.0.1:' + cfg.port || (headers.origin && headers.origin !== origin))) return send(403, { error: '来源不允许' })
      if (!webOrigin && process.env.PRAXIS_STUDIO_LIVE === '1' && method === 'GET' && !url.startsWith('/api/')) web = loadWeb(false, meCalls?.target)
      if (method === 'GET' && req.url === '/praxis-shop.mjs') {
        const site = online ? webOrigin : origin
        if (!/^(?:https:\/\/[a-zA-Z0-9.-]+(?::\d+)?|http:\/\/127\.0\.0\.1:\d+)$/.test(site)) throw new Refused('站点地址无效', 403)
        res.writeHead(200, { 'Content-Type': 'application/octet-stream','Content-Disposition': 'attachment; filename="praxis-shop.mjs"' })
        return res.end(shopScript.replace('PRAXIS_SHOP_SITE',site))
      }
      if (method === 'GET' && web.has(url)) {
        const [blob, type] = web.get(url)
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
        return res.end(blob)
      }
      if (method === 'GET' && /^\/health\/[a-f0-9]{32}$/.test(url)) return send(200, { proof: createHmac('sha256', key).update(url).digest('hex') })
      if (method === 'POST' && url === '/api/stop') {
        if (!authorized(headers, key)) return send(401, { error: '需要本机凭证' })
        send(200, {}); server.close(() => process.exit(0)); return
      }
      if (method === 'GET' && req.url === '/.well-known/agent-card.json') return send(200, agentCard(origin))
      const integration = ['/a2a/v1', '/agent/search', '/mcp/buyer', '/mcp/shop'].includes(url)
      if (integration && method !== 'POST') {
        res.setHeader('Allow', 'POST')
        return send(405, { error: '仅支持 POST' })
      }
      if (!integration && !url.startsWith('/api/')) return send(404, { error: '未找到' })
      if (req.url !== url) return send(400, { error: '业务接口不接受查询参数' })
      let body = {}
      if (method === 'POST') {
        if (headers['content-type']?.split(';')[0].trim() !== 'application/json') return send(415, { error: '需要 JSON' })
        // 只有上传技能文件和对话附件的接口允许大请求，其余仍限 64 KB。
        const limit = url === '/api/skills' ? UPLOAD_BODY_MAX : ATTACH_URL.test(url) ? ATTACH_BODY_MAX : 65536
        const chunks = []; let size = 0
        for await (const chunk of req) { size += chunk.length; if (size > limit) return send(413, { error: limit > 65536 ? '文件需要小于 5 MB' : '请求超过 64 KB' }); chunks.push(chunk) }
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { return send(400, { error: '无效 JSON' }) }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: '无效参数' })
      }
      if (online && !checkDemoInput(url, body)) return send(403, { error: '此功能暂不可用' })
      // No Studio session crosses into an installed skill. Neither endpoint can order, pay or execute.
      if (method === 'POST' && url === '/api/skills/agent-start') return send(200, requests.start(body))
      if (method === 'POST' && url === '/api/skills/agent-result') return send(200, await requests.result(headers.authorization, body))
      // Agent 提交本人确认过的经验。只进内存等待本人领取，不需要也不接受任何账号凭据。
      if (method === 'POST' && url === '/api/skills/agent-submit') return send(200, submissions.submit(body, online ? webOrigin : origin))
      if (method === 'POST' && url === '/api/skills/agent-submit-status') return send(200, submissions.status(headers.authorization, body))
      if (url === '/mcp/shop') return await handleShop(req,res,body,shop,online ? webOrigin : origin)
      if (integration) {
        const token = /^Bearer ((?:trade|job)_[a-f0-9]{64})$/.exec(headers.authorization)?.[1]
        const client = () => accounts.market.resolve(token) || runner.resolve(token)
        const caller = client()
        if (!caller) {
          res.setHeader('WWW-Authenticate', 'Bearer')
          return send(401, { error: '交易授权无效或已过期' })
        }
        if (url === '/a2a/v1') {
          const result = await handleRpc(gateway, caller, body, headers['a2a-version'], now, runner.runSeller, cfg.privateSkills !== false)
          if (!client()) return send(401, { error: '交易授权已撤销' })
          return send(200, result)
        }
        if (caller.permission !== 'buyer_agent' || caller.task) return send(403, { error: '需要买方 Agent 授权' })
        if (url === '/agent/search') return send(200, search(gateway, caller.id, body))
        return await handleBuyerMcp(req, res, body, origin, token)
      }
      const auth = /^\/api\/auth\/(login|register)$/.exec(url)
      if (method === 'POST' && auth) {
        const result = await accounts.authenticate(auth[1], body)
        if (auth[1] === 'register' && onRegister) onRegister(accounts, accounts.session(result.token))
        return send(200, result)
      }
      const token = /^Bearer (studio_[a-f0-9]{64})$/.exec(headers.authorization)?.[1]
      const actor = accounts.session(token)
      if (!actor) return send(401, { error: '请先登录 Praxis' })
      if (['userId', 'owner', 'ownerId', 'account', 'accountId', 'agentId', 'memorySpaceId', 'spaceId'].some(k => Object.hasOwn(body, k))) {
        return send(400, { error: '身份由登录会话确定' })
      }
      if (method === 'GET' && url === '/api/auth/me') return send(200, { user: actor.user, expires: actor.expires })
      if (method === 'POST' && url === '/api/auth/logout') {
        accounts.logout(token)
        requests.invalidate(actor)
        spaces.invalidate(actor.user.id, { hash: actor.hash, drop: true })
        return send(200, { signedOut: true })
      }
      if (method === 'POST' && url === '/api/auth/password') {
        const result = await accounts.changePassword(actor, body)
        requests.invalidate(actor, true)
        shop.access.cleanup(actor.user.id)
        spaces.invalidate(actor.user.id, { drop: true })
        return send(200, result)
      }
      if (url.startsWith('/api/shop/')) {
        const uid = actor.user.id
        if (method === 'GET' && url === '/api/shop/pending') return send(200,shop.pending(uid))
        if (method === 'GET' && url === '/api/shop/dashboard') return send(200,shop.dashboard(uid))
        if (method === 'POST' && url === '/api/shop/connect') return send(200,shop.access.attach(actor,body))
        const action = /^\/api\/shop\/([a-f0-9-]{36})\/(disable|prepare|check|decide)$/.exec(url)
        if (method !== 'POST' || !action) return send(404,{ error: '未找到' })
        const [,id,op] = action
        if (op === 'disable' || op === 'check') parse(z.strictObject({}),body)
        const valid = () => !!accounts.session(token)
        const result = op === 'disable' ? shop.access.disable(actor,id)
          : op === 'check' ? await shop.access.allowance(shop.access.get(uid,id))
          : op === 'prepare' ? await shop.access.prepare(actor,id,body)
          : await shop.decide(actor,id,body,valid)
        if (!valid()) return send(401, { error: '请重新登录' })
        return send(200,result)
      }
      const result = await spaces.use(actor, ctx => {
        const client = method === 'GET' && /^\/api\/skills\/([a-f0-9-]{36})\/client$/.exec(url)
        if (client) return clientPackage(ctx.svc.calls.one(client[1]), online ? webOrigin : origin)
        if (method === 'POST' && url === '/api/skills/agent-connect') return requests.connect(ctx, body)
        if (method === 'POST' && url === '/api/skills/agent-share') return requests.share(ctx, body)
        if (method === 'POST' && url === '/api/skills/agent-cancel') return requests.cancel(actor, body)
        if (method === 'POST' && url === '/api/skills/agent-submission') return submissions.view(ctx, body)
        if (method === 'POST' && url === '/api/skills/agent-submission-accept') return submissions.accept(ctx, body)
        if (method === 'POST' && url === '/api/skills/agent-submission-decline') return submissions.decline(ctx, body)
        const live = () => {
          const controller = new AbortController()
          res.once('close', () => controller.abort())
          const signal = AbortSignal.any([controller.signal, ctx.cancellation.signal])
          return { signal, active: () => !ctx.closed && !res.destroyed && !!accounts.session(token) }
        }
        const route = routesFor(ctx, accounts, spaces, runner, live, shop).find(([m, re]) => m === method && re.test(url))
        if (!route) throw new Refused('未找到', 404)
        return route[2](route[1].exec(url).slice(1), body)
      })
      if (!accounts.session(token)) return send(401, { error: '请重新登录' })
      return send(200, result)
    } catch (e) {
      if (res.headersSent) return res.end()
      if (e instanceof Refused || e instanceof AccountError) return send(e.code, { error: e.message })
      if (!quiet) console.error('Studio 请求处理失败', e.name)
      send(500, { error: '服务出错，请稍后重试' })
    }
  }
  // 本机与公网使用不同监听器。内部交易交接始终只访问回环地址。
  const server = createServer({ requestTimeout: 20000, headersTimeout: 10000 }, (req, res) => serve(req, res))
  const demo = webOrigin && demoServer({ origin: webOrigin, web, cloud: model?.engine === GLM,
    persistent: !!cfg.siteOrigin, internal: [origin, cfg.inboxUrl], serve })
  server.listen(cfg.port, '127.0.0.1', () => { if (!quiet) console.error('Praxis 已启动 ' + origin) })
  server.on('close', () => { requests.close(); submissions.close(); runner.close(); spaces.close(); gateway.close(); accounts.close() })
  return { server, demo, origin, seeding, localInterview: !!model && model.engine !== GLM }
}

function authorized(headers, key) {
  const token = Buffer.from(headers.authorization || '')
  const expected = Buffer.from('Bearer ' + key)
  return token.length === expected.length && timingSafeEqual(token, expected)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) start()
