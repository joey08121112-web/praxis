# Praxis · Personal Intelligence Economy

让每个人通过长期积累形成的经验、判断能力、知识和决策方法，能够被 AI 提炼、验证、授权、交易和复用，最终形成个人智能经济网络。

> 面向国际比赛的英文简介：让一个人反复用过、验证过的判断方法，可以被另一个人按次使用。
> 个人经验 → Personal AI Agent（MCP）→ 经验草稿箱 → 本人审核授权 → Skill 提炼 → 试跑验证 → 市场与订单 → Meta Earth 链上托管结算 → 使用反馈与持续进化。

## 已实现功能（2026-12-18）

| 模块 | 状态 | 说明 |
| --- | --- | --- |
| MCP 草稿箱（apps/inbox） | ✅ 已实现 | 五个 MCP 工具（创建草稿/补充案例/校验/预览/反馈），stdio 与 Streamable HTTP 双通道，SQLite 持久化 |
| 作者审核（草稿箱网页） | ✅ 已实现 | 草稿核对、逐条确认、案例补充、导出 .md、意见分享、删除 |
| 跨窗口交接（packages/shared） | ✅ 已实现 | 草稿箱「送到 Field 试跑」→ Field 作者页「接收草稿箱的四句」，一次性编号 + MessageChannel |
| 经验提炼（apps/field） | ✅ 已实现 | 逐句授权（选择原句）、本地提炼、规则确认、试跑验证 |
| 技能市场与订单 | ✅ 已实现 | 搜索询价、托管下单、独立执行、复验、签收放款 / 拒收退款（模拟 umec 结算） |
| 智能合约 | ✅ 已实现（模拟） | CosmWasm 托管合约源码 + 本地宿主重放；测试网只读核对 |
| 登记与评审 | ✅ 已实现 | Skill 版本登记、独立评审、来源修订与重复来源检查 |
| 正式集成 | ✅ 已实现 | MCP 提交 → 审核发送 → Field 接收 → 提炼试跑，全程不需手动传文件 |

## 技术栈

- **运行时**：Node.js ≥ 24（依赖内置 `node:sqlite`，无需原生编译）
- **Field 应用**：无框架纯 Node + 原生浏览器端 JS（CommonJS）
- **MCP**：`@modelcontextprotocol/sdk` + `zod`（ESM）
- **存储**：SQLite（草稿箱明文库；Field 状态经 AES-256-GCM 密封后存 SQLite）
- **合约**：Rust / CosmWasm（`apps/field/contract/`，当前经本地宿主重放验证）
- **测试**：`node:test` + Playwright（真实 Chrome）

## 快速启动（macOS）

```sh
npm install      # 安装依赖并同步协议副本
npm run dev      # 启动 Field(127.0.0.1:18761) + 草稿箱(127.0.0.1:18762)，并打开草稿箱
npm run seed     # 可选：提交两份虚构草稿，便于体验完整流程
npm run stop     # 停止两个服务（数据保留）
npm run status   # 查看运行状态
```

首次 `npm run dev` 会创建四个演示角色（buyer/author/reviewer/witness），
初始密码在 `.run/field-accounts.txt`。若 18761/18762 端口被旧版演示占用，
启动器会拒绝启动并提示，不会停止占用方；请先在旧项目目录运行原版
「停止演示.command」「停止草稿箱.command」，再运行 `npm run dev`。

**完整体验流程**：`npm run seed` → 草稿箱选「报名超时后，怎样避免重复占位？」→
勾选确认 → 「送到 Field 试跑」→ 新窗口用 `author` 登录（密码见
`.run/field-accounts.txt`）→ 「接收草稿箱的四句」→ 「选择原句」逐句勾选 →
「本地提炼」→ 「确认规则并试跑」。到此为止不涉及任何付费、登记或链上操作。

## MCP 接入

stdio 方式（推荐给本机 Agent 客户端）：

```json
{
  "praxis": {
    "command": "node",
    "args": ["<仓库路径>/apps/inbox/src/server.mjs"],
    "env": { "PRAXIS_DATA": "<仓库路径>/.run/inbox", "PRAXIS_CHANNEL": "<来源名>" }
  }
}
```

- `PRAXIS_DATA` 必须与 `npm run dev` 的数据目录一致，草稿才会出现在草稿箱。
- HTTP 方式：`npm run dev` 后连接 `http://127.0.0.1:18762/mcp`，请求头
  `Authorization: Bearer <.run/inbox/agent.key 文件内容>`。不要把 author.key 交给 Agent。
- 工具契约见 [docs/architecture/mcp-flow.md](docs/architecture/mcp-flow.md)。
- 给已接入 Agent 的提示词示例见 `apps/inbox/README.md`。

## 当前限制

- 单人、单机、回环地址的本地演示。两个窗口只验证各自的本地会话，
  无法证明两边账号属于同一个人；不能直接用于公网或多租户。
- 仅「报名写入超时」模板支持提炼试跑；通用经验停留在草稿箱（见 Roadmap）。
- 模拟结算：市场订单使用模拟 umec，未连接真实钱包或链上交易。
- 付费模型（百炼）与链上签名都不会被自动触发；正式启动器不传递相关密钥。
- 提炼器对否定句语义有已知风险，四句白名单只保护草稿箱导入的内容。

## 开发路线图（Roadmap）

当前报名超时场景只是第一个验证案例。以下按优先级记录，未开始实现：

1. **多领域 Skill 通用结构**——摆脱单一模板，让「经验 → 可验证规则」泛化。
2. **AI 自动提炼**——AI 辅助起草判断方法，作者逐句审核（保持人工授权边界）。
3. **买家侧 MCP Server**——Agent 自动搜索、匹配、比价、辅助采购。
4. **Skill 使用反馈与持续进化**——把试跑与真实使用结果回流为版本修订证据。
5. **对接 Persome 等个人记忆系统**——作为受信任的来源端。
6. **多用户云端部署**——HTTPS 服务、来源身份校验、独立用户授权与撤销机制。
7. **Meta Earth 正式链上业务**——可部署 Wasm 入口、钱包签名、真实托管结算与收益分配。

文档：[架构](docs/architecture/README.md) · [开发](docs/development/README.md) ·
[决策记录](docs/decisions/README.md) · [协作规范](AGENTS.md)
