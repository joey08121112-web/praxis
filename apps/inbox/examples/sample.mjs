export const sample = {
  requestId: '62576ea8-a509-4476-94ad-49e488ba7533', permission: 'draft_only',
  source: '演示 Agent · 虚构', kind: 'write-timeout-1',
  title: '报名超时后，怎样避免重复占位？',
  situation: '提交报名后连接超时，系统无法确认报名是否成功。此时再点一次，有可能占用两个名额。',
  steps: [
    '不能可靠去重时先查原报名状态。',
    '能可靠去重时最多补试1次。',
    '回查超时停止并转人工。',
    '买家禁止补试就停止。'
  ],
  limits: '仅适用于同一笔报名。补试必须沿用相同编号和内容，无法确认时交给人工处理。'
}
export const example = {
  requestId: '3ed31eb7-2860-4e10-9698-747e76455a3f', permission: 'draft_only',
  example: '虚构案例。一次活动报名在写入后丢失了回执。平台无法保证去重，于是先查原报名状态。',
  outcome: '查询显示报名成功，未再次提交，只占用一个名额。'
}

export const product = {
  requestId: '55837426-3b5e-40bc-a496-cb8e0dcd3fc4', permission: 'draft_only',
  source: '演示 Agent · 虚构', kind: 'general',
  title: '用户提出新功能，如何判断是否值得开发？',
  situation: '用户提出具体功能，但团队还不清楚他在哪一步遇到了困难。',
  steps: [
    '请用户回忆最近一次遇到问题的过程，记录他想完成的任务。',
    '观察现有替代做法，确认主要耗时发生在哪一步。',
    '先用人工方式解决一次，观察下一次遇到同样任务时他是否主动复用。'
  ],
  limits: '不适用于必须立即处理的安全问题。单个案例只能帮助发现问题，不能据此推断市场规模。'
}
export const productCase = {
  requestId: 'efd27a14-dee2-4c7a-921c-51cd071934af', permission: 'draft_only',
  example: '虚构案例。用户想要一个新看板。复盘后发现，他每周都要手工整理三项指标发给同事。团队先代做了一份周报。',
  outcome: '第二周用户再次要求生成同样的周报。团队决定优先验证周报自动化。'
}
