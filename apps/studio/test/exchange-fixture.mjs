// 所有身份、记忆和订单均在本次临时沙盒内生成；不读取 .run 或外部钱包。
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sandbox } from '../scripts/sandbox.mjs'

const answers = [
  '销售希望我们本周开发数据看板，客户实际一直使用电子表格。',
  '我注意到提要求的销售每天不用报表，真正使用的人没有参与。',
  '我会先找实际使用者，看他们填写表格是否费时和容易出错。内部方法代号鹭鸶。',
  '之前类似功能发布后只使用了两次，投入的工时很难收回。',
  '先访谈三名使用者，让他们用表格试一周，再核对每周重复使用次数。',
  '遇到合同规定的法定功能，应该按期交付；安全问题直接处理。',
  '只有一个人第二周还在记录，团队省下两周开发时间。',
  '在交付计划前，确认是否需要开发一项新功能。'
]
export const rules = { mode: 'rules', confirmed: true, rules: [
  { contains: '合同', answer: '先核对合同明确规定的交付范围和期限，按约定交付并留存验收记录。' },
  { contains: '报表', answer: '先让三名实际用户连续试用一周，再核对第二周是否仍然有人重复使用报表。' }
] }
export const publication = { title: '评估报表需求', problem: '新功能排期前，怎样判断客户是否真的需要？', limits: '仅用于早期产品规划。' }
export const problem = '销售要求为大客户开发报表，这周要排期吗？'

export function http(origin, token) {
  return async function call(path, body, status = 200) {
    const r = await fetch(origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error',
      headers: { Connection: 'close', 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const data = await r.json()
    if (status !== null) assert.equal(r.status, status, path + ' → ' + r.status + ' ' + (data.error || ''))
    return status === null ? { code: r.status, data } : data
  }
}

export async function register(origin) {
  const credentials = { username: 'test-' + randomUUID().slice(0, 9), password: randomUUID() }
  const { user, token } = await http(origin)('auth/register', credentials)
  return Object.assign(http(origin, token), { credentials, user, token })
}

export async function prepareExample(seller) {
  const iv = await seller('interviews', { type: 'discovery', id: 'sample-product-demand' })
  const base = 'interviews/' + iv.id
  for (const text of answers) await seller(base + '/answer', { type: 'text', text })
  const cap = await seller(base + '/save', { verdict: 'accurate' })
  const path = 'capabilities/' + cap.id
  for (let i = 0; i < 2; i++) {
    const { scenario } = await seller(path + '/scenario')
    await seller(path + '/calibrate', { scenario, verdict: 'match' })
  }
  const approved = await seller(path + '/scope', { scope: 'sale' })
  return { approved, path }
}

export async function publishExample(seller, execution = { mode: 'manual' }, price = 35) {
  const { approved, path } = await prepareExample(seller)
  const submitted = await seller(path + '/submit', { confirmed: true, price, publication: { ...publication, execution }, revision: approved.versions.at(-1).v })
  assert.equal(submitted.status, 'published')
  return { path, itemId: 'cap-' + approved.id, passport: submitted.passport.hash, price }
}
export async function environment(t, opts = {}) {
  // 这些回归测试仍覆盖旧的文件上架和下载流程，需显式开启。默认关闭的行为见 per-use-only.test.mjs。
  const env = await sandbox({ seed: false, quiet: true, fixture: false, fileSales: true, ...opts })
  t.after(() => env.close())
  const [seller, buyer, third] = await Promise.all([1, 2, 3].map(() => register(env.origin)))
  return { ...env, seller, buyer, third }
}
export const requestQuote = (buyer, item) => buyer('market/' + item.itemId + '/quote', { passport: item.passport, maxPrice: item.price })
export const purchase = (q, extra = {}) => ({ quoteId: q.id, confirmed: true, problem, passport: q.item.passport.hash, ...extra })
export const buyPath = item => 'market/' + item.itemId + '/buy'
export const grant = (name, passport) => ({ name, days: 1, confirmed: true, ...(passport ? { permission: 'seller_tasks', passport } : { permission: 'buyer_agent' }) })
