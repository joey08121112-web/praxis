// 规则策略引擎使用的话题包。generic 适用于任何经验。
// 其余三个包附带「示例观察」，用于演示三种采访触发模式；它们不是真实记忆数据，界面会标注「示例」。
import { NONE_OPTION, noneOption } from './strategy.mjs'

const withNone = list => [...list, NONE_OPTION]

const generic = {
  questions: {
    case: {
      1: '我们从一次具体的经历开始吧。和「{topic}」有关，你印象最深的一次是什么情况？',
      2: '不用讲完整，只说那次是在什么场合、发生了什么就好，当时是什么情况？',
      3: '有没有哪一次，你的判断和身边的人不一样？'
    },
    signals: {
      1: '{echo}回到那个时刻，你最先注意到的是什么？',
      2: '想象你又回到了那个场景：别人还在讨论的时候，是哪个细节让你心里有了判断？',
      3: '如果换成一位经验少一些的人在场，你觉得他最容易漏看什么？',
      5: '你当时关注的更接近下面哪些？可以多选。'
    },
    logic: {
      1: '{echo}注意到这些之后，你是怎么一步步得出结论的？',
      2: '当时你脑子里冒出来的第一个念头是什么？',
      3: '同样类型的事情，有没有哪次你做了不一样的决定，区别在哪里？',
      4: '如果当时时间只剩一天，你的判断过程会省掉哪一步？',
      5: '你的判断过程更接近下面哪一种？'
    },
    basis: {
      1: '{echo}你为什么相信这样判断是对的？',
      2: '这个想法是从什么经历里来的，有没有哪次教训让你开始这样想？',
      3: '别人用另一种方式处理这类事时，通常会出现什么问题？',
      4: '如果这个理由不成立了，你还会坚持同样的做法吗？',
      5: '你当时的考虑可能更接近下面哪一种？'
    },
    steps: {
      1: '如果让一位新同事照着你的方法做，第一步应该做什么，接下来呢？',
      2: '上次你实际做了哪几件事，按先后顺序说说看？',
      5: '下面哪些是你通常会做的？可以多选。'
    },
    exceptions: {
      1: '什么情况下你会改变这个做法，甚至反过来做？',
      2: '有没有哪一次你没有按这个习惯来，当时为什么？',
      4: '如果情况紧急、来不及按步骤走，你会怎么处理？',
      5: '下面哪些情况你会区别对待？可以多选。'
    },
    result: {
      1: '那次最后的结果怎么样？',
      2: '过了一段时间回头看，这个判断带来了什么变化？'
    },
    scenario: {
      1: '最后一个问题：你觉得这套方法最适合在什么情况下使用？',
      5: '它最适合下面哪种情况？'
    }
  },
  options: {
    signals: withNone(['对方实际在做什么，而不只是说了什么', '数据或记录里反常的地方', '相关的人的反应和顾虑', '时间、成本或资源上的约束']),
    logic: withNone(['先排除风险最大的可能，再决定', '先找一个低成本的方法试一试', '对照过去类似的情况做判断', '先判断值不值得做，再判断怎么做']),
    basis: withNone(['担心投入的资源被浪费', '过去有过类似的教训', '希望用低成本的方式降低不确定性', '相信行为比口头表达更可靠']),
    steps: withNone(['先确认问题到底是什么', '找到相关的人了解实际情况', '做一个小范围的试验', '根据结果决定是否继续投入']),
    exceptions: withNone(['情况紧急或涉及安全', '对方已经用行动证明了需求', '成本很低、试错代价很小', '涉及合规或法律要求']),
    scenario: withNone(['团队要决定是否投入资源时', '需要在信息不全时做判断', '新人或跨团队协作时', '向他人解释自己的判断时'])
  },
  multi: ['signals', 'steps', 'exceptions'],
  scenarios: [
    '一位同事拿着一个看起来很完整的方案来找你，希望下周就开始执行。',
    '你手上有两件同样紧急的事，但资源只够先做一件。',
    '一位新加入的伙伴第一次独立处理这类问题，来向你请教。'
  ]
}

// Studio 从一条亲身经历开始的英语对话。层级、顺序与多选规则和中文相同。
export const englishLabels = {
  case: 'Example', signals: 'Key signals', logic: 'Decision process', basis: 'Reasoning',
  steps: 'Steps', exceptions: 'Exceptions', result: 'Outcome', scenario: 'When to use it'
}
const english = {
  questions: {
    case: {
      1: 'Tell me about a recent decision you felt confident about. What happened?',
      2: 'Let’s focus on that moment. What was happening around you?',
      3: 'When did you see things differently from the people around you?'
    },
    signals: {
      1: '{echo}What did you notice first?',
      2: 'Picture yourself back there. Which detail first caught your attention?',
      3: 'What might someone new to this work have missed?',
      5: 'Which details mattered to you? Choose all that apply.'
    },
    logic: {
      1: '{echo}How did you go from those observations to a decision?',
      2: 'What was your first thought at the time?',
      3: 'Think of a similar situation where you made a different choice. What changed?',
      4: 'If you only had a day to decide, which step would you leave out?',
      5: 'Which approach comes closest to yours?'
    },
    basis: {
      1: '{echo}What gave you confidence in that decision?',
      2: 'Which past experience taught you to approach it this way?',
      3: 'What tends to go wrong when people take a different approach?',
      4: 'If that reason no longer held, how would your approach change?',
      5: 'Which reason comes closest to yours?'
    },
    steps: {
      1: 'How would you walk a new teammate through your method, starting with the first step?',
      2: 'What did you do last time, in order?',
      5: 'Which steps do you usually take? Choose all that apply.'
    },
    exceptions: {
      1: 'When would you change course or do the opposite?',
      2: 'Think of a time you broke your own rule. What made that situation different?',
      4: 'How would you handle an emergency with no time for the usual steps?',
      5: 'Which situations would you handle differently? Choose all that apply.'
    },
    result: {
      1: 'How did things turn out that time?',
      2: 'Looking back, what difference did your decision make?'
    },
    scenario: {
      1: 'One last question. When is this method most useful?',
      5: 'Which situation fits your method best?'
    }
  },
  options: {
    signals: ['What people actually did', 'Unusual patterns in the data', 'People’s reactions and concerns', 'Time, budget or resource limits'],
    logic: ['Rule out the biggest risk first', 'Run a low-cost test', 'Compare with a similar case', 'Decide whether it’s worth doing before choosing how'],
    basis: ['Avoiding wasted effort', 'A lesson from a similar experience', 'Reducing uncertainty at low cost', 'Trusting actions more than words'],
    steps: ['Clarify the problem', 'Talk to the people involved', 'Run a small trial', 'Use the results to decide whether to continue'],
    exceptions: ['Urgent issues or safety risks', 'People have already shown they need it', 'A mistake would cost very little', 'Legal or compliance requirements'],
    scenario: ['Deciding where to invest resources', 'Making a decision with limited information', 'Onboarding or working across teams', 'Explaining a decision to others']
  }
}

export const PACKS = {
  generic,
  'product-demand': {
    title: '你如何判断一个需求是否值得开发',
    name: '产品需求真实性判断',
    observation: {
      mode: 'daily',
      headline: '我发现了一个可能属于你的能力',
      body: '在最近几次产品讨论中，你多次提到应该优先验证用户的核心需求。',
      ask: '我想进一步了解你是如何判断一个需求是否值得开发的。',
      value: '这可能帮助你整理出一套属于自己的产品决策方法。'
    },
    context: [
      { label: '11 月 28 日 · 产品周会', text: '你说：「先确认用户现在是怎么解决这个问题的，再决定要不要做。」' },
      { label: '12 月 5 日 · 需求评审', text: '你建议「数据看板」先用表格手工发给 3 位客户试用一周。' },
      { label: '12 月 12 日 · 与 AI 的对话', text: '你否定了直接开发「通知中心」的方案，要求先看用户是否会重复打开。' }
    ],
    questions: {
      signals: { 2: '回到上次用户提出增加数据看板的时候，你最先关注到了什么？' },
      logic: {
        3: '同样是用户提出的新功能，为什么上次你决定直接开发，这次却决定先做验证？',
        4: '如果这个需求已经有用户愿意提前付费，你还会坚持先做需求验证吗？'
      },
      basis: { 4: '如果开发这个功能只需要半天，你还会坚持先做验证吗？' }
    },
    options: {
      signals: withNone(['用户真正希望完成的任务', '用户当前采用的替代方案', '提出需求的人是不是真正的使用者', '这个需求被提到的频率和场合']),
      basis: withNone(['担心开发资源浪费', '担心用户表达的需求与实际问题不一致', '希望通过低成本实验降低决策风险']),
      steps: withNone(['优先了解用户真正希望完成的任务', '观察用户当前采用的替代方案', '使用低成本方式验证实际需求', '根据用户是否重复使用决定是否投入开发']),
      exceptions: withNone(['涉及安全、合规或紧急故障', '已有用户提前付费或签约', '开发成本极低，可以直接上线试', '来自监管或合同的硬性要求']),
      scenario: withNone(['用户提出新功能，但团队尚不清楚实际问题时', '资源有限，需要在几个需求之间取舍时', '老板或大客户强烈要求某个功能时'])
    },
    scenarios: [
      '销售转达：一位大客户要求增加「批量导出 Excel」，并暗示这会影响续约。',
      '最近一周有 12 位用户在社群里问能不能加「暗色模式」。',
      '创始人想到一个新功能，希望下周就上线给投资人演示。'
    ]
  },
  'direction-veto': {
    title: '你如何发现一个方案存在方向性问题',
    name: '方案方向性风险识别',
    observation: {
      mode: 'moment',
      headline: '刚才的这个判断，值得留下来',
      body: '你刚才否定了一个看起来已经比较完整的开发方案。',
      ask: '我很好奇，你是通过什么发现这个方案存在方向性问题的？',
      value: '这类判断往往只在一瞬间出现，现在聊最容易说清楚。'
    },
    context: [
      { label: '刚才 · 与 AI 的对话', text: '你否定了「把交易流程放在首页」的方案：用户还没理解自己有什么价值，就先看到了订单。' }
    ],
    questions: {
      signals: { 2: '你看到那份方案的哪一部分时，开始觉得不对劲？' },
      logic: { 4: '如果那个方案的执行细节都做得很好，你还会否定它吗？' }
    },
    options: {},
    scenarios: [
      '团队提交了一份技术上很完整、但要花两个月的重构方案。',
      '合作方提出一个能马上带来收入、但会改变产品定位的合作。'
    ]
  },
  'project-review': {
    title: '这次项目里最值得保留的一个判断',
    name: null,
    observation: {
      mode: 'review',
      headline: '花 5 分钟复盘一下？',
      body: '你刚完成了「Praxis 第一笔订单」演示版。',
      ask: '这次项目里，有没有一个判断是你下次还会用的？',
      value: '复盘时最容易把一次性的经验，变成下次还能用的方法。'
    },
    context: [
      { label: '12 月 14 日 · 项目文档', text: '决定第一版只做「作者确认、买家下单、买家验收」三屏。' },
      { label: '12 月 18 日 · 项目文档', text: '把真实接通的功能和交互原型分开标注。' }
    ],
    questions: {
      case: { 1: '这次项目里，有没有一个判断是你下次还会用的？' }
    },
    options: {},
    scenarios: [
      '离比赛提交还有三天，团队想再加一个功能。',
      '演示前一晚发现一个不影响主流程的小问题。'
    ]
  }
}

export function packOf(id, language) {
  const p = language === 'en' ? english : PACKS[id] || {}
  return {
    id: PACKS[id] ? id : 'generic',
    title: p.title, name: p.name, observation: p.observation, context: p.context || [],
    question: (slot, layer) => p.questions?.[slot]?.[layer] || generic.questions[slot]?.[layer],
    options: slot => p === english && p.options[slot] ? [...p.options[slot], noneOption(language)] : p.options?.[slot] || generic.options[slot],
    multi: slot => generic.multi.includes(slot),
    scenarios: p.scenarios || generic.scenarios
  }
}
