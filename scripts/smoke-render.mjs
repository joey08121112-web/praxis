// 仅使用全新合成账号。主流程会以「冒烟测试」为名上架一份合成技能，由另一个合成账号托管购买并确认收货，结束后立即下架。
// 账号及其模拟订单会留在体验环境。
import { randomUUID } from 'node:crypto'
import { request as http } from 'node:http'
import { request as https } from 'node:https'

class SmokeError extends Error {}
const check = (ok, message) => { if (!ok) throw new SmokeError(message) }
const answers = [
  '销售建议本周开发数据看板，客户一直使用电子表格。',
  '我发现每天填写表格的同事没有参加需求讨论。',
  '我会先看填写表格是否费时、容易出错，再决定是否值得开发。',
  '以前相似功能上线后仅用过两次，浪费了一个月。',
  '先访谈三名实际用户，再给他们试用一周表格原型，最后统计重复使用次数。',
  '遇到安全故障时直接修复，合同约定的功能也要按期交付。',
  '第二周只有一人使用表格，所以我们没有开发看板。',
  '在确定新功能排期前，确认用户是否真的需要。'
]

async function smoke() {
  const base = new URL(process.argv[2])
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)
  const origin = new URL(process.env.PRAXIS_SMOKE_ORIGIN || base.origin)
  for (const url of [base, origin]) {
    check(url.href === url.origin + '/' && (url.protocol === 'https:' || (local && url.protocol === 'http:')), '请提供 HTTPS 根地址或回环测试地址')
  }
  check(local || origin.origin === base.origin, '仅本地测试可以覆盖来源')
  const request = base.protocol === 'https:' ? https : http
  let token
  async function call(path, data) {
    // fetch 会忽略自定义 Host。使用原生 HTTP 请求模拟代理到回环端口，始终不跟随重定向。
    const headers = { Host: origin.host, Origin: origin.origin }
    if (token) headers.Authorization = 'Bearer ' + token
    if (data !== undefined) headers['Content-Type'] = 'application/json'
    const response = await new Promise((resolve, reject) => {
      const req = request(new URL('/api/' + path, base), {
        method: data === undefined ? 'GET' : 'POST', headers, signal: AbortSignal.timeout(90000)
      }, resolve)
      req.on('error', reject)
      req.end(JSON.stringify(data))
    })
    if (response.statusCode !== 200) {
      response.destroy()
      throw new SmokeError(path.split('/')[0] + ' HTTP ' + response.statusCode)
    }
    let text = ''
    for await (const chunk of response.setEncoding('utf8')) text += chunk
    return JSON.parse(text)
  }

  const credentials = { username: 'smoke-' + randomUUID().slice(0, 16), password: randomUUID() }
  const registered = await call('auth/register', credentials)
  token = registered.token
  await call('auth/logout', {})
  token = undefined
  token = (await call('auth/login', credentials)).token
  try {
    check((await call('auth/me')).user.id === registered.user.id, '登录身份不一致')
    check((await call('agent-drafts')).online, '草稿箱离线')
    // 仅显式指定 --glm 时请求一次可能收费的模型追问。测试端从不需要智谱密钥。
    if (process.argv[3] === '--glm') {
      const demo = await call('interviews', { type: 'open', opening: '上周我审核一笔退货申请，顾客希望尽快处理小额商品退货。' })
      const engine = 'glm-5.3-flash'
      check(demo.cloudAI?.engine === engine && demo.cloudAI.eligible, '当前部署尚未启用智谱追问')
      const result = await call('interviews/' + demo.id + '/question', {
        confirmed: true, cloudConsent: engine, turnVersion: demo.turnVersion
      })
      check(result.changed && result.interview.turns.at(-1).engine === engine, '本轮沿用规则问题，尚未证实智谱追问可用')
      console.log('已确认采用 GLM-5.3-Flash 的追问')
    }
    // 主流程：和 AI 对话 → 确认字段 → 编译技能包 → 上架 → 另一个账号托管购买 → 核验合约 → 确认收货 → 下架
    const chat = await call('interviews', { type: 'topic', title: '冒烟测试：需求是否值得做' })
    for (const text of answers.slice(0, 3)) await call('interviews/' + chat.id + '/answer', { type: 'text', text })
    check((await call('interviews/' + chat.id + '/finish', {})).status === 'review', 'AI 对话未能结束')
    const doc = await call('interviews/' + chat.id + '/skill')
    const f = doc.fields
    const fields = { ...f, scenario: f.scenario || '小团队评估新需求', signals: f.signals.length ? f.signals : ['是否有真实用户反复提出'],
      logic: f.logic.length ? f.logic : [answers[0]], exceptions: f.exceptions.length ? f.exceptions : ['合规要求必须先做'] }
    const built = await call('interviews/' + chat.id + '/package', { fields })
    check(!built.issues.length && /^praxis-guide-[a-f0-9]{12}$/.test(built.package.name) && built.package.compiler === 'praxis-market/1', '编译器未生成技能包')
    check(built.package.files['SKILL.md'].includes('作者的判断方法') && !('zip' in built.package), '技能包内容不符合预期')
    const skill = await call('skills', { title: '冒烟测试 · ' + doc.title.slice(0, 40), summary: doc.summary, price: 1, category: '其他', interview: chat.id })
    check(skill.file.name === built.package.name + '.zip' && skill.build?.digest === built.package.digest, '上架版本未承诺编译摘要')
    const seller = token
    try {
      token = (await call('auth/register', { username: 'smoke-' + randomUUID().slice(0, 16), password: randomUUID() })).token
      const bought = await call('skills/' + skill.id + '/buy', { confirmed: true, price: 1 })
      check(bought.status === 'delivered' && bought.escrow.phase === 'delivered', '购买未进入托管交付')
      const proof = await call('skill-orders/' + bought.id + '/verify')
      check(proof.verified && proof.deployed && proof.steps.join() === 'publish,buy,claim,deliver', '合约重放不一致')
      const accepted = await call('skill-orders/' + bought.id + '/accept', { confirmed: true, report: bought.delivery.hash })
      check(accepted.status === 'completed', '确认收货未放款')
      await call('auth/logout', {})
    } finally {
      token = seller
      await call('skills/' + skill.id + '/unlist', {})
    }
    const chain = await call('chain')
    check(chain.contract.codeId === 199 && chain.local.wasmSha256 === chain.contract.checksum, '本机 Wasm 与测试网 code 199 不一致')

    const iv = await call('interviews', { type: 'discovery', id: 'sample-product-demand' })
    const path = 'interviews/' + iv.id
    for (const text of answers) await call(path + '/answer', { type: 'text', text })
    const cap = await call(path + '/save', { verdict: 'accurate' })
    check(cap.status === 'confirmed' && cap.scope === 'private', '采访未保存为私有能力')

    const before = await call('wallet')
    check(before.simulated === true, '仅允许模拟结算')
    const item = (await call('market')).items.find(i => i.id === 'sample-sales' && i.sample && i.buyable)
    check(item, '示例商品不可用')
    const order = await call('market/sample-sales/buy', { problem: '客户连续三周说需要再考虑。', confirmed: true })
    check(order.status === 'delivered' && order.delivery.sample && order.simulated, '示例订单未交付')
    const done = await call('orders/' + order.id + '/accept', {})
    const after = await call('wallet')
    check(done.status === 'completed' && after.held === 0 && after.balance === before.balance - item.price, '模拟结算不一致')
  } finally {
    await call('auth/logout', {})
  }
}

try {
  await smoke()
  console.log('通过：注册、退出、登录、草稿箱、AI 对话确认字段、编译技能包并上架、托管购买、合约核验、确认收货、下架、ME 测试网记录、采访确认、示例商品购买、签收和模拟余额核对')
} catch (error) {
  // 网络错误和响应正文可能含敏感信息。仅打印脚本自身的检查结果。
  console.error('体验环境检查失败', error instanceof SmokeError ? error.message : '请核对服务状态及命令 node scripts/smoke-render.mjs <base-url>')
  process.exitCode = 1
}
