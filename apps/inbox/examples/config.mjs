import { fileURLToPath } from 'node:url'

const channel = process.argv[2] || 'personal'
if (!/^[A-Za-z0-9_-]{1,40}$/.test(channel)) throw Error('通道名限 1 到 40 个英文、数字、下划线和短横线')
console.log(JSON.stringify({
  mcpServers: {
    praxis: {
      command: process.execPath,
      args: [fileURLToPath(new URL('../src/server.mjs', import.meta.url))],
      env: { PRAXIS_CHANNEL: channel }
    }
  }
}, null, 2))
