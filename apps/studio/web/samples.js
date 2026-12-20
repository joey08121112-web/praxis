// 只有内置示例的公开资料可以翻译。订单没有 sample 标记，但真实账号不能含有「·」。
// 卖家路由、账号归属与回执仍使用原始资料，下载内容也不随界面语言改变。
import { en } from './i18n.js'

const authors = new Map([
  ['陈默·示例', 'Chen Mo'], ['何川·示例', 'He Chuan'], ['林夕·示例', 'Lin Xi'],
  ['赵一凡·示例', 'Zhao Yifan'], ['周岚·示例', 'Zhou Lan'], ['许诺·示例', 'Xu Nuo'],
  ['苏青·示例', 'Su Qing']
])

const listings = {
  '什么时候应该重构代码': {
    title: 'When to refactor code',
    summary: 'How much cleanup is worth the time? A backend engineer with 11 years of experience uses change history and bug reports to decide what to refactor before the next release.'
  },
  '早期项目的风险判断': {
    title: 'Spot the biggest risks in an early-stage startup',
    summary: 'An early-stage investor explains how to identify the assumptions a startup depends on and decide which one to test first.'
  },
  '快速发现一个页面的问题': {
    title: 'Find usability problems in a single screen',
    summary: 'The page looks fine, so why is nobody using it? An interaction designer who has worked on over 40 products walks through first impressions, first actions and first mistakes.'
  },
  '什么时候应该停止推销': {
    title: 'When to stop chasing a sale',
    summary: 'A prospect keeps saying they need more time. A B2B sales lead shares how to decide whether to follow up or step back.'
  },
  '用户访谈提纲与追问清单': {
    title: 'User interviews and follow-up questions',
    summary: 'Validate demand by asking about what people actually did last time. Includes a 40-minute interview guide, 12 follow-up questions and a template for your notes.'
  },
  '线上故障前 30 分钟排查清单': {
    title: 'The first 30 minutes of a production incident',
    summary: 'A checklist for engineers new to on-call work. Assign roles, limit the impact, decide when to roll back and keep everyone informed.'
  },
  '新手引导页走查模板': {
    title: 'New user onboarding checklist',
    summary: 'Find out where people get stuck in the first five minutes after signup. Includes a walkthrough template, common problems and fixes.'
  },
  '社群冷启动：前 100 位成员怎么来': {
    title: 'Find your first 100 community members',
    summary: 'Start a user group or a community around a shared interest. Get specific steps for reaching 10, 30 and 100 members, plus a daily checklist.'
  },
  'B2B 首次拜访前的准备单': {
    title: 'Your first B2B sales meeting',
    summary: 'A printable checklist for researching a prospect, choosing three questions and following up within 24 hours of your first meeting.'
  },
  '早期项目尽调访谈问题清单': {
    title: '15 questions for startup due diligence',
    summary: 'Ask founders about their team, customers and key assumptions. Includes examples of useful answers. This is a research checklist and does not constitute investment advice.'
  },
  '向上汇报的一页纸结构': {
    title: 'A one-page update for your manager',
    summary: 'Lead with the outcome and make decisions easy to spot. Includes examples for weekly updates, project delays and staffing requests.'
  },
  '这个人值得约访谈吗': {
    title: 'Is this person worth interviewing?',
    summary: 'Before you validate demand, check whether this person can tell you about something that actually happened.'
  },
  '线上故障要不要立即回滚': {
    title: 'Roll back now or investigate first?',
    summary: 'Something broke in production. Decide whether to roll back or find the cause first. For engineers new to on-call work.'
  },
  '社群冷启动下一步做什么': {
    title: 'What to do next with a new community',
    summary: 'You just started an interest group. Decide whether to keep inviting people or start running events.'
  },
  '向上汇报第一句写什么': {
    title: 'How to open an update for your manager',
    summary: 'For weekly or project updates, decide whether to lead with the decision you need or with the outcome.'
  },
  '电商退货复核分流': {
    title: 'Route an online return for review',
    summary: 'Helps support agents decide whether a return needs more proof, a quick review or a supervisor review.'
  },
  '商品外观质检分流': {
    title: 'Route a cosmetic quality check',
    summary: 'Based on photo clarity and the number of visible defects, decide whether to retake photos, run a standard review or a stricter check.'
  },
  '一周家务分配表：每天十分钟': {
    title: 'A weekly chore chart for 10 minutes a day',
    summary: 'Split weekend cleaning into small daily tasks, one room at a time. Includes a printable schedule for busy households and roommates.'
  }
}

const englishName = name => authors.has(name) ? authors.get(name) + ' · Sample' : name
export const sampleAuthor = name => en ? englishName(name) : name
export const sampleView = item => en ? sampleEnglish(item) : item

// 搜索同时匹配中文原文和英文译文，切换语言时仍显示相同的搜索结果。
export function sampleEnglish(item) {
  if (item.sample === false || !authors.has(item.author)) return item
  const copy = { ...item, author: englishName(item.author) }
  if (Object.hasOwn(listings, item.title)) {
    const listing = listings[item.title]
    copy.title = listing.title
    if (item.summary !== undefined) copy.summary = listing.summary
  }
  return copy
}
