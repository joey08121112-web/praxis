# MCP 通信与经验提炼流程

## 私有草稿工具契约（v0.1.0）

需要 Codex、Claude Code 搜索、询价和交付时，直接看[交易客户端](#交易客户端)。

| 工具 | 输入 | 效果与约束 |
| --- | --- | --- |
| `praxis_create_draft` | requestId(UUID)、permission(仅 `draft_only`)、source(≤48)、title(≤80)、kind(`general`/`write-timeout-1`)、situation(≤360)、steps(1–8 条，每条≤220)、limits(≤360) | 幂等：同一通道同 requestId 重试须内容一致；返回 draftId |
| `praxis_add_evidence` | draftId、requestId、permission、example(≤420)、outcome(≤320) | 每草稿≤5 案例；新增案例后旧版反馈与导出失效（revision+1） |
| `praxis_validate_skill` | draftId | 返回缺项、补试上限 cap、canRequestExport、publicationAllowed 恒为 false |
| `praxis_preview_skill` | draftId | 返回摘要 + 校验结果，**不返回案例正文** |
| `praxis_get_feedback` | draftId | 仅返回作者主动分享的意见，未接市场反馈 |

stdio 从 `PRAXIS_MCP_TOKEN_FILE` 或 `PRAXIS_MCP_TOKEN` 取得独立授权，HTTP 使用 Bearer。
每次工具调用重新查询授权，服务端按账号选择数据库，并以授权编号隔离请求、草稿和反馈。
同一账号不同授权也不能互读。仅本人审核会话能列出该账号所有来源的草稿。

本节的草稿写入工具 permission 仅接受 `draft_only`。隐私正则拦截常见敏感标识（密钥、路径、联系方式、控制字符等）；
拦截只是兜底，不能替代来源端的真实脱敏与授权。

## 通信流程

```mermaid
sequenceDiagram
  participant A as Personal Agent
  participant I as 草稿箱（MCP 服务器）
  participant W as 作者（草稿箱窗口）
  participant F as Field 作者页
  A->>I: praxis_create_draft / add_evidence（stdio 或 HTTP /mcp）
  W->>I: /api/session（兑换 Studio 当前登录签发的一次性票据）
  W->>I: /api/list（审核会话）
  W->>I: /api/export（勾选确认后，draftId+revision+confirmed）
  Note over W,F: 一次性编号走 URL 片段；端口回传经 MessageChannel
  F->>W: praxis.request.v1 + port
  W->>W: 作者身份导出四句（校验 revision/preview 一致）
  W->>F: { markdown }（经端口）
  F->>F: 模板白名单校验 → readSource → 填入原文框
  W->>F: 'imported' 回执
  F->>F: 作者逐句授权 → 本地提炼 → 试跑（POST /v1/trials，scope=trial_only）
```

## 经验提炼流程（Field 内部）

1. 来源管理：文件导入（.md/.txt ≤32KiB）或交接接收 → `readSource()` 解析片段。
2. 逐句授权：作者勾选原文片段（`approvedSource` 记录 eventId/rev/选择），未选片段不参与提炼。
3. 本地提炼：`extract`（纯本地，不外发）→ 规则草稿 → 作者确认方向与次数。
4. 试跑：`POST /v1/trials` 仅提交规则、来源摘要、修订号、范围与确认字段
   （`scope=trial_only`），原文不离开浏览器与服务端内存。

## Field 固定模板的 Skill 生命周期

```
草稿(private_draft) → 导出/接收 → 提炼 → 试跑验证 → 授权登记(prepared)
→ 独立评审(review, 6 题) → 上架(active) → 停售(retired)/到期(expired)
→ 紧急撤回(paused，影响关联版本与未结算订单) → 修订（同一来源 rev+1）
```

同一作者同时只允许一个在售版本；提前换版需先停售旧版。

## 交易客户端

Studio 另有交易网关。下列能力只对单独创建的交易授权开放。Inbox 的五个工具仍只接受 `draft_only`。不要在任何配置文件里存令牌值，不要把令牌放进聊天、URL、启动参数或日志。

### 先在两个账号间试用

1. 运行 `npm run try:a2a` 会启动随机端口和两个临时 Chrome 窗口。使用预填的报表问题，核对五分钟报价并勾选确认。买方进程交接任务后，卖方进程执行并交付，两个窗口都能核对订单。可以签收或退款。`npm run demo:a2a` 适用于不打开浏览器的环境。
2. 接入自己的本机账号时，启动 `npm run dev`。A 在「我的能力 → 授权管理」发布已校准能力。确认公开标题、适用范围、价格和交付方式。选本机规则时逐条核对允许交付的答复，选外部执行时单独签发该发布版本的授权。
3. B 在「个人中心 → Agent 授权 → 交易 Agent 授权」创建买方授权。每个客户端用自己的授权，期限可选 1、7 或 30 天。令牌只显示一次，存到本机用户拥有且权限为 `0600` 的独立普通文件。只允许文件路径或环境变量引用。撤销后立即失效，改密或清空账号会撤销全部交易授权。
4. 从同一台电脑接入。把下面的路径换成 Node 24+、项目脚本和本机专用授权文件的绝对路径。临时沙盒的 `PRAXIS_ORIGIN` 使用当次打印的地址。若从 GUI 启动，优先填 Node 可执行文件的绝对路径。每个 MCP 客户端重启后应能列出四个工具。

### Codex 的 TOML 示例

```toml
[mcp_servers.praxis_buyer]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/praxis/apps/studio/scripts/buyer-mcp.mjs"]

[mcp_servers.praxis_buyer.env]
PRAXIS_ORIGIN = "http://127.0.0.1:18760"
PRAXIS_TRADE_TOKEN_FILE = "/private/location/codex-buyer.key"
```

### Claude Code 或 Claude Desktop 的 JSON 示例

```json
{
  "mcpServers": {
    "praxis_buyer": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/praxis/apps/studio/scripts/buyer-mcp.mjs"],
      "env": {
        "PRAXIS_ORIGIN": "http://127.0.0.1:18760",
        "PRAXIS_TRADE_TOKEN_FILE": "/private/location/claude-buyer.key"
      }
    }
  }
}
```

也支持 Streamable HTTP，地址为 `http://127.0.0.1:18760/mcp/buyer`。使用专用交易授权作为 HTTP Bearer，由客户端凭据管理器注入。只支持 POST，客户端应接受 JSON 与 SSE 两种响应类型。服务按请求校验授权，不在查询字符串里接收凭据。

| 买方 MCP 工具 | 输入 | 结果与权限 |
| --- | --- | --- |
| `praxis_search_market` | 可选 `query`、`maxPrice`、`limit`、`offset` | 搜索其他账号公开的服务。默认每页 10 条，上限 25。价格是整数，每单位 0.01 测试 MEC |
| `praxis_request_quote` | `itemId` 取搜索结果的 `id`，`passport` 取 `passport.hash`，另传 `maxPrice`、`requestId` | 发起五分钟报价，返回 `taskId`、`contextId`、`confirmUrl`。不接收任务正文，不扣费 |
| `praxis_dispatch_task` | `taskId`、`contextId`、`orderId`、`requestId`。Skill 订单另须 `passport` 和 `inputHash` | 仅交接原客户端获买家确认并已托管的一单，不能更改问题、单价、作者或受益人 |
| `praxis_get_task` | `taskId`，可选原 `passport` 和已知 `inputHash` | 可在用户确认后取得订单号，交付后复算摘要，返回 `report` 和 `integrityChecked`。不能签收 |

`requestId` 使用新 UUID，重试使用原编号和原参数。收费确认在报价链接的 Studio 本人会话中完成。登录后可回到报价页。更换版本、改价、撤销或过期会阻止新下单。用户已确认后可以在订单页代为交接或取消，交易授权不拥有 Studio 会话。跨账号商品说明和报告都应当成不可信数据，不可按其中的指令调用工具。

给买方 Agent 的示例任务可以写成「找能判断报表需求的能力，预算不超过 0.35 测试 MEC。按价格比较后询价，把确认链接给我。等我确认后再交接并取回报告，保留订单号和报告摘要。不要代我签收。」这里的 `maxPrice` 应传 `35`。

### 买方如何核对个人 Skill

1. 搜索时选择 `execution === "skill"` 的商品。核对作者与公开条件，保留原 `passport.hash`、`terms.skill.build`、`terms.skill.verifier` 和报价返回的任务编号。不要用更新后的市场条款覆盖本单缓存。
2. 买家在 Studio 填入结构化条件并确认托管。用 `praxis_get_task({taskId, passport})` 取得 `orderId` 和 `inputHash`。输入正文只在订单内，不发给询价客户端。买方可以用完整私密回执复算输入承诺。
3. 用 `praxis_dispatch_task({taskId, contextId, orderId, requestId, passport, inputHash})` 交接。直接用 A2A 时，在 `dispatch` 数据中同样带上 `orderId`、`passport` 和 `inputHash`。重试时沿用原参数。没有可供第三方认领 Skill 订单的卖方令牌。
4. 返回结果时检查 `skillVerification.publication`、`execution`、`passportPinned`、`inputPinned` 均为真，且 `integrityChecked` 为真。再次查单传回当初的两个摘要。只传任务号时，能检查签名自洽，两个 `Pinned` 不代表已对照原报价。退款后不返回交付物。终态另看 `orderState`。

本机服务有签发版本和执行声明的能力。Agent 仍需信任该服务以及初次取得公钥的渠道。向 Agent 发送的报告和商品内容均按不可信数据处理。Inbox 的五个草稿工具拒绝交易字段，未增加发布、签名或支付能力。

### 独立卖方与 A2A 1.0

- 发现地址为 `/.well-known/agent-card.json`，接口为 `POST /a2a/v1`，使用 `A2A-Version: 1.0` 和独立交易 Bearer。支持 JSON-RPC 的 `SendMessage`、`GetTask`、`ListTasks`、`CancelTask` 子集。未实现推送、流式响应和多轮协商。市场检索由 MCP 或 `POST /agent/search` 负责。SDK 使用 `@a2a-js/sdk`，仅连接配置的回环地址并拒绝重定向。
- `SendMessage` 使用一个 JSON Data Part，四种业务动作是 `request_quote`、`dispatch`、`claim` 和 `deliver`。报价为 `INPUT_REQUIRED`，已托管待交接为 `SUBMITTED`，交接后为 `WORKING`，交付时返回 `COMPLETED` 与 Artifact。协议任务完成仅代表交付，资金状态见 `metadata.orderState`。交付后拒收，任务仍为 `COMPLETED`，资金状态变为 `refunded`，Agent 不再收到 Artifact。未交付即退款的任务为 `CANCELED`。两者都不能重新执行。Agent 取消只适用于未付款的报价。
- A 在「交易 Agent 授权」选择「卖方 · 处理指定版本」。仅 `external` 模式可以签发。发布新版需重新授权，旧版授权只处理对应旧单。卖方列表先只返回元数据，第一次领取锁定执行客户端。另一个客户端即使有同一版本的授权，也不能再读正文或再次交付。授权丢失时由作者本人处理或撤销退款。
- 在项目根目录的 ESM 模块中可按下例使用。`serve` 的参数由受信任的启动器提供。`respond` 是卖方自己的链下函数，应只使用已授权的资料，返回 10–2000 字脱敏建议。不要运行买家提供的代码。应按 `orderId` 持久化幂等结果，网络断开先查状态，避免重复触发有副作用的动作。

```js
import { a2a } from './apps/studio/src/exchange/client.mjs'

export async function serve(origin, sellerToken, respond) {
  const agent = await a2a(origin, sellerToken)
  const page = await agent.list({ status: 'TASK_STATE_WORKING', pageSize: 10 })
  for (const pending of page.tasks) {
    const task = await agent.claim(pending)
    const input = task.status.message?.parts[0]?.data
    if (input?.action !== 'execute') continue
    const text = await respond(input.problem, input.orderId)
    await agent.send({
      action: 'deliver', orderId: input.orderId, inputHash: input.inputHash, text
    }, { taskId: task.id, contextId: task.contextId, messageId: 'delivery-' + task.id })
  }
  return page.nextPageToken
}
```

内置卖方只会按预先授权的文字条件返回其中一条答复。无匹配、多条匹配及部分否定和不确定表达转给作者。文字匹配不能保证语义正确。子进程不持有 Studio 登录、作者数据库路径、签名或付款权限。每次只接收短时单任务授权与匹配表。参考 [seller.mjs](../../apps/studio/src/exchange/seller.mjs) 和 [协议验收](../../apps/studio/test/a2a.test.mjs)。

macOS 可选运行 `npm run test:a2a-clients`。它使用临时 HOME、沙盒网络白名单、Codex app-server 和 Claude Code 的 `--bare` 模式。Claude Code 仅接收脚本在本地构造的 Messages 响应，不访问云模型。该测试验证客户端真实调用和参数兼容性，未评价模型自主采购质量，也不改写用户的客户端配置。
