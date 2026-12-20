// Meta Earth Wallet (Chrome id baokghoddjopfpobfonciijjedpfbnfc, v3.5.11) injects window.meWallet.
// This stand-in follows its bridge protocol as read from the extension's injectedScript.js and
// background.js: JSON string params, { status, addressList } from connect, { txHash } or
// { status: 'error', code, message } from requestTransaction. The wallet picks the fee and sets no
// timeout height. It is not the real extension; see docs for the manual check with Chrome.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { environment } from '../../apps/studio/test/exchange-fixture.mjs'
import { buyerAddress, sellerAddress, fixture, publicKey } from '../../apps/studio/test/me-file-fixture.mjs'

const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch {
  const base = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
  ;({ chromium } = createRequire(join(base, 'index.js'))('playwright'))
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
const visible = locator => locator.waitFor({ state: 'visible' })
const contents = '先核对内容，再决定是否确认放款。'
const allowed = ['transactionType', 'initiatingAddress', 'contractAddress', 'msg', 'funds', 'memo']

test('ME browser · Meta Earth Wallet pays into escrow, and cancel or wrong network sends nothing', { timeout: 60000 }, async t => {
  const chain = fixture()
  const { origin, buyer, seller } = await environment(t, { meNetwork: chain.meNetwork })
  const draft = await seller('skills', { title: '钱包插件购买', summary: '测试网联调文件', price: 1, text: contents,
    me: { network: 'mechain_400-1', address: sellerAddress, confirmed: true } })
  chain.execute(await seller('skills/' + draft.id + '/me-prepare', { action: 'publish', confirmed: true, publicKey }))
  await seller('skills/' + draft.id + '/me-sync')
  const order = await buyer('skills/' + draft.id + '/buy', { price: 1, passport: draft.passport, confirmed: true, buyer: buyerAddress })

  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 860 } })
  page.setDefaultTimeout(10000)
  const errors = [], sent = []
  page.on('pageerror', e => errors.push(e.message))
  await page.exposeFunction('meWalletSubmit', paramsStr => {
    assert.equal(typeof paramsStr, 'string')
    const p = JSON.parse(paramsStr)
    assert(Object.keys(p).every(k => allowed.includes(k) && typeof p[k] === 'string'), 'unexpected wallet params')
    assert.equal(p.transactionType, 'ContractExecution')
    assert.equal(p.memo, undefined)
    sent.push(p)
    return chain.walletExecute({ sender: p.initiatingAddress, contract: p.contractAddress, msg: p.msg,
      funds: p.funds ? JSON.parse(p.funds) : [] }).toLowerCase()
  })
  await page.addInitScript(address => {
    localStorage.setItem('praxis.language', 'zh')
    window.meMode = ''
    const fail = code => ({ status: 'error', code, message: code })
    window.meWallet = {
      async connect(paramsStr) {
        if (typeof paramsStr !== 'string' || JSON.parse(paramsStr).appName !== 'Praxis') return fail('AUTH_INVALID_PARAMS')
        return { status: 'success', addressList: [address] }
      },
      async requestTransaction(paramsStr) {
        if (window.meMode === 'reject') return fail('TX_USER_REJECTED')
        if (window.meMode === 'mainnet') return fail('TX_GAS_ESTIMATE_FAILED')
        if (window.meMode) return { status: 'error', code: window.meMode, message: 'wallet diagnostic detail' }
        return { txHash: await window.meWalletSubmit(paramsStr) }
      },
      getAccount: async () => fail('READONLY_SESSION_EXPIRED'), estimateGasFee: async () => fail('TX_GAS_ESTIMATE_FAILED'),
      disconnect: async () => ({ status: 'success' }), on() {}, off() {}
    }
  }, buyerAddress)

  await page.goto(origin + '/#/order/' + order.id)
  await page.getByLabel('账号名', { exact: true }).fill(buyer.credentials.username)
  await page.getByLabel('密码', { exact: true }).fill(buyer.credentials.password)
  await button(page, '登录').click()
  await button(page, '付款托管').click()
  const dialog = page.locator('dialog')
  await visible(dialog.getByText(/把网络切换到测试网/))
  await button(dialog, '连接钱包').click()
  await visible(button(dialog, '签名并广播'))
  await visible(dialog.getByText('由 Meta Earth Wallet 设定，请在钱包弹窗中核对'))
  assert.equal(await dialog.getByText('最晚区块').count(), 0)

  await page.evaluate(() => { window.meMode = 'reject' })
  await button(dialog, '签名并广播').click()
  await visible(dialog.getByText(/已在 Meta Earth Wallet 中取消/))
  await visible(button(dialog, '签名并广播'))
  await page.evaluate(() => { window.meMode = 'mainnet' })
  await button(dialog, '签名并广播').click()
  await visible(dialog.locator('.error').getByText(/未能生成交易/))
  assert.equal(chain.rows.length, 1)

  const status = dialog.getByRole('status')
  for (const code of ['BRIDGE_REQUEST_TIMEOUT', 'BRIDGE_RESPONSE_INVALID', 'TX_SUBMIT_FAILED', 'TX_RESULT_INVALID']) {
    await page.evaluate(value => { window.meMode = value }, code)
    await button(dialog, '签名并广播').click()
    await visible(status.getByText(/未返回明确结果/))
    const message = await status.textContent()
    assert.ok(message.includes(code), message)
    assert.match(message, /切勿重复付款/)
    assert.doesNotMatch(message, /wallet diagnostic detail/)
  }
  await button(dialog, '查询链上结果').click()
  await visible(status.getByText(/暂未查到已确认的结果/))
  assert.equal(await status.textContent(), '暂未查到已确认的结果。请先查原交易，勿重复签名。')
  assert.equal(await status.getByRole('link').count(), 0)
  assert.equal(sent.length, 0)

  await page.evaluate(() => { window.meMode = '' })
  await button(dialog, '签名并广播').click()
  await dialog.waitFor({ state: 'detached', timeout: 20000 })
  await visible(page.locator('.toasts').getByText(/ME 已核验/).last())
  await visible(page.getByText('托管中', { exact: true }))
  assert.equal(chain.rows.length, 2)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].initiatingAddress, buyerAddress)
  assert.deepEqual(JSON.parse(sent[0].funds), [{ denom: 'umec', amount: '1000000' }])
  assert.equal(Object.keys(JSON.parse(sent[0].msg))[0], 'buy')
  assert.deepEqual(errors, [])
})
