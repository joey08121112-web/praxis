// Browser-safe copy of the same check enforced by the MCP schema. This
// catches common identifiers and credentials, never guarantees anonymity.
const sensitive = /[\p{Cc}\p{Cf}\uFFFD<>@]|(?:https?:|www\.|[a-z]:\\|\/Users\/|\/home\/|-----BEGIN|sk[-_]|Bearer\s+|(?:密码|私钥|身份证|电话|姓名|密钥|password|api[_-]?key)\s*[:=：])|(?:\d[\s-]*){10}/iu
const token = /(?:studio|mcp|ticket|review|submit|trade|job)_[0-9a-f]{64}/i
export function draftTextAllowed(value) {
  const normalized = value.normalize('NFKC')
  return !sensitive.test(normalized) && !token.test(normalized)
}
