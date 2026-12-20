import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { accountDatabase } from '../../../inbox/src/accounts.mjs'
import { nonce, privateVersion } from '../../../../packages/exchange/commitments.mjs'
import { must } from '../errors.mjs'
import { a2a } from './client.mjs'
import { selectAnswer } from './seller.mjs'
import { partyOrder, taskOrder, record, saveOrder, executeSkill } from './orders.mjs'
import { unseal } from './vault.mjs'
import { atomic } from './db.mjs'
import { prepareResult } from './call-runtime.mjs'

const program = fileURLToPath(new URL('./seller.mjs', import.meta.url))
function execute(input) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [program], {
      env: {}, windowsHide: true, timeout: 8500, stdio: ['pipe', 'pipe', 'ignore']
    })
    let result = ''
    child.on('error', () => resolve('offline'))
    child.stdout.on('data', data => { result += data.toString() })
    child.stdin.on('error', () => {})
    child.on('close', code => resolve(code === 0 && result === 'manual' ? 'manual' : 'offline'))
    child.stdin.end(JSON.stringify(input))
  })
}

export function storedRelease(dir, seller, passport) {
  const source = new DatabaseSync(accountDatabase(dir, seller, 'studio.sqlite'), { readOnly: true })
  try {
    const row = source.prepare("SELECT body FROM docs WHERE kind='release' AND id=?").get(passport)
    must(row, '原执行版本暂不可用，请联系卖家', 503)
    return unseal(source, 'release', row.body)
  } finally { source.close() }
}

export function createRunner(db, dir, origin, clock, skillEnabled = true, skillModel) {
  const tokens = new Map(), jobs = new Map()
  let closed = false
  async function scoped(actor, run) {
    const token = 'job_' + nonce()
    tokens.set(token, { ...actor, expires: Date.now() + 15_000 })
    try { return await run(token) } finally { tokens.delete(token) }
  }
  function resolve(token) {
    const t = tokens.get(token)
    return t && t.expires > Date.now() ? t : null
  }
  function mark(id, result) {
    if (closed) return
    atomic(db, () => {
      const o = taskOrder(db, id)
      if (!o || o.status !== 'escrow' || o.assistance === result) return
      o.assistance = result
      const at = clock()
      record(o, o.execution === 'skill' ? '本版 Skill 未完成核验或执行，请重试或退款' :
        result === 'manual' ? '规则未唯一匹配，等待作者人工确认' : '自动交付未确认，可重试或由作者接手', at)
      saveOrder(db, o, 'escrow')
    })
  }
  async function attempt(id) {
    const o = taskOrder(db, id)
    if (!o?.dispatched || !['rules', 'skill'].includes(o.execution) || o.status !== 'escrow' || o.assistance === 'manual') return
    must(skillEnabled || o.execution !== 'skill', 'Skill 服务已关闭', 503)
    const { seller, passport } = db.prepare('SELECT seller,passport FROM venue.tasks WHERE id=?').get(id)
    must(seller === o.parties.seller && passport === o.item.passport, '任务与订单不符')
    // 只读取本订单已锁定的私有执行快照，绝不把作者数据库或 Studio 登录交给子进程。
    const release = storedRelease(dir, seller, passport)
    const { snapshot, salt, version } = release
    must(release.passport === o.item.passport && privateVersion(o.item.id, version, snapshot, salt) === o.terms.commitment, '执行版本已变化')
    if (o.execution === 'skill') {
      const result = await prepareResult(snapshot.execution, o.terms, o.facts, skillModel)
      if (closed) return
      return atomic(db, () => executeSkill(db, taskOrder(db, id), release, clock(), result))
    }
    const rules = snapshot.execution.rules
    const actor = { id: seller, client: 'local-' + id, permission: 'local_runner', task: id, passport, allowed: selectAnswer(rules, o.problem) }
    const result = await scoped(actor, token => execute({ origin, token, taskId: id, passport, rules }))
    mark(id, result)
  }
  function runSeller(id) {
    if (!jobs.has(id)) jobs.set(id, attempt(id).catch(() => mark(id, 'offline')).finally(() => jobs.delete(id)))
    return jobs.get(id)
  }
  async function handoff(buyer, orderId) {
    const row = partyOrder(db, buyer, orderId)
    must(row?.side === 'buy', '订单不存在', 404)
    const { o } = row
    if (o.status !== 'escrow') return
    const t = db.prepare('SELECT client FROM venue.tasks WHERE id=?').get(o.taskId)
    // 网页只能继续本人已确认的一单，不能扮作一个持有其他任务权限的客户端。
    await scoped({ id: buyer, client: t.client, permission: 'buyer_agent', task: o.taskId }, async token => {
      const client = await a2a(origin, token)
      const binding = o.terms.skill ? { passport: o.item.passport, inputHash: o.inputHash } : {}
      return client.send({ action: 'dispatch', orderId, ...binding }, {
        taskId: o.taskId, contextId: o.contextId, messageId: 'studio-' + o.id
      })
    })
  }
  return { resolve, runSeller, handoff, close() { closed = true; tokens.clear() } }
}
