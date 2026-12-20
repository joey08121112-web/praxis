// Operator-only setup. No wallet, signing request or transaction is accepted here.
import { lstatSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { privateDir } from '../apps/inbox/src/accounts.mjs'
import { initializeMeVerifier, meExecution } from '../apps/studio/src/exchange/attestor.mjs'
import { CHAIN_ID, WASM_SHA256 } from '../packages/exchange/local-vm.mjs'
import { CODE_ID } from '../packages/exchange/testnet.mjs'

export async function setup(run, args, env, options) {
  const contract = env.PRAXIS_ME_SKILL_CONTRACT, verifier = env.PRAXIS_ME_SKILL_VERIFIER
  // Strip a trailing slash before lstat so a linked data directory cannot pass as a directory.
  const root = resolve(run), data = join(root, 'studio')
  if (args.length !== 1 || !['--init', '--check'].includes(args[0])) {
    throw Error('Usage: npm run me:service -- --init | --check')
  }
  if (args[0] === '--init') {
    if (contract || verifier) throw Error('已有实例配置，请使用 --check，切勿替换原执行身份')
    privateDir(root)
    privateDir(data)
    const key = initializeMeVerifier(data)
    return { chainId: CHAIN_ID, codeId: CODE_ID, wasmSha256: WASM_SHA256, admin: null, funds: [],
      init: { verifier: key }, broadcast: false }
  }
  if (!contract || !verifier) throw Error('请同时配置 PRAXIS_ME_SKILL_CONTRACT 和 PRAXIS_ME_SKILL_VERIFIER')
  // --check is read-only, including when the identity has never been provisioned.
  for (const dir of [root, data]) {
    const stat = lstatSync(dir, { throwIfNoEntry: false })
    if (!stat?.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw Error('请核对本机执行服务目录及其访问权限')
  }
  const service = meExecution(data, contract, verifier, options)
  service.check()
  const head = await service.network.head()
  return { ...service.target, ...head, verified: true, broadcast: false }
}

if (import.meta.main) {
  process.umask(0o077)
  const run = fileURLToPath(new URL('../.run/', import.meta.url))
  const args = process.argv.slice(2)
  const site = args[0] === '--site'
  if (site) args.shift()
  if (site && args[0] === '--init') privateDir(resolve(run))
  setup(site ? join(run,'market-site') : run, args, process.env)
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(err => { console.error(err.message); process.exitCode = 1 })
}
