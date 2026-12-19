// 浏览器内加密单项经验备份。口令不进 URL、存储或 API。使用 Web Crypto 原生实现。
const format = 'praxis-experience-v1'
const iterations = 600000
const encoder = new TextEncoder()
const limit = 8 * 1024 * 1024
function encode(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 16384) s += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(s)
}
function decode(s) {
  const bytes = Uint8Array.from(atob(s), c => c.charCodeAt(0))
  if (encode(bytes) !== s) throw Error('无效文件')
  return bytes
}
async function key(pass, salt) {
  if (typeof pass !== 'string' || !pass.isWellFormed() || pass.trim().length < 14 || pass.length > 256) {
    throw Error('请使用 14–256 个字符的独立备份口令')
  }
  const secret = await crypto.subtle.importKey('raw', encoder.encode(pass), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, secret,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt'])
}
const mode = iv => ({ name:'AES-GCM', iv, additionalData:encoder.encode(format), tagLength:128 })
export async function encryptExperience(data, pass) {
  const plain = encoder.encode(JSON.stringify(data))
  if (plain.length > limit) throw Error('这项经验超过 8 MiB，请缩小内容后重试')
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  try {
    const bytes = await crypto.subtle.encrypt(mode(iv), await key(pass,salt), plain)
    return { format, kdf:'PBKDF2-SHA256', iterations, cipher:'AES-256-GCM',
      salt:encode(salt), iv:encode(iv), data:encode(new Uint8Array(bytes)) }
  } finally { plain.fill(0) }
}
export async function decryptExperience(envelope, pass) {
  try {
    if (envelope.format !== format || envelope.iterations !== iterations || envelope.kdf !== 'PBKDF2-SHA256' ||
        envelope.cipher !== 'AES-256-GCM' || envelope.salt.length !== 24 || envelope.iv.length !== 16 ||
        envelope.data.length > 12*1024*1024 || Object.keys(envelope).length !== 7) throw Error()
    const iv = decode(envelope.iv), salt = decode(envelope.salt), cipher = decode(envelope.data)
    if (iv.length !== 12 || salt.length !== 16 || cipher.length > limit + 16) throw Error()
    const plain = new Uint8Array(await crypto.subtle.decrypt(mode(iv), await key(pass,salt), cipher))
    try {
      const value = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain))
      if (value.format !== format || typeof value.capability?.name !== 'string' || !value.capability?.id) throw Error()
      return value
    } finally { plain.fill(0) }
  } catch { throw Error('无法打开经验包，请核对口令和文件完整性') }
}
