// 示例数据：用于演示尚未接通真实数据源的界面。所有对象都带 sample: true，界面统一显示「示例」标记。
import { PACKS } from '../../../packages/interview/index.mjs'

export function sampleDiscoveries(now) {
  const at = (h) => new Date(Date.parse(now) - h * 3600e3).toISOString()
  return ['product-demand', 'direction-veto', 'project-review'].map((pack, i) => {
    const o = PACKS[pack].observation
    return {
      id: 'sample-' + pack, sample: true, pack, mode: o.mode,
      headline: o.headline, body: o.body, ask: o.ask, value: o.value,
      evidence: PACKS[pack].context, status: 'pending', createdAt: at([1, 5, 20][i]), updatedAt: at([1, 5, 20][i])
    }
  })
}

// 市场中其他作者的示例能力（虚构作者）。可以用演示额度模拟购买，交付内容为示例交付。
// price 单位：测试 MEC 分（1 = 0.01 测试 MEC）。
export const sampleCatalog = [
  {
    id: 'sample-refactor', sample: true, domain: '软件工程', title: '什么时候应该重构代码',
    problem: '代码越来越难改，但又担心重构耽误进度。', author: '一位有 11 年经验的后端工程师',
    signals: ['同一处改动反复引发其他模块的问题', '新人理解一个模块需要超过一天', '测试覆盖不足以支撑修改'],
    method: '先用改动频率和缺陷记录圈出热点，只重构「接下来三个月一定会改」的部分，每一步都保留可回退的测试。',
    limits: '不适用于即将下线的系统，或没有任何测试保护的核心交易代码。',
    validated: '在 6 个新场景中与作者本人判断一致 5 次', calls: 38, rating: '34 / 38 认为有帮助', price: 2, invocation: ['对话中使用', 'Agent 调用']
  },
  {
    id: 'sample-risk', sample: true, domain: '投资', title: '早期项目的风险判断',
    problem: '面对一个早期项目，不知道最大的风险在哪里。', author: '一位专注早期项目的投资人',
    signals: ['创始团队过去是否一起解决过难题', '客户是否在没有折扣时付费', '关键假设能否在三个月内被验证'],
    method: '把项目拆成「必须同时成立」的三到五个假设，按「证伪成本」从低到高排序，先看最便宜就能推翻的那个。',
    limits: '不适用于已有稳定收入、主要风险在执行层面的公司。',
    validated: '在 4 个新场景中与作者本人判断一致 4 次', calls: 12, rating: '11 / 12 认为有帮助', price: 5, invocation: ['对话中使用']
  },
  {
    id: 'sample-design', sample: true, domain: '设计', title: '快速发现一个页面的问题',
    problem: '页面看起来没问题，但用户就是不用。', author: '一位做过 40 多个产品的交互设计师',
    signals: ['首屏是否只有一个主要行动', '用户第一次看到的词是否是他自己的词', '出错后能否原路返回'],
    method: '用「第一眼、第一步、第一次出错」三个时刻走查，每个时刻只问一个问题。',
    limits: '不替代真实用户测试；不适用于专业工具类产品的高级功能。',
    validated: '在 5 个新场景中与作者本人判断一致 4 次', calls: 21, rating: '19 / 21 认为有帮助', price: 1, invocation: ['对话中使用', 'Agent 调用']
  },
  {
    id: 'sample-sales', sample: true, domain: '销售', title: '什么时候应该停止推销',
    problem: '客户一直说「再考虑一下」，不知道该继续跟进还是放手。', author: '一位 B2B 销售负责人',
    signals: ['客户是否主动提出下一步', '决策人是否出现过', '异议是具体的还是笼统的'],
    method: '连续两次没有客户主动提出的下一步，就停止推销，改为提供一份对客户有用、但与成交无关的资料。',
    limits: '不适用于客户已明确预算和时间表的项目。',
    validated: '在 3 个新场景中与作者本人判断一致 3 次', calls: 9, rating: '8 / 9 认为有帮助', price: 1, invocation: ['对话中使用']
  }
]
