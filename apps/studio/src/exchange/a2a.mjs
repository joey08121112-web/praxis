import { z } from 'zod'
import { must, parse, Refused } from '../errors.mjs'
import { messageDigest, termsDigest, verifyPublication } from '../../../../packages/exchange/commitments.mjs'
import { verifierFor } from './settlement.mjs'
import { atomic } from './db.mjs'
import { hash, itemId, lookup, text } from './catalog.mjs'
import { claim, deliver, quote, quoteInput, readTask, readQuote, record, saveOrder, taskOrder } from './orders.mjs'

export function agentCard(origin) {
  return {
    name: 'Praxis · 能力交易', version: '1.0.0',
    description: '按次询价、交接已授权的任务并查收结果。由用户在 Studio 确认和验收。',
    supportedInterfaces: [{ url: origin + '/a2a/v1', protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
    capabilities: { streaming: false, pushNotifications: false },
    securitySchemes: { praxis: { httpAuthSecurityScheme: { scheme: 'Bearer' } } },
    securityRequirements: [{ schemes: { praxis: { list: [] } } }],
    defaultInputModes: ['application/json'], defaultOutputModes: ['application/json'],
    skills: [
      { id: 'request_quote', name: '获取报价', description: '按发布编号、凭证与预算询价，不发送任务正文。', tags: ['market', 'quote'] },
      { id: 'dispatch', name: '交接任务', description: '只交接本客户端已获本人确认并托管的订单。', tags: ['order', 'handoff'] },
      { id: 'claim', name: '领取任务', description: '持有指定发布版本授权的卖方领取单次许可后才可取得问题。', tags: ['order', 'claim'] },
      { id: 'deliver', name: '提交交付', description: '仅授权执行方可交付绑定订单和任务摘要的结果。', tags: ['order', 'delivery'] }
    ]
  }
}

const rpc = z.strictObject({
  jsonrpc: z.literal('2.0'), id: z.union([z.int(), z.string().min(1).max(128)]),
  method: z.string().min(1).max(100), params: z.unknown()
})
const action = z.discriminatedUnion('action', [
  quoteInput.extend({ action: z.literal('request_quote'), itemId }),
  z.strictObject({ action: z.literal('dispatch'), orderId: z.uuid(), passport: hash.optional(), inputHash: hash.optional() }),
  z.strictObject({ action: z.literal('claim'), orderId: z.uuid(), inputHash: hash }),
  z.strictObject({ action: z.literal('deliver'), orderId: z.uuid(), inputHash: hash, text: text(10, 2000) })
])
const params = z.strictObject({
  message: z.strictObject({
    messageId: z.string().min(1).max(128).regex(/^[\w.:-]+$/), taskId: z.uuid().optional(), contextId: z.uuid().optional(),
    role: z.literal('ROLE_USER'), parts: z.tuple([z.strictObject({ mediaType: z.literal('application/json').optional(), data: action })])
  }),
  configuration: z.strictObject({
    returnImmediately: z.boolean().optional(), historyLength: z.int().min(0).optional(),
    acceptedOutputModes: z.array(z.literal('application/json')).max(1).optional()
  }).optional()
})
const getParams = z.strictObject({ id: z.uuid(), historyLength: z.int().min(0).optional() })
const listParams = z.strictObject({
  contextId: z.uuid().optional(), status: z.enum(['TASK_STATE_SUBMITTED', 'TASK_STATE_WORKING', 'TASK_STATE_COMPLETED',
    'TASK_STATE_INPUT_REQUIRED', 'TASK_STATE_CANCELED']).optional(),
  pageSize: z.int().min(1).max(100).default(25), pageToken: z.string().regex(/^\d{1,7}$/).optional(),
  includeArtifacts: z.boolean().optional(), historyLength: z.int().min(0).optional()
})
const part = data => ({ mediaType: 'application/json', data })
const isBuyer = actor => actor.permission === 'buyer_agent'

function accessible(db, actor, id) {
  if (actor.task) must(actor.task === id, '任务不存在', 404)
  if (isBuyer(actor)) return readTask(db, id, actor.id, actor.client)
  const t = db.prepare('SELECT * FROM venue.tasks WHERE id=? AND seller=? AND passport=?').get(id, actor.id, actor.passport)
  const o = t && taskOrder(db, id)
  const mode = actor.permission === 'local_runner' ? 'rules' : 'external'
  must(o?.dispatched && o.execution === mode && o.status !== 'refunded' &&
    (!o.claimedBy || o.claimedBy === actor.client), '任务不存在', 404)
  return t
}

function describe(db, actor, t, at, includeArtifacts = true) {
  const q = readQuote(db, t), o = taskOrder(db, t.id)
  if (o) must(o.parties.buyer === t.buyer && o.parties.seller === t.seller && o.parties.client === t.client &&
    o.item.passport === t.passport && o.contextId === t.context, '任务与订单不一致')
  const closed = t.canceled || t.expires <= Date.parse(at) || lookup(db, t.item)?.passport !== t.passport
  const state = !o ? closed ? 'CANCELED' : 'INPUT_REQUIRED'
    // 协议终态保持稳定。已交付后退款只更新资金状态，停止返回 Artifact。
    : o.delivery ? 'COMPLETED' : o.status === 'refunded' ? 'CANCELED' : o.dispatched ? 'WORKING' : 'SUBMITTED'
  const task = {
    id: t.id, contextId: t.context, status: { state: 'TASK_STATE_' + state, timestamp: o?.updatedAt ?? q.createdAt },
    metadata: { itemId: t.item, passport: t.passport, settlement: 'local', orderState: o?.status ?? 'unfunded' }
  }
  if (isBuyer(actor)) {
    const terms = o?.terms ?? q.item.terms
    must(terms.id === t.item && termsDigest(terms) === t.passport &&
      (!terms.skill || verifyPublication(terms, verifierFor(db))), '任务与发布凭证不符')
    task.metadata.terms = terms
    if (o?.terms.skill) task.metadata.buyerDid = o.buyerDid
  }
  if (!o && !closed) {
    task.status.message = { role: 'ROLE_AGENT', messageId: t.context, taskId: t.id, contextId: t.context,
      parts: [part({ action: 'confirm_in_studio', quote: q })] }
  }
  if (o) {
    Object.assign(task.metadata, { orderId: o.id, inputHash: o.inputHash, dispatched: !!o.dispatched })
    if (!isBuyer(actor) && o.status === 'escrow' && o.claimedBy === actor.client &&
        Date.parse(o.escrow.deadline) > Date.parse(at)) {
      task.status.message = { role: 'ROLE_AGENT', messageId: o.id, taskId: t.id, contextId: t.context,
        parts: [part({ action: 'execute', problem: o.problem, inputHash: o.inputHash, orderId: o.id })] }
    }
    if (o.delivery && includeArtifacts && o.status !== 'refunded' && (isBuyer(actor) || o.claimedBy === actor.client)) {
      task.artifacts = [{ artifactId: o.id, name: '评估结果', parts: [part({
        orderId: o.id, taskId: o.taskId, passport: o.item.passport, inputHash: o.inputHash, text: o.delivery.text,
        reportHash: o.delivery.hash, reportSalt: o.reportSalt, via: o.delivery.via,
        ...(o.terms.skill ? { receipt: o.delivery.receipt } : {})
      })] }]
    }
  }
  return task
}

function list(db, actor, options, at) {
  must(!actor.task, '临时执行凭据仅限单个任务', 403)
  const p = parse(listParams, options)
  const records = isBuyer(actor)
    ? db.prepare('SELECT * FROM venue.tasks WHERE buyer=? AND client=? ORDER BY rowid DESC').all(actor.id, actor.client)
    : db.prepare(`SELECT t.* FROM venue.tasks t JOIN venue.orders o ON o.task=t.id
      WHERE t.seller=? AND t.passport=? AND o.status!='refunded' AND json_extract(o.body,'$.dispatched') IS NOT NULL
      AND json_extract(o.body,'$.execution')='external'
      AND (json_extract(o.body,'$.claimedBy') IS NULL OR json_extract(o.body,'$.claimedBy')=?) ORDER BY t.rowid DESC`)
      .all(actor.id, actor.passport, actor.client)
  const tasks = records.filter(t => !p.contextId || t.context === p.contextId)
    .map(t => describe(db, actor, t, at, !!p.includeArtifacts)).filter(t => !p.status || t.status.state === p.status)
  const start = Number(p.pageToken || 0), end = start + p.pageSize
  return { tasks: tasks.slice(start, end), totalSize: tasks.length, pageSize: p.pageSize, nextPageToken: end < tasks.length ? String(end) : '' }
}

// 在同一事务处理业务变更与消息去重。消息重投只返回当前任务，执行进程另按订单号去重。
function send(db, actor, body, at, skillEnabled) {
  const { message: m } = parse(params, body, '请使用一个 JSON Data Part 和合法的操作')
  const data = m.parts[0].data, digest = messageDigest(m)
  const principal = actor.id + '/' + actor.client
  const old = db.prepare('SELECT request,task FROM venue.messages WHERE principal=? AND message=?').get(principal, m.messageId)
  if (old) {
    must(old.request === digest, '同一消息编号不能更换内容')
    return accessible(db, actor, old.task)
  }
  let t
  if (data.action === 'request_quote') {
    must(isBuyer(actor) && !actor.task && !m.contextId && !m.taskId, '需要独立的买方询价授权', 403)
    const q = quote(db, actor, data.itemId, { passport: data.passport, maxPrice: data.maxPrice }, at, skillEnabled)
    t = accessible(db, actor, q.id)
  } else {
    must(m.taskId && m.contextId, '缺少任务或上下文编号', 400)
    t = accessible(db, actor, m.taskId)
    must(m.contextId === t.context, '上下文编号不符', 400)
    const o = taskOrder(db, t.id)
    must(o && o.id === data.orderId && o.parties.buyer === t.buyer && o.parties.seller === t.seller &&
      o.parties.client === t.client && t.passport === o.item.passport && t.context === o.contextId, '请先由买家确认本次订单')
    must(o.status === 'escrow', '订单已关闭或已交付')
    must(Date.parse(o.escrow.deadline) > Date.parse(at), '任务已过期，请办理退款')
    if (data.action === 'dispatch') {
      must(isBuyer(actor), '需要原买方授权', 403)
      must((!o.terms.skill && !data.passport && !data.inputHash) ||
        (data.passport === o.item.passport && data.inputHash === o.inputHash), '请核对已购版本和本单输入摘要')
      if (!o.dispatched) {
        o.dispatched = at
        record(o, '买方 Agent 已交接任务', at)
        saveOrder(db, o, 'escrow')
      }
    } else if (data.action === 'claim') {
      must(!isBuyer(actor) && o.inputHash === data.inputHash, '领取与任务不匹配', 403)
      claim(db, o, at)
      o.claimedBy = actor.client
      saveOrder(db, o, 'escrow')
    } else {
      must(!isBuyer(actor) && o.dispatched && o.inputHash === data.inputHash && o.claimedBy === actor.client,
        '请先核对并领取任务', 403)
      if (actor.permission === 'local_runner') must(data.text === actor.allowed, '交付超出作者授权', 403)
      deliver(db, o, { text: data.text }, at, o.execution)
    }
  }
  db.prepare('INSERT INTO venue.messages VALUES(?,?,?,?)').run(principal, m.messageId, digest, t.id)
  return t
}

export async function handleRpc(db, actor, body, version, clock, runSeller, skillEnabled = true) {
  const request = rpc.safeParse(body)
  const envelope = { jsonrpc: '2.0', id: request.success ? body.id : null }
  const error = (code, message) => ({ ...envelope, error: { code, message } })
  if (!request.success) return error(-32600, 'Invalid Request')
  if (version && version !== '1.0') return error(-32009, 'Use A2A-Version 1.0')
  const { method, params: args } = body
  try {
    if (method === 'ListTasks') return { ...envelope, result: list(db, actor, args, clock()) }
    if (!['SendMessage', 'GetTask', 'CancelTask'].includes(method)) return error(-32601, 'Method not found')
    if (method === 'SendMessage') {
      const t = atomic(db, () => send(db, actor, args, clock(), skillEnabled))
      if (args.message.parts[0].data.action === 'dispatch') await runSeller(t.id)
      return { ...envelope, result: { task: describe(db, actor, t, clock()) } }
    }
    const p = parse(getParams, args)
    const t = accessible(db, actor, p.id)
    if (method === 'CancelTask') {
      if (!isBuyer(actor) || taskOrder(db, t.id)) return error(-32002, '已下单需由本人在 Studio 办理退款')
      db.prepare('UPDATE venue.tasks SET canceled=1 WHERE id=?').run(t.id)
      t.canceled = 1
    }
    return { ...envelope, result: describe(db, actor, t, clock()) }
  } catch (e) {
    if (!(e instanceof Refused)) return error(-32603, 'Internal error')
    return error(e.code === 404 ? -32001 : e.code === 400 ? -32602 : -32004, e.message)
  }
}
