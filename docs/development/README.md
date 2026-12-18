# 开发指南

## 环境搭建

| 要求 | 说明 |
| --- | --- |
| macOS + Node.js ≥ 24 | 需要 Node 内置 `node:sqlite`（Node 24+）。已在 Node 24/26 验证 |
| Chrome + Playwright | 仅跑 E2E 需要；Playwright 可用全局安装（`npm root -g` 自动探测） |
| Rust（可选） | 仅合约构建/重放需要；日常开发不需要 |

```sh
git clone git@github.com:joey08121112-web/praxis.git
cd praxis && npm install
npm test          # 6 项 MCP 测试 + 协议副本一致性
npm run test:e2e  # 真实浏览器端到端（自动起临时联调环境）
```

## 目录说明

```
apps/field     原开发团队交付的 Field 应用（CommonJS，含 CosmWasm 合约与 209 文件交付清单）
apps/inbox     Praxis-MCP 草稿箱（ESM workspace 包 praxis-draft-inbox）
packages/shared  跨窗口交接协议（canonical，副本同步到两端应用）
packages/bridge  联调/E2E 启动器
scripts/       dev 启动数据在 .run/
```

## 测试方法

| 命令 | 覆盖 |
| --- | --- |
| `npm test` | 五工具契约/幂等/通道隔离/持久化、隐私拦截、导出保护、只读调用 Field 原件、协议副本一致 |
| `npm run test:e2e` | 真实 Chrome：提交→审核→发送→接收→逐句授权→提炼→试跑；含越权/版本失效/取消授权反例 |

调试单个测试：`node --test apps/inbox/test/bridge.test.mjs` 或
`node --test tests/e2e/browser.test.mjs`。E2E 可设 `PRAXIS_SHOTS=<dir>` 截图留存。

## 调试方法

- 服务状态：`npm run status`；日志：`.run/field/service.log`、`.run/inbox/service.log`。
- 手动联调演示（随机端口临时环境）：`node packages/bridge/bridge.mjs`，退出按 Control + C。
- MCP HTTP 调试：`curl -H "Authorization: Bearer $(cat .run/inbox/agent.key)" http://127.0.0.1:18762/mcp ...`
- 排查跨窗口问题：tests/e2e 中的 MessageChannel 插桩可作参考；浏览器 DevTools 直接看两个窗口。

## Git 工作流

- main 分支；小提交；提交信息格式 `feat|fix|chore|test|docs: 主题`，正文说明动机与影响。
- 修改 apps/field 后必须 `node scripts/rebuild-field-manifest.mjs`，修改协议后必须
  `node scripts/sync-protocol.mjs`，并随同提交。
- 不 force push；不重写他人历史；本地未推送历史可自行整理。

## 已知问题

- 端口占用：若旧版演示仍占用 18761/18762，正式启动器拒绝启动（不停止占用方）。
  先在旧项目运行原版「停止演示.command」「停止草稿箱 Application」。
- 提炼器对否定句语义存在已知风险（原版遗留，见 docs/decisions 与 apps/field/checks 脚本）。
- Windows 支持未验证：dev.mjs 使用了 ps/lsof 等平台命令（macOS 优先）。
