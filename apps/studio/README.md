# Praxis Studio（apps/studio）

Praxis 的主应用，也是普通用户的唯一入口。六个板块：

| 板块 | 子页面 |
| --- | --- |
| 首页 | 我的个人 Agent · 今日动态 · 能力推荐 |
| 个人智能中心 | 我的记忆 · 我的经验 · 能力提炼（**AI 采访**） · 能力校准 |
| 能力市场 | 发现能力 · 搜索能力 · 购买能力 |
| 我的能力 | 创建能力 · 个人 Skill · 已发布能力 · 版本管理 · 授权管理 |
| 订单中心 | 我购买的 · 我出售的 |
| 个人中心 | 我的钱包 · 我的收益 · Agent 授权 · 隐私设置 · 评审认证（未开放） |

**一个账号既能买也能卖**（`src/trade.mjs`）。评审需要资格认证，认证暂未开放，界面显示「未开放」。
设计依据见 [docs/product/redesign-v2.md](../../docs/product/redesign-v2.md)。

- 本机多账号，只监听 `127.0.0.1:18760`。每个账号独享 `.run/studio/users/<账号ID>/studio.sqlite`。另见[账号和记忆边界](../../docs/decisions/local-account-isolation.md)。
- 无框架、无构建：服务端 Node ESM，前端原生 ES modules，严格 CSP（`script-src 'self'`，不内联脚本）。
- 采访策略、能力结构和质量校验来自共享包 [`packages/interview`](../../packages/interview)，
  与 Personal Agent 使用的 [`skills/praxis-interview/SKILL.md`](../../skills/praxis-interview/SKILL.md) 是同一套规则。
- 默认用规则提问。可在 Apple 芯片 Mac 选择本机 Qwen3，针对上条本人回答追问。模型没有工具权限，不能改写回答、生成批准、校准结果或市场订单。

## 运行

```sh
npm run dev       # 与交易台、草稿箱一起启动，并打开 Praxis
npm run try:a2a   # 两个临时账号，双窗口体验询价、确认、交接和收款
npm run demo:a2a  # 无需浏览器，自动跑一笔放款、一笔退款
npm run sandbox   # 一次性体验环境：临时目录 + 随机端口，退出即删除，不占用 18760–18762
```

`npm run sandbox` 会在每个临时账号注册时预置两份虚构的 Agent 草稿，并在内存里启动一个交易台。
在旧版演示仍占用 18761/18762 时，也可以用它完整体验。

## 试用个人 Skill

在仓库根目录执行 `npm run sandbox`。已准备离线模型时也可执行 `npm run sandbox:ai`，再在普通采访中点「开启本机 AI 追问 → 本次启用」。终端会打印临时地址。详见[本机准备](../../docs/development/README.md#本机追问和个人-skill)。

打开「我的能力 → 创建能力」。下面的合成案例对应[浏览器回归](../../tests/e2e/private-skills.test.mjs)，可按采访问题逐条输入。实际问题可能根据上一条回答调整。

| 环节 | 示例回答 |
| --- | --- |
| 开场 | 上周我审核一笔退货申请，顾客提出小额商品退货，请求尽快处理。 |
| 关键信号 | 先核对凭证是否齐全，再核对商品金额的整数元数值。 |
| 决策逻辑 | 凭证不全时补齐凭证。凭证齐全且金额不超过100元时进入快速复核。超过上限则主管复核。 |
| 判断依据 | 小额快速复核可以缩短等候时间，大额需要主管控制风险。 |
| 执行步骤 | 先说明复核通道，再向申请人说明下一步需要准备的材料。 |
| 例外 | 如果涉及商品安全事故，立即转交负责人核实。 |
| 实际结果 | 这是一次合成案例演练，已经完成复核。 |
| 适用场景 | 用于电商退货申请的复核分流，只提供建议，不执行退款。 |

核对后点「符合我的想法」，保持「仅自己使用」，展开检查拟打包的字段，再点「一键生成并试用」。执行步骤默认随包，个人理由需要另选。支持「调整生成范围」、查看文件、撤回、重新生成和下载。ZIP 是未加密的 Skill 文件，与「导出加密经验包」用途不同。撤回后已下载的副本还会保留在本机。

- 退货试用先确认适用且没有例外。凭证齐全时，100 元快速复核，101 元主管复核。凭证状态未知时先补问，命中安全事故时暂停常规判断。用「从一句话填入条件」填入“凭证齐全，商品金额为 88 元”，检查表单后再运行。短句原文只留在页面。
- 退货和外观质检复用 [Field 三句语法](../field/domains.js)，只接受完整规则和有效的整数上限。质检例句为“图像模糊时重新拍摄。图像清晰且瑕疵不超过2处时常规复核。超过上限则加严复检。”
- 明确的二选一句，如“如果有重复操作记录，就先做样品，否则先访谈”，由本人确认条件是否成立。其余情况逐项核对信号，信息不足先补问，信息齐全后列出本人原方法和可选步骤。复杂表述不会被强行解析成数字上限。
- 改版或撤回后旧页面不能继续使用旧包。个人试用不写入校准记录。未通过独立评测，不给其他 Agent 自动选择、执行或出售。

## 凭证与边界

| 凭证 | 谁持有 | 用途 |
| --- | --- | --- |
| 8 小时的登录会话 | 当前浏览器标签页的 sessionStorage | 访问本人 Studio 数据 |
| 临时提交或审核令牌 | 仅 Studio 服务端 | 写入已确认的摘要或读取本账号草稿列表，用后回收 |
| 一次性草稿箱票据 | 从 Studio 打开的审核页 | 45 秒内兑换审核会话，最长 30 分钟，随父登录失效 |
| 草稿 MCP 令牌 | 本人授权的客户端 | 仅可访问本授权提交的草稿，服务端逐次校验 |
| 交易买方授权 | 单个客户端 | 公开搜索、询价、交接本人确认的订单、查收本客户端的任务 |
| 交易卖方授权 | 单个客户端与发布版本 | 领取指定版本已交接的任务并交付，不能读取卖方私有经验 |
| 短时授权 | 本机执行子进程 | 最长 15 秒、限一单，执行结束即销毁 |

- Studio 直接处理本机共享订单。Field 页面及其既有模板交易仍需独立登录。Studio 不持有 Field 账号、密码或钱包签名能力。
- 请求必须带正确的 Host 和同源 Origin；POST 只接受 JSON，单次不超过 64 KB；凭证比对使用 `timingSafeEqual`。
- 采访与能力数据只存在本机。从「资料」发现判断句在浏览器读取文件、在本机按规则识别，不上传。

## 个人 Agent 的邀请

先按[接入步骤](../../docs/development/README.md#个人-agent-的两个入口)完成账号绑定并开启 Persome。首页只在打开时主动检查，Codex 依靠采访 Skill 在相关任务收尾时检查。未授权、没有足够证据、处于静默期或连接失败时不会生成猜测性草稿。

点 Persome 卡片上的「聊一聊」将打开私密采访。回答及未确认摘要只在此标签页中。预览时先在浏览器检查常见敏感信息，仅向服务端发送校验值。最后勾选确认并点击「存入私有草稿箱」，才提交名称、场景、做法和例外。对照原意和删除可识别信息仍由本人负责。普通采访和从记忆笔记启动的采访会保留采访记录。

## API 一览

注册和登录接受同源 JSON。业务接口需要 `Authorization: Bearer <当前登录令牌>`，账号由服务端确定。进程停止接口单独校验管理凭证。

| 路径 | 说明 |
| --- | --- |
| `POST /api/auth/{register,login}` | 账号名和密码，成功后返回本次会话 |
| `GET /api/auth/me`、`POST /api/auth/{logout,password}` | 查看本人、退出本次登录、改密并撤销全部会话与 MCP 授权 |
| `GET/POST /api/agent` | 查看 Agent、修改名称 |
| `GET/POST /api/memories`、`GET /api/memories/:id`、`POST /api/memories/:id/delete` | 本人记忆笔记，保存和删除均需明确确认 |
| `GET/POST /api/mcp/grants`、`POST /api/mcp/grants/:id/revoke` | 按客户端签发、查看和撤销仅草稿授权 |
| `GET /api/home` | 首页聚合：发现卡、进行中的采访、待确认能力、成长概况 |
| `GET/POST /api/personal/codex` | 查询配对状态，或在主 Persome 归属和读取开关均有效时明确授权 Codex。只返回授权状态、编号及有效期 |
| `POST /api/personal/discover`、`POST /api/personal/decline` | 检查邀请、推迟一天或忽略 30 天。只能在登录账号绑定的来源中检查 |
| `POST /api/personal/review`、`POST /api/personal/save` | 核对摘要版本，明确确认相同内容后经 MCP 提交私有草稿，不附加案例 |
| `GET/POST /api/discoveries[/:id]` | 发现卡（示例数据）；`snooze` / `dismiss` / `restore` |
| `GET /api/agent-drafts` | 草稿箱里 Personal Agent 提交的草稿（真实） |
| `POST /api/scan` | 在一段文字里按规则找判断句 |
| `POST /api/interviews` | 开始采访可选 `open` / `discovery` / `agent-draft` / `memory` / `material` / `topic` |
| `POST /api/interviews/:id/{answer,edit,pause,resume,finish,reopen,save,abandon}` | 采访操作；`save` 需要本人选择「符合 / 理解有误」 |
| `POST /api/interviews/:id/question` | 本轮 `turnVersion` 和 `confirmed: true`。只在可用且本人选择启用的普通采访中提出一个问题 |
| `GET /api/capabilities[/:id]` | 我的能力 |
| `GET/POST /api/capabilities/:id/scenario` | GET 签发示例题，POST 按 `contentRevision` 和本人输入的 `scenario` 重新推演。校准提交题号 `ticket`、原场景、选择和分歧说明 |
| `GET /api/capabilities/:id/skill` | 当前账号的状态、修订、生成记录和有效包文件 |
| `POST /api/capabilities/:id/skill/preview` | `contentRevision`、`grantEpoch`、`serial`、`options`（`includeSteps` 和 `includeBasis`）。返回待核对项或十分钟内有效的确认编号 |
| `POST /api/capabilities/:id/skill/generate` | `reviewId` 和 `confirmed: true`。同一请求重试复用已提交的当前版本 |
| `POST /api/capabilities/:id/skill/trial` | `versionId` 和 `input`。只接受[对应模式的事实字段](../../packages/skill-production/adapters.mjs)，返回建议、例外、超出范围或补问 |
| `POST /api/capabilities/:id/skill/{download,revoke}` | `versionId` 和 `confirmed: true`。明文 ZIP 经本人确认下载。撤回删除账号里的当前文件，保留版本事件 |
| `POST /api/capabilities/:id/{edit,case,confirm,calibrate,resolve,scope,submit,delete}` | 编辑（生成新版本）、补案例、校准、授权范围、提交到草稿箱 |
| `POST /api/capabilities/:id/{price,unlist,revoke}` | 调价和下架保留原订单。网页随请求传入当前 `passport`，避免误改新版。撤销指定版本需传 `passport` 和 `confirmed: true`，会退回本版本所有未结托管款 |
| `POST /api/capabilities/:id/archive` | 仅本人按当前版本和凭证确认后获取私有包，浏览器加密保存 |
| `GET /api/market` | 同机共享目录、本人旧条目、示例、独立 Field 在售、余额及可用于跨用户交易的额度 |
| `POST /api/market/:id/quote`、`GET /api/quotes/:taskId` | 提交 `passport` 和整数 `maxPrice` 获取五分钟报价，再按账号读取报价 |
| `POST /api/market/:id/buy` | 共享交易提交 `problem`、`confirmed: true`、`quoteId` 和 `passport`。Agent 报价另需 `shareWithAgent: true` |
| `POST /api/orders/:id/dispatch` | 仅买家交接已托管订单或重试，无需重复扣款 |
| `GET /api/orders/:id/{verify,receipt}` | 本地 Wasm 重放，返回核对结果或完整私密凭证 |
| `POST /api/orders/:id/settle-expired` | 任一方触发逾期结算：交付前逾期退回原买家，交付后验收期满结算给作者（1.1 及更早的订单仍退回买家） |
| `GET/POST /api/trade/grants`、`POST /api/trade/grants/:id/revoke` | 列出、签发或撤销本人的独立交易客户端授权 |
| `GET /api/orders[/:id]`、`GET /api/orders/:id/draft` | 订单；卖家交付草稿（由本人能力内容生成） |
| `POST /api/orders/:id/{accept,refund,deliver,demo-accept}` | 买家签收 / 退款；卖家交付；替演示买家签收 |
| `GET /api/wallet`、`GET /api/earnings` | 钱包（演示额度、托管、收支明细）与收益，均由订单计算 |
| `GET/POST /api/settings`、`GET /api/integrations`、`GET /api/export`、`POST /api/wipe` | 设置、连接状态、导出、清空 |

## 能力的状态与门槛

候选 → 已确认 → 校准中 → 已验证 → 已发布

- **已确认**：本人在采访结束页选择「符合我的想法」，且关键环节（真实案例、关键信号、决策逻辑、判断依据）齐全。
- **私有试用**需要本人确认、仅自己使用、信号与判断完整、场景及例外明确、所选来源有效、无未处理的分歧。可以先试用再校准。
- **已验证**要求同一内容修订下至少两道不同系统示例题与本人判断一致，且没有未处理的差异。它只表示本人校准，手写场景和个人试用不累计。
- **授权出售**：需要已验证，并且例外情况和适用场景都已写明。
- **提交到草稿箱**：需要本人勾选确认。案例默认不勾选。提交后在草稿箱里由作者身份再核对一次，才会进入交易台。
- 已验证或已发布的能力被修改后，会回到「校准中」。

## 按次出售已经试用的版本

先保持原能力的「仅自己使用」，完成当前修订的校准与出售必填项。在个人 Skill 或能力页选择「核验并出售这版 Skill」，填写公开场景、例外、价格。试算使用这版文件中的规则。作者核对全部试算、公开问题和私有草稿后，单独确认按次执行。市场不提供 ZIP、原始案例、完整规则或替买家操作的工具。

- 退货和质检核对三条分支，二选一核对两个结果。步骤提示需要作者已选择步骤，公开信号清单，全部核实后只交付第一步。若有缺项，先补充再下单。输入事实由买家本人确认，说明文字不参与运算。
- 成功发布后结束本人试用，保留卖方加密快照。按次执行与人工、关键词、外部 Agent 是不同商品交付方式。Skill 订单不能人工补交。执行器或授权不符时，买家可重试或退款。
- 调价生成新报价，同一包指纹保持不变。下架只停止新单。网页的「撤销本版许可」按包指纹撤销调价前后的授权，退回该版所有未结算订单。已经收到的文字无法收回。修改内容后需重新校准、生成并核验。
- 报价和订单中的签名由本机执行服务提供。买家可保留询价时的完整 `passport.hash`，随订单导出文件运行 `npm run me:verify -- /安全目录/本单.json --passport 原报价摘要`。随回执一起得到的公钥无法独立证明服务身份。

## 跨账号交易与本地合约

- 共享目录保留核对过的名称、场景、适用范围、定价、作者 DID、版本、摘要、交付方式与校准统计。旧版只有本人能看到的商品不会自动共享。原有示例商品和演示买家走个人演示路径，其收益不能增加跨账号可用额度。
- 新版网页发布时显式提供 `publication` 和当前 `revision`。对已授权出售的能力，旧版 API 若首次提交 `confirmed: true` 且省略 `publication`，默认公开能力名称和适用场景，采用人工交付。名称或场景包含私有信息时，请先在网页发布框直接改写公开文字。
- 账号初始额度 10.00 测试 MEC，每单 0.01–10.00。订单和报价按整数分计，1 分对应 1,000,000 umec。钱包不可充值、提现或收取现实资金。
- 买家确认报价进入托管，交接后卖方领取单次许可。卖家可在另一会话交付或用独立进程按授权答复。买家用所见报告的哈希和明确确认签收，全部托管款给作者。签收前可以退款。交付与验收各有 24 小时，超时后只能退款。Agent 没有付款、签收或退款接口。
- 手动发布的私有全文与成交输出不同。按版保存的执行快照和订单正文加密存储，旧版已售订单不会被新逻辑替换。作者可在能力详情导出单项加密经验包，在「隐私设置」核对或另存可读副本。备份口令不提交给服务端，无法重置。该操作不迁移账号或恢复授权。
- 共享交易通过 `packages/exchange/commitments.mjs` 计算版本、条款、输入、交付承诺，直接运行 `packages/exchange/artifacts/praxis_exchange.wasm`。订单页可核验合约或导出本单完整回执。回执含问题、报告及随机盐，须保密。可用 `npm run me:verify -- 文件路径` 离线重放。
- 目标链为 `mechain_400-1`，没有广播。身份为本机 DID。示例商品的作者和交易事件使用 `src/ledger.mjs` 的演示标识，不能当成真实链上凭证。

参阅[买方 MCP 和 A2A 接入](../../docs/architecture/mcp-flow.md#交易客户端)、[存储与订单一致性](../../docs/decisions/agent-exchange.md)和[部署包手册](../../packages/exchange/README.md)。

## 测试

```sh
node --test apps/studio/test/*.test.mjs   # 也包含在根目录 npm test 中
```

测试在临时目录中启动真实的草稿箱和内存交易台，走完整条路径，并逐一覆盖拒绝路径：
未授权、错误来源、非 JSON、超大请求、未校准就出售、未确认就提交、暂停后回答、重复提交，
以及买卖中的越权操作（买自己的能力、买家交付、卖家签收、签收后退款、下架后下单）和钱包与收益的金额一致性。
