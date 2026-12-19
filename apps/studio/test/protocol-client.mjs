import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

export async function openBuyer(t, origin, token, via = 'stdio') {
  const client = new Client({ name: 'praxis-interoperability', version: '1.0' })
  t.after(() => client.close())
  const transport = via === 'stdio' ? new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL('../scripts/buyer-mcp.mjs', import.meta.url))],
    env: { PRAXIS_ORIGIN: origin, PRAXIS_TRADE_TOKEN: token }
  }) : new StreamableHTTPClientTransport(new URL('/mcp/buyer', origin), {
    requestInit: { headers: { Authorization: 'Bearer ' + token }, redirect: 'error' }
  })
  await client.connect(transport)
  const tools = (await client.listTools()).tools.map(tool => tool.name)
  assert.deepEqual(tools.sort(), ['praxis_dispatch_task', 'praxis_get_task', 'praxis_request_quote', 'praxis_search_market'])
  return async (name, args, fail = false) => {
    const output = await client.callTool({ name: 'praxis_' + name, arguments: args })
    assert.equal(!!output.isError, fail, 'MCP ' + name + ' expected error=' + fail)
    return output.structuredContent
  }
}
