# Praxis 1.2 · ME 测试网 Skill 订单

[English](me-testnet-skill.md)

## 2026-12-20 · Codex 购买三次套餐

Codex 通过独立会话中的 Praxis 采购 MCP 在 ME 测试网购买了一份 3 次的私有 Markdown 技能。新实例沿用 code 199。[订单 7abee47ea15d46bf9c85e1a413422473](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1exh4c8tv7jr97vsryupjhjhamexgt9keguwa0ddzch7dqs3hdfzq60zxpa/smart/eyJvcmRlciI6eyJidXllciI6Im1lMXZrM2E1cnpsdXg0ZWx4eXphdXlnNTk0MDhjN2R0NXhwcDQ3em11IiwiaWQiOiI3YWJlZTQ3ZWExNWQ0NmJmOWM4NWUxYTQxMzQyMjQ3MyJ9fQ%3D%3D) 总价 0.01 测试 MEC。核对时状态为 `delivered`，资金在托管中。未签收，未退款。

| 交易 | 区块 | 核对 |
| --- | ---: | --- |
| [init](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/A903CF7C0F4B15A8F59A175B3226894A0D089A892A157AA9E9D9C98745F28626) | 5944668 | `code=0` |
| [publish](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/A47294BE520CC9D9AB2EF9351C1D6BDF7EFEC1B2E0AB7688161C7B8670223528) | 5944811 | `code=0` |
| [grant-seller](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/0D1E1219DF2888D071A958C7E03649DA55F8213F0626567A6391E5AE697A712E) | 5944832 | `code=0` |
| [grant-buyer](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/C497790FF745D5A58DCA0C159FD08FBC16876473ACA5BFCC1B7D40798088A5F9) | 5944906 | `code=0` |
| [buy](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/FBF8F757DC71AEF861F700346607CE17AEB575E3CED74345546D834D009178ED) | 5944914 | `code=0` |
| [claim](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/8538712422792ABA0F9FEA0435A7BA4FB977312B2F09DA8BDE400162D8754390) | 5944916 | `code=0` |
| [deliver](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/FE20086BE84461D2A10A24104B134BA061BD98211A606B14FF0EF864B264DC46) | 5944923 | `code=0` |

合约记录首次领取和交付。条款摘要绑定总次数和总价。第 2、3 次由 Praxis 签发用量回执，服务重启后从同一订单继续，重复请求不额外扣次。第 4 次被拒绝。首单交付后至拒绝第 4 次，买卖双方余额和钱包序号均未改变。链上命令核验上架、支付、领取和交付。后续用量需从买家订单核验，公链不提供用量明细。

```sh
PRAXIS_ME_SKILL_CONTRACT='me1exh4c8tv7jr97vsryupjhjhamexgt9keguwa0ddzch7dqs3hdfzq60zxpa' \
PRAXIS_ME_SKILL_VERIFIER='9upme2ZMVnmgAzwl4v1lIZbQ4dnxV9OX1zTJSS67IpI=' \
node scripts/check-me-order.mjs --skill me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 7abee47ea15d46bf9c85e1a413422473
```

## 2026-12-19 · 历史单次实例

2026-12-19，链 `mechain_400-1`。**[单次订单 1dfbfed768b94bbcace244ea009ab20a](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvcmRlciI6eyJidXllciI6Im1lMXZrM2E1cnpsdXg0ZWx4eXphdXlnNTk0MDhjN2R0NXhwcDQ3em11IiwiaWQiOiIxZGZiZmVkNzY4Yjk0YmJjYWNlMjQ0ZWEwMDlhYjIwYSJ9fQ%3D%3D) 已完成**。买家主动签收，合约将全部 `1000000umec`（0.01 测试 MEC）支付给新作者。实例化及新单五笔调用均为 `code=0`。同一实例另有一笔[原单](#原单仍在托管)，未计入成交。

## 实例与信任边界

| 项目 | 链上值 |
| --- | --- |
| [合约地址](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a) | `me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a` |
| [代码 199](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/code/199) | `praxis_exchange` 1.2.0，SHA-256 为 `7fd72f025a58f99d2b53db1a1befaf296a02039fd743fde378b1b2b5b82f5d7c` |
| 创建者 | `me1krmqh02zu9zecrp6yyt5j0cnee4h5r3erdkus0` |
| 标签与权限 | `praxis-exchange-1.2-skill`，`--no-admin`，无附款，不可升级 |
| [初始化消息与服务公钥](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJjb25maWciOnt9fQ%3D%3D) | `{"verifier":"RzWoTZGYpbES/S6YfV44sbpaqtPvdP68Fcx97aDOi+w="}` |
| RPC | `https://beta-hub-26657.explorer-testnet.me:443` |
| REST | `https://beta-hub-1317.explorer-testnet.me` |

从初始化交易的 `instantiate` 事件读取 `_contract_address`，再查元数据和 `config`。实例固定了 32 字节 Ed25519 公钥（标准 Base64），报价最长 300 秒，交付与验收各 86,400 秒，每单 1 次，作者分成 10,000 基点。

**合约只能证明受信执行服务签署了相应声明。** 它无法独立证明链下如何运行、作者专业能力或 Skill 质量。本次用合成数据和本机执行服务测试，未做独立质量评审。查询依赖所用节点，未进行共识轻客户端验证。

本记录只保留公开证据。交易和本文都不含任务正文、交付正文或随机盐。核对完成后已清理临时测试材料，读者可复验签名和结算，无法仅凭公开材料从正文重新计算带盐承诺。

| 部署 | 高度 | UTC 时间 | code | 核对结果 | 交易哈希 |
| --- | ---: | --- | ---: | --- | --- |
| 既有上传 | 5928012 | 08:08:32 | 0 | `store_code` 为 199，校验和一致 | [`7EC014A3CB7E1BD6801692F463A72D575388A15053B1A1485CB4BFC3C3CF8D43`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x7EC014A3CB7E1BD6801692F463A72D575388A15053B1A1485CB4BFC3C3CF8D43) |
| `instantiate` | 5928230 | 08:26:24 | 0 | 创建者、公钥、版本及空管理员一致 | [`ADFB6DD035F4CE25A131C566F75F3179E20A1157085EFAFF4ED3E61AD85B7A27`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0xADFB6DD035F4CE25A131C566F75F3179E20A1157085EFAFF4ED3E61AD85B7A27) |

## 完成单

| 字段 | 值 |
| --- | --- |
| 作者 | `me1vknldx6ju73ztvdafxmq9lsadjssn69j47juu7` |
| 买家 | `me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu` |
| [订单 ID](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvcmRlciI6eyJidXllciI6Im1lMXZrM2E1cnpsdXg0ZWx4eXphdXlnNTk0MDhjN2R0NXhwcDQ3em11IiwiaWQiOiIxZGZiZmVkNzY4Yjk0YmJjYWNlMjQ0ZWEwMDlhYjIwYSJ9fQ%3D%3D) | `1dfbfed768b94bbcace244ea009ab20a` |
| Skill ID 与修订 | `6b5e70112efd4bec81451d71b5058cfd`，修订 1 |
| [发布版本](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvZmZlciI6eyJhdXRob3IiOiJtZTF2a25sZHg2anU3M3p0dmRhZnhtcTlsc2FkanNzbjY5ajQ3anV1NyIsInZlcnNpb24iOiI4N2ZjNjQyYmFhM2YzNTk4NjAyMmU4MjU5MjExM2M5NTEwZjJlZTk1MzE2N2E3ODFkYjdkZWQwODFiNGQ2YTViIn19) | `87fc642baa3f35986022e82592113c9510f2ee953167a781db7ded081b4d6a5b` |
| 条款 `terms` | `2a876fffe69da642dd0dda6ee2b593e12ef25dace30aa1e697977dab85b3509a` |
| 生成包 `build` | `702c57bf26461676e24d46901d109c487d38ab6d68cc84122c38b3d08d8aea53` |
| 核验记录 `validation` | `7cef89ccf1193428f152c23bfdc6bed44211e0e3c44fd30b670d408139654c74` |
| 执行器 `executor` | `56f835f87a85bff8e579b79b9fe9b8f8e8dacb404437e24cd4ce3609ab994542` |
| 任务 `task` | `b7f0fcbb827de538fa298ce11d8f84ec3949446ae77c47c95da923b48a22b04f` |
| 报告 `report` | `3214ec5c5e2bcd75f04f99369a01c2821c6d70d34134bee90ebea69e40bc9bb6` |

| 步骤 | 高度 | UTC 时间 | code | 核对结果 | 交易哈希 |
| --- | ---: | --- | ---: | --- | --- |
| `publish` | 5928637 | 08:59:43 | 0 | `listed=true`，`revoked=false`，证书通过验签 | [`7FA6E38439A44E1B6949EC74C93005ED2EB58EC677F4A6CFA33433DDA8A4D913`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x7FA6E38439A44E1B6949EC74C93005ED2EB58EC677F4A6CFA33433DDA8A4D913) |
| `buy` | 5928651 | 09:00:52 | 0 | `escrow`，剩余 1 次，买家向合约托管 0.01 MEC | [`5458C1274D376B76A2B38145225C629C102C80E5F64F63DF3F8B3C91A44226E6`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x5458C1274D376B76A2B38145225C629C102C80E5F64F63DF3F8B3C91A44226E6) |
| `claim` | 5928665 | 09:02:01 | 0 | `running`，剩余 0 次，交付期限不变 | [`26945CC7F35CA9432065106250AA2D7E65718DADCEDB1CED47577431DF67B3B7`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x26945CC7F35CA9432065106250AA2D7E65718DADCEDB1CED47577431DF67B3B7) |
| `deliver` | 5928681 | 09:03:19 | 0 | `delivered`，报告摘要和回执一致，开始验收期 | [`C3E982A4030798F1E75018EE9C11F71B58243BB6C835F6552CD1661323D111AA`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0xC3E982A4030798F1E75018EE9C11F71B58243BB6C835F6552CD1661323D111AA) |
| `accept` | 5928693 | 09:04:18 | 0 | `completed`，剩余 0 次，合约向作者支付 0.01 MEC | [`66ED0BF98460D17775E1F33D9DE306A7FD9BCA5707D8C0976D1DC20408FBDF96`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x66ED0BF98460D17775E1F33D9DE306A7FD9BCA5707D8C0976D1DC20408FBDF96) |

初始化和五笔调用均使用 `med` v2.0.20 的 `--generate-only` 生成未签名预览，由用户核对并在本人终端签名。上链后先用 `med q tx` 核对高度与返回码，再分别查询 `config`、`offer` 或 `order`。买单报价截止于 09:05:13.154 UTC，实际入块时间为 09:00:52.53433173 UTC，处于有效窗口内。

用 [Studio 运行器](../../apps/studio/src/exchange/skill-runtime.mjs) 试算合成退货复核规则的三个分支。更换作者后重新计算版本和条款，重新生成包和核验承诺。两次使用同一执行器，因此执行器指纹相同。领取确认后，`runApproved` 使用本单绑定的输入执行。签名前复算任务与报告摘要，按 [attestation.mjs](../../packages/exchange/attestation.mjs) 的 `releaseBytes` 和 `deliveryBytes` 生成有固定顺序的 UTF-8 JSON 字符串数组。Ed25519 直接签署序列化后的数组字节。以下摘要只用于复核签名原文。

| 签名原文 | SHA-256 |
| --- | --- |
| 发布证书 `certificate` | `b1370edc3b0143ba98659a42221863d2be9a26a3a20fbf185d253777b0875100` |
| 交付回执 `receipt` | `66a9b07089b3816493b9c68ba87666d30786463cf205d7949e7d178161a2f83f` |

签收时原样提交交付交易中的 `report` 和 `receipt`。从链上读出的发布证书及交付回执均通过同一公钥验签。离线把本单回执的订单号换成原单编号，或替换报告摘要，验签均失败。使用实际区块纳秒时间与消息逐步在 `cosmwasm-vm 1.5.11` 重放，五笔调用的最终状态和转账指令与链上相符。

### 资金核对

1 测试 MEC = 100,000,000 umec。实例化和本次各笔合约调用均使用 gas 上限 1,000,000，手续费每笔 50,000 umec。完成单的五笔手续费合计 250,000 umec，其中新作者承担三笔，新买家承担两笔。签收前后按 `med q bank balances` 查询如下。

| 账户 | 签收前（umec） | 签收后（umec） | 变化（umec） |
| --- | ---: | ---: | ---: |
| 新作者 | 199,850,000 | 200,850,000 | +1,000,000 |
| 新买家 | 198,950,000 | 198,900,000 | −50,000 |
| 合约 | 2,000,000 | 1,000,000 | −1,000,000 |

买入和签收的 `transfer` 事件分别确认买家到合约、合约到新作者各转入 `1000000umec`。签收没有再次扣取价款。合约余款与原单未结托管额一致。

## 原单仍在托管

原单在买入后遇到本地钱包别名被覆盖的问题。原地址的 `claim` 在本地签名前报 `key not found`，未产生交易哈希。原钱包已停止用于本次操作。经用户确认，保留原单，用隔离的 `file` 钥匙库和新的买卖地址另开一单。新钱包不能接管原单。

| 字段 | 原单数据 |
| --- | --- |
| 作者 | `me1krmqh02zu9zecrp6yyt5j0cnee4h5r3erdkus0` |
| 买家 | `me17r6h5vt8w5g2u8n5up5pxlksgawdyh5ktvf9f3` |
| [发布版本](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvZmZlciI6eyJhdXRob3IiOiJtZTFrcm1xaDAyenU5emVjcnA2eXl0NWowY25lZTRoNXIzZXJka3VzMCIsInZlcnNpb24iOiIwMGJiMjgyNjBmYTI0N2RmZmFjMGNiYWQ5MjRkODEwNTg1MTQ0MWRlOThkODQ5NWJjMWU3MGY5ZTlhMTVhYTVjIn19) | `00bb28260fa247dffac0cbad924d8105851441de98d8495bc1e70f9e9a15aa5c` |
| [订单 ID](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvcmRlciI6eyJidXllciI6Im1lMTdyNmg1dnQ4dzVnMnU4bjV1cDVweGxrc2dhd2R5aDVrdHZmOWYzIiwiaWQiOiJjZTY5MmFiZmRkY2U0NjdhODM5YjA5ZGZkZjViYzgyZiJ9fQ%3D%3D) | `ce692abfddce467a839b09dfdf5bc82f` |
| 交付截止（UTC） | 2026-12-20 08:29:11.205347987 |

| 步骤 | 高度 | UTC 时间 | code | 核对结果 | 交易哈希 |
| --- | ---: | --- | ---: | --- | --- |
| `publish` | 5928248 | 08:27:52 | 0 | 原版本已上架 | [`E8A11ED3E4CD903B6F5649A9E644CD3705D95A74FE0FE0B0095A9D88F56373A2`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0xE8A11ED3E4CD903B6F5649A9E644CD3705D95A74FE0FE0B0095A9D88F56373A2) |
| `buy` | 5928264 | 08:29:11 | 0 | `escrow`，剩余 1 次，托管 0.01 MEC | [`3ED9B19338ADC3D26F9DCEC1F875051DDDEAD96C7972A29E0B34115AE79DC33C`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x3ED9B19338ADC3D26F9DCEC1F875051DDDEAD96C7972A29E0B34115AE79DC33C) |

截至 2026-12-19 09:06 UTC 复查，原单仍为 `escrow`，原版本仍为 `listed=true`、`revoked=false`。两个上架均为单次链路测试所用，没有常驻交付服务，请勿继续购买。交付前原买家可调用 `refund`。若届时仍未交付，逾期后任何人可触发 `return_funds`，资金仅能退回原买家。合约不会自动退款。本次未执行退款、下架或撤销。

## 领币与排障记录

| 资金准备 | 高度 | UTC 时间 | code | 核对结果 | 交易哈希 |
| --- | ---: | --- | ---: | --- | --- |
| 原地址入账 | 5928159 | 08:20:35 | 0 | 同一笔交易为原作者和原买家各转入 0.8 MEC | [`C0118F0D5E25090610D87BCDC8229BE94FCDDA7E9F236B23E936F7A790060B8F`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0xC0118F0D5E25090610D87BCDC8229BE94FCDDA7E9F236B23E936F7A790060B8F) |
| 新作者领币 | 5928582 | 08:55:13 | 0 | 到账 2 MEC | [`688745828531547C69A5F6139481031152EA5AFA86A59F7954BA13734BA35DDE`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x688745828531547C69A5F6139481031152EA5AFA86A59F7954BA13734BA35DDE) |
| 新买家领币 | 5928611 | 08:57:36 | 0 | 到账 2 MEC | [`713C31725E84E2B9BFF2C7C100D8DFEB49473AA18EE39230322A89A3CBB386F0`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x713C31725E84E2B9BFF2C7C100D8DFEB49473AA18EE39230322A89A3CBB386F0) |

- 初次查询余额为零。等待用户完成领币后，用收款地址筛选 `transfer.recipient`，逐笔按哈希核对入账金额，再查余额。
- 构建缓存中的 Schema 为 1.0.0。改用 1.2.0 发布包内的 `schema/praxis_exchange.json`，按文件清单及[合约源码](../../packages/exchange/contract/src/lib.rs)核对字段。
- [预览适配器](../../packages/exchange/me.mjs)固定了不同的实例标签。使用 `med tx wasm instantiate --generate-only` 保留本次标签。仅使用公开地址预览，去掉要求额外账户号和序号的 `--offline`。
- `--broadcast-mode sync` 的初始响应可能显示高度 0。只有查询到实际区块、`code=0` 及相符的合约状态后才继续。本次对表中 12 个交易哈希均复算了 RPC 返回的原始交易字节 SHA-256。

## 只读复核

以下命令在仓库根目录用 `med`、`jq` 和 Node.js 运行，无需解锁钱包。先查签收交易及全额放款事件。把查询哈希换成表中其他哈希即可逐笔核对返回码与高度。

```sh
~/go/bin/med q tx 66ED0BF98460D17775E1F33D9DE306A7FD9BCA5707D8C0976D1DC20408FBDF96 \
  --chain-id mechain_400-1 --node https://beta-hub-26657.explorer-testnet.me:443 \
  --home ~/.mechain --output json | jq '{
    txhash, height, code,
    transfers: [.events[] | select(.type == "transfer") |
      (.attributes | map({key, value}) | from_entries) |
      select(.amount == "1000000umec")]
  }'
```

再从该实例读取配置、版本和已完成订单，使用固定的服务公钥验证两份声明。

```sh
node --input-type=module <<'NODE'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { releaseBytes, deliveryBytes, verifySignature } from './packages/exchange/attestation.mjs'

const chain = 'mechain_400-1'
const rpc = 'https://beta-hub-26657.explorer-testnet.me:443'
const contract = 'me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a'
const verifier = 'RzWoTZGYpbES/S6YfV44sbpaqtPvdP68Fcx97aDOi+w='
const buyer = 'me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu'
const id = '1dfbfed768b94bbcace244ea009ab20a'
const author = 'me1vknldx6ju73ztvdafxmq9lsadjssn69j47juu7'
const version = '87fc642baa3f35986022e82592113c9510f2ee953167a781db7ded081b4d6a5b'
const query = msg => JSON.parse(execFileSync(homedir() + '/go/bin/med', [
  'q', 'wasm', 'contract-state', 'smart', contract, JSON.stringify(msg),
  '--node', rpc, '--chain-id', chain, '--home', homedir() + '/.mechain', '-o', 'json'
], { encoding: 'utf8' })).data
const config = query({ config: {} })
const offer = query({ offer: { author, version } })
const order = query({ order: { buyer, id } })
assert.equal(config.chain_id, chain)
assert.equal(config.version, '1.2.0')
assert.equal(config.verifier, verifier)
assert.equal(offer.price, '1000000')
assert.equal(offer.license, 'single_use')
assert.equal(offer.author, author)
assert.equal(offer.version, version)
assert.deepEqual([order.id, order.buyer, order.phase, order.remaining], [id, buyer, 'completed', 0])
for (const key of ['author', 'version', 'price', 'terms', 'skill']) {
  assert.deepEqual(order[key], offer[key])
}
assert.ok(verifySignature(verifier, releaseBytes(chain, contract, author, offer), offer.certificate))
assert.ok(verifySignature(verifier, deliveryBytes(chain, contract, order), order.receipt))
console.log(order.phase, order.price + 'umec', 'certificate OK', 'receipt OK')
NODE
```
