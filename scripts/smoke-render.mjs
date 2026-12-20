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
  async function call(path, data, expected = 200) {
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
    if (response.statusCode !== expected) {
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
        confirmed: true, cloudConsent: engine, turnVersion: demo.turnVersion, conversation: demo.conversation
      })
      check(result.changed && result.interview.turns.at(-1).engine === engine, '本轮沿用规则问题，尚未证实智谱追问可用')
      console.log('已确认采用 GLM-5.3-Flash 的追问')
    }
    const market = await call('skills')
    check(market.perCall && !market.fileSales && market.items.every(x => x.call && !x.file), '体验站未启用按次市场')
    check(market.items.filter(x => x.sample).length === 10, '预置的按次商品数量不符')
    // 用当前轮次和对话凭证提交，不把对话材料交给模型。这里只核对模拟订单。
    const answer = (iv, text) => call('interviews/' + iv.id + '/answer',
      { type: 'text', text, turnVersion: iv.turnVersion, conversation: iv.conversation })
    let chat = await call('interviews', { type: 'topic', title: '冒烟测试：需求是否值得做' })
    for (const text of answers.slice(0, 3)) chat = await answer(chat, text)
    const basePath = 'interviews/' + chat.id
    check((await call(basePath + '/finish', {})).status === 'review', 'AI 对话未能结束')
    const doc = await call(basePath + '/skill')
    const fields = { ...doc.fields, scenario: '小团队评估新需求', signals: ['是否有用户反复提出需求', '是否核实过实际使用频率'],
      logic: ['结合用户数量与每周耗时安排优先级'], exceptions: ['合规要求必须先做'], steps: ['访谈实际使用者', '私有后续核查步骤'] }
    const built = await call(basePath + '/package', { fields })
    check(!built.issues.length && /^praxis-guide-[a-f0-9]{12}$/.test(built.package.name) &&
      built.package.compiler === 'praxis-market/1' && !('zip' in built.package), '编译器未生成私有技能包')
    const preview = await call('skills/call-preview', { title: '冒烟测试 · 需求核查', summary: '评估团队收到的新需求',
      limits: '不适用于紧急修复', category: '产品', price: 1, uses: 2,
      source: { kind: 'interview', id: chat.id, digest: built.package.digest } })
    check(preview.kind === 'guide' && preview.runs.length === 2 && preview.uses === 2 &&
      preview.runs.some(x => x.text.includes(fields.steps[0])), '试算结果不符')
    const skill = await call('skills/call-publish', { reviewId: preview.reviewId, build: preview.build,
      checked: preview.runs.map(x => x.checkId), authorizeSale: true })
    const seller = token
    const listing = 'skills/' + skill.id
    try {
      token = (await call('auth/register', { username: 'smoke-' + randomUUID().slice(0, 16), password: randomUUID() })).token
      const { item, balance } = await call(listing)
      check(!item.me && item.canExecute && item.call.uses === 2 && item.price === 1 && !item.file, '仅允许模拟按次套餐')
      const quote = await call('market/cap-' + skill.id + '/quote', { passport: skill.passport, maxPrice: 1 })
      check(quote.settlement === 'local' && quote.calls === 2, '报价不符')
      const facts = { applies: true, exception: 'none', known: item.call.questions.map(() => true) }
      const bought = await call(listing + '/buy', { confirmed: true, quoteId: quote.id, passport: skill.passport,
        problem: item.summary, facts })
      check(bought.status === 'delivered' && bought.pack.remaining === 1 && bought.delivery.text.includes(fields.steps[0]), '首次执行未交付')
      const orderPath = 'skill-orders/' + bought.id
      const proof = await call(orderPath + '/verify')
      check(proof.releaseVerified && proof.executionVerified && proof.steps.join() === 'publish,buy,claim,deliver', '合约重放不一致')
      const more = { requestId: randomUUID(), passport: skill.passport, confirmed: true, facts }
      const used = await call(orderPath + '/uses', more)
      const retry = await call(orderPath + '/uses', more)
      check(used.run.index === 2 && !used.replay && used.pack.remaining === 0 && retry.replay &&
        retry.run.signature === used.run.signature, '复用次数或重试回执不符')
      await call(orderPath + '/uses', { ...more, requestId: randomUUID() }, 409)
      await call(listing + '/file', undefined, 403)
      check(!JSON.stringify([item, bought, used]).includes(fields.steps[1]), '买家收到了私有后续步骤')
      const accepted = await call(orderPath + '/accept', { confirmed: true, reportHash: bought.delivery.hash, receipt: bought.delivery.receipt })
      check(accepted.status === 'completed' && (await call('skills')).balance === balance - 1, '套餐结算不一致')
      await call('auth/logout', {})
    } finally {
      token = seller
      await call(listing + '/unlist', { passport: skill.passport })
    }
    const chain = await call('chain')
    check(chain.contract.codeId === 199 && chain.local.wasmSha256 === chain.contract.checksum, '本机 Wasm 与测试网 code 199 不一致')

    let iv = await call('interviews', { type: 'discovery', id: 'sample-product-demand' })
    const path = 'interviews/' + iv.id
    for (const text of answers) iv = await answer(iv, text)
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
  console.log('通过：注册、退出、登录、草稿箱、AI 对话确认字段、私有版本试算上架、套餐购买、合约核验、重试、拒绝超用和下载、验收、下架、ME 测试网记录、采访确认、示例商品购买、签收和模拟余额核对')
} catch (error) {
  // 网络错误和响应正文可能含敏感信息。仅打印脚本自身的检查结果。
  console.error('体验环境检查失败', error instanceof SmokeError ? error.message : '请核对服务状态及命令 node scripts/smoke-render.mjs <base-url>')
  process.exitCode = 1
}
