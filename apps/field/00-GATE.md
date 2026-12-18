# Praxis · 内部联调与验收

本包用于内部复现。入口以本文件为准。保留的历史页面和旧操作说明只用于兼容回归。请先阅读本目录的 ACCEPTANCE.md。英文独立复演见 RUN-EN.md。
新目录解压，不覆盖已经运行的实例。只使用本目录中的 START-TEAM.cmd、TEAM-QA.cmd 和 CHECK-ALL.cmd。旧说明与旧入口用于回归，请勿混用。Windows 需 Node.js 24，浏览器回归需 Chrome（可设置 CHROME_PATH），TLS 测试用 OpenSSL 3。主页面默认 http://127.0.0.1:18761 ，仅模拟 umec。英语按钮翻译主流程，用户原文与部分提示保留中文。此包不含用户数据库、凭据或钱包。

## 先检查
- TEAM-QA.cmd 仅跑本地测试。CHECK-ALL.cmd 在此基础上检查 RPC 和 REST 并运行 Rust 测试及构建；可选择最多三次计费的百炼合成输入测试。没有签名、没有真实转账。只读 Check-result.json 的结果。退出码 1 表示本地失败，2 表示还有外部证据待核对。Field-local.json 和 Field-check.json 为开发侧记录，不能代替现场复演。
- Rust 需要 cargo、rustc、wasm32-unknown-unknown 和 cosmwasm-check。测试网另需兼容的 meta-earth-js-sdk、四个测试身份、测试币和真实签名。没有可信构建与实际成功交易时，不得判定上链。

## 操作
1. 启动后负责人分别输入 author、reviewer、buyer 发一次性私密邀请。独立浏览器配置注册，账号小写字母开头，密码至少 12 位。管理员仅在人工核实本人身份后，于本机控制台输入 reset 加空格和用户名，私下交付十分钟一次性恢复码。成功改密后会话失效。服务端数据在 LocalAppData 下 Praxis/Gate4。团队内网访问须配置 PRAXIS_HOST、PRAXIS_CERT、PRAXIS_TLS_KEY，使用受信任证书，勿开放公网。
2. 作者可粘贴、手填或本机读取单个 UTF-8 的 .md / .txt 文件，最大 32 KiB。可用 example-source.md 练习。勾选脱敏原句。用本地模式，或授权百炼发送选中原句。服务从 DASHSCOPE_API_KEY 或 LocalAppData 下 Praxis/qwen-key.txt 读取密钥。按提示追问和确认试跑。修改原案例时选择原来源，切勿当作无关新事件。浏览器私有副本可用于复算，手动清除后无法修订。独立评审先记录预期，再提交六道题。评审不一致会停止销售。
3. 买家可输入“报名提交超时，可靠去重，最多补试2次，预算80万，价格优先”或 “write timeout, reliable deduplication, 2 retries, budget 800000 umec, price first”。仅支持这一模板与受限句式。明确确认后执行。保持原浏览器，恢复材料限 24 小时。复验后确认签收或拒收。未交付 900 秒到期，交付后验收期 600 秒。执行结果不确定时请先核对，禁止重跑。
4. 已结算后，使用控制台单独核对的公钥指纹导出签名凭证。用 node verify.js 文件名 指纹 在离线机核验。文件含任务和报告，禁止公开。签名只证明该本地发行方签署了模拟订单。
5. 测试网联调使用 ME-Desk.cmd。操作员先核对隔离测试钱包、构建、上传与实例化。作者选择已评审版本，输入实际作者、执行方和合约地址生成授权。旧授权需要重新生成。买家在重新询价后选择 ME 测试网，核对同一版本、金额、执行方、买方地址和用途。A 是正常成交，B 是独立的超时验收请求，另行询价和确认。每笔单独计价，网络费另计。浏览器生成私密导入码，离开页面即不可再显示。只在可信的买方操作终端使用。该操作员可读任务，不能与不受信任的卖方共用。业务服务不接收码。导入时粘贴作者授权 JSON 并输入 A 码，默认只处理 A。输入 B 再提供另一条码才增加超时单。私密码不是钱包密钥，不能独立签名。每个请求最长有效一小时，实际以版本到期时间和本机授权为准。请求过期只阻止新购买，不会替你向链上退款。
6. 单 A 需核对买入、领取、交付和签收四笔订单交易。A+B 时增加 B 的买入和到期主动退款。首次演练可使用初始组。继续测试可在操作台点新建订单组，随时切回原组核对。命令行入口支持 groups、new、select 订单组号。不同组共用测试钱包和合约。导入会生成独立测试网版本，还需登记、再次评审、逐步签名和回查。不要把虚构案例用于验收。订单页打开时自动核对操作台已有记录。只要索引不可用，就按待核实处理。保存 A 码以便原买家浏览器解密报告并复验任务。只有终端才可确认签收。操作台买入前尝试读取余额，完成后点核对成交与退款记录。默认按签名人支付费用估算，代付、其他交易或跨组并发时须人工复核。撤销本机请求不会逆转已广播交易。紧急撤回后还要单独签名暂停链上版本并检查退款。
7. 本地恢复镜像在服务端磁盘，原数据库缺失时停服，保留目录副本，确认原密钥与签名文件完整后运行 node recovery.cjs。已有原库不会被覆盖。恢复后重新登录、重新授权 ME。单机镜像不能保证磁盘损坏、断电写入、外部旧备份或用户已下载副本可恢复或销毁。

## 独立评测
在评测前用 node independent.cjs build 读取构建摘要。准备 reference.json，填 build、reviewer（匿名代号）、version（64 位小写十六进制）和 samples。每行有 id、caseHash（独立脱敏案例文件的 SHA-256）、dedupe 布尔值、limit 数字 0/1/2 和 answer（CHECK、STOP、RETRY1 或 RETRY2）。用 6–60 个不同案例覆盖六种组合。
运行 node independent.cjs freeze reference.json locked.json ，把输出摘要提前交给独立记录人。实际买家使用同一账号并导出每单凭证。observed.json 含 build、version 和 samples，每行填 id、caseHash 和 file（同目录的凭证文件名）。运行 node independent.cjs score locked.json 锁定摘要 observed.json 控制台公钥指纹 。评分从已签名的动作读取，不接收人工自报结果。评测材料的来源、盲态、时间和案例到任务的映射仍须真人核实。

## English quick start
Use Node 24 and a fresh folder. Run TEAM-QA.cmd for local checks or CHECK-ALL.cmd for extended diagnostics. Start START-TEAM.cmd and open the printed URL. Issue separate author, reviewer and buyer invitations in the terminal. Use separate browser profiles. Select a redacted Chinese example, confirm the rule and request review. Record all six expectations independently. Search and buy with simulated funds, verify the report, then accept or refund. Save the signed receipt and check the issuer fingerprint separately. Real chain transactions, live model quality and independent acceptance require separate evidence.
