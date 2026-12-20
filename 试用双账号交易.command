#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  echo "请先安装 Node.js 24 或更新版本。"
  exit 1
fi
# 本站默认只提供按次使用。旧的文件交易演示请运行 npm run try:a2a。
exec node scripts/try-exchange.mjs --per-use "$@"
