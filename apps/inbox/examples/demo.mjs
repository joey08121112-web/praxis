import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { fileURLToPath } from 'node:url'
import { sample, example, product, productCase } from './sample.mjs'

const client = new Client({ name: 'praxis-synthetic-demo', version: '0.1.0' })
const transport = new StdioClientTransport({
  command: process.execPath, args: [fileURLToPath(new URL('../src/server.mjs', import.meta.url))],
  env: Object.fromEntries(['PRAXIS_DATA', 'PRAXIS_MCP_TOKEN', 'PRAXIS_MCP_TOKEN_FILE']
    .filter(k => process.env[k]).map(k => [k, process.env[k]]))
})
async function call(name, args) {
  const result = await client.callTool({ name: 'praxis_' + name, arguments: args })
  if (result.isError) throw Error(result.content[0].text)
  return result.structuredContent
}
try {
  await client.connect(transport)
  const general = await call('create_draft', product)
  await call('add_evidence', { draftId: general.draftId, ...productCase })
  console.log(product.title, (await call('validate_skill', { draftId: general.draftId })).reasons)
  const { draftId, duplicate } = await call('create_draft', sample)
  console.log(duplicate ? '复用已有虚构草稿' : '生成虚构草稿', draftId)
  await call('add_evidence', { draftId, ...example })
  console.log(await call('validate_skill', { draftId }))
  console.log((await call('preview_skill', { draftId })).title)
  console.log(await call('get_feedback', { draftId }))
} finally { await client.close() }
