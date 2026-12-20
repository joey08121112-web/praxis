// Independent public check. Never import a service, log in to Studio, open a wallet or
// use a URL supplied by a receipt. Only a buyer address and an order ID leave this device.
import { readFileSync, lstatSync } from 'node:fs'
import { isDeepStrictEqual as same } from 'node:util'
import { skillDeployment, skillExample, testnet } from '../packages/exchange/testnet.mjs'

const args = process.argv.slice(2)
async function check() {
  const kind = ['--skill', '--skill-example'].includes(args[0]) && args.shift()
  const target = kind === '--skill-example' ? skillExample : kind === '--skill'
    ? skillDeployment(process.env.PRAXIS_ME_SKILL_CONTRACT, process.env.PRAXIS_ME_SKILL_VERIFIER) : undefined
  let [buyer, id] = args, doc
  if (args.length === 1 && args[0].endsWith('.json')) {
    const file = lstatSync(args[0])
    if (!file.isFile() || file.size > 262144) throw Error('Invalid receipt file')
    doc = JSON.parse(readFileSync(args[0], 'utf8'))
    if (doc?.format !== (target ? 'praxis-me-skill-v1' : 'praxis-me-file-v1')) throw Error('Wrong receipt type. For a single-use receipt specify --skill and the trusted deployment.')
    buyer = doc.buyer
    id = doc.orderId
  } else if (args.length !== 2) {
    throw Error('Usage: npm run me:order -- [--skill | --skill-example] <buyer> <order-id> or <receipt.json>')
  }
  const current = await testnet({ target }).lookup(buyer, id)
  if (!current) throw Error('Order not found')
  if (doc) {
    // A later stage can change the authorization to download. Require an exact current
    // match here and direct the caller to the latest record if a receipt has gone stale.
    for (const field of ['chainId','contract','codeId','wasmSha256','buyer','seller','orderId','version','terms','umec','state','status','history','url','offerUrl',
      ...(target ? ['verifier','certificate'] : [])]) {
      if (!same(doc[field], current[field])) throw Error('Outdated or mismatched receipt field · ' + field)
    }
  }
  console.log(current.chainId + ' · ' + current.contract + ' · code ' + current.codeId)
  console.log(current.orderId + ' · ' + current.status + ' · ' + current.umec + ' umec')
  for (const tx of current.history) console.log([tx.action, tx.height, tx.txHash, tx.recipient].filter(Boolean).join(' · '))
  console.log('Checked against ME RPC and REST at height ' + current.height + '. This checks public order data only.')
  if (target) {
    console.log('Release signature verified. ' + (current.executionVerified ? 'Execution signature verified.' : 'No execution receipt.'))
    console.log('On-chain uses remaining · ' + current.state.remaining + '. Check your Praxis order for any prepaid pack balance.')
    console.log('This check does not verify the private rules or the quality of the advice.')
  } else console.log('File contents, file SHA-256 and local account ownership are outside this check.')
}
check().catch(error => {
  console.error(error instanceof SyntaxError ? 'Invalid JSON' : error.message)
  process.exitCode = 1
})
