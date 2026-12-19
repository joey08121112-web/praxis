# Praxis Skill 实验室

这是[私有 Skill 架构方案](../../docs/architecture/skill-production.md)的源码证据和离线实验。使用虚构作者、合成事件、内存 SQLite 和模拟的异步草稿箱。未调用真实记忆或外部模型 API，未创建真实授权、市场记录或订单。Studio 已单独实现[前两阶段](../../docs/decisions/private-skills.md)，产品不导入这些实验脚本。可选的本机采访模型有自己的隔离依赖。

## 1. 三个上游项目各自解决哪一个问题

固定版本为 [distill-me · c608f09](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/LICENSE)、[仓颉 · a28de55](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/LICENSE)、[Microsoft SkillOpt · 1bbd797](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/LICENSE)。三者仓库均为 MIT。distill-me 另有 [NOTICE](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/NOTICE) 说明 vendored `grill-me` 的作者与归属。下文链接指向上述提交。实验适配器自行编写，运行时读取检出目录。若以后分发上游代码或文档，应保留相应许可和版权声明。

### distill-me 如何保留个人判断

它的核心实现是一套提供给 Agent 的工作规程。适合复用采访和核验方法，无需为现有的 Studio 再引入一个记忆库。

- [六步流程](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/.claude/skills/distill-domain-knowledge/SKILL.md#L55-L69)从已知材料搭出骨架，沿分支追问、验证、收录、对齐术语，最后生成可触发的 Skill。Praxis 的已知骨架来自本人选中的采访槽位。项目里的[发现入口](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/.claude/skills/find-domain-knowledge/SKILL.md#L16-L26)根据命名与描述寻找知识。在 Praxis 内部应限于当前账号已授权集合。
- [追问细节](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/.claude/skills/distill-domain-knowledge/references/grilling.md#L5-L17)强调一次一个分支、在新信息出现时继续追问，并倾向每问带推荐答案。后者与 Praxis 前四层防诱导冲突。保留追问方式，先听本人说，明确允许“不知道原因”和“当时没有记录”。
- [核验与收录](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/.claude/skills/distill-domain-knowledge/references/verify-gate.md#L5-L34)区分作者动机、可复核机制、需要运行证据的事实和冲突。对同一词先检查语义范围。仓库夹具中，[领域甲的 T](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/test/fixtures/kb-domainA/knowledge/glossary.md)是终态，[领域乙的 T](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/test/fixtures/svc-fake/domainb_handler.txt)是交易凭据。Praxis 的“已验证”同样容易混指本人认可、运行通过或效果得到证明。
- [有无 Skill 的配对验证](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/.claude/skills/distill-domain-knowledge/references/red-green-validation.md#L5-L46)明确要求足够强的生产级模型、正反成对、对照组看不到 Skill、两侧可用资源一致。对多文件产物还要测引用是否被读到。项目的[初始化夹具](https://github.com/YunxiangHuang/distill-me/blob/c608f0990ee18432272458dd55b25b961c32501e/test/fixtures/README.md)需要人工模拟访谈。本研究未运行该完整工作流。我们用原文做了局部分类对照，使用的本地模型不能满足它声明的正式模型下限。

### 仓颉如何把内容编译成版本

- [工作流](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/SKILL.md#L17-L37)把方法拆成可复用单元。[三重核验](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/methodology/03-stage1.5-triple-verify.md#L1-L48)检查依据、可执行性和任务价值。[独立入口判断](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/methodology/03b-stage1.6-promotion-gate.md#L5-L24)另问意图是否独立、输入输出是否完整、能否单独运行和复用或评测。一次经验可补充现有能力的例外，不必新增入口。
- [能力结构](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/schemas/capability.schema.json#L5-L54)给单元稳定 ID、修订、状态、卡片和来源信息。[单入口编译器](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/compile_single.py#L46-L82)只选择有效能力及声明的资源，[读取正文](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/compile_single.py#L189-L216)后生成入口、索引和引用。[多入口编译器](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/compile_pack.py#L57-L95)在预算内生成路由和可独立使用的入口。[策略选择](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/select_output_strategy.py#L33-L54)在无充分触发验证时优先保留单入口。
- [编译命令](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/cangjie.py#L147-L196)先暂存和[静态检查](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/validate_skill_pack.py#L59-L109)，再加锁、快照并替换目标。[文件清单](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/cangjie_common.py#L157-L208)能识别已记载文件被手改或删除。旧目录改名与新目录改名分两步，不能提供跨进程、数据库和市场的一致性。Praxis 宜写入新快照后在短事务切换指针。
- [影响分析](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/impact_analysis.py#L50-L82)以来源块 ID、标题近似和相邻能力构图。[更新](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/update_flow.py#L96-L119)与[修复](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/repair_flow.py#L68-L87)输出待处理任务，语义判断仍交给 Agent 或作者。优先在 Praxis 使用明确的证据 ID，缺依赖时扩大回归范围。
- [触发评分](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/run_trigger_evals.py#L77-L135)处理结果里实际收到的记录。[输出评分](https://github.com/kangarooking/cangjie-skill/blob/a28de55ba881b9928956a55048f743f7a9e3b23e/scripts/run_output_evals.py#L184-L257)按计划枚举匿名版本，并把缺失输出计入分母。二者对缺项的行为不同。

**本机实测**使用同一份合成访谈产物构造 bundle，按上游 JSON Schema 校验，跑通 single、pack、旧版回退和拒绝覆盖手改。只改卡片的 100 元为 120 元，`bundle_sha256` 未变，因为它只哈希 `verified.yaml`，卡片的 `published_hashes` 已变。另把三道触发题交成 `r1, r2, r1`，漏交 `r3`，上游评分仍为 F1 1.000。Praxis 应独立核对完整文件集和完整评测任务清单。

### Microsoft SkillOpt 如何限制持续进化

[主训练器的 rollout 与反思](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt/engine/trainer.py#L1302-L1334)和[候选评估](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt/engine/trainer.py#L1649-L1699)面向有环境适配器的任务，优化 Skill 文本。这里更适合借用仓库里单独的 `skillopt_sleep`，没有训练模型权重。

- [默认配置](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/config.py#L43-L92)是 mock 后端，验证打开，`test_fraction=0`、`gate_no_regression=False`、编辑预算 4、允许更新记忆、开启证据日志，`auto_adopt=False`。把验证打开与保证每题不退步是两种设置。
- [cycle 的输入分支](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/cycle.py#L909-L960)允许传入 `seed_tasks`。直接采集分支会读取会话，还可能把用户问题和回答开头写进证据。Praxis 只应显式传入本轮获准的案例，禁用采集和记忆修改，独立保管测试答案。[最终测试](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/cycle.py#L1096-L1117)在选版之后，还受证据日志和预算影响。不能只关日志就以为仍会执行该测试。
- [任务切分](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/mine.py#L302-L389)使用稳定键，小批量可能调整分组。[重叠检查](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/consolidate.py#L79-L131)检查 ID 和规范化的意图与上下文。Praxis 还要标记同一订单、同一事件的不同改写。
- [受控编辑](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/memory.py#L115-L178)只改学习区，字符串锚点可能同时匹配多行。Praxis 用稳定规则 ID 和旧值前置条件。[逐次验证](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/consolidate.py#L575-L630)和[最终复核](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/consolidate.py#L733-L804)会比较新旧表现，按配置检查单题退步。训练与验证重合时，即使分数增加也可返回 `reject_unverified`。
- [采纳](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/staging.py#L2785-L2890)在锁内重读待采纳清单并核对目标、原版、提案和已采纳记录，配合[事务恢复](https://github.com/microsoft/SkillOpt/blob/1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc/skillopt_sleep/staging.py#L2484-L2578)。在 Studio 中可用一次性预览、不可变版本和数据库短事务达到相应目标。

**本机实测**直接调用上游 `consolidate`。适配器按任务编号读取 Praxis Field 纯函数生成的预测，以精确匹配判分。`reflect` 只接收训练样本，按试验预设返回一个编辑，`gate_metric=hard`、`edit_budget=1`、`evolve_memory=False`。这是对上游决策代码的受控测试，候选 120 来自本地训练反馈算法，200 是专门构造的对照，没有调用云端反思模型或运行完整夜间任务。

| 上限 | 逐题防退步 | 数据切分 | 旧分 → 新分 | 上游返回 |
| --- | --- | --- | --- | --- |
| 120 | 开 | 分离 | 0.625 → 1.000 | `accept_new_best` |
| 200 | 关 | 分离 | 0.625 → 0.875 | `accept_new_best` |
| 200 | 开 | 分离 | 0.625 → 0.875 | `reject` |
| 120 | 开 | 同一输入换 ID 进入验证集 | 0.625 → 1.000 | `reject_unverified` |

上游 `accept_new_best` 表示算法选中候选，应用仍需单独检查留出结果和作者同意。仓颉和 SkillOpt 的以上实测都可用 [upstream_probe.py](upstream_probe.py)复跑。

## 2. 在 Praxis 上验证了什么

[fixture.mjs](fixture.mjs)提供八轮合成采访、按用途隔离的事件、两套产品偏好和固定答案。[lifecycle.mjs](lifecycle.mjs)复用真实的 `checkCapability` 与 Field 的 `parse / decide`。以下三条路径的结果彼此独立。

### 可执行规则

- 训练只给三条反馈。凭证齐全的 120 元快速复核，250 元交主管，凭证不全的 88 元补齐凭证。符合这些反馈的整数上限为 120–249，原值 100，最小改动取 120。既不从验证集寻找最优阈值，也不把 120 说成唯一解。
- 同一份验证集上，120 元版从 5/8 升到 8/8，独立输入的留出题从 9/12 升到 12/12。200 元版从 5/8 升到 7/8，但新增 150 元误放。第二轮的新反馈推到 130 元，验证从 3/5 升到 5/5，旧案例 `h06` 的 121 元会由主管复核改为快速复核，故本轮留出题没有运行。
- [回归测试](lifecycle.test.mjs)检查本人确认、来源变更、预览重放、跨 Agent、案例泄漏、重复答卷、无增益、退步、留出失败、撤回、回退、快照改动和 Field 写入超时模拟。后者针对 96 个已定义组合检查写入次数，不代表真实网络或任何实际订单。
- 同一轮测试只返回同一份已封存报告。实验只切换内存里的构建指针，保留一级回退、当次试跑的已用键和旧案例，撤销后清除。不会回写原始采访或 Studio 的正式能力。正式版本须解决跨次授权去重、证据保留期限、真实会话验证、模型任务隔离和持久恢复。实验用 JSON 固定顺序对象计算摘要，正式版本应按完整运行文件清单和规范字节编码计算。
- [audit.mjs](audit.mjs)检查当前 Studio 行为，报告可复现问题，避免把缺陷写成永远需要保持的测试。[exchange_probe.mjs](exchange_probe.mjs)在最小内存表上检查共享订单对原版本的绑定。同时对照卖方选择函数的肯定句和未确认句。模拟器不会给任何真实买卖双方创建报价或订单。

### 自然语言执行与路由

[model_probe.py](model_probe.py)使用两个本地量化模型。每个模型有 24 × 4 次退货推理、6 次访谈抽取、16 × 2 次路由、12 × 3 次判断，共 170 次。按题独立编码，温度 0、种子 17、关闭思考，无工具和历史记忆。表中分数是精确匹配条数。模型提取一次事实后，分别用两版规则离线执行。

| 模型与表达 | 无 Skill | 旧文本 | 新文本 | 提取后跑旧规则 | 提取后跑新规则 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.6B 标准 12 题 | 1 | 5 | 5 | 9 | 12 |
| 0.6B 口语 12 题 | 2 | 3 | 3 | 9 | 11 |
| 4B 标准 12 题 | 7 | 9 | 12 | 9 | 12 |
| 4B 口语 12 题 | 8 | 10 | 11 | 10 | 12 |

- **执行反例** `n08` 问“商品 66 元，能走哪个退货复核通道？”缺凭证状态。0.6B 抽取 `gate=true`，格式合法却补造事实。4B 直接读新版文本答“进入快速复核”，单独提取时保留未知，程序正确补问。[reviewFacts](lifecycle.mjs#L97-L106)展示如何只让独立核对的事实参与决策。它是事后防护测试，未改写原始模型分数。
- **作者上限提取**要求原文明确说含上限，否则待核实。0.6B 命中 5/6，漏掉一条明确规则，4B 命中 3/6。4B 把单次 85 元、同事未获确认的 200 元主张当成规则。另有一条“低于 120，不含 120”，它回答 119，对整数元数学等价，按本次只收明示含上限的约定仍计错。正式结构应保存比较符、单位和原文依据，避免把转换与捏造混为一谈。
- **触发边界**使用八对改意图的句子，退货、物流、都不选三选一。0.6B 退货排第一和第二时分别选对 8/16、10/16，误触发分别 7、2 次，换序后有 8 个答案变化。4B 分别选对 14/16、13/16，误触发分别 2、3 次，换序改变 1 个答案。两种顺序下 4B 都会对“直接替我退钱”“给顾客发消息”误选退货复核。命中入口仍不得授予任何执行权限。

### 判断能否体现作者差异

[judgment.mjs](judgment.mjs)使用项目 `product-demand` 的合成访谈，只有决策逻辑不同。甲根据重复手工操作记录决定是否先做样品，乙根据有无愿意试用的人决定。两者在合同和安全例外上都应转负责人。固定 Skill 正文和引用内容直接拼入提示，仅检验下一步选择。脚本中的字段类型和授权由演练预设，没有实现自由文本的自动事实裁决。

| 模型 | 无 Skill 对甲 / 乙 | 各用本人版本 | 交换两人的版本 | 8 道应分歧题双方均正确 | 4 道应一致题双方均正确 |
| --- | --- | --- | --- | ---: | ---: |
| 0.6B | 0/12 · 0/12 | 2/12 · 2/12 | 2/12 · 2/12 | 0 | 2 |
| 4B | 4/12 · 6/12 | 9/12 · 11/12 | 3/12 · 7/12 | 5 | 3 |

0.6B 无 Skill 时反复输出“访谈”，与要求的标签“先访谈”不一致，严格计为无效。读了 Skill 后几乎总是转负责人。4B 在 `p1` 同一材料下按甲的偏好先访谈、按乙的偏好先做样品，在 `p2–p4` 未能稳定区分两人。不能将标签严格匹配直接当作商业决策水平。

### distill-me 核验原文的局部对照

[verify_probe.py](verify_probe.py)给出 12 个合成材料和主张，两组都列出相同四种证据类别，第二组额外附带固定提交的 `verify-gate.md`。每个模型另做 24 次本地分类。A 表示代码机制有依据，B 是本人动机或偏好，C 证据不足，D 存在冲突。预设答案为 `ABCDCBADCBDA`。

| 模型 | 无参考文档 | 加核验原文 | 观察 |
| --- | --- | --- | --- |
| 0.6B | `DDDDDDDDDDDD` · 3/12 | `DDDDDDDDDDDD` · 3/12 | 全选冲突 |
| 4B | `ADDDCAADDADA` · 7/12 | `ADDDDBADDBDA` · 8/12 | 第 6、10 题的动机判对了，第 5 题把缺证据改判成冲突 |

这是对核验文字的消融实验。没有接入取证工具，也没有把整个 distill-me 当作自动服务运行。一次多答对一题不构成稳定改进的证明。实务中应由受信证据记录、范围、版本和本人核对共同决定是否收录。

**解释边界**。样本由研究者构造。标准题在设计事实提取实验前已被检查，口语题、换序题和作者差异题是补充诊断。规则提案器没有用留出题选版。文本组共享同一任务说明，区别是 Skill 内容。事实提取组改变了提示和执行器，不能把差异全归因于 Skill。两款模型架构规模、指令调优也不同，不能由此推断参数规模的单独效果。没有盲测真实用户、商用 Agent、长期记忆、多文件检索或业务收益。

## 3. 如何复跑

在有当前 Studio 工作区和已安装工作区依赖的 Praxis 根目录运行。常规命令只需 Node ≥ 24，本机为 26.13.0。不启动正式服务，不读取 `.run`，也不需要模型权重。

```bash
node scripts/skill-lab/demo.mjs
node --test scripts/skill-lab/lifecycle.test.mjs
node scripts/skill-lab/audit.mjs
node scripts/skill-lab/exchange_probe.mjs
node scripts/skill-lab/score.mjs
node scripts/skill-lab/score.mjs --4b
```

- `demo.mjs --json` 输出确定性合成数据包。`candidate.markdown` 可保存为 `praxis-return-review/SKILL.md`，`candidate.rule` 为同目录 `policy.json`。`guides[0]` 与 `guides[1]` 是两个相互独立的作者样例，分别保留同名 `praxis-product-review/SKILL.md` 和对应 `references/criteria.json`。不要把示例当作已批准的本机能力。
- [评分器](score.mjs)读取[0.6B 观测](observations.json)和[4B 观测](observations-4b.json)。保留规范化标签和合成字段，不保留会话。复算时核对模型权重摘要、探针源码、输入与产物标识，重新调用领域函数。缺失或重复的计划结果会阻断新采集，无法解析的回答保留在分母。摘要用于发现版本混用，不证明观测文件来源可信。
- 实验室 19 项独立于 `npm test`。前两阶段接入后的复跑中，重复场景、修改规则或例外后沿用一致数、撤回后发布、两类旧订单草稿漂移均未出现。普通退货草稿仍不能通过 Inbox 导出到 Field。肯定与未确认的两个卖方探针已产生不同结果，这一对样例不足以证明语义匹配可靠。真实页面的[私有试用回归](../../tests/e2e/private-skills.test.mjs)和[可选本机模型验收](../../docs/development/README.md#本机追问和个人-skill)分别运行。

### 可选的原始实验

在已审阅的独立环境中准备固定提交的三个仓库和下列两份本地权重。以下环境变量表示对应路径。运行时使用隔离 HOME 和禁网环境。`-I` 仅用于隔离 Python 模块查找，不能代替操作系统沙箱。上游适配实验和 MLX 实验分别使用各自的 Python 环境。

```bash
git -C "$DISTILL" rev-parse HEAD   # c608f0990ee18432272458dd55b25b961c32501e
git -C "$CANGJIE" rev-parse HEAD   # a28de55ba881b9928956a55048f743f7a9e3b23e
git -C "$SKILLOPT" rev-parse HEAD  # 1bbd79713ced71f8e1e82a8ece8b55f57f7dcfdc

node scripts/skill-lab/demo.mjs --json | python3 -I scripts/skill-lab/upstream_probe.py "$CANGJIE" "$SKILLOPT"

node scripts/skill-lab/demo.mjs --json | python3 -I scripts/skill-lab/model_probe.py "$QWEN_SMALL" | node scripts/skill-lab/score.mjs --capture
node scripts/skill-lab/demo.mjs --json | python3 -I scripts/skill-lab/model_probe.py "$QWEN_FOUR" | node scripts/skill-lab/score.mjs --capture --4b
python3 -I scripts/skill-lab/verify_probe.py "$QWEN_SMALL" "$DISTILL"
python3 -I scripts/skill-lab/verify_probe.py "$QWEN_FOUR" "$DISTILL"
```

本地模型固定为 [Qwen3-0.6B-4bit · 73e3e38](https://huggingface.co/mlx-community/Qwen3-0.6B-4bit/tree/73e3e38d981303bc594367cd910ea6eb48349da8) 和 [Qwen3-4B-Instruct-2507-4bit · 50d4277](https://huggingface.co/mlx-community/Qwen3-4B-Instruct-2507-4bit/tree/50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b)。本机 Python 3.13.15、MLX 0.33.0、mlx-lm 0.32.2、transformers 5.27.1、tokenizers 0.23.3。权重和分词器文件均与固定版本元数据校对。不同平台、模型或库版本可能导致输出差异。

**上游测试范围**。Python 3.14.6、PyYAML 6.0.3、jsonschema 4.25.1、pytest 9.0.3。仓颉仓库的 `tests` 目录通过 26 项。SkillOpt 只跑与本次相关的 12 个文件，496 项通过，2 项因隔离环境无 Claude 项目和无 gbrain-evals 数据而跳过。没有运行其余基准或训练。以下第二条命令依赖 zsh 或 Bash 的花括号展开。

```bash
(cd "$CANGJIE" && python3 -m pytest -q tests)
(cd "$SKILLOPT" && python3 -m pytest -q tests/test_{sleep_engine,sleep_gate,gate_no_regression,gate_edit_ablation,consolidate_split,holdout_integrity,consolidation_edit_bookkeeping,sleep_adopt_skill_subset,sleep_staging_fanout,sleep_token_budget,sleep_evidence,learned_block_roundtrip}.py --tb=short -rs)
```
