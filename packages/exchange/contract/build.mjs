#!/usr/bin/env node
// 规范化 Rust 依赖源码路径，避免 panic 字符串携带本机目录。固定工具链与 Cargo.lock。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Homebrew 的 rustc 可能排在 rustup 前面，显式固定 Cargo 调用的编译器。
for (const tool of ['rustc','rustdoc']) process.env[tool.toUpperCase()] =
  execFileSync('rustup',['which','--toolchain','1.80.0',tool],{encoding:'utf8'}).trim()
const dir = fileURLToPath(new URL('.',import.meta.url))
const target = 'wasm32-unknown-unknown'
const run = (args, options) => execFileSync('rustup',['run','1.80.0','cargo',...args],{cwd:dir,...options})
const meta = JSON.parse(run(['metadata','--locked','--format-version','1','--filter-platform',target],{maxBuffer:16*1024*1024}))
const roots = new Set(meta.packages.filter(p=>p.source?.startsWith('registry+')).map(p=>dirname(dirname(p.manifest_path))))
const flags = [...roots].sort().map(path=>'--remap-path-prefix='+path+'=/cargo')
flags.push('--remap-path-prefix='+dirname(fileURLToPath(import.meta.url))+'=/contract')
const env = { ...process.env, CARGO_ENCODED_RUSTFLAGS:flags.join('\x1f') }
run(['build','--locked','--release','--lib','--target',target,'--target-dir',join(dir,'target')],{env,stdio:'inherit'})
const artifact = join(dir,'target',target,'release/praxis_exchange.wasm')
const bytes = readFileSync(artifact)
if (['/Users/','/home/','.cargo/','C:\\Users\\',dir].some(s=>bytes.includes(s))) throw Error('构建结果包含本机路径')
console.log('Wasm SHA-256 ' + createHash('sha256').update(bytes).digest('hex'))
