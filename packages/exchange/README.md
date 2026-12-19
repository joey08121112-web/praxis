# Praxis 按次交易合约 · ME 测试网部署包

**交付状态为本地验证，未广播。** 没有分配 code ID、合约地址或真实交易哈希。包内不含钱包、密钥、账户数据或客户原文。`deployment.json` 中的 `null` 表示尚未产生链上值。此版本只接受 `mechain_400-1`。

## 1　先在离线环境核对

以下命令在解压后的目录执行。前两条只需要 SHA-256 工具和 Node.js 24 或更高版本，无需安装 npm 依赖。

```sh
shasum -a 256 -c SHA256SUMS
node verify.mjs
node verify.mjs examples/skill-plan.json
```

Linux 也可用 `sha256sum -c SHA256SUMS`。请另从可信渠道获取 ZIP 摘要核对外层文件。包内清单只能发现意外修改，无法证明分发者身份。

`examples/plan.json` 来自两个临时账号和独立买卖进程。每条样例从空合约重放五次调用。一笔签收向作者转出 35,000,000 umec，另一笔全额退回原买家。没有联网或转移真实资产。对 Studio 导出的单笔私密 JSON 回执，可运行 `node verify.mjs /安全目录/本单.json`。命令会先复算承诺，再执行 Wasm 并检查状态和转账指令。请勿向第三方上传回执，里面有问题、交付文本和校验用的随机盐。

## 2　包内材料

| 路径 | 用途 |
| --- | --- |
| `artifacts/praxis_exchange.wasm` | 可部署的 1.2 CosmWasm 二进制。Studio 直接执行同一文件 |
| `artifacts/praxis_exchange_v1.wasm`、`artifacts/praxis_exchange_v1_1.wasm` | 只用于按原规则完成或离线重放 1.0、1.1 下已有的本机订单，不要部署 |
| `deployment.json`、`SHA256SUMS` | 部署参数、代码摘要、文件清单 |
| `contract/` | Rust 合约、依赖锁、测试、构建及生成接口定义的代码 |
| `schema/praxis_exchange.json`、`schema/raw/` | 完整 ABI、初始化、交易、查询与响应的 JSON Schema |
| `replay/` | 独立的 Rust cosmwasm-vm 重放器 |
| `local-vm.mjs`、`commitments.mjs`、`messages.mjs` | 受限本地宿主、摘要编码和交易消息映射 |
| `me.mjs`、`preview.mjs`、`chain-check.mjs` | 无签名的 protobuf 消息预览与只读核对 |
| `examples/network.template.json` | 普通订单网络配置模板。Skill 另需服务公钥和相应的公开签名 |

## 3　授权、资金与时限

1. 作者签发 `publish`。提供者取自签名交易的 `info.sender`。同一作者与同一版本只能登记一次，登记后不能改价或覆盖。更新条款需要新版本。`skill_id` 与订单 `id` 是 32 位小写十六进制字符串，版本和摘要是 64 位。输入只认 Schema 字段。
2. 买家签发 `buy`。有效期严格晚于区块时间且最多 300 秒。只接受一笔精确的 `umec` 存款。按 ME 测试网元数据，1 MEC 对应 100,000,000 umec。Studio 的价格整数 1 对应 1,000,000 umec。可选范围 0.01–10.00 测试 MEC。拒绝自购、金额或币种不符、重复订单以及未上架版本。
3. 作者签发 `claim`，需匹配版本和任务承诺。每单只有一份单次使用许可，领取后剩余调用从 1 变为 0。私有判断、模型推理、Agent 执行和交付文本都在链下。作者签发 `deliver` 登记交付摘要。交付期限从托管开始算 24 小时，验收期限从交付开始另算 24 小时。
4. 买家核对正文和摘要后签发 `accept`，托管款全额支付给该版作者。交付前买家可随时签发 `refund` 全额退款。交付后买家只能在 24 小时验收期限内拒收退款。期限届满仍未签收或拒收，视为接受，任何人都可调用 `release`，托管款只会付给该版作者。此后买家不能再退款。聚合平台不抽成。手续费另由发送者承担。最终状态不可再次放款或退款。
5. 作者签发 `retire` 停止新订单，原订单仍可履行。`revoke` 永久撤销该版本并阻止交付、放款和新订单。交付前逾期，或版本被撤销后，任何人均可调用 `return_funds`，只会退给原买家。撤销优先于 `release`，已撤销版本的已交付订单也退给买家。链上需逐单调用，合约不会自行定时发送交易。Studio 本地紧急撤销会在同一数据库事务中处理该版所有未结订单。
6. 1.2 起把交付后的默认结果改为结算给作者。买方仍可在验收期限内读完报告后拒收，作者承担这段时间内被拒付的风险，但买家不处理时不再自动退款。1.1 及更早版本下的订单仍按原规则逾期退回买家。规则只约束一次领取和有效交付，无法阻止接收者复制内容，也无法证明建议质量、真实作者的专业能力或链下模型确实执行。公开试运营前仍需解决争议、反滥用、身份绑定与审计。

### 1.1 的 Skill 版本与回执

一份合约可同时处理普通订单和带版本声明的 Skill 订单。实例化传 `{}` 时只支持普通订单。若要支持 Skill，初始化必须传 `{"verifier":"<32 字节 Ed25519 服务公钥的标准 Base64>"}`。公钥固定在该实例，卖家不能自行替换。示例中的公钥只用于合成重放。1.0 的 Wasm 仅供已存在的普通单离线核验，1.1 的 Wasm 仅供已存在的订单按原规则完成和核验，切勿与新实例混用。

| 阶段 | 额外消息和约束 |
| --- | --- |
| `publish` | `skill` 包含 `build`、`validation`、`executor` 三个 64 位十六进制承诺。服务签发 `certificate`，核验域、链、合约地址、作者、商品、修订、版本、条款、价格、币种、单次许可及三项承诺 |
| `buy` 和 `claim` | 必须带相同的 `skill`。遗漏、换包、换执行器或将普通订单冒充为 Skill 都会拒绝 |
| `deliver` | 服务签发 `receipt`。签名绑定域、链、合约、双方、订单号、版本、条款、价格、币种、三项承诺、任务与报告摘要 |
| `accept` | 买家确认同一报告摘要和已验签的回执，缺少任一项均不能放款 |

签名均为 64 字节，使用标准 Base64。签名原文是 `attestation.mjs` 中固定顺序的 UTF-8 JSON 字符串数组。可用 `node verify.mjs /安全目录/本单.json --passport 原报价摘要 --verifier 可信公钥` 核对完整本单凭证。仅有汇总重放样例时可指定 `--verifier`。随附公钥只能验证材料自洽。执行服务须另行保管签名密钥并核实作者实际授权和执行过程。合约看不到私有包内部，签名无法排除该服务虚报，亦不构成独立质量评审。

## 4　复现构建

固定 Rust 1.80.0、CosmWasm 1.5.11 和随包锁文件。初次准备依赖需要本地缓存或访问公开软件源。构建脚本把 Rust 源码路径换成固定路径，减少不同机器的产物差异。在新目录执行以下命令，不会访问钱包。

```sh
rustup toolchain install 1.80.0 --profile minimal --target wasm32-unknown-unknown
node contract/build.mjs
cmp contract/target/wasm32-unknown-unknown/release/praxis_exchange.wasm artifacts/praxis_exchange.wasm
rustup run 1.80.0 cargo test --locked --manifest-path contract/Cargo.toml
cosmwasm-check artifacts/praxis_exchange.wasm
rustup run 1.80.0 cargo run --locked --release --manifest-path replay/Cargo.toml < examples/plan.json
rustup run 1.80.0 cargo run --locked --release --manifest-path replay/Cargo.toml < examples/skill-plan.json
```

需要时用 `rustup run 1.80.0 cargo install cosmwasm-check --version 1.5.11 --locked` 安装检查器。若 PATH 中还有系统 Cargo，先将 `$HOME/.cargo/bin` 放到 PATH 首位。重建摘要不一致时暂停部署，核对源码、编译器与锁文件。发布脚本还会从源码生成 Schema，并拒绝与应用固定摘要不符的二进制。

## 5　未来测试网交接

**本轮到未签钱包交易为止。** 消息由 `cosmjs-types` 编码为 Cosmos protobuf Any，`value` 为 Base64 字节。包不包含账户序号、费率、Gas 上限、钱包签名或广播功能。除 `read-testnet` 外，代码不访问任何 ME 节点。

Skill 试点须在网络配置中额外填写实例的公开 `verifier`。换合约地址或身份后，本机签名不再适用。`node preview.mjs skill-statements network.json receipt.json` 仅输出待核对声明原文的 Base64。独立执行服务必须自行核对本版授权和本单运行结果，禁止盲签。分别取得发布声明 `certificate` 和交付声明 `receipt` 后才可对有交付的本单运行 `order` 预览。尚未交付时只需要发布声明。这是离线核对流程，实际服务签发、密钥托管和钱包控制权核验仍待接入。

在解压目录运行 `npm ci --ignore-scripts --no-audit --no-fund` 安装可选适配器依赖。将 `examples/network.template.json` 复制到安全目录，逐步填入真实**公开**信息。不要在 JSON、环境、聊天或命令行中写入助记词、私钥或用户密码。

```sh
node preview.mjs store network.json > unsigned-store.json
node preview.mjs instantiate network.json > unsigned-instantiate.json
node preview.mjs order network.json receipt.json > unsigned-order.json
```

- 上传阶段只需要部署者 `sender` 与指定测试网。输出 `MsgStoreCode` 内嵌已核验的二进制。后续如另获授权，使用独立 ME 钱包服务或 `med` 核对完整消息、链 ID 和费用，再由部署者决定签名。不要自动广播。
- 初始化阶段必须从**本次上传成功回执**提取 `codeId`，查询节点确认 `data_hash` 等于 `deployment.json` 的摘要。仅支持普通单时用 `{}`，启用 Skill 必须在 `MsgInstantiateContract` 中配置 `verifier`，无附款、无管理员、不可升级。上线前先确认该不可逆选择。禁止用列表里的最新 ID 猜测。
- 从初始化回执取 `_contract_address`，核对链、code ID、无管理员和 `config`。填入 `contract`、`author`、`buyer` 才能预览订单。账户使用 `me` 前缀的 20 字节地址，合约为 32 字节。两个签名人必须不同。本机 DID 不代表钱包身份。
- `order` 用本单回执重建每个阶段的预期消息。它将网络、合约和提供者地址绑定到条款摘要，并依次重算输入与交付承诺。绝不延长旧报价。历史样例过期后只能用于检查。此操作不会把本地订单或额度迁成链上资产。真正试点须先验证 DID 和钱包控制关系，取得新的逐单确认，并按实时区块时间核对有效期。不得批量预签放款。
- 每个阶段应单独签署、核实到账，再进入下一阶段。撤销与退款在不同的交易中执行。签名人、交易费、最大支出和异常处理策略需另行确定。禁止把原文、随机盐、私有凭据或个人资料放进 memo、事件和消息。

如将来已有外部交易，按 `steps` 顺序填入大写哈希列表 `hashes`。`node preview.mjs compare network.json receipt.json evidence.json` 仅对比离线节点快照。显式运行 `node preview.mjs read-testnet network.json receipt.json` 才会向 ME 测试网固定 RPC、REST 端点发送只读 GET 请求，会向节点暴露查询的公开标识。对照包括链与高度、Wasm 指纹、配置、交易原始字节哈希、唯一合约消息、发送人、金额、事件、转账和当前状态。它依赖节点提供的结果，未实现共识轻客户端或钱包签名验证。交易不可查、节点不同步、回执和计划不一致时，保留待核对状态，不应自动重发。

## 6　资料

- [ME 官方合约开发指南](https://github.com/openmetaearth/me-docs/blob/main/docs/development-guides/developer-guide/smart-contract-development.md)
- [ME 测试网链标识与同步状态](https://beta-hub-26657.explorer-testnet.me/status)
- [umec 单位元数据](https://beta-hub-1317.explorer-testnet.me/cosmos/bank/v1beta1/denoms_metadata/umec)
- [CosmWasm 1.5.11 消息与执行接口](https://docs.rs/cosmwasm-std/1.5.11/cosmwasm_std/)
