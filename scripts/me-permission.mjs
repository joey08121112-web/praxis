// Human-only med handoff. No signing server or MCP tool. The file cannot supply a
// transaction, binary, URL to contact, keyring, public key, fee or message filter.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, constants, existsSync, fstatSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { AuthInfo, TxBody, TxRaw } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { PubKey } from 'cosmjs-types/cosmos/crypto/secp256k1/keys'
import { privateDir } from '../apps/inbox/src/accounts.mjs'
import { address } from '../packages/exchange/me-address.mjs'
import { permissionMessages, permissionDocument, limits, sendExecution, missingFeeGrant } from '../packages/exchange/delegation.mjs'
import { deployment, FEE, GAS, PLAIN, testnet, txUrl, skillDeployment } from '../packages/exchange/testnet.mjs'
import { RPC, REST } from '../packages/exchange/chain-check.mjs'

const path = fileURLToPath(new URL('../.run',import.meta.url))
const check = (ok,msg='授权参数不符合 ME 限额规则') => { if (!ok) throw Error(msg) }
const encode = (c,x) => c.encode(c.fromPartial(x)).finish()
const b64 = b => Buffer.from(b).toString('base64')
const sha = x => createHash('sha256').update(x).digest('hex').toUpperCase()
const cap = z.int().min(0).max(10000)
const form = z.strictObject({
  format:z.literal('praxis-me-permission-v1'),origin:z.string().max(255)
    .regex(/^(?:https:\/\/[a-z0-9.-]+(?::\d+)?|http:\/\/127\.0\.0\.1:\d+)$/),
  action:z.enum(['grant','revoke','revoke-fees']),chainId:z.literal(deployment.chainId),contract:z.literal(PLAIN),
  wallet:z.string().length(41),delegate:z.string().length(41),role:z.enum(['buyer','seller']),
  files:cap,calls:cap,feeCount:z.int().min(1).max(100),perOrder:z.int().min(0).max(1000),
  expires:z.int().positive().max(8640000000000000),skillContract:z.string().length(61).nullable()
})

export function parsePermission(input, now=Date.now(), target) {
  const result=form.safeParse(input)
  check(result.success)
  const p=result.data
  check(new URL(p.origin).origin===p.origin && p.wallet!==p.delegate)
  address(p.wallet,20)
  address(p.delegate,20)
  check((p.calls>0)===!!p.skillContract && p.perOrder<=Math.max(p.files,p.calls) &&
    (p.role==='buyer'?p.perOrder>0:p.perOrder===0))
  limits(p)
  // A disabled/expired delegation must remain revocable even without the old service.
  if (p.action==='grant') {
    check(p.expires>now && p.expires<=now+31*86400000,'授权已到期或期限过长')
    check(!p.calls || target?.contract===p.skillContract,'按次合约需要本机独立指定的合约及验证公钥')
  }
  return p
}

function fromDisk(file) {
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const st=fstatSync(fd)
    check(st.isFile() && st.size>0 && st.size<=4096,'请选择网页下载的公开参数文件')
    return JSON.parse(readFileSync(fd,'utf8'))
  } finally { closeSync(fd) }
}

export function draftBytes(p,head) {
  const messages=permissionMessages(p,p.action)
  const bodyBytes=encode(TxBody,{messages,timeoutHeight:BigInt(head.height)+100n})
  const authInfoBytes=encode(AuthInfo,{fee:{amount:[{denom:'umec',amount:FEE}],gasLimit:BigInt(GAS)}})
  return encode(TxRaw,{bodyBytes,authInfoBytes})
}

// med adds the signer information. Rebuild every signed byte from the original local policy.
export function checkSigned(raw,p,head,account) {
  const tx=TxRaw.decode(raw)
  const signers=AuthInfo.decode(tx.authInfoBytes).signerInfos
  check(signers.length===1 && signers[0].publicKey?.typeUrl==='/ethermint.crypto.v1.ethsecp256k1.PubKey')
  const key=b64(PubKey.decode(signers[0].publicKey.value).key)
  const {signDoc}=permissionDocument(p,p.action,head,account,key)
  check(tx.signatures.length===1 && [64,65].includes(tx.signatures[0].length) && b64(encode(TxRaw,tx))===b64(raw) &&
    signDoc.bodyBytes===b64(tx.bodyBytes) && signDoc.authInfoBytes===b64(tx.authInfoBytes),'签名前后授权、序号或费用变化，未广播')
  return {raw,hash:sha(raw)}
}

async function read(url) {
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000),cache:'no-store'})
  return {status:res.status,json:await res.json()}
}
export async function checkExisting(p,request=read) {
  const base=REST+'/cosmos/'
  const fees=p.action==='revoke-fees'
  if (!fees) {
    const q = new URLSearchParams({granter:p.wallet,grantee:p.delegate})
    const {status,json}=await request(base+'authz/v1beta1/grants?'+q)
    check(status===200 && Array.isArray(json.grants) && !json.pagination?.next_key,'无法核实合约授权')
    if (p.action==='revoke') {
      check(json.grants.some(g=>g.authorization?.['@type']==='/cosmwasm.wasm.v1.ContractExecutionAuthorization'),'没有找到合约授权')
      return
    }
    check(!json.grants.length,'已有授权，请先在原连接核验，勿重复签名')
  }
  const {status,json}=await request(base+'feegrant/v1beta1/allowance/'+p.wallet+'/'+p.delegate)
  if (fees) {
    check(status===200 && json.allowance?.granter===p.wallet && json.allowance?.grantee===p.delegate,'没有找到手续费授权')
    return
  }
  // This ME gateway uses 500+code 13 for a missing fee grant. Other errors are not proof of absence.
  check(missingFeeGrant(status,json),'手续费授权已存在或无法核实，请先查链')
  const delegate=await request(base+'auth/v1beta1/accounts/'+p.delegate)
  const acc=delegate.json.account?.base_account ?? delegate.json.account
  check((delegate.status===200 && acc?.address===p.delegate && acc.sequence==='0' && !acc.pub_key) ||
    (delegate.status===404 && delegate.json.code===5 && delegate.json.message==='account '+p.delegate+' not found'),
    '受托地址已用过或无法核对，请勿重新补充旧额度')
}

async function confirm(p) {
  const action={grant:'授权',revoke:'撤销合约权限','revoke-fees':'撤销手续费授权'}[p.action]
  console.log(deployment.chainId+' · '+action+' · 手续费 0.0005 测试 MEC\n站点声明（请自行核对） '+p.origin+
    '\n本人钱包   '+p.wallet+'\n受托地址   '+p.delegate)
  if (p.action==='grant') {
    const buyer=p.role==='buyer'
    console.log('到期时间   '+new Date(p.expires).toISOString()+'\n允许动作   '+(buyer?'buy':'claim、deliver'))
    for (const cap of limits(p)) console.log(cap.contract+'  '+(buyer?(cap.amount/1e8).toFixed(2)+' 测试 MEC':cap.amount+' 次操作'))
    if (buyer) console.log('站内单笔上限 '+(p.perOrder/100).toFixed(2)+' 测试 MEC。链上按合约限制总额。')
    console.log('代付手续费上限 '+(p.feeCount*Number(FEE)/1e8).toFixed(4)+' 测试 MEC，仅允许 MsgExec。')
  }
  check(process.stdin.isTTY && process.stdout.isTTY,'请本人在终端运行')
  const io=createInterface({input:process.stdin,output:process.stdout})
  try {
    const answer=await io.question('核对网页及钱包中的地址与授权。确认并发送请输入 '+p.action+'，其余输入取消 › ')
    check(answer===p.action,'已取消')
  } finally { io.close();process.stdin.pause() }
}

function signInMed(dir,p,head,account) {
  const binary=join(homedir(),'go/bin/med')
  const keyring=resolve(process.env.PRAXIS_ME_KEYRING_DIR||join(homedir(),'.mechain'))
  const home=privateDir(join(dir,'med'))
  const tmp=mkdtempSync(join(dir,'sign-'))
  const input=join(tmp,'request.json'),output=join(tmp,'signed.json')
  function run(args,interactive=false) {
    const result=spawnSync(binary,['tx',...args,'--home',home,'--output','json'],{
      stdio:interactive?'inherit':['ignore','pipe','ignore'],encoding:'utf8',
      env:{HOME:homedir(),PATH:process.env.PATH,LANG:process.env.LANG,TERM:process.env.TERM}
    })
    check(result.status===0,'med 未成功完成，请检查钱包与命令版本。未广播。')
    return result.stdout?.trim()
  }
  try {
    const unsigned=run(['decode',b64(draftBytes(p,head))])
    writeFileSync(input,unsigned,{mode:0o600,flag:'wx'})
    run(['sign',input,'--from',p.wallet,'--chain-id',deployment.chainId,'--offline','--sign-mode','direct',
      '--account-number',account.number,'--sequence',account.sequence,'--keyring-backend','file','--keyring-dir',keyring,'--output-document',output],true)
    return checkSigned(Buffer.from(run(['encode',output]),'base64'),p,head,account)
  } finally { rmSync(tmp,{recursive:true,force:true}) }
}
async function included(hash) {
  check(/^[0-9A-F]{64}$/.test(hash))
  console.log(txUrl(hash))
  for (let i=0;i<10;i++) {
    const [a,b]=await Promise.all([read(txUrl(hash)),read(RPC+'/tx?hash=0x'+hash)])
    const rest=a.json.tx_response,rpc=b.json.result
    if (rpc && rest) {
      check(rpc.hash===hash && sha(Buffer.from(rpc.tx,'base64'))===hash && rest.txhash===hash && rpc.height===rest.height &&
        rest.code===0 && rpc.tx_result.code===0,'请检查原交易执行结果，勿重复操作')
      console.log('ME 已确认 · 高度 '+rest.height+'。请回到原站核验授权。')
      return
    }
    await delay(2000)
  }
  throw Error('尚未核实入块。用同一文件再次运行只查询原交易。')
}
async function main([file,...rest]) {
  process.umask(0o077)
  check(file && !rest.length,'用法 node scripts/me-permission.mjs <网页下载的公开授权文件.json>')
  const doc=fromDisk(file)
  const target=doc?.action==='grant' && doc.calls ? skillDeployment(process.env.PRAXIS_ME_SKILL_CONTRACT,process.env.PRAXIS_ME_SKILL_VERIFIER) : undefined
  const p=parsePermission(doc,Date.now(),target)
  const dir=privateDir(join(privateDir(path),'med-permissions'))
  const journal=join(dir,sha([p.chainId,p.wallet,p.delegate,p.action].join('/'))+'.json')
  if (existsSync(journal)) return included(fromDisk(journal).hash)
  const net=testnet()
  if (target) await testnet({target}).head()
  await checkExisting(p)
  await confirm(p)
  const [head,account]=await Promise.all([net.head(),net.account(p.wallet)])
  check(BigInt(account.balance)>=BigInt(FEE),'钱包余额不足以支付手续费')
  if (p.action==='grant') check(p.expires>Date.parse(head.time),'授权已过期')
  const tx=signInMed(dir,p,head,account)
  const [latest,current]=await Promise.all([net.head(),net.account(p.wallet),checkExisting(p)])
  check(BigInt(latest.height)<BigInt(head.height)+100n && current.sequence===account.sequence &&
    (p.action!=='grant'||p.expires>Date.parse(latest.time)),'高度、有效期或序号有变，未广播')
  writeFileSync(journal,JSON.stringify({hash:tx.hash,height:head.height}),{mode:0o600,flag:'wx',flush:true})
  try { await sendExecution(tx) } catch { console.log('广播回执未明，核对原哈希。') }
  await included(tx.hash)
}
if (import.meta.main) main(process.argv.slice(2)).catch(e=>{
  console.error(e instanceof SyntaxError?'授权文件或节点响应格式不合法':e.message)
  process.exitCode=1
})
