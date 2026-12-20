# Meta Earth Wallet 线上购买实测

2026-12-20（UTC+8），[Praxis 线上站](https://praxis-demo-4h4j.onrender.com/)，Chrome。**未通过购买验收。** 官方插件成功回填买家地址、估算手续费并展示了两次同一订单的确认页。两次均未取得购买哈希，买家页面没有出现购买对应的「ME 已核验」或「托管中」。唯一已核验的交易是卖家用 med 上架。

**两份报价均已过期，买家未扣款。** 11:23:15，原订单刷新至核验区块 `5942105`，显示「待付款」，合约阶段「待确认」。11:23:35 的区块 `5942109` 再查，买家仍有 `5000000umec`，账户序号为 0，合约没有该订单。没有发起第三次请求。

## 环境与范围

- 代码基线为 `render-demo` 的 `7abc88c`。站点响应为 HTTP 200，CSP 包含 `script-src 'self'`。
- 目标插件为 Meta Earth Wallet v3.5.11（用户提供），Chrome ID 为 `baokghoddjopfpobfonciijjedpfbnfc`。
- [测试网 REST](https://beta-hub-1317.explorer-testnet.me/cosmos/base/tendermint/v1beta1/blocks/latest) 在检查时返回 `mechain_400-1`，节点最新高度为 `5941816`。这是测试前的网络快照。
- 普通订单合约为 `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt`。计划向合约托管 `1000000umec`（0.01 测试 MEC），手续费另计。
- [买家](https://beta-hub-1317.explorer-testnet.me/cosmos/bank/v1beta1/balances/me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q) `me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q` 的起始余额为 `5000000umec`。
- [备用卖家](https://beta-hub-1317.explorer-testnet.me/cosmos/bank/v1beta1/balances/me1cqdapa7c5j86q6cl0w905zgs86laa8q7tzd3ra) `me1cqdapa7c5j86q6cl0w905zgs86laa8q7tzd3ra` 的起始余额为 `44920000umec`。

## 商品上架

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

## 真实插件与第一份报价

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

## 同一订单刷新报价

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

## 最终查链结果

| 来源 | 结果 |
| --- | --- |
| 网页「刷新链上记录」 | 先后刷新到 `5942103`、`5942105`。已核验的交易列表只有卖家 `publish`。网页提示「还未查到付款入块。如果已经签名，请先刷新原单，勿重复付款。」 |
| REST 查询指定高度 | 以请求头 `x-cosmos-block-height: 5942109` 读取 [账户](https://beta-hub-1317.explorer-testnet.me/cosmos/auth/v1beta1/accounts/me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q)、余额和合约订单，三份响应的高度头均为 `5942109`。账户 `sequence="0"`，余额与初始值一致。合约返回 `praxis_exchange::Order` 对应记录 `not found`。该查询的 `code=2` 代表未找到记录，不是交易执行码。 |
| REST 发送记录与 RPC | 按 `message.sender` 搜索买家，REST 和 [RPC](https://beta-hub-26657.explorer-testnet.me/tx_search?query=%22message.sender%3D%27me19uzlpt7w0m6hylcmqztmerzytqa4c58k6kkw5q%27%22) 的结果均为 0 笔。11:23:37 附近，所查节点待处理交易数为 0。 |

这组结果说明在复核时买家未成功付款，也没有入块扣费。无法据此判定钱包是否完成本地签名，或交易是否曾在节点入块前被拒绝。

## 现场截图

截图只保留与本次测试相关的页面区域和钱包交易参数。确认页记录的是签名前的显示内容。

| 阶段 | 证据 |
| --- | --- |
| 在售商品与连接 | [市场空结果](me-wallet-extension-check/market.jpg) · [地址仍为空](me-wallet-extension-check/waiting.jpg) · [自动回填](me-wallet-extension-check/autofill.jpg) |
| 买家预览 | [付款托管](me-wallet-extension-check/preview.jpg) · [插件交易金额](me-wallet-extension-check/confirmation.jpg) · [GasFee、合约消息和 Memo](me-wallet-extension-check/gas.jpg) |
| 原单回查 | [等待确认](me-wallet-extension-check/pending.jpg) · [未返回明确结果](me-wallet-extension-check/uncertain.jpg) · [暂未查到及 null](me-wallet-extension-check/unconfirmed.jpg) |
| 刷新报价后 | [新手续费与消息](me-wallet-extension-check/renewed-gas.jpg) · [第二次结果不明确](me-wallet-extension-check/renewed-error.jpg) · [再次查询原单](me-wallet-extension-check/renewed-check.jpg) |
| 过期后核验 | [订单仍待付款](me-wallet-extension-check/unpaid.jpg) · [订单号和合约阶段](me-wallet-extension-check/order.jpg) · [仅有上架记录](me-wallet-extension-check/history.jpg) |

## 故障范围与本地修复

- 已确认官方插件能在该站点 CSP 下工作至交易预览。未见 `TX_GAS_ESTIMATE_FAILED`。未放宽 CSP，也未改动连接解析、合约参数或签名流程。
- 线上 [me-sign.js](../../apps/studio/web/views/me-sign.js) 的 `meError` 将多种错误合并成相同文案。钱包确认页能展示参数，无法从该文案判断具体失败点，也不能断定请求到达了广播节点。
- 本地为结果不明确的提示补充四个已知错误码，便于区分 `BRIDGE_REQUEST_TIMEOUT`、`BRIDGE_RESPONSE_INVALID`、`TX_SUBMIT_FAILED` 和 `TX_RESULT_INVALID`。保留先查链的提示，不把这些响应里的自由文本展示到页面。这是诊断改动，具体失败原因尚未确定。


[me-wallet.js](../../apps/studio/web/views/me-wallet.js) 的 `check()` 在无哈希时将 `null` 直接传给 DOM 的 `replaceChildren`，浏览器将其转换成了可见文本。现在只在已有哈希时追加交易链接。此改动未改变签名、广播、订单核验或重试逻辑。上述两次实测均发生在这项修复部署之前。

在 [扩展替身测试](../../tests/e2e/me-wallet-extension.test.mjs) 中先模拟 `BRIDGE_REQUEST_TIMEOUT`，再点击「查询链上结果」。修复前断言失败，实际文本以 `勿重复签名。null` 结尾。新增错误码断言在旧实现中也失败。改动后以下命令的 4 项测试均通过，涵盖四种错误码、避免回显错误详情、无哈希时不生成链接、查询不发送交易等检查。模拟超时码仅用于复现 UI，无法据此认定本次真实插件返回了相同的码。

```sh
node --test tests/e2e/me-wallet-extension.test.mjs tests/e2e/me-file.test.mjs
```

## 复测条件

上述线上的实测基线为 `7abc88c`。复测时应确认线上已加载能区分四种错误码的版本。按[演示环境约定](../decisions/render-demo.md)，Render 重启会清空站内账号、文件和订单关联，链上的上架记录仍保留。复测前须重新确认站内商品和链上版本的对应关系。若之后出现交易哈希，应先按哈希与原订单复查，避免重复付款。
