#!/usr/bin/env node
import { codexAction } from '../../../packages/personal-agent/codex.mjs'

// Only four sanitized fields go through stdin. Never pass interview text or
// credentials in a process argument. Do not include raw errors in tool output.
try {
  const args = process.argv.slice(2)
  let input
  if (args[0] === 'preview' || args[0] === 'save') {
    const chunks = []
    let size = 0
    for await (const chunk of process.stdin) {
      size += chunk.length
      if (size > 16384) throw Error()
      chunks.push(chunk)
    }
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  }
  console.log(JSON.stringify(await codexAction(args, input)))
} catch { console.log('{"status":"invalid"}') }
