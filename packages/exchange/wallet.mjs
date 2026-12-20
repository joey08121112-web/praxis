// Signers hold the keys. A user can use med or an injected Ethermint-compatible wallet.
// No request body is forwarded as a command, and no supplied URL or arbitrary message is accepted.
import { AuthInfo, TxBody } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { PubKey } from 'cosmjs-types/cosmos/crypto/secp256k1/keys'
import { MsgExecuteContract } from 'cosmjs-types/cosmwasm/wasm/v1/tx'
import { address } from './me.mjs'
import { CHAIN_ID } from './local-vm.mjs'
import { RPC, REST } from './chain-check.mjs'
import { FEE, GAS, deployment, skillDeployment } from './testnet.mjs'

const ETH_KEY = '/ethermint.crypto.v1.ethsecp256k1.PubKey'
const encode = (type, input) => type.encode(type.fromPartial(input)).finish()
const base64 = bytes => Buffer.from(bytes).toString('base64')

export function directDocument(messages, account, timeoutHeight, publicKey, granter) {
  const key = Buffer.from(publicKey, 'base64')
  if (key.length !== 33 || ![2, 3].includes(key[0]) || base64(key) !== publicKey ||
      (account.publicKey && (account.publicKey.key !== publicKey || account.publicKey['@type'] !== ETH_KEY))) {
    throw Error('钱包公钥与测试网账户不一致')
  }
  const body = encode(TxBody, { timeoutHeight, messages })
  const auth = encode(AuthInfo, {
    signerInfos: [{ publicKey: { typeUrl: ETH_KEY, value: encode(PubKey, { key }) },
      modeInfo: { single: { mode: 1 } }, sequence: BigInt(account.sequence) }],
    fee: { amount: [{ denom: 'umec', amount: FEE }], gasLimit: BigInt(GAS), granter }
  })
  return { chainId: CHAIN_ID, accountNumber: account.number, bodyBytes: base64(body), authInfoBytes: base64(auth) }
}

export function walletRequest(call, head, account, publicKey, target = deployment) {
  const { contract } = target === deployment ? deployment : skillDeployment(target.contract, target.verifier)
  const action = Object.keys(call.msg)[0]
  const sender = address(call.sender, 20)
  const timeoutHeight = BigInt(head.height) + 100n
  const text = JSON.stringify(call.msg)
  // The generated form is safe to copy as a single-quoted med argument.
  const alphabet = target.verifier ? /^[{}":,a-zA-Z0-9_+/=]+$/ : /^[{}":,a-z0-9_]+$/
  if (!alphabet.test(text) || !/^[0-9]+$/.test(call.funds[0]?.amount ?? '0')) throw Error('非法合约参数')
  const args = ['tx', 'wasm', 'execute', contract, text, '--from', sender, '--chain-id', CHAIN_ID, '--node', RPC + ':443',
    '--gas', GAS, '--fees', FEE + 'umec', '--timeout-height', timeoutHeight.toString(), '--broadcast-mode', 'sync',
    '--keyring-backend', 'file', '--yes=false', '--output', 'json']
  if (call.funds.length) args.push('--amount', call.funds[0].amount + 'umec')
  const command = '"$HOME/go/bin/med" ' + args.map((v, i) => i === 4 ? "'" + v + "'" : v).join(' ') +
    ' --keyring-dir "$' + '{PRAXIS_ME_KEYRING_DIR:-$HOME/.mechain}"'
  return { action, sender, chainId: CHAIN_ID, contract, msg: call.msg, funds: call.funds,
    recipient: call.transfers[0]?.to_address ?? (action === 'buy' ? contract : null),
    fee: FEE, gas: GAS, balance: account.balance, rpc: RPC, rest: REST, command,
    timeoutHeight: timeoutHeight.toString(), blockTime: head.time,
    ...(publicKey ? { sequence: account.sequence, signDoc: directDocument([{
      typeUrl: MsgExecuteContract.typeUrl,
      value: encode(MsgExecuteContract, { sender, contract, msg: Buffer.from(text), funds: call.funds })
    }], account, timeoutHeight, publicKey) } : {}) }
}
