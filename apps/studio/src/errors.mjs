export class Refused extends Error {
  constructor(message, code = 409) { super(message); this.code = code }
}
export function must(ok, message, code) {
  if (!ok) throw new Refused(message, code)
}
export function parse(schema, input, message = '请核对参数格式、长度和隐私信息') {
  const result = schema.safeParse(input)
  must(result.success, message, 400)
  return result.data
}
