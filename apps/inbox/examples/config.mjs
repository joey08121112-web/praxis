import { fileURLToPath } from 'node:url'

console.log(JSON.stringify({
  mcpServers: {
    praxis: {
      command: process.execPath,
      args: [fileURLToPath(new URL('../src/server.mjs', import.meta.url))],
      env: { PRAXIS_DATA: fileURLToPath(new URL('../../../.run/inbox', import.meta.url)), PRAXIS_MCP_TOKEN_FILE: '<当前账号的 MCP 授权文件绝对路径>' }
    }
  }
}, null, 2))
