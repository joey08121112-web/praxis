import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../..', import.meta.url))
const canonical = readFileSync(join(root, 'packages/shared/handoff-protocol.js'))
const field = readFileSync(join(root, 'apps/field/handoff-protocol.js'))
const inbox = readFileSync(join(root, 'apps/inbox/web/handoff-protocol.js'))

test('交接协议三份副本字节一致', () => {
  assert.deepEqual(field, canonical)
  assert.deepEqual(inbox, canonical)
})
