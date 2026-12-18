# 架构总览

Praxis 当前是一个**单人单机的本地个人智能经济验证系统**：
个人 Agent 经 MCP 提交授权经验 → 草稿箱审核 → 跨窗口交接 → Field 提炼试跑 → 市场/订单/托管结算（模拟）。

## 整体架构图

```mermaid
graph LR
  subgraph 来源端
    PA[Personal AI Agent]
  end
  subgraph 本机
    INBOX[草稿箱 apps/inbox<br/>MCP 服务器 + 作者审核页<br/>SQLite .run/inbox]
    FIELD[Field apps/field<br/>提炼/市场/订单/托管<br/>SQLite .run/field]
    BR[交接协议 handoff-protocol.js<br/>一次性编号 + MessageChannel]
  end
  subgraph 浏览器
    W1[草稿箱窗口·作者]
    W2[Field 作者页窗口]
  end
  PA -- "stdio 或 HTTP /mcp" --> INBOX
  W1 -- postMessage + MessageChannel --> BR --> W2
  W1 -- "作者凭证（同源 API）" --> INBOX
  W2 -- "作者凭证（同源 API /hub /v1）" --> FIELD
  FIELD -. "只读核对测试网节点" .-> ME[(Meta Earth 测试网)]
  ME -. "未连接：真实托管结算" .-> FIELD
```

## 模块职责

| 模块 | 职责 | 入口 |
| --- | --- | --- |
| apps/inbox | MCP 服务器（五工具）、作者草稿审核页、SQLite 草稿存储、凭证分离（agent.key/author.key） | `src/server.mjs`（stdio/HTTP）、`src/manage.mjs`（生命周期） |
| apps/field | 经验提炼、Skill 版本登记、评审、市场询价、订单/托管/退款（模拟 umec）、CosmWasm 合约源码与本地重放 | `team-server.js` → `server.js` |
| packages/shared | 跨窗口交接协议（收发两端各持字节一致副本） | `handoff-protocol.js` |
| packages/bridge | 联调/E2E 启动器：临时副本 + 随机端口，正式开发不使用 | `bridge.mjs` |
| scripts | 协议同步、清单重建、正式启动器 | `sync-protocol.mjs` 等 |
| contracts 说明 | 合约源码在 `apps/field/contract/`（保持与交付包一致；顶层不单独建 contracts/ 目录，见决策记录） | `contract/src/lib.rs` |

## 数据流（完整业务链）

1. **提交**：Personal Agent 经 MCP `praxis_create_draft` / `praxis_add_evidence` 提交脱敏摘要。
   服务端严格校验、隐私正则拦截、requestId 幂等重试、通道隔离。
2. **审核**：作者在草稿箱逐项核对。只有与比赛模板完全一致的四句才能进入导出通道；
   新案例会使旧版反馈与导出失效（revision 机制）。
3. **交接**：作者勾选确认后点「送到 Field 试跑」。
   一次性编号走 URL 片段；接收端回传 MessageChannel 端口；发送端用作者身份向**自己的**服务导出四句，
   经端口传给 Field 页面。跨窗口只传 `{markdown}` 或 `{refused:true}`。
4. **提炼**：Field 作者页「接收草稿箱的四句」→「选择原句」逐句授权 →「本地提炼」→ 规则确认 →「确认规则并试跑」。
   重复来源检查与来源修订机制保持不变。
5. **市场与订单**（独立于交接流程，模拟）：登记 → 评审 → 同一字作者同时只允许一个在售版本 → 买家搜索询价 → 托管下单 →
   独立执行方领取 → 链下运行获准版本 → 报告 → 买家复验 → 签收放款 / 拒收退款 / 超时退款。
6. **链上交互**：合约模型经本地宿主重放验证（1 实例化 + 8 写入 + 7 查询 + 2 次重复操作被拒）。
   测试网核对为只读（节点状态/区块/denom metadata）。未连接真实钱包与链上交易。
