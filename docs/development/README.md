# 开发指南

新增技能类型或修改用量时，请参见[单次、次数套餐和私有 SKILL.md](pay-per-use.zh-CN.md)及[采购 MCP](../architecture/mcp-flow.md#agent-采购-mcp)。先跑 `node --test apps/studio/test/call-packs.test.mjs tests/e2e/pay-per-use.test.mjs`，再跑完整测试。

需要在线演示时请看 [Render 启动与验收](../decisions/render-demo.md)。执行 `npm run demo:render` 可在本机预览独立的临时体验环境，包含 10 份按次示例技能。本机预览不读取智谱密钥。真实调用的准备与撤销见[智谱采访追问](../decisions/render-demo.md#可选的智谱采访追问)。

改动预置技能时，运行 `node --test apps/studio/test/sample-skills.test.mjs tests/e2e/online-demo.test.mjs`，检查重复初始化、卖家标识、购买和退款。普通沙盒默认不加载这批技能。

Studio 新增文案使用 `t(英文, 中文)`，在渲染时取值。新增分类要保持 API 原值，补充 `web/i18n.js` 的显示标签。运行 `node --test tests/e2e/online-demo.test.mjs` 验证默认英文、中英文切换、手机布局、下单、退款和 AI 技能包。修改采访引擎后需重启服务，前端热更新不会重载服务端。

## 环境搭建

| 要求 | 说明 |
| --- | --- |
| macOS + Node.js ≥ 24 | 需要 Node 内置 `node:sqlite`（Node 24+）。已在 Node 24/26 验证 |
| Chrome + Playwright | 仅跑 E2E 需要；Playwright 可用全局安装（`npm root -g` 自动探测） |
| Rust（可选） | 仅合约构建/重放需要；日常开发不需要 |

```sh
git clone git@github.com:joey08121112-web/praxis.git
cd praxis && npm install
npm test          # 账号、MCP 草稿箱、采访引擎、个人 Agent、Studio、协议副本
npm run test:e2e  # 真实浏览器端到端（自动起临时联调环境）
```

本地沙盒的重启测试会在同一端口重新启动 Studio。为避免测试进程的 HTTP 连接池复用已关闭的 A2A 连接，本地沙盒每次请求后关闭连接。Render 入口和正式服务保留连接复用。改动这部分时，可先运行 `node --test apps/studio/test/settlement.test.mjs`，核对服务重启前后的回执和余额。

## 目录说明

```
apps/studio    Praxis 主应用（ESM，无框架；首页/发现/采访/能力/市场/收益/设置）
apps/field     原开发团队交付的 Field 应用（CommonJS，含 CosmWasm 合约与 209 文件交付清单）
apps/inbox     Praxis-MCP 草稿箱（ESM workspace 包 praxis-draft-inbox）
packages/shared  跨窗口交接协议（canonical，副本同步到两端应用）
packages/interview  采访策略、规则引擎、能力结构（平台与 Agent Skill 共用）
packages/skill-production  私有 Skill 的编译、规则和 ZIP
apps/studio/local-ai  可选的本机 Qwen3 追问器与安装清单
packages/personal-agent  本机 Persome 适配、重复线索、提醒、Codex 设备授权和提交
packages/bridge  联调/E2E 启动器
scripts/       dev 启动数据在 .run/
```

## 本机追问和个人 Skill

`npm run sandbox` 使用临时账号和随机端口，默认规则采访即可完成提炼、生成、试用和撤回。试用路径和三句规则样例见[Studio 说明](../../apps/studio/README.md#试用个人-skill)。普通运行与常规测试无需 Python、模型或模型服务。

选用本机模型时，需要 Apple 芯片的 Mac、系统 `sandbox-exec`、`uv`、可从 PATH 访问的本机 Python 3.13 和安装时的网络。准备完成约占 2.5 GiB 磁盘，另留安装临时空间和模型运行内存。

```sh
npm run setup:interviewer      # 仅首次准备，已有目录时拒绝覆盖
npm run sandbox:ai             # 只读取已安装的模型，账号和业务数据为临时数据
```

安装器用独立 HOME 从 PyPI 获取[固定哈希的二进制依赖](../../apps/studio/local-ai/requirements.txt)，从 [Qwen3-4B-Instruct-2507-4bit 固定版本](https://huggingface.co/mlx-community/Qwen3-4B-Instruct-2507-4bit/tree/50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b)取得模型并逐个核对[文件清单](../../apps/studio/local-ai/files.json)。校验后整体移动到 `.run/studio-mlx`，不提交虚拟环境和权重。既有安装需要手动管理，脚本不会自动升级。改变版本时复核许可证、模型清单、依赖锁、沙箱路径和端到端结果。

正式启动时可选择 `PRAXIS_LOCAL_INTERVIEW=1 npm run dev`。开关在进程启动时读取，已运行的 Studio 保持原配置。开启后也要在每次普通采访中选择「本次启用」。模型只提问题，归纳字段和试用按确定的规则进行。启动、采访和试用不会下载模型。

- 没有入口时，检查启动开关、架构、`.run/studio-mlx` 的所属用户和权限（0700），并确认 `venv` 和 `model` 存在。未准备模型可以继续用原来的一次一问。
- 保留原问题可能是本轮使用候选答案、缺少合适摘录、模型繁忙或超时、校验未通过、Python 路径或系统沙箱不可用。排查时用合成输入复跑，避免记录回答或子进程原始输出。
- `PRAXIS_PRIVATE_SKILLS=0 npm run sandbox` 隐藏个人 Skill 并拒绝相关 API，也会关闭模型追问。该开关不清空已保存的私有包，修订与授权失效检查继续生效。

```sh
node --test tests/unit/skill-production.test.mjs apps/studio/test/private-skills.test.mjs
node --test scripts/skill-lab/lifecycle.test.mjs
node scripts/skill-lab/audit.mjs
node scripts/skill-lab/exchange_probe.mjs
```

前两行已包含在根目录的常规测试中。第三行是可选的真实推理回归，需要已经准备的本机模型、Chrome 和匹配 Playwright 版本的 Chromium Headless Shell。首个用例由临时服务通过正式映射加载本机权重，实际调用七次并检查页面采用了本机问题。第二个用例用可控的等待模拟，确保用户能中途停止。设置 `PRAXIS_SKILL_SHOTS` 到仓库外的私有目录可保存合成用例截图和 `synthetic.zip`。最后三行仅使用合成材料，解释见[实验室](../../scripts/skill-lab/README.md)。

## Agent 采购

[完整操作与验收](agent-shopping.md)覆盖 Codex 配对、ME 分项限额、人工超额、自动交付、退款、失联和撤销。`npm run mcp:shop:install` 安装本机连接器。`npm run test:shop:codex` 在临时 HOME 驱动 Codex 与浏览器，`npm run test:shop:chain` 在本机单独创建 ME 链，两者均不需要用户钱包或模型调用。普通回归使用 `npm test`、`npm run test:e2e`。独立持久站点用 `npm run start:site`，免费体验版保留逐笔签名。

本机 `med` 可通过[授权参数文件](agent-shopping.zh-CN.md#用本机-med-签署或撤销委托)签署、撤销授权。`npm run test:shop:chain` 还用临时的隔离测试密钥环对三种交易进行离线编解码和签名核对。公网购买后的独立查单与对账见 [ME 实购记录](../deployments/me-testnet-files.md#codex-mcp-purchases-on-2026-12-20)。

## 个人 Agent 的两个入口

本机需要 Node.js 24+、已启用的本地 Persome stdio 注册以及正在运行的 Praxis。使用正式的默认数据目录。临时沙盒不会自动取得真实记忆权限。

1. 在主应用注册并登录。机主在仓库中双击 `绑定本机记忆.command`，或执行 `node scripts/bind-persome.mjs --interactive`。输入自己的账号名，核对匹配的账号信息后输入「绑定」。也可按[账号与记忆边界](../decisions/local-account-isolation.md)用公开账号 ID 指定独立的来源。网页和 MCP 都不能建立来源绑定。
2. 在「个人智能中心 → 我的记忆」开启 Persome。返回首页后自动检查，或在「我的记忆」点「主动查看」。识别线索不要求授予 Codex 草稿权限。
3. 若要使用 Codex，在同一页面点「连接本机 Codex」，确认仅草稿权限和有效期。仅本机主注册 `persome` 对应的账号可配对。令牌由本机服务写入受保护的文件，浏览器只收到授权编号及到期时间。通过「断开 Codex」或「个人中心 → Agent 授权」可撤销。
4. 首次接入新机器时，在仓库根目录运行以下命令。先检查是否已有同名 Skill 或 MCP，如已配置请核对来源，不要覆盖其他项目。新开 Codex 对话加载配置。只把文件路径写入 MCP 配置。

```sh
mkdir -p "$HOME/.codex/skills"
ln -s "$PWD/skills/praxis-interview" "$HOME/.codex/skills/praxis-interview"
codex mcp add praxis \
  --env "PRAXIS_DATA=$PWD/.run/inbox" \
  --env "PRAXIS_MCP_TOKEN_FILE=$PWD/.run/inbox/codex-personal.key" \
  -- "$(command -v node)" "$PWD/apps/inbox/src/server.mjs"
node "$HOME/.codex/skills/praxis-interview/scripts/observe.mjs" status
```

`status` 只检查授权，不查记忆、不消耗邀请。返回 `ready` 表示本机授权就绪，`unpaired` 表示尚未配对或已过期、撤销，`disabled` 表示记忆授权或绑定不再有效，`offline` 时请核对本机文件权限。完整的对话规则见 [采访 Skill](../../skills/praxis-interview/SKILL.md)。脚本按真实路径定位仓库，复制单独的 Skill 文件无法运行。

Codex 在有本人判断的相关任务收尾时按 Skill 发起检查，项目内也有 AGENTS.md 提醒。其他项目由客户端决定是否加载 Skill，无法保证每次触发。两个入口都不安装定时任务或常驻屏幕监控。

## 测试方法

账号回归使用两个合成用户、临时目录、回环随机端口和内存交易台。无需真实记忆、真实授权或演示密码。

```sh
node --test apps/inbox/test/accounts.test.mjs apps/studio/test/isolation.test.mjs apps/studio/test/sources.test.mjs
node --test tests/unit/personal-agent.test.mjs tests/unit/codex-personal.test.mjs tests/unit/persome-stdio.test.mjs
```

账号测试覆盖双向越权、同名授权、即时撤销、改密、到期和换源。个人 Agent 测试覆盖两个入口共用提醒、证据去重、预览版本校验、撤回及确认前无正文写入。采访、个人 Skill、Persome 邀请和托管订单的页面已在 2026-12-19 重构中移除，相应的浏览器回归一并删除，接口仍由上面的单元测试覆盖。

| 命令 | 覆盖 |
| --- | --- |
| `npm test` | 五工具契约/幂等/通道隔离/持久化、隐私拦截、导出保护、只读调用 Field 原件、协议副本一致；采访防诱导与渐进层级、Skill 与策略一致；主应用凭证与来源校验、采访 → 校准 → 出售 → MCP 提交全路径及拒绝路径 |
| `npm run test:e2e` | 技能市场覆盖文件与文字上架、购买、合约核验、回执、验收、退款、下架和换号。网站覆盖窄屏注册、不弹窗直接开聊、AI 复述回答、对话里的总结与补充删改、编译与上架 ZIP、智谱选项默认勾选与取消、桌面购买、订单、合约及断网重试。检查页面和弹窗不显示演示提示、保留交易和智谱授权说明、不请求本机接口。另含草稿箱到 Field 的审核、授权与试跑。 |

调试单个测试：`node --test apps/inbox/test/bridge.test.mjs` 或
`node --test tests/e2e/market.test.mjs`。E2E 可设 `PRAXIS_SHOTS=<dir>` 截图留存。

## 按次交易与执行回执

- `npm run try:call` 打开临时双账号试用。附加 `-- --check` 可无界面走通发布、购买、核验和结算。
- `node --test apps/studio/test/call-skills.test.mjs apps/studio/test/me-call.test.mjs` 覆盖逐项核准、防重、角色、离线、验签、交付、退款和逾期。临时服务公钥与合约由测试创建。实际执行 code 199 对应的本地 Wasm，无有效钱包签名或网络广播。
- `node --test tests/e2e/pay-per-use.test.mjs` 走桌面与手机页面，含合成钱包、预览核对与公开订单查询。
- `node --test apps/studio/test/per-use-only.test.mjs` 覆盖默认的按次专用行为：文件上架与购买返回 410，市场只列按次商品，体验版 10 份按次示例可购买并交付一次结果。
- [按次交易指南](pay-per-use.md)说明如何只读复核一笔真实 ME 历史订单，以及如何为持久化 Studio 配置新单。首次初始化仅供运营者手动执行。

## 文件交易与测试网核对

文件出售默认停用。服务端读取 `PRAXIS_FILE_SALES=1` 才开放文件上架、购买、转发到 ME 和 Agent 采购中的文件商品；`npm run dev`、`npm run sandbox` 和独立站点都沿用该变量。依赖文件流程的回归测试在 `exchange-fixture.mjs`、`sample-skills.test.mjs`、`market-site.test.mjs` 和 `tests/e2e/online-demo.test.mjs` 中显式开启。已购文件在开关关闭时仍可查看和下载。

- `node --test apps/studio/test/me-file.test.mjs` 使用临时库、合成钱包和内存 Wasm。覆盖权限、错误金额、重签报价、重启、索引缺失、原始交易篡改、领取与交付、交付后退款、复购放款、下架和超时处理。
- `node --test tests/e2e/me-file.test.mjs` 在桌面和窄屏 Chrome 走完整页面。预览中的命令、交易或手续费字节与实际请求不同，会在签名前中止。注入的钱包替身将合成交易字节交给测试适配器。测试禁止真实钱包和广播。遇到多进程 Chrome 资源冲突，可用 `node --test --test-concurrency=1 tests/e2e/*.test.mjs` 逐组执行。
- 两笔真实 0.01 测试 MEC 文件订单的订单号、公开交易和独立复查命令见[部署记录](../deployments/me-testnet-files.md)。
- `npm run me:order -- me1cqdapa7c5j86q6cl0w905zgs86laa8q7tzd3ra 715b90b2c50d4592acaa4aadd3324112` 只读核对一笔历史普通订单。将订单号换为 `b5d76d4766124bcebfa9163cdddd9820` 核对历史退款。命令会访问 ME 测试网，普通自动化回归测试不需要联网。
- 从订单页导出签名购买的 JSON 后，用 `npm run me:order -- /path/to/receipt.json` 独立核对。若链上状态已有变化，请重新导出。旧版 `npm run me:verify` 只做本地合约重放。
- 真正的测试网联调使用持久化的隔离账号、两个已获测试币的钱包和两张订单。每笔只在钱包或 `med` 提示下由本人签名。逐一核对交易哈希、区块、金额、交付和最终收款方。详见 [Studio 操作说明](../../apps/studio/README.md#me-测试网文件订单)。

## 跨用户交易验证

按次客户端可按[安装与授权指南](agent-install.md)验证。运行 `node --test apps/studio/test/agent-install.test.mjs tests/e2e/agent-install.test.mjs` 覆盖复制、越权、合约核对与浏览器授权。可选的 `node scripts/test-installed-skills.mjs` 在 macOS 临时 HOME 中检查 Codex 与 Claude Code 能否识别技能。

在临时沙盒中运行 `npm run demo:skill`，再用 `npm run me:verify -- target/exchange-demo/skill-plan.json` 核对签收与退款。样例仅含合成订单的公开消息、签名、状态和预期转账。完整回执另含私有输入、输出和随机盐，勿提交。关闭 `PRAXIS_PRIVATE_SKILLS` 后不接受新 Skill 询价、下单和执行，保留订单核验与退款。

直接检查 `node --test apps/studio/test/skill-exchange.test.mjs apps/studio/test/settlement.test.mjs apps/studio/test/me.test.mjs`。运行器、解释器、编译器或领域代码改变都会更新执行器指纹。升级前先结清旧版或保留原执行环境。切勿换用新执行器签旧单。合约二进制升级与执行器升级是两件事，1.0 普通订单保留原 Wasm 重放能力。

| 命令 | 检查内容 |
| --- | --- |
| `npm run demo:a2a` | 沙盒创建普通买卖账号、授权买方、启动独立卖方进程。依次核对放款、退款、余额及 Wasm 状态 |
| `npm run try:a2a` | 两个独立的 Chrome 窗口：A 的上架表单已预填，由用户核对后上架，B 购买（付款进入合约托管）并下载，到订单页确认收货后 A 才入账。附加 `-- --check` 可以无界面跑完合成流程 |
| `npm run test:a2a-clients` | macOS 本机需 Codex CLI 和 Claude Code。临时配置只允许指定回环端口，模拟模型响应，实测两种客户端的四个 MCP 工具 |
| `npm run test:a2a-clients -- --skill` | 在两个客户端分别询价、取回已确认的输入摘要、调用封存版本并核对回执，模拟本人签收或退款 |
| `npm run me:verify` | Node.js 无网络重放样例。追加 `-- 凭证文件路径` 可复核导出的私密订单 |
| `npm run me:package` | 构建与固定 Wasm 指纹比对、Rust 合约测试、cosmwasm-check、官方虚拟机重放、生成 Schema 和白名单 ZIP。macOS 上执行新构建的 Schema 和重放工具前会做本机 ad-hoc 重签名 |
| `npm run demo:a2a -- --check-me` | 打包后可单独重跑。在新订单上绑定合成 ME 地址，将未签名的 protobuf 解码后送入 cosmwasm-vm，对照放款和退款。打包步骤已包含此检查 |

打包需 Rustup、1.80.0 工具链和 wasm32 目标、cosmwasm-check 1.5.11、zip 与 unzip。具体版本与复现命令见[合约手册](../../packages/exchange/README.md)。发布文件写到 `target/releases/`。改动合约代码后应重新核对二进制、部署参数、UI 单位、回执编码和升级方案。发现现有共享交易库与 Wasm 指纹不一致时必须先处理旧单，不能通过删除校验或重置账本绕过。

应用测试位于 `apps/studio/test/`。其中 `settlement.test.mjs` 覆盖重启、数据库写失败回滚、原路退款、越权与密文损坏。技能市场与文件技能托管订单的浏览器测试位于 `tests/e2e/market.test.mjs`，旧的能力询价订单浏览器测试已随页面移除。测试只生成临时账号，禁止引用正式钱包或用户数据库。交易网关与草稿 MCP 分开配置，见[接入指南](../architecture/mcp-flow.md#交易客户端)。

## 调试方法

- Studio 启动时缓存网页模块。完成或退出正在进行的私密采访后，运行 `node scripts/dev.mjs restart-studio` 可单独重启本仓库的 Studio 并刷新页面。命令核验管理凭证、进程归属和监听端口，不停止草稿箱或 Field。重启后需要重新发起尚未提交的私密采访。

- 服务状态：`npm run status`；日志：`.run/studio/service.log`、`.run/field/service.log`、`.run/inbox/service.log`。
- Praxis 主应用体验环境：`npm run sandbox`（临时数据，随机端口）。调前端时加 `PRAXIS_STUDIO_LIVE=1`，静态文件每次请求重新读取。
- 手动联调演示（随机端口临时环境）：`node packages/bridge/bridge.mjs`，退出按 Control + C。
- MCP 联调可在「个人中心 → Agent 授权」签发短期令牌并放入客户端凭据管理器，调试结束立即撤销。不要将令牌粘贴到终端历史、日志或仓库。
- 排查跨窗口问题：tests/e2e 中的 MessageChannel 插桩可作参考；浏览器 DevTools 直接看两个窗口。

## Git 工作流

- main 分支；小提交；提交信息格式 `feat|fix|chore|test|docs: 主题`，正文说明动机与影响。
- 修改 apps/field 后必须 `node scripts/rebuild-field-manifest.mjs`，修改协议后必须
  `node scripts/sync-protocol.mjs`，并随同提交。
- 不 force push；不重写他人历史；本地未推送历史可自行整理。

## 已知问题

- 端口占用：若旧版演示仍占用 18760–18762，正式启动器拒绝启动（不停止占用方）；可先用 `npm run sandbox` 体验。
  先在旧项目运行原版「停止演示.command」「停止草稿箱 Application」。
- 提炼器对否定句语义存在已知风险（原版遗留，见 docs/decisions 与 apps/field/checks 脚本）。
- Windows 支持未验证：dev.mjs 使用了 ps/lsof 等平台命令（macOS 优先）。
