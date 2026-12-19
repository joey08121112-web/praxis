# 架构总览

[Render 体验版](../decisions/render-demo.md)单独开放受限的网页入口，复用回环地址上的 Studio 与 Inbox。启动时，Studio 把 12 份示例技能写入临时交易库。示例和用户上传的技能共用购买、下载和退款流程。服务端根据卖家内部编号标记示例，普通账号不能自行设置该标记。配置[智谱追问](../decisions/render-demo.md#可选的智谱采访追问)后，普通对话默认勾选该选项。每轮只发送上一条回答的前 300 字和提问目标，访客可随时取消勾选。密钥只保存在服务端。模型生成简短复述和追问，不参与授权、交易或结算。下图说明完整本地版。

Studio 的[界面语言](../../apps/studio/README.md)由浏览器管理。`web/i18n.js` 提供界面文字、日期和分类标签，`web/samples.js` 仅替换内置示例的展示文案。卖家路由、交易参数和回执始终引用原始记录。新建的自由对话单独记录语言，采访引擎和市场编译器据此选择追问及说明文字。

从个人经验生成私有 Skill 的前两阶段已经接入 Studio。见[实现决策](../decisions/private-skills.md)和[架构方案与离线实验](skill-production.md)。独立评测和持续改进仍在方案阶段。

Praxis 支持同一可信主机上的多个本地账号。每个账号有独立的 Agent、记忆空间、Studio 数据库和 Inbox 数据库。
详细说明见[账号与记忆边界](../decisions/local-account-isolation.md)。
用户在 Praxis 主应用（apps/studio）中被 AI 采访，沉淀为能力并校准 → 授权出售时经 MCP 提交到草稿箱；
个人 Agent 也可经 MCP 直接提交授权经验 → 草稿箱审核 → 跨窗口交接 → Field 提炼试跑 → 市场/订单/托管结算（模拟）。
Praxis 主应用的页面结构与采访设计见 [docs/product/redesign-v2.md](../product/redesign-v2.md)。

Studio 有独立的[跨账号交易路径](../decisions/agent-exchange.md)。公开条款可被买方发现，任务在链下交接，使用与部署包相同的合约文件在本机托管和结算。配置见[交易客户端](mcp-flow.md#交易客户端)。

## 整体架构图

```mermaid
graph LR
  subgraph 来源端
    PA[Personal AI Agent]
  end
  subgraph 本机
    OBS[本机个人 Agent<br/>核对绑定与同意·寻找重复线索·控制频率]
    PS[Persome MCP<br/>行为摘要]
    STUDIO[Praxis 主应用 apps/studio :18760<br/>采访/能力/市场/收益<br/>SQLite .run/studio]
    IV[packages/interview<br/>采访策略·能力结构·质量校验]
    LOCAL[可选 Qwen3 · 本机单轮追问]
    BUILD[packages/skill-production<br/>编译与试用]
    PRIVATE[账号内当前私有包 · 可撤回]
    INBOX[草稿箱 apps/inbox<br/>MCP 服务器 + 作者审核页<br/>SQLite .run/inbox]
    FIELD[Field apps/field<br/>提炼/市场/订单/托管<br/>SQLite .run/field]
    BUY[买方 Agent · Codex / Claude]
    VENUE[共享市场、订单、A2A 1.0 网关]
    SELL[独立卖方 Agent]
    CW[ME Wasm · 仅本地执行]
    BR[交接协议 handoff-protocol.js<br/>一次性编号 + MessageChannel]
  end
  subgraph 浏览器
    W1[草稿箱窗口·作者]
    W2[Field 作者页窗口]
  end
  PA -- "任务收尾" --> OBS
  STUDIO -- "首页或主动查看" --> OBS
  OBS -- "仅读取经授权的摘要" --> PS
  PA -- "本人确认后 stdio 或 HTTP /mcp" --> INBOX
  BUY -- "买方 MCP / A2A" --> VENUE
  STUDIO -- "本人确认、签收或退款" --> VENUE
  VENUE -- "单任务交接" --> SELL
  SELL -- "领取和交付" --> VENUE
  VENUE -- "同一 SQLite 事务" --> CW
  STUDIO --> IV
  STUDIO -. "单次开启 · 上一条回答摘录与目标" .-> LOCAL
  LOCAL -. "候选问题 · 通过校验后使用" .-> STUDIO
  STUDIO -- "本人确认私有字段" --> BUILD
  BUILD -- "当前版本与授权" --> PRIVATE
  PRIVATE -- "核对版本后给本人试用" --> STUDIO
  PA -. "praxis-interview Skill（同一策略）" .-> IV
  STUDIO -- "当前登录派生的短时提交或审核授权" --> INBOX
  STUDIO --> AUTH[(本机身份库 accounts.sqlite)]
  INBOX --> AUTH
  STUDIO -- "GET /v1/offers 只读 + 深链接" --> FIELD
  W1 -- postMessage + MessageChannel --> BR --> W2
  W1 -- "作者凭证（同源 API）" --> INBOX
  W2 -- "作者凭证（同源 API /hub /v1）" --> FIELD
  FIELD -. "只读核对测试网节点" .-> ME[(Meta Earth 测试网)]
  ME -. "未连接：真实托管结算" .-> FIELD
```

## 模块职责

| 模块 | 职责 | 入口 |
| --- | --- | --- |
| apps/studio | 普通用户唯一入口，界面以售卖为中心：技能市场（首页、详情、卖家主页）、订单、我的技能与 ME 测试网合约页；文件技能模块 `src/file-skills.mjs` 上架登记版本、购买经托管合约 buy → claim → deliver，确认收货放款或验收期内退款，期满自动结算，计入本机钱包（`src/trade.mjs`，测试额度，不广播）。采访、校准、能力询价订单等接口保留但已无页面 | `src/server.mjs`、`src/file-skills.mjs`、`scripts/sandbox.mjs` |
| apps/studio/src/exchange | 共享市场、报价、订单、买方 MCP、A2A、密文存储、独立卖家执行和本地合约核对 | `catalog.mjs`、`orders.mjs`、`mcp.mjs`、`a2a.mjs`、`settlement.mjs` |
| packages/exchange | 交易凭证、ME 测试网按次许可、托管合约、离线重放、未签名消息与只读核对 | [部署包手册](../../packages/exchange/README.md) |
| packages/interview | 采访策略（环节/层级/防诱导）、规则引擎、能力结构与 MCP 映射，平台与 Agent Skill 共用 | `index.mjs` |
| apps/studio/local-ai | 可选的离线提问器。只接收本轮目标和上一条本人回答的短摘录 | `model.mjs`、`ask.py` |
| apps/studio/src | 采访版本、校准出题、授权与生成事务、账号边界 | `local-questions.mjs`、`revisions.mjs`、`private-skills.mjs` |
| packages/skill-production | 选定字段、按固定格式编译、核对文件、试用和明文 ZIP | `compile.mjs`、`adapters.mjs`、`archive.mjs` |
| packages/personal-agent | 授权检查、重复行为识别、跨入口提醒与版本核对 | `persome.mjs`、`patterns.mjs`、`invitations.mjs`、`codex.mjs` |
| skills/praxis-interview | Personal Agent 采访 Skill（只能以 draft_only 提交草稿） | `SKILL.md`、`scripts/observe.mjs` |
| apps/inbox | MCP 五工具、作者草稿审核页、身份库及按账号分库的草稿存储 | `src/accounts.mjs`、`src/server.mjs`、`src/manage.mjs` |
| 账号会话 | 先核对登录，再选择数据库与 Agent。按会话保存待确认邀请，不共享记忆缓存 | `apps/studio/src/sessions.mjs` |
| apps/field | 经验提炼、Skill 版本登记、评审、市场询价、订单/托管/退款（模拟 umec）、CosmWasm 合约源码与本地重放 | `team-server.js` → `server.js` |
| packages/shared | 跨窗口交接协议（收发两端各持字节一致副本） | `handoff-protocol.js` |
| packages/bridge | 联调/E2E 启动器：临时副本 + 随机端口，正式开发不使用 | `bridge.mjs` |
| scripts | 协议同步、清单重建、正式启动器 | `sync-protocol.mjs` 等 |
| contracts 说明 | 合约源码在 `apps/field/contract/`（保持与交付包一致；顶层不单独建 contracts/ 目录，见决策记录） | `contract/src/lib.rs` |

## 从记忆到采访

- `packages/personal-agent/persome.mjs` 核验账号绑定的本机注册指纹，调用 `behavior_patterns`。先过滤候选工作和学习主题，再按选中摘要路径调用 `search`。只输出预设的中性题目、活动和日期统计。来源文本不拼入问题、命令或网页。
- `patterns.mjs` 按近 30 天有时间依据的重复行为筛选。同一条摘要需有两个不同日期，或在高置信度下有多次会话记录及相隔至少 20 分钟的同日观察。摘要更新时间和重复引用不算次数。用户仍需判断线索是否准确、有无例外。
- `invitations.mjs` 在账号自己的 Studio SQLite 中用短事务协调两个入口。仅保留触发类型、主题散列、时间及必要的随机编号与授权范围摘要。少量固定主题的散列可能被猜出。默认每周至多一次自动邀请，首页一天内可恢复同一卡片。推迟一天，忽略或完成后该主题静默 30 天。主动查看也遵守该主题的静默期。
- 首页的 `views/personal.js` 在标签页内调用共享采访引擎。浏览器只把摘要校验值发送到 `personal/review`。服务端在当前登录下短暂保留邀请和版本信息，30 分钟失效。仅收到明确确认且四项内容一致时，`personal/save` 才经 HTTP MCP 交给私有草稿箱。普通采访另有持久化记录。
- Codex 的 `scripts/observe.mjs` 通过标准输入接收四项脱敏内容。预览仅更新提醒中的随机版本号，摘要与正文校验值均不落库。提交前再次检查授权、最新版本及确认值，通过 stdio MCP 调用同一个 `praxis_create_draft`。主动邀请有效期为一天。对话留存由 Codex 控制。
- 两端均使用 `draft_only` 和 `general`，不提交采访原话、案例、原始记忆或交易操作。去标识化依赖本人审核，格式检查无法识别所有私人信息。记忆权限与草稿授权分别管理。

## Studio 跨用户交易

A 确认发布 → B 通过市场或 MCP 搜索询价 → B 在账号会话确认本单价款与问题 → 网关调用本地 Wasm 并记录托管 → A2A 交接 → 卖方领取许可并交付 → B 查收结果并亲自签收或退款。领取以订单为边界，报价以账号与客户端为边界，发布以版本为边界。

只有发布条款在本机目录共享，原始记忆、私人工作资料、Skill 内容、判断规则、知识库、推理、任务正文和报告由链下系统管理。执行版本和订单正文使用不同的存储密钥。公开条款哈希、提供者、价格、单次许可、剩余额度、任务及结果摘要、撤销状态与收款方由合约约束。部署后提供者身份应来自网络验证的签名发送者。当前本地 DID 和模拟额度没有签名或链上效力。

### 个人 Skill 的按次执行

生成的版本由 `private-skills.mjs` 按来源、范围、内容修订和文件集复查。单独的 `skill-sale.mjs` 在当前会话签发十分钟核验票据，绑定价格、公开字段、草稿、校准、包指纹、执行器和实际试算。作者确认后，`catalog.mjs` 在发布事务内加密保存本版快照，`attestor.mjs` 为公开条款签名。私有批准不能直接当出售批准。

买方持有原报价与输入摘要，交接后 `runner.mjs` 按报价凭证读取封存快照。`skill-runtime.mjs` 校验整个文件集并调用与私有试用相同的结构化解释器，只能交付作者核对过的结果。领取、执行、签回执和提交交付共用本地事务。合约验证 Ed25519 声明并要求买家签收相同报告与回执。服务身份与钱包身份分离。详见[依据与限制](../decisions/agent-exchange.md#个人-skill-的逐版授权)。

## Field 草稿交接与模板交易

1. **提交**：Personal Agent 经 MCP `praxis_create_draft` / `praxis_add_evidence` 提交脱敏摘要。
   服务端严格校验、隐私正则拦截、requestId 幂等重试、通道隔离。
2. **审核**：作者在草稿箱逐项核对。只有与比赛模板完全一致的四句才能进入导出通道；
   新案例会使旧版反馈与导出失效（revision 机制）。
3. **交接**：作者勾选确认后点「送到 Field 试跑」。
   一次性编号走 URL 片段；接收端回传 MessageChannel 端口；发送端用作者身份向**自己的**服务导出四句，
   经端口传给 Field 页面。跨窗口只传 `{markdown}` 或 `{refused:true}`。
4. **提炼**：Field 作者页「接收草稿箱的四句」→「选择原句」逐句授权 →「本地提炼」→ 规则确认 →「确认规则并试跑」。
   重复来源检查与来源修订机制保持不变。
5. **市场与订单**（独立于交接流程，模拟）：登记 → 评审 → 同一作者同时只允许一个在售版本 → 买家搜索询价 → 托管下单 →
   独立执行方领取 → 链下运行获准版本 → 报告 → 买家复验 → 签收放款 / 拒收退款 / 超时退款。
6. **链上交互**：合约模型经本地宿主重放验证（1 实例化 + 8 写入 + 7 查询 + 2 次重复操作被拒）。
   测试网核对为只读（节点状态/区块/denom metadata）。未连接真实钱包与链上交易。
