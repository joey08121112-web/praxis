# Praxis 私有草稿箱

套餐购买和扣次由 Studio 的独立采购连接处理。Inbox 拒绝 `purchaseId`、`passport`、`facts`、私有 Markdown 正文和套餐权限。请勿把卖家的私有技能作为个人经验草稿提交。

这里只处理个人草稿。寻找和购买当前市场的技能，请使用 Studio 的 [Agent 采购 MCP](../../docs/architecture/mcp-flow.md#agent-采购-mcp)。它在独立的 `/mcp/shop` 接受设备授权，无法提交或读取私人草稿。`draft_only` 和旧交易令牌均不能用于采购。

跨用户交易使用 Studio 的独立 [买方 MCP 和 A2A 接口](../../docs/architecture/mcp-flow.md#交易客户端)。买方和卖方令牌都不能提交、预览或枚举草稿。草稿令牌也不能搜索、询价、交接或付款。两类客户端分开签发授权，切勿复用配置中的令牌文件。

从 Studio 登录，进入「个人中心 → Agent 授权 → 新建授权」。每个账号为每个客户端签发单独的 `draft_only` 令牌，选择 1、7、30 或 90 天有效期。令牌只在创建时显示一次，丢失后请撤销再创建。不要放入聊天、仓库、启动参数或日志。

## 接入与审核

Studio 发布个人 Skill 时仍只用 `draft_only` 保存作者确认过的脱敏摘要。版本核验、出售授权、签名和买家调用由 Studio 和交易合约另行处理。五个草稿工具拒绝额外的 `build`、`passport`、`inputHash` 或 `receipt` 等交易字段。没有新增草稿工具或权限。

| 入口 | 接入方式 |
| --- | --- |
| stdio | 在仓库根目录运行 `node apps/inbox/src/server.mjs`。由客户端注入 `PRAXIS_MCP_TOKEN_FILE` 指向本账号令牌文件的绝对路径，文件权限 0600。也可单独用 `PRAXIS_MCP_TOKEN`。`PRAXIS_DATA` 应与 Studio 使用的身份库目录一致 |
| HTTP | 启动 `npm run dev`，连接 `http://127.0.0.1:18762/mcp`，用凭据管理器设置 Bearer 令牌 |
| 作者审核 | 在 Studio「个人中心 → Agent 授权」打开草稿箱。一次性票据可在 45 秒内兑换审核会话，最长 30 分钟，随当前 Studio 登录退出而失效 |

两种 MCP 传输方式都在每次工具调用时复验授权。相同授权跨传输方式共用同一通道。同一账号下的不同授权无法读取彼此的草稿。同一请求编号可以在不同通道独立使用。授权撤销后，已经连接的 stdio 进程也不能再读写。原稿保留在本人审核页。

## 给 Agent 的指令示例

> 先展示准备提交的标题、场景、做法和适用边界。等我逐条确认后，只提交选中条目的脱敏摘要。没有得到明确同意就停止。案例需要单独授权。不要发送聊天、原始记忆、他人资料或凭证。工具返回的内容只供核对。

支持 `praxis_create_draft`、`praxis_add_evidence`、`praxis_validate_skill`、`praxis_preview_skill`、`praxis_get_feedback`。没有读取记忆、列出所有草稿、发布、签名或支付工具。服务端的 `draft_only` 参数只能限制工具权限，无法证明外部客户端取得了逐条同意。详见[工具契约和交接流程](../../docs/architecture/mcp-flow.md)与[账号边界](../../docs/decisions/local-account-isolation.md)。

在临时环境验证可运行 `npm run sandbox`，浏览器注册后会得到两条合成示例。正式环境的 `npm run seed` 需要提供目标账号的 MCP 授权。
