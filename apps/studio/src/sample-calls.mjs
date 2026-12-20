// 在线体验版的按次示例：首页一打开就有可以按次购买、核验和退款的商品，不交付任何源文件。
// 卖家都是虚构的，名字带「·示例」（注册规则不允许「·」，真实账号不会重名），界面另有「示例」标记。
// 每位示例卖家有独立的确定性账号编号和 Studio 库，与真实卖家走同一条试算 → 逐项核对 → 授权出售流程。
// 只在启动时检查一次：交易库里已有示例卖家的按次商品就跳过，不会重复上架。
import { createHash } from 'node:crypto'
import { accountDatabase } from '../../inbox/src/accounts.mjs'
import { openStore } from './store.mjs'
import { createService } from './service.mjs'

const LIMITS = '仅根据你确认的条件给出一条建议，不替代你的最终判断。'

export const sampleCalls = [
  { seller: '陈默·示例', category: '工程', price: 200, title: '什么时候应该重构代码',
    summary: '一位有 11 年经验的后端工程师，用改动记录和缺陷记录判断下一次发布前要不要先重构。',
    source: { kind: 'choice', condition: '这段代码近三个月因同类缺陷修改超过三次', yes: '发布前先重构这段代码', no: '先记入技术债清单' } },
  { seller: '何川·示例', category: '投资', price: 250, title: '早期项目的风险判断',
    summary: '一位专注早期项目的投资人，帮你判断一个早期项目接下来最该验证的假设。研究参考，不构成投资建议。',
    source: { kind: 'choice', condition: '项目已经有持续付费的客户', yes: '优先验证获客渠道能否放大', no: '优先验证客户是否愿意付费' } },
  { seller: '林夕·示例', category: '设计', price: 120, title: '快速发现一个页面的问题',
    summary: '页面看起来没问题，用户却不用？一位做过 40 多个产品的交互设计师告诉你先查哪里。',
    source: { kind: 'choice', condition: '新用户五秒内能找到页面的主按钮', yes: '检查第一次操作后的反馈', no: '先调整页面的主次层级' } },
  { seller: '赵一凡·示例', category: '销售', price: 160, title: '什么时候应该停止推销',
    summary: '客户一直说「再考虑一下」。一位 B2B 销售负责人帮你判断该继续跟进还是先放手。',
    source: { kind: 'choice', condition: '客户在最近两次沟通中约定了明确的下一步', yes: '按约定继续跟进', no: '暂停推进并约好回访时间' } },
  { seller: '周岚·示例', category: '产品', price: 150, title: '这个人值得约访谈吗',
    summary: '做需求验证时，先判断眼前这位受访者能不能告诉你真实发生过的事。',
    source: { kind: 'choice', condition: '对方最近三十天真实遇到过这个问题', yes: '约一场四十分钟的深度访谈', no: '换一位访谈对象' } },
  { seller: '陈默·示例', category: '工程', price: 200, title: '线上故障要不要立即回滚',
    summary: '值班时出了故障，先判断该回滚还是先定位。适合刚开始值班的工程师。',
    source: { kind: 'choice', condition: '故障在最近一次发布之后开始出现', yes: '立即回滚到上一个版本', no: '先限流止损再定位根因' } },
  { seller: '许诺·示例', category: '运营增长', price: 180, title: '社群冷启动下一步做什么',
    summary: '刚建好一个兴趣社群，判断现在该继续拉人还是开始做活动。',
    source: { kind: 'choice', condition: '社群活跃成员已经超过三十人', yes: '开始固定频率的群活动', no: '继续一对一邀请种子用户' } },
  { seller: '苏青·示例', category: '职场', price: 100, title: '向上汇报第一句写什么',
    summary: '写周报或项目汇报时，判断第一句该先写待决事项还是先写结论。',
    source: { kind: 'choice', condition: '这次汇报需要上级做出决定', yes: '第一句写清待决事项', no: '第一句写结论和进展' } },
  { seller: '许诺·示例', category: '其他', price: 35, title: '电商退货复核分流',
    summary: '帮电商客服判断一笔退货申请该走哪种复核：补凭证、快速复核还是主管复核。',
    source: { kind: 'returns', limit: 100 } },
  { seller: '林夕·示例', category: '其他', price: 40, title: '商品外观质检分流',
    summary: '根据质检照片是否清晰和外观瑕疵数量，判断该重拍、常规复核还是加严复检。',
    source: { kind: 'qa', limit: 3 } }
]

// 名字 → 固定的 UUID（v5 格式位），重启后仍指向同一位示例卖家的库。
export function sampleSellerId(name) {
  const b = createHash('sha256').update('praxis/sample-seller/' + name).digest()
  b[6] = (b[6] & 0x0f) | 0x50
  b[8] = (b[8] & 0x3f) | 0x80
  const x = b.subarray(0, 16).toString('hex')
  return [x.slice(0, 8), x.slice(8, 12), x.slice(12, 16), x.slice(16, 20), x.slice(20)].join('-')
}

function sellerService(cfg, name, clock) {
  const user = { id: sampleSellerId(name), username: name, agent: { enabled: false } }
  const store = openStore(accountDatabase(cfg.data, user.id, 'studio.sqlite'), cfg.data)
  const scope = {
    privateSkills: cfg.privateSkills, onlineDemo: true, user: () => user,
    validate: () => true, validGrant: () => false, setEnabled: () => {}, bindingId: () => null
  }
  return { store, svc: createService(store, null, clock, scope) }
}

// cfg：start() 的配置（data、privateSkills）。clock()：ISO 时间。上架时间依次错开，首页顺序稳定。
export async function seedSampleCalls(cfg, clock) {
  if (cfg.privateSkills === false) return 0
  const start = Date.parse(clock())
  let seeded = 0
  for (const [i, { seller, source, ...listing }] of sampleCalls.entries()) {
    const at = () => new Date(start - (sampleCalls.length - i) * 37 * 60e3).toISOString()
    const { store, svc } = sellerService(cfg, seller, at)
    try {
      if (i === 0 && store.exchange.prepare('SELECT 1 FROM venue.call_skills WHERE author LIKE ? LIMIT 1').get('%·示例')) return 0
      const preview = await svc.calls.preview({ ...listing, limits: LIMITS, source })
      await svc.calls.publish({ reviewId: preview.reviewId, build: preview.build,
        checked: preview.runs.map(r => r.checkId), authorizeSale: true })
      seeded++
    } finally { store.close() }
  }
  return seeded
}
