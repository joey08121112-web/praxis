#!/usr/bin/env node
import { openSync, constants, closeSync, fstatSync, readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { buyerServer } from '../src/exchange/mcp.mjs'
import { localOrigin } from '../src/exchange/client.mjs'

const origin = localOrigin(process.env.PRAXIS_ORIGIN ?? 'http://127.0.0.1:18760')
const path = process.env.PRAXIS_TRADE_TOKEN_FILE
let token = process.env.PRAXIS_TRADE_TOKEN
if (path) {
  let fd
  try {
    if (!isAbsolute(path)) throw Error()
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const st = fstatSync(fd)
    if (!st.isFile() || st.nlink !== 1 || st.uid !== process.getuid() || (st.mode & 0o777) !== 0o600 || st.size > 128) throw Error()
    token = readFileSync(fd, 'utf8').trim()
  } catch {
    throw Error('请提供当前用户独占、权限为 0600 的交易授权文件绝对路径')
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}
if (!/^trade_[a-f0-9]{64}$/.test(token ?? '')) throw Error('请设置专用买方授权 PRAXIS_TRADE_TOKEN_FILE')
await buyerServer(origin, token).connect(new StdioServerTransport())
