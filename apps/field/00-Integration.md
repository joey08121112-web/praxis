# Praxis RC6Q2 联调补充 · 2026-12-15

只把 Praxis-Blind-Q2.html 交给独立评测者。每人领取唯一匿名编号，离线独立作答，导出 Q2-编号.json。请在看过模型结果前锁定答案并保留原文件。12 题为固定虚构案例，含两组复述。编号隔离不证明语义独立。需另由团队审查案例来源、人员独立性及真实留出集，不以本试卷代替真实业务验证。

在本包目录运行 node score-blind.cjs E1,E2 Q2-P01.json Q2-P02.json。把 E1,E2 换成实际训练编号。输出对照上限 1 和上限 2 的一致性、退步、提升、复述与不同意的题号。相同作答仅提示人工复核。评分依据为个人判断和固定规则的对比，不代表个人正确率。

## 构建
Rust 官方站 https://rust-lang.org/tools/install/ 。已安装 Windows MSVC 工具链和 C++ 构建工具时，运行 rustup target add wasm32-unknown-unknown、cargo install cosmwasm-check --locked --version 1.5.11，然后运行 RUST-CHECK.cmd。备选方案为已有的私有 GitHub Actions 工作流。provision.cjs 的 artifact 函数读取本地构建目录，不直接接受未经核验的独立 Wasm 文件。当前尚无审核通过的构建。

## 签名端接入
本包不含官方 SDK 依赖、钱包或私钥。先在可信环境核对 meta-earth-js-sdk 包版本、锁定依赖，使用专用测试账户。按 https://docs.mec.me/docs/development-guides/developer-guide/js-sdk/ 为实际签名端实现受信任的 openWallet 回调。只向该回调传入 SDK 钱包对象，由本机持有人完成授权并返回本次已解锁的公开地址。不要把密钥或助记词填入 config、聊天、日志或命令行。未验证 SDK 真实网络兼容性，签名端需校验地址和实际链号。
1. 使用 require('./provision.cjs') 返回的模块 p。钱包入口 await p.connect(openWallet) 固定 testnet。先用作者账户。配置 c 从 ops/config.example.json 复制，填入四角色公开地址和本地已核验构建的摘要。未部署前可留空 contract。
2. await p.intent(c,'store') 生成上传意图。持有人在钱包端核实发送者、摘要、链号、费用后才可调用 await p.send(c,approved,wallet,buildDir,journalDir)。approved 是已核过的完整意图，buildDir 为含 build.json 的目录。返回哈希只代表待查。以网络确认的 code ID 填入 c.codeId，数字类型。
3. 改用 instantiate 生成实例化意图。先核对 reviewer 与代码哈希，逐笔审批，发送后确认链上地址，填入 c.contract。执行 await p.verifyContract(c)，核对创建者、代码、无管理员及配置。人工另核交易成功、资金和费用。SDK 必须从专用测试钱包初始化，不允许无交互盲签。
4. 发布和评审由对应账户分别执行，之后按 00-Q2.md 走交易和对账。所有操作复用同一记录目录。遇到未知结果先查链，禁止直接重提。模块未连接工作台按钮，不自动发送任何交易。
5. node provision-test.cjs 及 node ops/test.cjs 使用模拟 SDK 和节点。真实网络只读取过 /status 和 /cosmwasm/wasm/v1/codes/params，未取得链上执行记录。

新版百炼复测运行 QWEN-CHECK.cmd，最多三次调用，产生本地 qwen-result 文件。仅有 HTTP 成功且每例 PASS 方可记录。无可用工具链、答卷或实链凭证时，对应验收项仍待核。
