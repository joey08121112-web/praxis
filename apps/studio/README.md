# Praxis Studio（apps/studio）

Praxis 的主应用，也是普通用户的唯一入口。界面以售卖为中心（2026-12-19 重构，见[决策记录](../../docs/decisions/skill-market.md)）：

| 页面 | 地址 | 内容 |
| --- | --- | --- |
| 技能市场（首页） | `#/`、`#/skill/<id>`、`#/seller/<账号名>` | 搜索、分类筛选与排序，热门卖家，技能详情与购买（进入合约托管），卖家主页。Render 网站启动时预置带「示例」标识的技能（`src/sample-skills.mjs`，`sampleSkills: true`） |
| 订单 | `#/orders`、`#/order/<id>` | 我买的、我卖的；状态（托管中 / 待验收 / 已完成 / 已退款）、合约记录时间线、确认收货、申请退款、核验合约、导出回执 |
| 和 AI 对话生成技能 | `#/create/new` → `#/create/<id>`（从「我的技能」或首页进入，不弹窗） | AI 一次问一个问题并接住你刚说的话，可选候选答案、我说不清、换个问法、跳过；随时结束，AI 在对话里总结，你在对话里补充、改写或删掉条目，确认后编译成技能包（ZIP）上架。未聊完的对话列在「我的技能」的 AI 对话草稿里 |
| 我的技能 | `#/mine` | 上架技能（上传文件或直接写），在售列表（销量、下载、下架），已购列表（状态、再次下载），可用余额、托管中、待结算与已结算收入 |
| ME 测试网合约 | `#/chain`（顶栏绿色标签） | code 199 校验值与本机 Wasm 对比、两个合约实例地址、9 笔测试网交易及浏览器链接 |

**语言切换**　首次访问使用英文。登录和注册卡片以及登录后的顶栏都提供地球按钮，文字显示要切换到的语言。选择保存在当前站点的 `localStorage`（`praxis.language`），存储不可用时只在当前页面生效。切换时保留正在填写的登录信息、市场搜索和筛选、对话未发送的文字。示例支持按中英文名称和简介搜索。用户的商品、回答、退款理由和订单回执保留原文。

新对话使用发送第一条回答时的界面语言。之后切换界面会翻译控件，但已有对话的追问和生成的技能包继续使用原语言，避免改写已确认的内容。

**一个账号既能买也能卖。** 文件技能由独立模块 [`src/file-skills.mjs`](src/file-skills.mjs) 实现：

- 卖家上传任意文件（最大 5 MB）或直接写 Markdown（保存为 `.md`），填写 2–60 字名称、4–500 字简介、分类和 0.01–10.00 测试 MEC 的价格。
- 上架时生成版本条款（文件名、大小、SHA-256 加盐承诺进版本号），以 `publish` 登记到托管合约，得到版本凭证（passport）。下架执行 `retire`。
- 购买在一个事务里执行合约 `buy`（付款锁进托管）→ `claim`（单次许可 1 → 0）→ `deliver`（以文件指纹作为交付摘要），订单进入「待验收」，买家立即可下载。
- 买家 24 小时内可 `accept`（确认收货，放款给卖家）或 `refund`（全额退回，之后不能再下载）。期满未处理，任一方查看时按 `release` 结算给卖家。
- 余额计入 `src/trade.mjs` 的本机测试额度：托管中的金额不可用，卖家在放款前只显示为待结算。同一买家未退款前重复购买只扣一次，退款后可重新购买。
- 卖家下架后市场不再显示，已购买的买家仍可下载。只有卖家本人和订单待验收或已完成的买家能下载文件。
- 数据存于共享交易库的 `skill_files`、`skill_orders` 两张表，合约状态与其他共享订单共用 `src/exchange/settlement.mjs`，执行 `packages/exchange/artifacts/praxis_exchange.wasm`（SHA-256 与 ME 测试网 code 199 一致），不广播。

技术约束不变：

- 本机多账号，只监听 `127.0.0.1:18760`。每个账号独享 `.run/studio/users/<账号ID>/studio.sqlite`，跨账号商品与订单在共享交易库。另见[账号和记忆边界](../../docs/decisions/local-account-isolation.md)。
- 无框架、无构建：服务端 Node ESM，前端原生 ES modules（`web/app.js` + `web/views/{market,orders,mine,skill}.js`），严格 CSP（`script-src 'self'`，不内联脚本）。
- 除上传接口 `POST /api/skills` 外，POST 请求体仍限 64 KB。

**AI 对话生成技能**复用原有采访引擎（`packages/interview`，规则追问，Render 可用智谱）。打开即对话：第一句回答就是这次的真实经历（`type: open`），此时才创建对话。每轮 AI 先复述原话并说明记在哪个环节（「你提到「……」，我记在「关键信号」里。」），再问下一个问题；智谱开启时由它写出「一句接话。一个问题？」，服务端校验接话只复述、不评价、不加数字，问题沿用全部防诱导规则，不合格时保留规则回应。结束后视图里的 `skill` 由 `src/ai-skill.mjs` 把本人回答归入适用场景、关键信号、决策逻辑、例外（必填）以及执行步骤、判断依据（选填）。页面把它作为 AI 的总结消息显示在对话里，依次追问缺少的必填项；作者的补充、改写或删除经 `POST /api/interviews/:id/revise` 原样记入字段（多条按行或分号切分，不改写），这一来一回也记进对话，继续聊之后仍然有效。作者确认后，`POST /api/interviews/:id/package` 交给 `packages/skill-production` 的编译器：字段不全、含可疑指令或只是复述案例时逐项退回；通过后生成 `praxis-<策略>-<12位十六进制>` 的 ZIP（SKILL.md 与 `references/criteria.json`），市场版本的编译器编号为 `praxis-market/1`，措辞写明「作者的判断方法、尚未独立评测」。ZIP 只存在服务器，浏览器只看到文件内容与编译摘要。上架时只带 `interview` 编号（不能另附文件或文字），服务器用这次编译的 ZIP 上架，并把编译摘要写入上架版本的合约承诺；对话继续聊或重新结束后，旧的技能包作废，需要重新编译。上架后对话记下技能编号，不再出现在草稿里。

**已从界面移除**：采访后的能力确认页、能力校准、个人 Skill 试用与出售、旧的能力询价订单、Persome 邀请、Codex 连接、Agent 授权、隐私设置。对应接口、数据与单元测试保留，见下方 API 一览。`web/experience.js` 和 `web/views/skill-facts.js` 不再被页面加载，仅供单元测试引用。

## 运行

```sh
npm run dev       # 与交易台、草稿箱一起启动，并打开 Praxis
npm run sandbox   # 一次性体验环境：临时目录 + 随机端口，退出即删除，不占用 18760–18762
npm run try:a2a   # 两个临时账号、两个 Chrome 窗口，A 上架、B 购买（进入托管）并下载
npm run demo:a2a  # 无需浏览器，自动跑一笔托管放款、一笔退款（旧托管流程）
```

开发时设 `PRAXIS_STUDIO_LIVE=1` 可在每次刷新时重新读取 `web/` 下的文件，无需重启。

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

## API 一览

注册和登录接受同源 JSON。业务接口需要 `Authorization: Bearer <当前登录令牌>`，账号由服务端确定。进程停止接口单独校验管理凭证。

| 路径 | 说明 |
| --- | --- |
| `GET /api/skills` | 市场：在售文件技能（含分类、卖家、销量、是否本人/已购）、可用余额、分类列表 |
| `GET /api/skills/:id` | 技能详情与本人未退款的订单。已下架的只对卖家本人和已购买的买家可见 |
| `GET /api/skills/mine` | 我在卖的（含已下架、已结算收入）、我买到的订单、钱包（可用、托管中、待结算、已结算） |
| `POST /api/skills` | 上架：`{ title, summary, price, category?, file: { name, data(base64) } }` 或 `{ ..., text }`，请求体上限约 7 MB。可带 `interview`（本人已整理好的对话编号） |
| `POST /api/skills/:id/buy` | `{ confirmed: true, price }`，价格须与当前一致，余额不足拒绝。执行 buy → claim → deliver，返回订单 |
| `POST /api/skills/:id/unlist` | 卖家本人下架 |
| `GET /api/skills/:id/file` | 下载 `{ name, data(base64) }`，仅卖家本人与订单待验收或已完成的买家 |
| `GET /api/skill-orders`、`GET /api/skill-orders/:id` | 本人买到和卖出的文件技能订单：状态、托管阶段与截止时间、交付摘要、合约记录 |
| `POST /api/skill-orders/:id/accept` | 买家确认收货：`{ confirmed: true, report: <交付摘要> }`，合约放款给卖家 |
| `POST /api/skill-orders/:id/refund` | 买家在验收期内退款：`{ reason? }`，合约全额退回 |
| `GET /api/skill-orders/:id/verify` | 本机重放合约：调用步骤、合约状态、收款方、Wasm 是否与测试网 code 199 一致 |
| `GET /api/skill-orders/:id/receipt` | 导出本单回执（条款、订单、随机盐、合约状态），可用 `npm run me:verify -- 文件路径` 离线核对。含随机盐，须保密 |
| `GET /api/chain` | ME 测试网部署记录：网络、code 199 校验值、合约实例、测试网交易，以及本机 Wasm 校验值 |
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
| `POST /api/interviews` | 开始采访可选 `open` / `discovery` / `agent-draft` / `memory` / `material` / `topic`。`open` 可传 `language`（`en` 或 `zh`），省略时沿用原有中文行为 |
| `POST /api/interviews/:id/{answer,edit,pause,resume,finish,reopen,save,abandon}` | 采访操作；`save` 需要本人选择「符合 / 理解有误」 |
| `GET /api/interviews/:id/skill` | 对话结束（`review`）后整理出的 `{ title, summary, fields, provenance, missing }` |
| `GET /api/interviews/ai` | 开始对话前查询可用的云端模型：`{ cloudAI: { engine } \| null }` |
| `POST /api/interviews/:id/revise` | 对话结束后在对话里修改一项：`{ field, mode: add \| replace \| remove, text?, index?, turnVersion? }`，旧技能包作废 |
| `POST /api/interviews/:id/package` | `{}` 编译对话里确认的内容（也可传 `{ fields }`），返回 `{ issues }` 或 `{ issues: [], package: { name, digest, compiler, files, size } }`；上架时 `POST /api/skills` 带 `interview` 即用这个包 |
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

`test/ai-skill.test.mjs` 覆盖和 AI 对话生成技能：直接开聊、AI 复述并说明记在哪一项、在对话里补充、改写、删除及其权限与版本校验、按对话内容编译、修改后旧包作废、继续聊后修改仍然有效、话题开始、回答、结束、缺项和可疑指令被编译器退回、编译成市场技能包、未编译或包已过期不能上架、不能另附内容、他人对话不能挂到技能上、买家下载到 ZIP 且合约承诺含编译摘要、重新结束后需重新编译且相同字段摘要不变。
`test/file-skills.test.mjs` 覆盖文件技能：上架登记版本凭证、参数校验、跨账号购买与去重、托管中余额与待结算、验收放款、验收期内退款与退款后重购、期满自动结算、回执重放与篡改检测、下载权限、下架、余额不足与 5 MB 上限。
浏览器回归在 `tests/e2e/market.test.mjs`（桌面卖家上架、手机买家筛选与购买进入托管、核验合约、导出回执、确认收货后卖家入账、退款、链上记录页、卖家主页、下架、退出换号）和 `tests/e2e/online-demo.test.mjs`（在线体验版）。

其余测试在临时目录中启动真实的草稿箱和内存交易台，覆盖保留的采访、校准与托管接口及其拒绝路径：
未授权、错误来源、非 JSON、超大请求、未校准就出售、未确认就提交、暂停后回答、重复提交，
以及买卖中的越权操作（买自己的能力、买家交付、卖家签收、签收后退款、下架后下单）和钱包与收益的金额一致性。
