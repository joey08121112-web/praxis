import { en } from './i18n.js'

// The same API also serves existing Chinese clients. Translate its known messages
// at the UI boundary, without rewriting user content or the server's response.
const messages = {
  '账号需 3–32 位，密码需 12–128 位': 'Use a valid username (3–32 characters) and a password of 12–128 characters.',
  '账号已被使用': 'That username is taken. Try another one.',
  '账号或密码错误': 'Incorrect username or password.',
  '尝试过于频繁，请稍后再试': 'Too many attempts. Try again later.',
  '请求过于频繁，请稍后再试': 'Too many requests. Try again shortly.',
  '交付繁忙，请稍后再试': 'Delivery is busy. Try again shortly.',
  '请重新登录': 'Please sign in again.',
  '来源不允许': 'This request came from an unauthorized source.',
  '此功能暂不可用': 'This feature is temporarily unavailable.',
  '交易库未连接': 'The marketplace is temporarily unavailable.',
  '服务出错，请稍后重试': 'Something went wrong on the server. Try again later.',
  '未找到': 'We couldn’t find this page.',
  '请求超过 64 KB': 'The request exceeds 64 KB. Shorten your text and try again.',
  '请核对参数格式、长度和隐私信息': 'Check the format and length of your input and remove any sensitive information.',
  '订单已发生变化，请刷新': 'This order has changed. Refresh the page.',
  '订单不存在': 'Order not found.',
  '这项技能不存在或已下架': 'This skill is unavailable or has been unlisted.',
  '技能不存在或已下架': 'This skill is unavailable or has been unlisted.',
  '这项技能已下架': 'This skill has been unlisted.',
  '请填写 2–60 字的名称、4–500 字的简介、0.01–10.00 的价格，并上传一个文件或写下内容': 'Enter a title (2–60 characters), a description (4–500 characters) and a price (0.01–10.00), then upload a file or write your content.',
  '文件需要小于 5 MB': 'Choose a nonempty file up to 5 MB.',
  '请确认价格': 'Confirm the price to continue.',
  '不能购买自己上架的技能': 'You can’t buy your own skill.',
  '价格已变化，请刷新后重试': 'The price has changed. Refresh the page and try again.',
  '余额不足': 'Insufficient balance.',
  '上架凭证校验失败': 'Couldn’t verify the listing.',
  '只有买家可以验收或退款': 'Only the buyer can confirm receipt or request a refund.',
  '请确认你核对过的交付摘要': 'Confirm the delivery digest you verified.',
  '交付内容已变更或订单已关闭': 'The delivery has changed or the order is closed.',
  '验收期限已过，订单已自动结算': 'The review period has ended. The order was settled automatically.',
  '退款原因最多 300 字': 'Use up to 300 characters for the refund reason.',
  '订单已关闭': 'This order is closed.',
  '验收期限已过，托管款已归卖家': 'The review period has ended. The seller has been paid.',
  '购买后才能下载': 'Buy this skill to download it.',
  '凭证与合约重放结果不一致': 'The receipt does not match the contract replay.',
  '请核对采访来源与字数': 'Check your opening answer and use up to 2,000 characters.',
  '请核对本次回答，文字限 2000 字': 'Check your answer and keep it within 2,000 characters.',
  '采访不存在': 'Chat not found.',
  '另一页面已更改采访，请刷新后再回答': 'This chat changed in another tab. Refresh before answering.',
  '采访内容已变化，请刷新后重新核对': 'This chat has changed. Refresh and review it again.',
  '无效的回答': 'Check your answer and try again.',
  '请从当前问题的候选答案中选择': 'Choose an option from the current question.',
  '采访不在进行中': 'This chat is no longer active.',
  '请至少选择一项': 'Choose at least one option.',
  '回答不能为空': 'Enter an answer.',
  '回答太长了，请分几次说': 'Your answer is too long. Try splitting it into shorter messages.',
  '采访不在总结阶段': 'This chat isn’t ready for review.',
  '请说明要补充或修改哪一项': 'Select the section you want to update.',
  '这一条已经不存在，请刷新': 'This entry has been removed. Refresh the page.',
  '没有识别到可以记下的内容': 'Enter some text to add to this section.',
  '请核对字段：每项最多 16 条，每条不超过 2000 字': 'Each section accepts up to 16 entries of up to 2,000 characters each.',
  '这次对话不存在、尚未整理好或已经上架': 'This chat is missing, incomplete, or already listed.',
  '请先确认字段并编译技能包': 'Review the details and build your skill package first.',
  '从 AI 对话上架时只能使用编译好的技能包': 'Only the package built from this chat can be listed.',
  '请先结束这次对话': 'Finish the chat first.',
  '这次对话已经上架': 'This skill is already listed.'
}

export function apiError(message, status) {
  if (!en) return message || '请求失败'
  if (Object.hasOwn(messages, message)) return messages[message]
  if (message?.endsWith('最多 16 条，请先删掉一些')) return 'Remove an entry first. Each section allows up to 16 entries.'
  return 'Request failed (' + status + '). Please try again.'
}
