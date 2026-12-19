#!/bin/zsh -f
# 仅在机主双击后运行。使用本仓库默认数据目录，账号与来源由本机管理员核对。
set -eu
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
unset PRAXIS_DATA PRAXIS_STUDIO_DATA
if ! command -v node >/dev/null || [[ ! -d node_modules ]]; then
  print '请先在此目录安装 Node.js 24 或更高版本并运行 npm install。'
  exit 1
fi
if [[ ! -f .run/inbox/accounts.sqlite ]]; then
  print '请先运行 npm run dev，在本机 Praxis 中注册并登录，再回来绑定。'
  exit 1
fi
node scripts/bind-persome.mjs --interactive
/usr/bin/open 'http://127.0.0.1:18760/#/intel/memory'
