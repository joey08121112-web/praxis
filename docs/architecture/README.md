# 架构总览

[按次与套餐](../development/pay-per-use.zh-CN.md)由同一份签名版本条款关联。固定规则在解释器执行，独立文字版 SKILL.md 使用离线沙盒。ME 只结算首单，后续记录在 `venue.call_uses`，买家按顺序验证回执。

[Render 体验版](../decisions/render-demo.md)单独开放受限的网页入口，复用回环地址上的 Studio 与 Inbox。启动时，Studio 以虚构卖家身份把 10 份按次示例走一遍试算、核对和授权出售，写入临时交易库。示例和用户发布的按次技能共用购买、执行、核验和退款流程。服务端根据「·示例」账号名标记示例，注册规则不允许真实账号使用「·」。配置[智谱追问](../decisions/render-demo.md#可选的智谱采访追问)后，普通对话默认勾选该选项。每轮发送这次对话最近 50 轮内容和提问目标（疑似敏感的回答以占位说明代替），访客可随时取消勾选。对话层在 `apps/studio/src/dialog.mjs`：语言识别、回复过滤、对话凭证；并发控制在 `glm.mjs`。密钥只保存在服务端。模型生成简短复述和追问，不参与授权、交易或结算。下图说明完整本地版。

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
    CW[模拟订单 · 本机执行 Wasm]
    FILE[文件订单 · ME 交易准备和只读核对]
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
  BUY -- "praxis_shop · 设备配对" --> SHOP[采购请求与限额检查]
  SHOP -- "超额或未授权" --> STUDIO
  SHOP -- "按原单核验交付" --> FILE
  SHOP -- "受限代签" --> DELEGATE[独立受托密钥]
  SIGN -- "合约限额与手续费授权" --> ME
  DELEGATE -- "MsgExec" --> ME
  STUDIO -- "本人确认、签收或退款" --> VENUE
  VENUE -- "单任务交接" --> SELL
  SELL -- "领取和交付" --> VENUE
  VENUE -- "同一 SQLite 事务" --> CW
  STUDIO --> IV
  STUDIO -- "上架与文件订单" --> FILE
  FILE -- "单笔待签名消息" --> SIGN[本人钱包或 med]
  SIGN -- "签名后广播" --> ME
  FILE -. "RPC 与 REST 核对" .-> ME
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
| apps/studio | 文件买卖、对话生成技能、订单、我的技能和 ME 测试网查询。模拟版用本机额度，ME 版本使用本人签名或明确授权的受限代签。两类订单共用页面，分别维护状态与下载权限 | `src/server.mjs`、`src/file-skills.mjs`、`src/me-file-orders.mjs` |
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

## Agent 采购与交付

`Codex → stdio 连接器 → Studio /mcp/shop → 采购请求与设备校验 → 现有 ME 文件或按次订单 → 交易核对 → 返回交付`。详见[工具契约](mcp-flow.md#agent-采购-mcp)、[接入与复核](../development/agent-shopping.md)。

- `shop/permissions.mjs` 通过账号库校验连接，生成独立受托密钥并记录额度。`packages/exchange/delegation.mjs` 编码受限委托、核对链上剩余额度，只允许买方购买，或代卖方领取与交付。本人钱包签署首次委托与超额单。卖家服务签发的执行回执另用专门身份。
- `scripts/me-permission.mjs` 是由用户在终端启动的本地签名入口。网页仅导出公开声明。节点、链、操作类型和费用由本机实现限定，钱包签名后重建交易进行比对，在广播前持久记录哈希。该入口不向 MCP 暴露签名能力。
- `shop/requests.mjs` 用设备和 `requestId` 防重，按设备串行检查并在同一写事务中复核余额上限、记录签名哈希、超时高度和账户序号。退款与状态不明的广播都不恢复本地额度。`shop/market.mjs` 复用公开目录与订单接口，文件预检不返回正文。
- `chain-check.mjs` 和 `testnet.mjs` 对比原始交易、REST 索引、合约状态与转账事件，允许一层、单一内嵌消息的 `MsgExec`。按次还须验证回执。对同一连接的文件复用、结果翻页也重新查链。

## Studio 市场按次交易

`service.mjs` 让商品列表、订单与验收共用网页入口，按服务端保存的商品和订单类型分发。浏览器无权切换已登记的结算方式。按次商品没有文件记录。按次是默认唯一的出售方式：`scope.fileSales`（来自 `PRAXIS_FILE_SALES=1`）为假时，市场与 `shop/market.mjs` 不列文件商品，上传、文件购买和转发到 ME 由服务端返回 410。体验版示例由 `sample-calls.mjs` 以虚构卖家身份走同一条发布流程生成。

1. `call-skills.mjs` 可重新编译模板和对话包，或读取独立文字版 `SKILL.md`，在登录会话中保留十分钟的试算票据。作者逐项核对后，发布事务把公开条款写入 `venue.call_skills`，把批准的执行快照加密写入卖家的 `release`。公开条件可能包含作者的业务描述，上架前需要核对。
2. 本机模拟单复用 `venue.offers`、`venue.orders`、站内额度、A2A 交接和固定 Wasm。合约把首单许可从 1 减为 0。结构化方法只运行作者授权的分支，文字方法用隔离模型生成并检查输出。相同报价只能购买同一组条件。退款后关闭结果正文和完整回执的读取，服务仍可重放合约核对退款。
3. `me-call-orders.mjs` 把 ME 按次意向与订单保存在独立的 `venue.me_call_orders`，正文使用共享订单密钥加密。钱包签名上架入块后才公开。付款、领取、交付和结算分别由链上记录驱动。卖家执行只生成待交付的摘要与服务回执。每次向买家返回正文前都要重新查链核实交付。
4. `attestor.mjs` 将本机身份、专用 ME 服务身份分离。浏览器和后端都检查配置的实例和公钥，服务身份为版本、首个执行结果与后续用量回执签名。未启用采购或交付委托时，用户钱包逐次决定交易。历史 Skill 实例仅是只读示例。详见[操作与信任边界](../development/pay-per-use.md)。
5. [`call-packs.mjs`](../../apps/studio/src/call-packs.mjs) 在原订单交付后开放余次。服务端用 `venue.call_uses` 的订单号、请求编号和序号约束处理重试。耗时推理置于写事务外，提交时重查买家、状态、版本、重复请求与余额。每次回执引用上一份签名，首条引用链上交付回执。签收无需放弃余次，退款后禁止调用。不能依靠链上 `remaining` 重建站内余次。
6. [文字执行器](../../apps/studio/src/exchange/call-runtime.mjs) 将独立文字方法作为数据传给隔离的离线模型。发布前要求两次试运行。执行器、模型清单和沙盒策略绑定到版本，改动它们前需要保留旧版可用执行路径。独立站点启动时用固定的虚构任务检查运行环境，失败就停用文字版购买。

## Studio 文件交易与 ME 测试网

默认停用，站点设置 `PRAXIS_FILE_SALES=1` 后才接受新上架和新订单。已购文件和历史订单在停用时仍可读取与核验。`file-skills.mjs` 只按已保存的上架版本选择结算路径。原有模拟单继续走本地 Wasm。测试网的 `venue.me_listings` 和 `venue.me_orders` 保存独立草稿、版本、授权角色与已核验的区块快照，不计入 `trade.wallet()`。创建意向不授权下载。一个买家账号对同一商品只能保留一笔未退款记录，退款后复购使用新订单号。

1. `me-file-orders.mjs` 从会话确认买卖角色，从服务端保存的原始文件重新计算承诺。卖方的地址、条款、文件版本、合约地址与链 ID 固定。卖家不能替买家签收，客户端不能指定收款地址、节点或消息。实际身份与转账由链上签名验证。
2. `packages/exchange/wallet.mjs` 把同一个 `messages.mjs` 调用编码成待签名的 `med` 参数或 Direct 签名文档。浏览器 `me-sign.js` 复核网络、金额、发送者、收款方与费用，按预览重建终端命令和待签名消息，逐字节比对后才请求钱包签名。签回的消息或费用有变化时停止广播。服务端不持有本人钱包私钥。只有专用采购服务能通过单独受托密钥提交授权范围内的操作。
3. `testnet.mjs` 只读固定 ME 测试网端点，检查网络、区块新鲜度、无管理员实例、code 199 字节和配置。按合约地址、版本或买家与订单号查询交易。对照 RPC 原始交易、REST 消息和双方成功事件，校验 `transfer`、交付摘要、许可、截止时间与最终合约状态。节点提供的共识状态仍是信任边界。
4. 所有远程查询在 SQLite 事务外执行。落库前检查高度和历史交易前缀，拒绝倒退。新交易尚未被索引时保留旧快照，页面提示重查。下载前重新查链，校验文件和交付摘要。未核实付款、交付或退款时禁止通过模拟路径绕过。
5. 公开查询只需要买家地址和链上 ID。文件内容、加盐承诺的原文、本地账号与签名口令都不进入查询。清空临时交易库后仍可核对链上记录，无法单靠公开摘要重建下载授权或原文件。

## Studio 跨用户交易

A 确认发布 → B 通过市场或 MCP 搜索询价 → B 在账号会话确认本单价款与问题 → 网关调用本地 Wasm 并记录托管 → A2A 交接 → 卖方领取许可并交付 → B 查收结果并亲自签收或退款。领取以订单为边界，报价以账号与客户端为边界，发布以版本为边界。

只有发布条款在本机目录共享，原始记忆、私人工作资料、Skill 内容、判断规则、知识库、推理、任务正文和报告由链下系统管理。执行版本和订单正文使用不同的存储密钥。公开条款哈希、提供者、价格、单次许可、剩余额度、任务及结果摘要、撤销状态与收款方由合约约束。部署后提供者身份应来自网络验证的签名发送者。当前本地 DID 和模拟额度没有签名或链上效力。

### 个人 Skill 的按次执行

生成的版本由 `private-skills.mjs` 按来源、范围、内容修订和文件集复查。单独的 `skill-sale.mjs` 在当前会话签发十分钟核验票据，绑定价格、公开字段、草稿、校准、包指纹、执行器和实际试算。作者确认后，`catalog.mjs` 在发布事务内加密保存本版快照，`attestor.mjs` 为公开条款签名。私有批准不能直接当出售批准。

买方持有原报价与输入摘要，交接后 `runner.mjs` 按报价凭证读取封存快照。`skill-runtime.mjs` 校验整个文件集并调用与私有试用相同的结构化解释器，只能交付作者核对过的结果。领取、执行、签回执和提交交付共用本地事务。合约验证 Ed25519 声明并要求买家签收相同报告与回执。服务身份与钱包身份分离。详见[依据与限制](../decisions/agent-exchange.md#个人-skill-的逐版授权)。

### 已安装客户端的授权

`agent-install.mjs` 将商品、版本、买家登录会话、订单和结果摘要绑定到一次领取请求。下载物仅包含站点与商品标识、操作说明和统一客户端。买家确认时和客户端领取时都要验证订单，ME 订单每次重新查链。领取只读取已经交付的结果，不会重新执行技能或更改款项。[配对、授权时效与信任边界](../development/agent-install.md)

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
