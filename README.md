# Praxis · Personal Intelligence Economy

**Praxis Studio 首次打开默认显示英文。** 登录卡片和顶栏的地球按钮可切换到「中文」或「English」，浏览器会记住选择。下文使用中文界面名称。

[Render 在线体验版](docs/decisions/render-demo.md)使用独立的服务器临时数据和模拟结算。仅限虚构资料，服务重启后账号和订单会清空。首页预置 12 份带「示例」标识的技能（虚构卖家、项目自写内容），可以直接体验购买和退款。体验版可配置[智谱 GLM-5.3-Flash 对话](docs/decisions/render-demo.md#可选的智谱采访追问)。配置后，AI 对话的输入框下方默认勾选「用智谱 AI 让对话更自然」并写明发送内容：每轮将上一条回答的前 300 字和本轮目标发送给智谱，访客可随时取消勾选，改为按规则提问。下文的本机数据和记忆说明适用于本地版。

让每个人通过长期积累形成的经验、判断能力、知识和决策方法，能够被 AI 提炼、验证、授权、交易和复用，最终形成个人智能经济网络。

> 面向国际比赛的英文简介：让一个人反复用过、验证过的判断方法，可以被另一个人按次使用。
> 个人经验 → Personal AI Agent（MCP）→ 经验草稿箱 → 本人审核授权 → Skill 提炼 → 试跑验证 → 市场与订单 → Meta Earth 链上托管结算 → 使用反馈与持续进化。

**当前界面以售卖为中心**（2026-12-19 重构，见[决策记录](docs/decisions/skill-market.md)）：首页是技能市场，展示卖家上架的技能；卖家在「我的技能」上传 PDF、Markdown 等文件或直接写下经验并定价；买家付款进入 Praxis 按次交易合约托管（与 ME 测试网 code 199 同一份 Wasm），文件立即交付，买家 24 小时内确认收货或全额退款，期满自动结算给卖家。经验说不清时，可在「我的技能」点「和 AI 对话生成技能」：AI 一次问一个问题，聊完后作者逐项确认适用场景、关键信号、决策逻辑和例外，再由技能编译器生成 Agent Skill 技能包（ZIP）上架。

## 已实现功能（2026-12-19）

| 模块 | 状态 | 说明 |
| --- | --- | --- |
| Praxis 主应用（apps/studio） | ✅ 已实现 | 技能市场（首页、技能详情、卖家主页）、订单（托管状态、合约记录、核验与回执）、我的技能（上架、在售、已购），以及顶栏可进入的 ME 测试网合约记录页。见 [apps/studio](apps/studio/README.md) |
| 文件技能买卖 | ✅ 本机已打通 | 卖家上传任意文件（≤ 5 MB）或直接写 Markdown，选分类并定价；上架即用托管合约登记版本（publish）；买家用本机额度购买时依次执行 buy → claim → deliver，付款锁在合约里、文件指纹作为交付摘要登记。买家确认收货（accept）放款，24 小时内可退款（refund），期满自动结算（release）。订单页可本机重放合约、导出回执用 `npm run me:verify` 离线核对 |
| 本机账号与数据隔离 | ✅ 已实现 | 注册、登录、退出、改密。每个账号拥有自己的 Personal Agent、记忆笔记、经验、采访、草稿、订单及可撤销的 MCP 授权 |
| 跨用户托管订单（能力询价） | 后端保留，界面已移除 | 旧的「能力」询价、托管、交付、签收或退款。接口、合约与 `npm run demo:a2a` 仍可用。文件技能订单走同一份合约，见上一行 |
| 买方 MCP 与 A2A 1.0 | ✅ 客户端实测 | Codex、Claude Code 均能搜索、询价、交接和查收。卖方可用独立进程、外部 Agent 或本人交付，资金操作只在 Studio 本人会话中进行 |
| 能力凭证与 ME 结算 | ✅ 合约已部署到 ME 测试网 | code 199，链上跑通普通订单的签收和退款，以及一笔带服务证书和执行回执的 Skill 订单（命令行由本人签名）。Studio 应用内订单（包括文件技能订单）在本机执行同一份 Wasm，尚未直接广播；界面顶栏「ME 测试网合约」页列出 code 199、两个实例地址和 9 笔测试网交易。[普通订单记录](docs/deployments/me-testnet.md) · [Skill 订单记录](docs/deployments/me-testnet-skill.md) · [本轮设计与证据](docs/decisions/agent-exchange.md) · [部署与离线核验手册](packages/exchange/README.md) |
| 评审 | ⛔ 未开放 | 评审需要资格认证，认证暂未开放；交易台保留原评审流程用于链上托管验证演示 |
| 和 AI 对话生成技能（packages/interview） | ✅ 已实现 | 「我的技能」第二层入口：不弹窗，直接进入对话。AI 一次问一个问题，先复述你刚说的话并说明记在哪一项，再按规则引导到下一个环节（Render 体验版可用智谱写出整句回应）。结束后 AI 在对话里复述它的理解，缺少的必填项逐个追问，作者在对话里补充、改写或删掉条目，没有表单。确认后由仓颉式编译器（`packages/skill-production`，市场编译器 `praxis-market/1`）生成 SKILL.md 与 `references/criteria.json` 的 ZIP 包，编译摘要写入上架版本的合约承诺，之后走托管合约售卖。原来的能力确认与校准页面仍未恢复 |
| 个人 Skill | 后端保留，界面已移除 | 支持退货复核、外观质检、二选一和步骤提示。作者逐版核验并授权，执行服务签回执。未独立评测 |
| 能力校准与授权 | 后端保留，界面已移除 | 候选 → 已确认 → 校准中 → 已验证 → 已发布；出售前经 MCP 提交到草稿箱 |
| Personal Agent 采访 Skill | ✅ 已实现 | `skills/praxis-interview/SKILL.md`，与平台采访共用同一份策略（测试保证一致） |
| 记忆观察 | 后端保留，界面已移除 | 支持独立的本机 Persome 记忆来源。未绑定时可用本人录入的笔记和标有「示例」的发现卡 |
| MCP 草稿箱（apps/inbox） | ✅ 已实现 | 五个 MCP 工具（创建草稿/补充案例/校验/预览/反馈），stdio 与 Streamable HTTP 双通道，SQLite 持久化 |
| 作者审核（草稿箱网页） | ✅ 已实现 | 草稿核对、逐条确认、案例补充、导出 .md、意见分享、删除 |
| 跨窗口交接（packages/shared） | ✅ 已实现 | 草稿箱「送到 Field 试跑」→ Field 作者页「接收草稿箱的四句」，一次性编号 + MessageChannel |
| 经验提炼（apps/field） | ✅ 已实现 | 逐句授权（选择原句）、本地提炼、规则确认、试跑验证 |
| Field 技能市场与订单 | ✅ 已实现 | 搜索询价、托管下单、独立执行、复验、签收放款 / 拒收退款（模拟 umec 结算） |
| Field 智能合约 | ✅ 已实现（模拟） | CosmWasm 托管合约源码 + 本地宿主重放；测试网只读核对 |
| 登记与评审 | ✅ 已实现 | Skill 版本登记、独立评审、来源修订与重复来源检查 |
| 正式集成 | ✅ 已实现 | MCP 提交 → 审核发送 → Field 接收 → 提炼试跑，全程不需手动传文件 |

## ME 测试网运行记录（2026-12-19）

按次交易合约 v1.2.0 已部署到 Meta Earth 测试网 `mechain_400-1`。同一份代码创建了两个相互独立的实例，共完成三笔真实链上订单。内容为合成示例，资金为无实际价值的测试 MEC。所有交易都由本人用 `med` 命令行签名。

| 项目 | 链上值 |
| --- | --- |
| 合约代码 | code `199`，校验和 `7fd72f02…5d7c`，与 `packages/exchange/artifacts/SHA256SUMS` 一致 |
| 普通订单实例 | `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt`（初始化 `{}`，无管理员，不可升级） |
| 普通订单一 | 发布 → 购买托管 0.35 MEC → 领取 → 交付 → 签收放款给作者，终态 `completed`。签收交易 `C4007016…F9BBE2` |
| 普通订单二 | 购买托管 0.35 MEC → 全额退款给买家，终态 `refunded`。退款交易 `9233D198…F901` |
| Skill 订单实例 | `me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a`（固定执行服务 Ed25519 公钥 `RzWo…i+w=`，无管理员，不可升级） |
| Skill 订单 | 发布（带 build、validation、executor 三项承诺和服务证书）→ 购买托管 0.01 MEC → 领取 → 链下执行 Skill → 交付（带服务回执）→ 签收放款给作者，终态 `completed`。证书和回执均由合约按固定公钥验签。签收交易 `66ED0BF9…FBDF96` |

普通订单的 10 笔交易见 [docs/deployments/me-testnet.md](docs/deployments/me-testnet.md)，Skill 订单的实例化、5 笔调用和验签复核脚本见 [docs/deployments/me-testnet-skill.md](docs/deployments/me-testnet-skill.md)。Skill 实例上另有一笔早期测试单仍在托管 0.01 MEC，未计入成交，原因见该记录。

合约核验托管、版本、单次许可、交付承诺、服务签名、放款和退款。它只能证明受信执行服务签过名，不证明 Skill 质量，也观察不到链下执行。

## 技术栈

- **运行时**：Node.js ≥ 24（依赖内置 `node:sqlite`，无需原生编译）
- **Field 应用**：无框架纯 Node + 原生浏览器端 JS（CommonJS）
- **MCP**：`@modelcontextprotocol/sdk` + `zod`（ESM）
- **存储**使用 SQLite。Studio 加密订单正文和卖方发布快照，Inbox 草稿为明文，Field 独立加密存储。
- **合约**使用 Rust 和 CosmWasm。Studio 的按次合约在 `packages/exchange/contract/`，Field 模板合约在 `apps/field/contract/`。
- **测试**：`node:test` + Playwright（真实 Chrome）

## 使用技能市场

运行 `npm run sandbox`（临时数据，退出即删除）或 `npm run dev`，打开终端打印的地址并注册账号。

1. **卖技能**：点「上架技能」，填名称、简介、分类和价格（0.01–10.00 测试 MEC）。内容二选一：拖入或选择文件（PDF、Markdown、TXT、Word 等，最大 5 MB），或切到「直接写」用 Markdown 写下经验（保存为 `.md`）。
2. **买技能**：首页按分类筛选、按热门/最新/价格排序或搜索，点卡片进入详情，「立即购买」后自动下载。点卖家名字进入卖家主页查看 TA 的全部技能。
3. **我的技能**：查看可用余额、累计收入、在售技能的销量，下载或下架；「我买到的」可随时再次下载。

想用两个窗口体验一买一卖：双击 [试用双账号交易.command](试用双账号交易.command) 或运行 `npm run try:a2a`（需要 Chrome 和 Playwright）。账号 A 的上架表单已预填，核对后上架，再到账号 B 的窗口购买。附加 `-- --check` 可无界面自动跑完。

均为模拟结算（本机演示额度 10.00 测试 MEC），不涉及真实资金。

### 已从界面移除的功能

采访后的能力确认页、能力校准、个人 Skill 试用与逐版出售、旧的能力询价订单、Persome 邀请、Codex 连接、Agent 授权和隐私设置的页面已删除。对应的服务端接口、数据和测试仍保留，已有数据不受影响。无需浏览器的演示仍可运行：`npm run demo:a2a`（一笔放款、一笔退款）、`npm run demo:skill`（Skill 版本差异），用 `npm run me:verify -- <plan.json>` 重放。买方 MCP 与 A2A 接入见[交易客户端](docs/architecture/mcp-flow.md#交易客户端)，但询价返回的确认链接所指的页面已不存在。

## 快速启动（macOS）

```sh
npm install      # 安装依赖并同步协议副本
npm run dev      # 启动 Praxis(18760) + 交易台 Field(18761) + 草稿箱(18762)，并打开 Praxis
npm run seed     # 可选，先配置本账号的 MCP 授权，再提交两份虚构草稿
npm run stop     # 停止三个服务（数据保留）
npm run status   # 查看运行状态
npm run sandbox  # 一次性体验环境：临时目录 + 随机端口，退出即删除，可与旧版演示并存
```

打开 [本机 Praxis](http://127.0.0.1:18760/) 后点「注册新账号」。账号名 3–32 位，密码 12–128 位。登录后直接进入技能市场。
旧版无归属的数据库保留原处，注册不会认领旧数据。每次登录最长 8 小时。改密会结束该账号所有会话并撤销其 MCP 授权。

首次 `npm run dev` 还会为独立的 Field 交易台创建四个演示角色（buyer/author/reviewer/witness），
初始密码在 `.run/field-accounts.txt`。若 18760–18762 端口被旧版演示占用，
启动器会拒绝启动并提示，不会停止占用方；请先在旧项目目录运行原版
「停止演示.command」「停止草稿箱.command」，再运行 `npm run dev`。

**原有流程（报名超时模板）**：`npm run seed` → 草稿箱选「报名超时后，怎样避免重复占位？」→
勾选确认 → 「送到 Field 试跑」→ 新窗口用 `author` 登录（密码见
`.run/field-accounts.txt`）→ 「接收草稿箱的四句」→ 「选择原句」逐句勾选 →
「本地提炼」→ 「确认规则并试跑」。到此为止不涉及任何付费、登记或链上操作。

## MCP 接入

买方和卖方使用独立的「交易 Agent 授权」，可按客户端或发布版本撤销。配置见[交易客户端](docs/architecture/mcp-flow.md#交易客户端)。以下说明适用于个人草稿工具。

每个客户端需要单独的授权，载明期限、仅可写入脱敏草稿及核对该授权提交的内容。授权接口 `POST /api/mcp/grants` 仍在，但创建授权的页面已随重构移除，目前需要直接调用接口。
令牌仅显示一次，可放进当前系统用户独占的 0600 文件。旧版共享凭证及 `PRAXIS_CHANNEL` 已失效。
本机 Agent 可用以下 stdio 配置。

```json
{
  "praxis": {
    "command": "node",
    "args": ["<仓库路径>/apps/inbox/src/server.mjs"],
    "env": { "PRAXIS_DATA": "<仓库路径>/.run/inbox", "PRAXIS_MCP_TOKEN_FILE": "<该客户端私有文件的绝对路径>" }
  }
}
```

- `PRAXIS_DATA` 必须与 `npm run dev` 的数据目录一致，草稿才会出现在草稿箱。
- HTTP 方式：`npm run dev` 后连接 `http://127.0.0.1:18762/mcp`，请求头
  `Authorization: Bearer <该客户端的独立令牌>`。请使用客户端的安全凭据设置。
- 连接 Persome 需先由本机管理员将独立记忆目录绑定到账号 ID，再由本人开启。操作步骤见[账号与记忆边界](docs/decisions/local-account-isolation.md)。
- 工具契约见 [docs/architecture/mcp-flow.md](docs/architecture/mcp-flow.md)。
- 给已接入 Agent 的提示词示例见 `apps/inbox/README.md`。

## 当前限制

- 文件技能订单的托管在本机执行合约，使用测试额度，没有广播到链上。合约只核验托管、版本、单次许可、交付摘要（文件指纹）、放款和退款，不评判文件质量。文件在付款后立即交付，退款后买家不能再从 Praxis 下载，但已下载的副本无法收回。文件以明文存于本机交易库，内容不做审核或格式校验。
- 卖家主页地址使用账号名，账号名会公开显示给其他账号。

- 同一可信主机上的本机多账号。仅监听回环地址。个人工作库和草稿库没有整体加密，同一系统用户可接触数据库和本地密钥，不应直接向公网开放。
- Field 和 Studio 独立登录。跨窗口交接无法证明两边账号属于同一个人，发送前请核对交易台账号。
- 仅「报名写入超时」模板支持提炼试跑；通用经验停留在草稿箱（见 Roadmap）。
- 应用内仍是模拟结算：Studio 和 Field 的市场订单使用本机额度，应用尚未连接钱包。链上订单目前由本人用 `med` 命令行签名完成（见 [ME 测试网运行记录](docs/deployments/me-testnet.md)）。
- 付费模型（百炼）与链上签名都不会被自动触发；正式启动器不传递相关密钥。
- 提炼器对否定句语义有已知风险，四句白名单只保护草稿箱导入的内容。
- 本机模型仅参与普通采访中的部分追问。超时、忙碌或校验失败会保留规则问题。经验提炼按回答所在环节整理，生成和试用不依赖模型。语义、适用范围和敏感信息仍需本人检查。
- 带「示例」标记的发现卡与真实 Persome 邀请分开。后者只依据近期工作和学习摘要，可能遗漏或误判，需要本人纠正。示例标识与其他账号的实际下单记录分开。
- Studio 共享订单在本机执行与测试网 code 199 相同的 Wasm，使用本机额度与本机 DID，应用本身不签名、不广播。Field 继续使用独立模板和登录。
- 评审资格认证未开放。自动交付按作者单独批准的文字规则匹配，可能误解语义。交付后买家可在 24 小时验收期限内拒收退款，作者仍有被读后拒付的风险。期满未处理时托管结算给作者（合约 1.2，见[验收期满结算](docs/decisions/agent-exchange.md#为什么验收期满后结算给作者12)）。

## 开发路线图（Roadmap）

当前报名超时场景只是第一个验证案例。以下按优先级记录（详细见 [重构设计第 11 节](docs/product/redesign-v2.md)）：

1. **独立评测**。私有试用已接通。下一步分离本人一致性和独立评测，覆盖目标宿主、反例、错误触发和逐题退步，见[阶段计划](docs/architecture/skill-production.md#实施顺序与验收)。
2. **采访质量**。收集获准的盲测材料，比较本机模型与规则提问的相关性、诱导性和耗时。
3. **辅助采购**。在现有买方 MCP 上增加多家报价比较、质量评估和组织预算规则。
4. **Skill 使用反馈与持续进化**——把试跑与真实使用结果回流为版本修订证据。
5. **扩展个人记忆来源**——已支持本机 Persome，后续可扩展其他经授权的摘要来源。
6. **多用户云端部署**——HTTPS 服务、来源身份校验、独立用户授权与撤销机制。
7. **Meta Earth 链上结算接入应用**。合约部署与命令行签收、退款已在测试网完成（2026-12-19）。下一步让 Studio 订单经本人钱包签名直接上链，再补审计、钱包身份确认和手续费上限。

文档：[架构](docs/architecture/README.md) · [开发](docs/development/README.md) ·
[决策记录](docs/decisions/README.md) · [协作规范](AGENTS.md)
