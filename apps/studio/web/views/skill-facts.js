// 仅在浏览器内，把完整、无歧义的短句填入可修改表单。不认识的分句、反问和矛盾一律要求手填。
const types = {
  returns: {
    yes: '凭证齐全', no: '凭证不全', unknown: '凭证状态未知',
    amount: /^(?:商品)?金额(?:为|是)?\s*(0|[1-9]\d*)\s*元$/
  },
  qa: {
    yes: '图像清晰', no: '图像模糊', unknown: '图像清晰度未知',
    amount: /^(?:外观)?瑕疵(?:为|有|是)?\s*(0|[1-9]\d*)\s*处$/
  }
}
export function suggestedFacts(id, text) {
  if (!Object.hasOwn(types, id) || !text || text.length > 180) return null
  const { yes, no, unknown, amount } = types[id]
  const parts = text.trim().normalize('NFC').replace(/[０-９]/g, n => n.normalize('NFKC')).replace(/。$/, '').split(/[，,；;。\n]/)
  const fields = {}
  for (const part of parts) {
    const line = part.trim()
    if ([yes, no, unknown].includes(line) && !('gate' in fields)) {
      fields.gate = line === unknown ? null : line === yes
      continue
    }
    const match = line.match(amount)
    if (!match || 'value' in fields || !Number.isSafeInteger(Number(match[1]))) return null
    fields.value = Number(match[1])
  }
  return { gate: null, value: null, ...fields }
}
