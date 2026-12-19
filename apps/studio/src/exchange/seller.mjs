// 独立进程只处理一个任务。规则是文字匹配和作者预先核准的输出，禁止 eval、文件路径和任意工具调用。
import { a2a } from './client.mjs'
import { fileURLToPath } from 'node:url'

export function selectAnswer(rules, problem) {
  const normalized = problem.normalize('NFKC').toLowerCase()
  // 单纯的子串匹配无法判定否定和条件语义。明显的不确定或否定表达留给作者。
  if (/(没有|不(?:是|能|要|用|确定|需要|适用|再|含|属|涉及|提供|满足)|未(?:确认|知|必|能|完成|取得|核实)|假如|假设|无(?:法|需|关)|并非|否认|缺少|尚未|待确认|待核实|除非|\b(?:no|not|never|without|unless|unknown)\b)/u.test(normalized)) return null
  const hits = rules.filter(r => normalized.includes(r.contains.normalize('NFKC').toLowerCase()))
  // 缺失或冲突时交给本人，不按顺序猜一个答案。
  return hits.length === 1 ? hits[0].answer : null
}
export async function serveOne({ origin, token, taskId, rules, passport }) {
  const client = await a2a(origin, token)
  const pending = await client.get(taskId)
  if (pending.status.state !== 'TASK_STATE_WORKING' || pending.metadata.passport !== passport) throw Error('任务与授权不匹配')
  const task = await client.claim(pending)
  const input = task.status.message?.parts?.[0]?.data
  if (input?.action !== 'execute' || input.orderId !== task.metadata.orderId || input.inputHash !== task.metadata.inputHash) throw Error('缺少已授权输入')
  const text = selectAnswer(rules, input.problem)
  if (!text) return 'manual'
  const result = await client.send({ action: 'deliver', orderId: input.orderId, inputHash: input.inputHash, text },
    { taskId, contextId: task.contextId, messageId: 'deliver-' + taskId })
  if (result.status.state !== 'TASK_STATE_COMPLETED') throw Error('交付未确认')
  return 'delivered'
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const data = []
    for await (const chunk of process.stdin) data.push(chunk)
    process.stdout.write(await serveOne(JSON.parse(Buffer.concat(data).toString('utf8'))))
  } catch { process.exitCode = 1 }
}
