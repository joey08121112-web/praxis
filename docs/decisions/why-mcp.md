# 为什么采用 MCP

## 动机

个人智能经济的入口是「Personal AI Agent 把经验送进来」。Agent 生态的事实标准是 MCP
（Model Context Protocol）。

## 理由

1. **来源中立**：任何支持 MCP 的 Agent 客户端都能接入，不绑定单一来源产品。
2. **权限天然分层**：MCP 工具集只暴露五个窄接口，permission 仅接受 `draft_only`——
   结构上杜绝了「Agent 直接上架、签名、付款」的路径。
3. **通道隔离**：每个来源一个 channel；Agent 互查不到彼此的草稿。
4. **远程可演进**：stdio 换 Streamable HTTP 只改传输层；未来云端化保持工具契约不变。

## 后果

- 工具契约是稳定接口，变更需同步 drafts.mjs、两处文档并全量测试（见 AGENTS.md）。
- `draft_only` 是提交端自述，不能替代来源产品的真实用户授权——所以草稿箱保留了作者逐项审核。
