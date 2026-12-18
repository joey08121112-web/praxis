# MCP 通信与经验提炼流程

## 工具契约（v0.1.0）

| 工具 | 输入 | 效果与约束 |
| --- | --- | --- |
| `praxis_create_draft` | requestId(UUID)、permission(仅 `draft_only`)、source(≤48)、title(≤80)、kind(`general`/`write-timeout-1`)、situation(≤360)、steps(1–8 条，每条≤220)、limits(≤360) | 幂等：同一通道同 requestId 重试须内容一致；返回 draftId |
| `praxis_add_evidence` | draftId、requestId、permission、example(≤420)、outcome(≤320) | 每草稿≤5 案例；新增案例后旧版反馈与导出失效（revision+1） |
| `praxis_validate_skill` | draftId | 返回缺项、补试上限 cap、canRequestExport、publicationAllowed 恒为 false |
| `praxis_preview_skill` | draftId | 返回摘要 + 校验结果，**不返回案例正文** |
 | `praxis_get_feedback` | draftId | 仅返回作者主动分享的意见；未接市场反馈 |
所有写入工具 permission 仅接受 `draft_only`。隐私正则拦截常见敏感标识（密钥、路径、联系方式、控制字符等）；
拦截只是兜底，不能替代来源端的真实脱敏与授权。

## 通信流程

```mermaid
sequenceDiagram
  participant A as Personal Agent
  participant I as 草稿箱（MCP 服务器）
  participant W as 作者（草稿箱窗口）
  participant F as Field 作者页
  A->>I: praxis_create_draft / add_evidence（stdio 或 HTTP /mcp）
  W->>I: /api/list（author.key 鉴权）
  W->>I: /api/export（勾选确认后，draftId+revision+confirmed）
  Note over W,F: 一次性编号走 URL 片段；端口回传经 MessageChannel
  F->>W: praxis.request.v1 + port
  W->>W: 作者身份导出四句（校验 revision/preview 一致）
  W->>F: { markdown }（经端口）
  F->>F: 模板白名单校验 → readSource → 填入原文框
  W->>F: 'imported' 回执
  F->>F: 作者逐句授权 → 本地提炼 → 试跑（POST /v1/trials，scope=trial_only）
```

## 经验提炼流程（Field 内部）

1. 来源管理：文件导入（.md/.txt ≤32KiB）或交接接收 → `readSource()` 解析片段。
2. 逐句授权：作者勾选原文片段（`approvedSource` 记录 eventId/rev/选择），未选片段不参与提炼。
3. 本地提炼：`extract`（纯本地，不外发）→ 规则草稿 → 作者确认方向与次数。
4. 试跑：`POST /v1/trials` 仅提交规则、来源摘要、修订号、范围与确认字段
   （`scope=trial_only`），原文不离开浏览器与服务端内存。

## Skill 生命周期

```
草稿(private_draft) → 导出/接收 → 提炼 → 试跑验证 → 授权登记(prepared)
→ 独立评审(review, 6 题) → 上架(active) → 停售(retired)/到期(expired)
→ 紧急撤回(paused，影响关联版本与未结算订单) → 修订（同一来源 rev+1）
```

同一作者同时只允许一个在售版本；提前换版需先停售旧版。
