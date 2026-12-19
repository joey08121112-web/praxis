// Keep the UI preference separate from accounts, sessions and signed order data.
const key = 'praxis.language'
export let en = true
if (typeof window !== 'undefined') {
  try { en = localStorage.getItem(key) !== 'zh' } catch { /* Storage may be blocked. */ }
}

export const t = (english, chinese) => en ? english : chinese
export let locale = t('en-US', 'zh-CN')
export let MEC = t('test MEC', '测试 MEC')

export function switchLanguage() {
  en = !en
  locale = t('en-US', 'zh-CN')
  MEC = t('test MEC', '测试 MEC')
  if (typeof window === 'undefined') return
  try { localStorage.setItem(key, t('en', 'zh')) } catch { /* Use the in-memory choice. */ }
}

// The API stores these exact category names. Only their labels change.
const categories = {
  产品: 'Product', 工程: 'Engineering', 设计: 'Design', 运营增长: 'Growth',
  销售: 'Sales', 投资: 'Investing', 职场: 'Career', 生活: 'Lifestyle', 其他: 'Other'
}
export const categoryKeys = Object.keys(categories)
export const categoryEnglish = name => Object.hasOwn(categories, name) ? categories[name] : name
export const categoryLabel = name => t(categoryEnglish(name), name)
export const plural = (n, singular, multiple = singular + 's') => n === 1 ? singular : multiple
