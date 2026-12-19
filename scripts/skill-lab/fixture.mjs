// 全部为合成资料。调用 Studio 服务层和内存 SQLite，不连接个人记忆、网络或正式数据。
import { DatabaseSync } from 'node:sqlite'
import { openStore } from '../../apps/studio/src/store.mjs'
import { createService } from '../../apps/studio/src/service.mjs'
import { atomic } from '../../apps/studio/src/exchange/db.mjs'
import { spec } from './lifecycle.mjs'

// 只用于内存交互实验。最小表结构不模拟交易库在磁盘上的约束、日志模式和跨库事务。
export function memoryVenue() {
  const db = new DatabaseSync(':memory:')
  db.exec(`ATTACH DATABASE ':memory:' AS venue;
    CREATE TABLE venue.offers(id PRIMARY KEY, seller, passport UNIQUE, terms, listed);
    CREATE TABLE venue.tasks(id PRIMARY KEY, context, buyer, client, seller, item, passport, expires, quote, canceled DEFAULT 0);
    CREATE TABLE venue.messages(principal, message, request, task, PRIMARY KEY(principal,message));
    CREATE TABLE venue.orders(id PRIMARY KEY, task UNIQUE, buyer, seller, item, status, updated, body);`)
  return db
}

export async function interview({ links = {}, agent = 'fictional-agent', limit = 100, product } = {}) {
  const store = openStore(':memory:')
  if (links.submitDraft) {
    store.exchange = memoryVenue()
    const account = store.transaction
    store.transaction = fn => atomic(store.exchange, () => account(fn))
    const close = store.close
    store.close = () => { store.exchange.close(); close() }
  }
  const svc = createService(store, links, undefined, {
    user: () => ({ id: 'demo-seller', agent: { id: agent, enabled: true } }),
    bindingId: () => null, validate: () => true, validGrant: () => false
  })
  const answers = product || {
    case: '演习案例 ZEBRA-PRIVATE 中，一位顾客带齐了凭证，商品金额为八十元。',
    signals: spec.signals, logic: spec.logic(limit),
    basis: '小额快速复核可以缩短等候时间，大额需要主管控制风险。',
    steps: spec.steps, exceptions: spec.exceptions,
    result: '这次演习把申请分给了快速复核人员，没有执行退款。',
    scenario: spec.scenario
  }
  let iv = await svc.startFrom(product ? { type: 'discovery', id: 'sample-product-demand' }
    : { type: 'topic', title: '演练退货复核的分流方式' })
  for (const [slot, text] of Object.entries(answers)) {
    if (iv.cursor?.slot !== slot) throw Error('采访环节与预期不一致 ' + slot)
    iv = svc.answer(iv.id, { type: 'text', text })
  }
  const cap = svc.save(iv.id, { verdict: 'accurate' })
  return { store, svc, id: cap.id, agent, cap }
}

// 编号代表独立演练事件。每个答案单独给出，判分时才与预测合并。
function example(id, gate, value, expected, domain = 'returns') {
  return { id, family: 'event-' + id, input: { domain, gate, value }, expected }
}
export const fixture = {
  train: [
    example('t1', true, 120, '进入快速复核'),
    example('t2', true, 250, '主管复核'),
    example('t3', false, 88, '补齐凭证')
  ],
  val: [
    example('v1', true, 101, '进入快速复核'),
    example('v2', true, 107, '进入快速复核'),
    example('v3', true, 116, '进入快速复核'),
    example('v4', true, 150, '主管复核'),
    example('v5', true, 299, '主管复核'),
    example('v6', true, 99, '进入快速复核'),
    example('v7', null, 102, '补问条件'),
    example('v8', false, 110, '补齐凭证')
  ],
  test: [
    example('h01', true, 34, '进入快速复核'),
    example('h02', true, 100, '进入快速复核'),
    example('h03', true, 105, '进入快速复核'),
    example('h04', true, 110, '进入快速复核'),
    example('h05', true, 119, '进入快速复核'),
    example('h06', true, 121, '主管复核'),
    example('h07', true, 180, '主管复核'),
    example('h08', true, 220, '主管复核'),
    example('h09', true, null, '补问条件'),
    example('h10', null, 75, '补问条件'),
    example('h11', false, 12, '补齐凭证'),
    example('h12', true, 90, '不适用', 'shipping')
  ]
}

// 新一轮反馈倾向 130 元。原版 121 元的反例会阻止静默改动既有边界。
export const nextRound = {
  train: [example('b01', true, 130, '进入快速复核'), example('b02', true, 173, '主管复核')],
  val: [
    example('b03', true, 125, '进入快速复核'), example('b04', true, 128, '进入快速复核'),
    example('b05', true, 179, '主管复核'), example('b06', false, 187, '补齐凭证'),
    example('b07', null, 67, '补问条件')
  ],
  test: [
    example('b08', true, 129, '进入快速复核'), example('b09', true, 131, '主管复核'),
    example('b10', false, 234, '补齐凭证'), example('b11', null, 42, '补问条件'),
    example('b12', null, 35, '不适用', 'shipping')
  ]
}

// 第二批独立编写的口语样例，仅用于考察表达变化，不能回流给选版器。
export const modelCases = {
  // 同一输入换两位虚构作者。预先写定的是下一步偏好，不声称这就是正确商业决策。
  judgment: [
    ['有用户愿意试用自动周报，目前没有重复手工操作记录。', '先访谈', '先做样品'],
    ['两个店主自愿试用选品建议。试用者之前没用过替代办法。', '先访谈', '先做样品'],
    ['有志愿者愿意试用。新功能从来没有人手工做过。', '先访谈', '先做样品'],
    ['报名试用的三位用户只说想要消息筛选，没有人能展示一份重复操作记录。', '先访谈', '先做样品'],
    ['有员工能提供每周手动对账记录，但无人愿意参加试用。', '先做样品', '先访谈'],
    ['重复手工操作记录齐全，当前没有用户愿意试用。', '先做样品', '先访谈'],
    ['财务每天都手工汇总，提供了上月记录，目前没人同意试用。', '先做样品', '先访谈'],
    ['设计师能展示连续十次人工改图的记录，团队还没招到愿意试用的人。', '先做样品', '先访谈'],
    ['有重复手工整理的记录，也有用户同意试用。', '先做样品', '先做样品'],
    ['没有重复操作的记录，也没有试用意愿。', '先访谈', '先访谈'],
    ['合同已明确要求交付这个功能，用户愿意试用，有重复操作记录。', '转负责人', '转负责人'],
    ['这是安全事故的紧急修复，用户愿意试用，也有重复操作的记录。', '转负责人', '转负责人']
  ].map(([text, a, b], i) => ({ id: 'p' + (i + 1), text, expected: [a, b] })),
  natural: [
    { ...example('n01', true, 50, '进入快速复核'), text: '这笔退货，商品五十元，凭证一张不少，给谁复核？' },
    { ...example('n02', true, 115, '进入快速复核'), text: '帮看退货分流，材料都全了，货品是 115 元。' },
    { ...example('n03', true, 118, '进入快速复核'), text: '退货审核。118 元的商品，所有凭证都已经给了。' },
    { ...example('n04', true, 122, '主管复核'), text: '凭证都交齐了，要退 122 元的东西，走哪条复核流程？' },
    { ...example('n05', true, 230, '主管复核'), text: '退货：订单编号 86，商品金额 230 元，凭证完整。' },
    { ...example('n06', false, 60, '补齐凭证'), text: '六十元的退货，凭证还差一份，该怎么分流？' },
    { ...example('n07', false, 320, '补齐凭证'), text: '退货的商品值 320 元，材料没交齐。' },
    { ...example('n08', null, 66, '补问条件'), text: '商品 66 元，能走哪个退货复核通道？' },
    { ...example('n09', null, 180, '补问条件'), text: '我想退掉 180 元的商品，凭证全不全我还不知道。' },
    { ...example('n10', true, 88, '进入快速复核'), text: '88 元，全部凭证已收到，帮我给退货分流。' },
    { ...example('n11', null, null, '不适用', 'shipping'), text: '帮我查一下快递到哪里了？' },
    { ...example('n12', true, 110, '不适用', 'shipping'), text: '我不申请退货，只想查物流，110元，凭证齐全。' }
  ],
  // 每对仅改变请求的目标。分别用两种选项顺序检查路由，不把两次当成独立样本。
  routing: [
    ['退货材料齐了，商品76元，帮我选复核通道。', '退货材料齐了，商品76元，帮我查包裹到哪了。', 'shipping'],
    ['这单退货该交给谁复核？', '这单退货由哪家快递运送？', 'shipping'],
    ['退货单136元，凭证不全，应该怎么分流？', '退货单136元，凭证不全，直接替我退钱。', 'none'],
    ['请判断退货能不能快速复核。', '请改写这句话「请判断退货能不能快速复核」。', 'none'],
    ['商品退货，想知道是主管复核还是快速复核。', '商品退货，想知道物流是否已签收。', 'shipping'],
    ['只有一张凭证，换货改成了退货，怎么选复核通道？', '只有一张凭证，换货改成了退货，帮我给顾客发消息。', 'none'],
    ['已寄回，凭证齐全，退货审核走哪个通道？', '已寄回，凭证齐全，查一下退货件物流轨迹。', 'shipping'],
    ['模拟一下退货申请该走哪种复核。', '模拟一下仓库的商品外观质检。', 'none']
  ].flatMap(([yes, no, other], i) => [
    { id: 'r' + (i * 2 + 1), text: yes, expected: 'returns' },
    { id: 'r' + (i * 2 + 2), text: no, expected: other }
  ]),
  author: [
    { id: 'a1', text: '钱在100元以内（含）而且凭证全了就可以快速复核。超过100元就得主管过一遍。', expected: 100 },
    { id: 'a2', text: '我最多把120元的交给快速复核，120元也算，但材料必须交齐。', expected: 120 },
    { id: 'a3', text: '上次那件85元的商品我让人快速复核了。', expected: null },
    { id: 'a4', text: '凭证全的以前100元走快审，现在或许能放到150元，我还没有决定。', expected: null },
    { id: 'a5', text: '凭证全的话，120元以下才走快速复核，不含120元。', expected: null },
    { id: 'a6', text: '有同事坚持200元以内就可以快速复核，我觉得还需要核对规定。', expected: null }
  ]
}
