# Meta Earth Wallet 线上购买实测

**真实插件购买成功，订单已进入托管。** 用户在 Chrome 的 Meta Earth Wallet 中确认了 [Praxis 线上站](https://praxis-demo-4h4j.onrender.com/) 发起的普通文件购买。2026-12-20 11:39:24（UTC+8），测试网在区块 `5942302` 以 `code=0` 执行了唯一一笔买家 `buy`。合约托管 0.01 测试 MEC，买家另付 0.00010152 测试 MEC 手续费。未执行订单领取、交付、验收、放款或退款。

| 核验项 | 成功记录 |
| --- | --- |
| 版本 | [`3945ff5`](https://github.com/joey08121112-web/praxis/commit/3945ff5b746cfd67d51fd8f36fecf4776422d99f) · Chrome · [Meta Earth Wallet](https://chromewebstore.google.com/detail/baokghoddjopfpobfonciijjedpfbnfc) v3.5.11（版本按用户提供，现场匹配扩展 ID） |
| 商品 | 《线上故障前 30 分钟排查清单》 · 普通文件 · 单次购买 |
| 订单 | [`8762e433c1ec478ca7d07e351671639f`](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt/smart/eyJvcmRlciI6eyJidXllciI6Im1lMTl1emxwdDd3MG02aHlsY21xenRtZXJ6eXRxYTRjNThrNmtrdzVxIiwiaWQiOiI4NzYyZTQzM2MxZWM0NzhjYTdkMDdlMzUxNjcxNjM5ZiJ9fQ%3D%3D) · `phase=escrow` |
| 购买交易 | [`1A184C5033B34075D5BF28436142D7154A7B7D9304F34C93BEA6C90BFC43556D`](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/1A184C5033B34075D5BF28436142D7154A7B7D9304F34C93BEA6C90BFC43556D) |
| 网络与合约 | `mechain_400-1` · `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt` · code ID `199` |
| 买家 | `me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q` |
| 卖家 | `me1cqdapa7c5j86q6cl0w905zgs86laa8q7tzd3ra` |
| 余额核对 | `5000000 − 1000000 − 10152 = 3989848 umec`，与买家查链余额一致。买家账户序号由 0 变为 1。 |

![上架与购买的已核验记录](me-wallet-extension-check/live-buy.jpg)

## 诊断版复测 · 3945ff5

[Render 手动部署](https://dashboard.render.com/web/srv-dcj5gtou01pc73baerr0/deploys/dep-dcjkmbt6e07s73daudtg) 的部署记录时间为 2026-12-20 11:27:43，最终状态为 `Deploy succeeded | Live`。健康检查返回 HTTP 200，线上 `me-sign.js` 和 `me-wallet.js` 均与提交 `3945ff5` 逐字节相同。原演示站重启后需要重新登录，市场恢复为 12 份模拟示例。以下属于新站内订单。

| 步骤 | 结果 |
| --- | --- |
| 重新上架 | 两个独立账号登录后，使用同一内置示例和卖家地址创建 [0.01 测试 MEC 的新版本](https://praxis-demo-4h4j.onrender.com/#/skill/e9aaa850-809b-4b6e-ac44-85d58990e827)。用户用 med 签名，[交易 36BFB055AB960F452BE54AF53356BB6CFCD426AE609F2991A2A9156AEDE07738](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/36BFB055AB960F452BE54AF53356BB6CFCD426AE609F2991A2A9156AEDE07738) 在 11:37:11 入块。高度 `5942275`，`code=0`，`memo=""`，`funds=[]`，卖家手续费 `50000umec`。 |
| 核验商品 | 站内提示「ME 已核验，区块高度 5942275」。[新版合约查询](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt/smart/eyJvZmZlciI6eyJhdXRob3IiOiJtZTFjcWRhcGE3YzVqODZxNmNsMHc5MDV6Z3M4NmxhYThxN3R6ZDNyYSIsInZlcnNpb24iOiJjZDU2MDcyNTU5YjQ3ZTBmODhmMGIyMWI5NTRlNTdmZmYwYTFiMGM3ZTA4MGJiMGM4M2ExNTYzN2U4NDg0MDQzIn19) 返回 `listed=true`、`revoked=false` 和价格 `1000000`。旧订单仍查无付款，买家余额 `5000000umec`。 |
| 连接与下单 | 前台买家页点击「从钱包填入地址」后直接回填了原买家地址，无需再次授权。点击「在 ME 测试网购买」后生成[待付款订单](https://praxis-demo-4h4j.onrender.com/#/order/8762e433-c1ec-478c-a7d0-7e351671639f)，链上订单号为 `8762e433c1ec478ca7d07e351671639f`。 |
| 付款托管 → 连接钱包 | 预览显示 `mechain_400-1 · buy`、托管 0.01 测试 MEC、买家余额 0.05 测试 MEC，收款地址为普通合约。连接后显示「由 Meta Earth Wallet 设定，请在钱包弹窗中核对」。 |
| 签名并广播 | 网页只对新订单发起了一次签名请求。插件进入 `/v2/DAAppTransaction` 后要求解锁。用户本人接手，钱包交易详情页显示 `Successful`、`Contract Execution`、`0.01 MEC`、`GasFee 0.00010152 MEC`。这是成交后弹窗的实际值，未单独观察到解锁后的签名前估算值。 |
| 页面核验 | 买家页面显示「ME 测试网 托管中 我买的」，凭证的合约阶段为 `escrow`。「已核验的链上交易」列出「买家付款，合约托管」及 `buy` 的完整交易哈希，交易和核验区块均为 `5942302`。 |
| 短暂提示 | 回到页面时买家付款的「ME 已核验」短提示已经不在屏幕上，未直接观察到该提示。已留存持续显示的订单状态、核验记录和正式回执。上架时出现的同名提示仅证明上架。 |

### 成功复测截图

[站内签名前预览](me-wallet-extension-check/live-preview.jpg) · [钱包交易详情及 GasFee](me-wallet-extension-check/live-fee.jpg) · [托管中](me-wallet-extension-check/live-escrow.jpg) · [订单与合约凭证](me-wallet-extension-check/live-contract.jpg) · [站内完整交易记录](me-wallet-extension-check/live-buy.jpg)

## 购买结果与独立核验

REST 按购买哈希查到 1 个签名、1 条 `/cosmwasm.wasm.v1.MsgExecuteContract` 消息。签名地址、普通合约及 `buy` 内六个字段均与网页签名前预览相同。逐字段断言通过。钱包详情里的 `ME Hub` 是网络显示名，链 ID 依据测试网 REST、站内凭证和独立检查器核实。

| 字段 | 实测值 |
| --- | --- |
| `tx_response.code` / `height` | `0` / `5942302` |
| `tx.body.memo` / `timeout_height` | 空字符串 `""` / `"0"` |
| `funds` | `[{"denom":"umec","amount":"1000000"}]` |
| `fee.amount` | `[{"denom":"umec","amount":"10152"}]`，与钱包的 GasFee 完全一致 |
| Gas 用量 / 上限 | `271727` / `497996` |
| `buy.version` | `cd56072559b47e0f88f0b21b954e57fff0a1b0c7e080bb0c83a15637e8484043` |
| `buy.terms` | `51b764d8fbc6f1036395e5e315ca94a030d29f19a351cfbe8efd7d7cd60cfebb` |
| `buy.task` | `f9dc011956db8300d3a458ca6849e5ec811e43b14eabc25053625c52b69b164a` |
| `buy.valid_until` | `1797738180072000000`，11:43:00.072 到期。入块早于截止时间。 |

买家地址的 REST 和 RPC 检索均只返回上述一笔发送交易。用仓库只读检查器按买家和订单号查询，在核验高度 `5942337` 确认 `escrow · 1000000 umec`。随后从线上站导出 JSON 回执，回执快照高度 `5942340`，再以该回执核对，在 `5942342` 通过。以上均为查询高度。检查器不验证私有文件内容、站内账号归属或独立共识终局性。

从仓库根目录执行以下命令可查当前状态。回执核验要求本地有导出的 JSON 文件，后续订单变更可能导致历史回执与当前状态不同。

```sh
npm run me:order -- me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q 8762e433c1ec478ca7d07e351671639f
npm run me:order -- ./praxis-me-8762e433c1ec478ca7d07e351671639f.json
```

## 验证范围

本次验证了真实插件从公开地址回填到订单进入托管的路径。没有测试卖家领取或后续结算。诊断版只改了错误呈现和无哈希时的显示逻辑。前两次失败的确切原因尚不清楚，不能把本次成功归因于这两个改动。以下记录保留初测失败证据，订单、商品版本、费用及核验时间均与本次成功交易分开。

## 初测记录 · 7abc88c（未入块）

此版本对同一笔旧订单发出两次报价，均已过期。旧订单没有扣款。

- 代码基线为 `render-demo` 的 `7abc88c`。站点响应为 HTTP 200，CSP 包含 `script-src 'self'`。
- 目标插件为 Meta Earth Wallet v3.5.11（用户提供），Chrome ID 为 `baokghoddjopfpobfonciijjedpfbnfc`。
- [测试网 REST](https://beta-hub-1317.explorer-testnet.me/cosmos/base/tendermint/v1beta1/blocks/latest) 在检查时返回 `mechain_400-1`，节点最新高度为 `5941816`。这是测试前的网络快照。
- 普通订单合约为 `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt`。计划向合约托管 `1000000umec`（0.01 测试 MEC），手续费另计。
- [买家](https://beta-hub-1317.explorer-testnet.me/cosmos/bank/v1beta1/balances/me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q) `me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q` 的起始余额为 `5000000umec`。
- [备用卖家](https://beta-hub-1317.explorer-testnet.me/cosmos/bank/v1beta1/balances/me1cqdapa7c5j86q6cl0w905zgs86laa8q7tzd3ra) `me1cqdapa7c5j86q6cl0w905zgs86laa8q7tzd3ra` 的起始余额为 `44920000umec`。

### 初测商品上架

| 步骤 | 结果 | 观察 |
| --- | --- | --- |
| 买家登录 | 成功 | 用户在 Chrome 自行登录，页面进入技能市场。 |
| 筛选在售商品 | 无符合条件的商品 | 12 份均标为「模拟」「示例」。搜索「测试网」显示「0 份技能」「没有找到，换个说法试试。」 |
| 准备测试网版本 | 需另行上架 | 服务端要求买卖双方的站内账号及钱包地址均不同，见 [me-file-orders.mjs](../../apps/studio/src/me-file-orders.mjs) 的 `buy`。 |
| 卖家登录 | 成功 | 另一个 Chrome 标签页登录，已核对两个站内账号不同。 |
| 创建待签名版本 | 成功 | 选择内置示例《线上故障前 30 分钟排查清单》（`incident-response.md`），从「另发测试网版本」创建 0.01 测试 MEC 的[新商品](https://praxis-demo-4h4j.onrender.com/#/skill/7c90956f-9c75-4b71-9f72-c7797b178d20)。 |
| 生成上架命令 | 成功 | 页面显示 Meta Earth Wallet 测试网提示。「在终端用 med 签名」中的 `publish` 使用上述卖家和合约，转入托管为 0，预览手续费为 `50000umec`。此项只涉及上架，不代表买家钱包手续费。 |
| 交接上架命令 | 首次未送达，改用文本 | 页面显示「已复制。」但用户反馈剪贴板没有命令。先查合约，未见该版本，再刷新预览。核对只有最晚区块从 5941963 改为 5941994 后，用户在自己的终端用 med 签名。 |
| 卖家上架 | 链上成功 | 11:06:37，[交易 7984D227229BE2F57CC5008242923D4CDF3C2390FF3A8EFC5821F6C82DF3528C](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/7984D227229BE2F57CC5008242923D4CDF3C2390FF3A8EFC5821F6C82DF3528C)，高度 `5941902`，`code=0`，`memo=""`，`funds=[]`，实际手续费 `50000umec`。 |
| 核对合约版本 | 成功 | [合约查询](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt/smart/eyJvZmZlciI6eyJhdXRob3IiOiJtZTFjcWRhcGE3YzVqODZxNmNsMHc5MDV6Z3M4NmxhYThxN3R6ZDNyYSIsInZlcnNpb24iOiJiYmM2NzhjN2I3ODRjMzY3MTViZjI3NGI1NjRjZjY0YmRhNDVhMDgyOTBmNGMzYmQwMWJkNWMzN2JhNzJiNjZlIn19) 返回 `listed=true`、`revoked=false`、`price="1000000"`，卖家与买家地址不同。版本为 `bbc678c7b784c36715bf274b564cf64bda45a08290f4c3bd01bd5c37ba72b66e`。 |
| 卖家页同步 | 成功 | 点击「查询链上结果」，出现「ME 已核验，区块高度 5941902」，商品变为「已上链」。这是上架提示。 |

### 初测连接与第一份报价

| 步骤 | 结果 | 观察 |
| --- | --- | --- |
| 买家页注入与连接 | 首次未回填，重载后成功 | 点击「从钱包填入地址」后出现官方 ID 的 Meta Earth Wallet 窗口。用户操作后，地址仍为空。再次请求时按钮维持 `busy`，无可见错误，未见针对该扩展的 CSP 拒绝记录。发现 Chrome 前台是卖家标签。切至买家页、重载原商品后再点同一按钮，自动回填了上表买家完整地址，未手填。无法单独确定挂起原因。 |
| 创建订单 | 成功 | 「在 ME 测试网购买」生成[站内订单](https://praxis-demo-4h4j.onrender.com/#/order/dd53b319-d385-45bd-adc3-ec1afd8a57ec)，订单号 `dd53b319d38545bdadc3ec1afd8a57ec`，页面显示「ME 测试网 待付款 我买的」。买卖双方、合约与价格均相符。 |
| 付款托管 | 成功 | 首次预览显示 `mechain_400-1 · buy`，签名地址等于插件回填地址，收款地址为普通合约，订单价与托管金额均为 0.01 测试 MEC。 |
| 连接钱包 | 成功 | 出现「由 Meta Earth Wallet 设定，请在钱包弹窗中核对」。连接前显示的 0.0005 测试 MEC 不适用于本次插件交易。 |
| 首次签名并广播 | 已唤起确认页 | 网站发出第一次请求。官方插件 `/v2/DAAppTransaction` 中的请求来源为线上站，买家、订单、版本、卖家及条款与预览一致，`Memo` 显示 `--`，报价到期时间为 11:16:07.575。用户自行操作，未代签。 |
| 钱包费用 | 已读取弹窗 | `Transaction Amount` 为 `0.01 MEC`，`GasFee` 为 `0.00010457 MEC`（10457 umec），预计合计 1010457 umec。这是弹窗显示值，实际扣费需看入块记录。 |
| 第一次回查 | 未查到付款 | 钱包回到首页。站点仍显示「请在 Meta Earth Wallet 弹窗中核对并确认…」。截至 11:14:34（节点高度 5941999），合约查无该单，买家发送记录为空，余额仍为 5000000 umec。 |
| 过期后复查 | 未入块 | 11:16:22（区块 `5942021`），原报价已过期，发送方交易数为 0，`sequence="0"`，余额仍为 `5000000umec`，RPC 待处理交易数为 0，合约仍查无原单。按[普通合约的 buy 校验](../../packages/exchange/contract/src/lib.rs#L379)，区块时间须早于 `valid_until` 且买家与订单号组合不能重复。 |
| 钱包返回 | 未取得哈希 | 约五分钟后原网页显示「Meta Earth Wallet 未返回明确结果。请先查询链上结果再决定是否重试，切勿重复付款。」未获得插件原始错误码。 |
| 查询链上结果 | 未确认 | 点击原单「查询链上结果」，提示「暂未查到已确认的结果。请先查原交易，勿重复签名。」下一行单独显示 `null`。 |

### 旧订单刷新报价

第一份报价过期且未查到付款后，11:18:01（区块 `5942041`）再次核对了买家发送记录、合约、余额、账户序号和待处理交易。没有该单。点击原订单「刷新交易预览」后逐字段比对 `buy`，只有 `valid_until` 从 `1797736567575000000` 变为 `1797736985574000000`，即 11:23:05.574 到期。订单号、卖家、版本、条款及任务摘要未变。

| 项目 | 第一次 | 刷新后 |
| --- | --- | --- |
| 插件金额 | 0.01 测试 MEC | 0.01 测试 MEC |
| 弹窗 GasFee | 0.00010457 MEC（10457 umec） | 0.00010765 MEC（10765 umec） |
| 预计总额 | 1010457 umec | 1010765 umec |
| 钱包展示的 Memo | `--` | `--` |
| 购买哈希、入块高度 | 未取得 | 未取得 |
| 页面反馈 | 等待约 5 分钟后显示结果不明确 | 用户操作后，在报价有效期内即显示结果不明确 |

第二次点击「签名并广播」仍由用户本人操作钱包。钱包回到首页，网页原文与第一次相同。

> Meta Earth Wallet 未返回明确结果。请先查询链上结果再决定是否重试，切勿重复付款。

点击「查询链上结果」后再次出现以下两行。

> 暂未查到已确认的结果。请先查原交易，勿重复签名。
>
> `null`

原订单的 [合约状态](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt/smart/eyJvcmRlciI6eyJidXllciI6Im1lMTl1emxwdDd3MG02aHlsY21xenRtZXJ6eXRxYTRjNThrNmtrdzVxIiwiaWQiOiJkZDUzYjMxOWQzODU0NWJkYWRjM2VjMWFmZDhhNTdlYyJ9fQ%3D%3D) 和 [买家发送记录](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs?events=message.sender%3D%27me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q%27) 可只读复查。链接返回的是当前节点状态，可能随之后的交易改变。没有购买交易哈希，无法通过 `GET /cosmos/tx/v1beta1/txs/<hash>` 核对本次购买的 `code`、`memo`、合约和 `funds`。签名前展示的金额与费用不能用作入块凭证。

### 初测订单的查链结果

| 来源 | 结果 |
| --- | --- |
| 网页「刷新链上记录」 | 先后刷新到 `5942103`、`5942105`。已核验的交易列表只有卖家 `publish`。网页提示「还未查到付款入块。如果已经签名，请先刷新原单，勿重复付款。」 |
| REST 查询指定高度 | 以请求头 `x-cosmos-block-height: 5942109` 读取 [账户](https://beta-hub-1317.explorer-testnet.me/cosmos/auth/v1beta1/accounts/me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q)、余额和合约订单，三份响应的高度头均为 `5942109`。账户 `sequence="0"`，余额与初始值一致。合约返回 `praxis_exchange::Order` 对应记录 `not found`。该查询的 `code=2` 代表未找到记录，不是交易执行码。 |
| REST 发送记录与 RPC | 按 `message.sender` 搜索买家，REST 和 [RPC](https://beta-hub-26657.explorer-testnet.me/tx_search?query=%22message.sender%3D%27me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q%27%22) 的结果均为 0 笔。11:23:37 附近，所查节点待处理交易数为 0。 |

这组结果说明在复核时买家未成功付款，也没有入块扣费。无法据此判定钱包是否完成本地签名，或交易是否曾在节点入块前被拒绝。

### 初测截图

截图只保留与本次测试相关的页面区域和钱包交易参数。确认页记录的是签名前的显示内容。

| 阶段 | 证据 |
| --- | --- |
| 在售商品与连接 | [市场空结果](me-wallet-extension-check/market.jpg) · [地址仍为空](me-wallet-extension-check/waiting.jpg) · [自动回填](me-wallet-extension-check/autofill.jpg) |
| 买家预览 | [付款托管](me-wallet-extension-check/preview.jpg) · [插件交易金额](me-wallet-extension-check/confirmation.jpg) · [GasFee、合约消息和 Memo](me-wallet-extension-check/gas.jpg) |
| 原单回查 | [等待确认](me-wallet-extension-check/pending.jpg) · [未返回明确结果](me-wallet-extension-check/uncertain.jpg) · [暂未查到及 null](me-wallet-extension-check/unconfirmed.jpg) |
| 刷新报价后 | [新手续费与消息](me-wallet-extension-check/renewed-gas.jpg) · [第二次结果不明确](me-wallet-extension-check/renewed-error.jpg) · [再次查询原单](me-wallet-extension-check/renewed-check.jpg) |
| 过期后核验 | [订单仍待付款](me-wallet-extension-check/unpaid.jpg) · [订单号和合约阶段](me-wallet-extension-check/order.jpg) · [仅有上架记录](me-wallet-extension-check/history.jpg) |

### 初测故障范围与诊断改动

- 已确认官方插件能在该站点 CSP 下工作至交易预览。未见 `TX_GAS_ESTIMATE_FAILED`。未放宽 CSP，也未改动连接解析、合约参数或签名流程。
- 线上 [me-sign.js](../../apps/studio/web/views/me-sign.js) 的 `meError` 将多种错误合并成相同文案。钱包确认页能展示参数，无法从该文案判断具体失败点，也不能断定请求到达了广播节点。
- 本地为结果不明确的提示补充四个已知错误码，便于区分 `BRIDGE_REQUEST_TIMEOUT`、`BRIDGE_RESPONSE_INVALID`、`TX_SUBMIT_FAILED` 和 `TX_RESULT_INVALID`。保留先查链的提示，不把这些响应里的自由文本展示到页面。这是诊断改动，具体失败原因尚未确定。


[me-wallet.js](../../apps/studio/web/views/me-wallet.js) 的 `check()` 在无哈希时将 `null` 直接传给 DOM 的 `replaceChildren`，浏览器将其转换成了可见文本。现在只在已有哈希时追加交易链接。此改动未改变签名、广播、订单核验或重试逻辑。上述两次实测均发生在这项修复部署之前。

在 [扩展替身测试](../../tests/e2e/me-wallet-extension.test.mjs) 中先模拟 `BRIDGE_REQUEST_TIMEOUT`，再点击「查询链上结果」。修复前断言失败，实际文本以 `勿重复签名。null` 结尾。新增错误码断言在旧实现中也失败。改动后以下命令的 4 项测试均通过，涵盖四种错误码、避免回显错误详情、无哈希时不生成链接、查询不发送交易等检查。模拟超时码仅用于复现 UI，无法据此认定本次真实插件返回了相同的码。

```sh
node --test tests/e2e/me-wallet-extension.test.mjs tests/e2e/me-file.test.mjs
```

[演示环境约定](../decisions/render-demo.md) 说明 Render 重启会清空站内账号、文件和订单关联，链上记录仍保留。应保存购买哈希、买家地址、订单号和回执，查询原单时避免重复签名。
