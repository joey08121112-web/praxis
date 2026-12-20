#!/usr/bin/env node
// 从白名单重建可核验压缩包。不扫描或复制用户目录、运行数据、日志、浏览器文件和密钥。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, renameSync, writeFileSync, utimesSync, chmodSync, lstatSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { CHAIN_ID, WASM_SHA256, V1_SHA256, V1_1_SHA256 } from '../packages/exchange/local-vm.mjs'
import { verifyPlan } from '../packages/exchange/replay.mjs'

// Homebrew 的 rustc 可能排在 rustup 前面，显式固定 Cargo 调用的编译器。
for (const tool of ['rustc','rustdoc']) process.env[tool.toUpperCase()] =
  execFileSync('rustup',['which','--toolchain','1.80.0',tool],{encoding:'utf8'}).trim()
const root = fileURLToPath(new URL('../',import.meta.url))
const source = join(root,'packages/exchange'), crate = join(source,'contract')
const output = join(root,'target/releases'), id = 'Praxis-ME-testnet-v1.2.0'
mkdirSync(output,{recursive:true})
const temp = mkdtempSync(join(output,'.package-'))
const pkg = join(temp,id)
const json = data => JSON.stringify(data,null,2)+'\n'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const read = path => {
  assert(lstatSync(path).isFile())
  return readFileSync(path)
}
const stamp = new Date('2026-01-01T00:00:00Z')
const list = []
function put(relative, data) {
  assert(/^[a-zA-Z0-9./_-]+$/.test(relative) && !relative.includes('..') && !relative.startsWith('/'))
  const dest = join(pkg,relative)
  mkdirSync(dirname(dest),{recursive:true})
  writeFileSync(dest,data,{flag:'wx'})
  chmodSync(dest,0o644)
  utimesSync(dest,stamp,stamp)
  list.push(relative)
}
const run = (program,args,cwd,options={}) => execFileSync(program,args,{cwd,stdio:'inherit',...options})
function cargo(args,dir=crate,opts={}) {
  run('rustup',['run','1.80.0','cargo',...args],dir,opts)
}
// macOS 可能沿用原地重链接前的签名缓存并直接终止新程序。执行本次构建的工具前重新做本机签名。
function built(path) {
  if (process.platform === 'darwin') execFileSync('codesign',['-f','-s','-',path],{stdio:'ignore'})
  return path
}
try {
  const binary = 'praxis_exchange.wasm'
  const dir = join(crate,'target')
  const path = join(dir,'wasm32-unknown-unknown/release',binary)
  const localChecker = join(dir,'tools/bin/cosmwasm-check')
  cargo(['test','--locked'])
  run(process.execPath,['build.mjs'],crate)
  const bytes = read(path)
  assert.equal(digest(bytes),WASM_SHA256,'重建结果与应用固定的代码指纹不符，须先审查差异')
  assert.deepEqual(bytes,read(join(source,'artifacts',binary)))
  run(existsSync(localChecker) ? localChecker : 'cosmwasm-check',[path],crate)
  cargo(['build','--locked','--release','--example','schema'])
  run(built(join(dir,'release/examples/schema')),[],temp)
  put('schema/praxis_exchange.json',read(join(temp,'schema/praxis_exchange.json')))
  for (const name of ['instantiate','execute','query','response_to_config','response_to_offer','response_to_order']) {
    const f = 'schema/raw/'+name+'.json'
    put(f,read(join(temp,f)))
  }
  const plan = read(join(source,'examples/plan.json'))
  const skillPlan = read(join(source,'examples/skill-plan.json'))
  assert.deepEqual(verifyPlan(JSON.parse(plan)).map(x=>x.phase),['completed','refunded'])
  assert.deepEqual(verifyPlan(JSON.parse(skillPlan)).map(x=>x.phase),['completed','refunded'])
  const replayDir = join(dir,'checker')
  cargo(['build','--locked','--release','--target-dir',replayDir],join(source,'replay'))
  built(join(replayDir,'release/praxis-replay'))
  run(join(replayDir,'release/praxis-replay'),[],source,{input:plan,stdio:['pipe','inherit','inherit']})
  run(join(replayDir,'release/praxis-replay'),[],source,{input:skillPlan,stdio:['pipe','inherit','inherit']})
  run(process.execPath,['scripts/demo-exchange.mjs','--check-me'],root)
  run(process.execPath,['scripts/demo-skill-exchange.mjs','--check-me'],root)
  for (const file of [
    'README.md','package.json','artifacts/praxis_exchange.wasm','artifacts/SHA256SUMS',
    'artifacts/praxis_exchange_v1.wasm','artifacts/praxis_exchange_v1_1.wasm','attestation.mjs','examples/plan.json','examples/skill-plan.json','examples/network.template.json',
    'contract/build.mjs','contract/Cargo.toml','contract/Cargo.lock','contract/src/lib.rs','contract/examples/schema.rs','contract/tests/trade.rs',
    'replay/Cargo.toml','replay/Cargo.lock','replay/src/main.rs',
    'chain-check.mjs','commitments.mjs','local-vm.mjs','me-address.mjs','me.mjs','messages.mjs','preview.mjs','replay.mjs','verify.mjs'
  ]) put(file,read(join(source,file)))
  // 发布包独立安装可选 ME 适配器，只保留它的两个无传递依赖的固定版本。
  const deps = JSON.parse(read(join(root,'package-lock.json'))).packages
  const { name, version, engines, dependencies } = JSON.parse(read(join(source,'package.json')))
  const packages = { '':{ name,version,dependencies,engines } }
  for (const [n,v] of Object.entries(dependencies)) {
    const k = 'node_modules/'+n, meta=deps[k]
    assert.equal(meta.version,v)
    assert.equal(meta.resolved,'https://registry.npmjs.org/'+n+'/-/'+n+'-'+v+'.tgz')
    assert(!meta.dependencies && meta.integrity.startsWith('sha512-'))
    packages[k] = meta
  }
  put('package-lock.json',json({ name,version,lockfileVersion:3,requires:true,packages }))
  const template=JSON.parse(read(join(pkg,'examples/network.template.json')))
  assert.equal(template.wasmSha256,WASM_SHA256)
  assert.equal(template.chainId,CHAIN_ID)
  assert.equal(digest(read(join(pkg,'artifacts/praxis_exchange_v1.wasm'))),V1_SHA256)
  assert.equal(digest(read(join(pkg,'artifacts/praxis_exchange_v1_1.wasm'))),V1_1_SHA256)
  assert.equal(read(join(pkg,'artifacts/SHA256SUMS')).toString(),
    WASM_SHA256+'  '+binary+'\n'+V1_SHA256+'  praxis_exchange_v1.wasm\n'+V1_1_SHA256+'  praxis_exchange_v1_1.wasm\n')
  put('deployment.json',json({
    chainId:CHAIN_ID, contract:'praxis_exchange', version, wasm:'artifacts/'+binary, wasmSha256:WASM_SHA256,
    bytes:bytes.length, denom:'umec', atomicUnitsPerMec:'100000000', instantiate:{}, funds:[], admin:null,
    acceptance:{ refund:'before delivery, or within the acceptance window after delivery', windowSeconds:86400, afterWindow:'release to author' },
    skillExecution:{ enabledByDefault:false, instantiateField:'verifier', format:'Ed25519 public key, 32 bytes base64', immutable:true },
    codeId:null, address:null, broadcast:false, status:'offline-tested', rust:'1.80.0', cosmwasm:'1.5.11'
  }))
  put('SHA256SUMS',list.sort().map(f => digest(read(join(pkg,f)))+'  '+f+'\n').join(''))
  run(process.execPath,['verify.mjs'],pkg)
  run(process.execPath,['verify.mjs','examples/skill-plan.json'],pkg)
  const zip = id+'.zip', zipPath = join(temp,zip)
  run('zip',['-q','-X',zip,...list.sort().map(f=>id+'/'+f)],temp,{env:{PATH:process.env.PATH,TZ:'UTC'}})
  run('unzip',['-tq',zip],temp)
  const archiveHash = digest(read(zipPath))
  const sum = zip + '.sha256'
  writeFileSync(join(temp,sum),archiveHash+'  '+zip+'\n')
  for (const f of [zip,sum]) renameSync(join(temp,f),join(output,f))
  console.log('已生成 '+join(output,zip)+'，仅含 '+list.length+' 个经选择的文件。')
  console.log('SHA-256 '+archiveHash)
} finally {
  rmSync(temp,{recursive:true,force:true})
}
