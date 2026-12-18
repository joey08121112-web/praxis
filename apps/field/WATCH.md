# 单阶段只读核对

PowerShell 中将环境变量 PRAXIS_ME_CONTRACT 设为独立核实的测试合约地址，运行 node me-watch.js expected.json。expected.json 从签名前确认的公开消息填入，广播后仅补上 txHash。不要从未知交易反向生成期望值。

必填字段为 chain、contract、buyer、author、runner、id、version、task、txHash、sender、msg、funds。deliver 和 accept 另需 report。chain 固定为 mechain_400-1。task 和 report 仅为 64 位小写十六进制摘要。txHash 为 64 位大写十六进制。msg 为单个合约执行消息，funds 是附币数组，仅 buy 附 1000000 umec。格式参考 contract/me-messages.json 的 success 或 timeout 和 context。单阶段命令只接受五种订单执行动作，不核验部署、发布、评审和暂停。

只读命令按哈希向 RPC 和 REST 查询，不上传原任务和报告。对照原始交易哈希、网络、高度、执行码、发送人、合约、消息、附币、wasm 事件、资金转移事件和当前订单。RPC 与 REST 数据不一致时不能继续。未实现独立 protobuf 解码与共识证明，依赖节点对交易的解码。节点字段或事件编码不同也可能导致保守拒绝。资金核对仍需独立对账。模拟响应测试见 rc-test.js。