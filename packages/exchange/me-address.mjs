import { bech32 } from 'bech32'

export function address(value, size) {
  const check = ok => { if (!ok) throw Error('ME 测试网参数或凭证校验失败') }
  check(typeof value === 'string' && value.startsWith('me1') && value === value.toLowerCase())
  const { prefix, words } = bech32.decode(value)
  const bytes = bech32.fromWords(words)
  check(prefix === 'me' && bytes.length === size && bytes.some(x => x !== 0) && bech32.encode(prefix, words) === value)
  return value
}
