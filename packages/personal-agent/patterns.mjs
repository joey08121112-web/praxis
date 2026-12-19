// Only aggregate work/learning topics cross this boundary. Never interpolate memory
// text, file names, model instructions, identities or receipts into a prompt.
export const DAY = 86_400_000
export const WINDOW = 30
const topics = [
  ['verify', /源码|源代码|代码|source code|codebase|real code|implementation/, /核对|验证|查证|对照|核实|fact.check|cross.check|verif|compare.+against/, '如何核实技术讲解', '对照代码核实信息', '上一次读到一段技术讲解时，什么细节让你决定回到源码核对？'],
  ['debug', /命令|终端|调试|terminal|shell|debug|command/, /输出|结果|报错|反馈|error|outcome|output|failure|retry/, '如何根据运行结果调整下一步', '查看运行反馈', '上次看到运行结果时，你是怎么决定下一步的？'],
  ['quality', /测试|回归|上线|release|deploy|regression|test suite/, /验收|检查|取舍|风险|优先|判断|risk|verify|check|prioriti/, '怎样安排检查顺序', '检查测试或发布风险', '最近一次验证改动时，你是怎么决定哪些检查要先做的？'],
  ['scope', /需求|产品|迭代|feature|product|requirements?/, /取舍|优先|验证|反馈|范围|prioriti|validat|trade.off|scope|feedback/, '需求取舍的依据', '评估产品需求', '回想最近一次做需求取舍，当时哪条信息对你最有用？'],
  ['study', /教程|课程|学习|教材|course|tutorial|study|learning/, /追问|提问|回看|复习|follow.up|question|revisit|return to|\bask(?:ing|s)?\b/, '学习时怎样决定在哪里停下来', '在学习中追问或回看资料', '上次学习时，是什么让你决定在一个细节上多花些时间？'],
  ['review', /审查|评审|code review|pull request|merge request/, /选择|检查|风险|修复|优先|risk|check|fix|block|prioriti/, '评审时怎样决定先查哪里', '复核改动', '最近一次审查改动时，你最先检查的地方是怎么选的？'],
  ['research', /调研|研究|资料|research|sources|evidence/, /复核|撰写|比较|核实|修改|draft|review|compar|cross.check|writing/, '调研时如何判断材料够不够', '调研和整理资料', '最近一次整理资料时，你怎样判断手头的信息够不够用？']
]

export const TOPICS = topics.map(([id]) => id)
const safePath = /^skills\/skill-[a-z0-9-]{1,140}\.md$/
const keyOf = value => typeof value === 'string' && safePath.test(value) ? value : null
const invalid = x => !x || x.conflicted || x.superseded || x.withdrawn || x.archived
const sensitive = /医疗|健康|私聊|私人聊天|付款|支付|转账|验证码|密码|客户资料|身份证|病历|medical|health|password|billing|payment|credential|secret key|private chat|patient record|bank account/i
function summaryOf(row) {
  const body = String(row.playbook ?? row.content ?? '').slice(0, 16000).normalize('NFKC')
  const confidence = String(row.confidence ?? body.match(/(?:confidence|置信度)\**\s*[:：]\s*(high|medium|low)/i)?.[1] ?? '').toLowerCase()
  if (sensitive.test(body) || confidence === 'low' ||
    /only partially observed|not yet established|conflicting evidence|仅部分观察|证据不足|不再适用/i.test(body)) return null
  return { body, confidence }
}
function classify(skill) {
  // A weak, private or withdrawn current record cannot be revived by older matches.
  if (invalid(skill) || !keyOf(skill.path) || typeof skill.description !== 'string' || !summaryOf(skill)) return
  const text = skill.description.slice(0, 1600).normalize('NFKC').toLowerCase()
  if (sensitive.test(text) || /停止使用|不再|no longer|not observed|conflicting evidence/.test(text)) return
  return topics.find(([, subject, activity]) => subject.test(text) && activity.test(text))
}

export function workPaths(skills) {
  return [...new Set(skills.slice(0, 64).filter(classify).map(x => x.path))].slice(0, 16)
}

function dateOf(text, h, m, now) {
  const day = text.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
  // Persome receipts carry a local wall time. An observation later today
  // must not turn a single past event into a repeated pattern.
  const t = Date.parse(day + 'T' + h + ':' + m + ':00')
  if (!Number.isFinite(t) || new Date(t).getDate() !== Number(day.slice(-2))) return null
  return t <= now && t >= now - WINDOW * DAY ? day : null
}

// A summary's update time, window count, and duplicate references do not count
// as events. Use dated receipts or explicit observation times in Evidence only.
function observations(row, now) {
  if (invalid(row)) return
  const { body, confidence } = summaryOf(row) ?? {}
  if (!['high', 'medium'].includes(confidence)) return
  const evidence = body.match(/(?:\*\*)?(?:evidence|证据)(?:\*\*)?\s*[:：]\s*([^\n]+)/i)?.[1] ?? ''
  const byDay = new Map()
  for (const [, d, h, m] of evidence.matchAll(/\b(20\d{6}|20\d\d-\d\d-\d\d)[ T-]([01]\d|2[0-3]):?([0-5]\d)(?=-[a-z0-9]{4,}\b|\s|[–—,，.;；）)]|$)/gi)) {
    const day = dateOf(d, h, m, now)
    if (!day) continue
    if (!byDay.has(day)) byDay.set(day, new Set())
    byDay.get(day).add(Number(h) * 60 + Number(m))
  }
  const sessions = new Set(evidence.toLowerCase().match(/\bsess_[a-z0-9_-]{4,}\b/g))
  const independent = confidence === 'high' && sessions.size >= 2
  return { byDay, independent }
}

export function discoverPatterns(skills, history = [], now = Date.now()) {
  const out = new Map()
  for (const skill of skills.slice(0, 64)) {
    const topic = classify(skill)
    if (!topic) continue
    const [id, , , title, activity, question] = topic
    const related = history.slice(0, 64).filter(r => r?.path === skill.path)
    if (related.some(r => r.conflicted || r.withdrawn)) continue
    const days = new Set()
    let multipleSessions = false
    for (const row of [skill, ...related]) {
      const seen = observations(row, now)
      if (!seen) continue
      for (const [day, minutes] of seen.byDay) {
        days.add(day)
        if (seen.independent && Math.max(...minutes) - Math.min(...minutes) >= 20) multipleSessions = true
      }
    }
    if (days.size < 2 && !multipleSessions) continue
    const dates = [...days].sort().reverse()
    const basis = dates.length > 1 ? dates.length + ' 个不同日期' : '同一天的多次会话记录'
    const candidate = { id, title, activity, question, dates: dates.slice(0, 3), basis, dayCount: dates.length }
    if (!out.has(id) || out.get(id).dayCount < dates.length) out.set(id, candidate)
  }
  return [...out.values()].sort((a, b) => b.dayCount - a.dayCount || b.dates[0].localeCompare(a.dates[0]))
}
