// Mac-only native wallet. The browser never receives a keyring secret, private key,
// signed transaction or unrestricted signing operation.
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {homedir} from 'node:os'
import {isDeepStrictEqual as same} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
import {TxRaw,AuthInfo} from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import {privateDir} from '../../apps/inbox/src/accounts.mjs'
import {checkRequest} from '../../apps/studio/web/views/me-sign.js'
import {address} from '../../packages/exchange/me-address.mjs'
import {permissionDocument,sendExecution} from '../../packages/exchange/delegation.mjs'
import {walletRequest} from '../../packages/exchange/wallet.mjs'
import {deployment,PLAIN,testnet,txUrl,FEE} from '../../packages/exchange/testnet.mjs'
import {RPC} from '../../packages/exchange/chain-check.mjs'
import {checkExisting,parsePermission} from '../me-permission.mjs'

const source=fileURLToPath(new URL('./Touch.swift',import.meta.url))
const run=fileURLToPath(new URL('../../.run',import.meta.url))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex').toUpperCase()
const base64=bytes=>Buffer.from(bytes).toString('base64')
const check=(ok,msg='ME 订单、金额、签名地址或授权范围不一致')=>{if(!ok)throw Error(msg)}
const net=testnet()
export function nativeDraft({bodyBytes,authInfoBytes}){
  const auth=AuthInfo.decode(Buffer.from(authInfoBytes,'base64'))
  auth.signerInfos=[]
  return TxRaw.encode(TxRaw.fromPartial({bodyBytes:Buffer.from(bodyBytes,'base64'),authInfoBytes:AuthInfo.encode(auth).finish()})).finish()
}
export function policyIntent(p,origin,owner,role) {
  const {wallet,delegate,files,calls,feeCount,perOrder,expires}=p
  check(p.role===role&&p.wallet===owner&&p.active&&!p.checkedAt&&calls===0)
  const x=parsePermission({format:'praxis-me-permission-v1',action:'grant',chainId:deployment.chainId,contract:PLAIN,
    origin,role,wallet,delegate,files,calls,feeCount,perOrder,expires,skillContract:null})
  if(role==='seller')check(files===4&&feeCount===4)
  return x
}
export function checkOrder(item,r,a,owner,role,approval,now=Date.now()) {
  const buying=role==='buyer'
  check(buying||role==='seller')
  const action=buying?'buy':'publish'
  check(item.me?.contract===PLAIN && !item.call && r.sender===owner && r.action===action && item.price>0 && item.price<=1000)
  if(buying){
    check(item.status==='unpaid'&&item.side==='buy'&&item.me.buyer===owner&&item.me.seller!==owner&&
      approval?.status==='approved'&&approval.reason!=='existing'&&approval.orderId===item.id&&
      approval.skillId===item.item.skillId&&approval.passport===item.item.passport&&approval.price===item.price&&
      approval.seller===item.me.seller&&approval.buyer===owner&&approval.contract===PLAIN&&
      approval.lastKnownPhase==='unpaid'&&approval.expires>now)
    check(BigInt(r.msg.buy.valid_until)>BigInt(now+10000)*1000000n)
  }else check(item.me.seller===owner&&item.price===1&&item.me.status==='pending')
  checkRequest(r,item,action)
  const rebuilt=walletRequest({sender:owner,msg:r.msg,funds:buying?[{denom:'umec',amount:String(item.price*1000000)}]:[],transfers:[]},
    {time:r.blockTime,height:String(BigInt(r.timeoutHeight)-100n)},a,a.publicKey.key)
  check(same(r.signDoc,rebuilt.signDoc)&&r.sequence===a.sequence)
}
async function included(h) {
  check(/^[A-F0-9]{64}$/.test(h))
  for(let n=0;n<12;n++){
    const [a,b]=await Promise.all([txUrl(h),RPC+'/tx?hash=0x'+h].map(async url=>{
      try {const r=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});return r.ok?await r.json():null}catch{return null}
    }))
    const t=a?.tx_response,u=b?.result
    if(t&&u){
      check(t.txhash===h&&u.hash===h&&hash(Buffer.from(u.tx,'base64'))===h&&t.height===u.height&&
        t.code===0&&u.tx_result.code===0,'原交易未通过 ME 核验，不能再次签名')
      return {hash:h,height:t.height}
    }
    await wait(2300)
  }
  throw Error('查询原交易，切勿重签 '+h)
}
export async function openWallet({owner,role='buyer',origin,keyring,api,pairedSeller,signal}) {
  signal?.throwIfAborted()
  check(['buyer','seller'].includes(role)&&process.platform==='darwin')
  address(owner,20)
  process.umask(0o077)
  const dir=privateDir(join(privateDir(run),'touch-wallet'))
  const home=mkdtempSync(join(dir,'connection-'))
  const binary=join(home,'Praxis ME')
  execFileSync('/usr/bin/swiftc',[source,'-o',binary],{stdio:'ignore'})
  if(pairedSeller)check(role==='buyer'&&address(pairedSeller.owner,20)!==owner)
  const child=spawn(binary,pairedSeller?['pair',pairedSeller.owner,owner]:[role,owner],{cwd:home,stdio:['pipe','pipe','ignore'],env:{HOME:homedir(),PATH:'/usr/bin:/bin',PRAXIS_ME_KEYRING_DIR:resolve(keyring)}})
  const finished=once(child,'exit').then(([code])=>code)
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  let busy=false,closed=false
  const stop=()=>{if(closed)return;closed=true;child.stdin.end();if(child.exitCode===null)child.kill()}
  process.once('exit',stop)
  signal?.addEventListener('abort',stop,{once:true})
  if(signal?.aborted)stop()
  finished.finally(()=>{closed=true;signal?.removeEventListener('abort',stop);process.off('exit',stop);rmSync(home,{force:true,recursive:true})})
  if((await lines.next()).value!=='connected') {
    const code=await finished
    throw Error(({2:'已取消连接',3:'med 未解锁，请核对原钱包',4:'Touch ID 不可用'})[code]??('本机钱包连接失败 '+code))
  }
  const operation=(owner,role,api)=>async function submit(id,action,valid=()=>true) {
    check(!closed&&!busy,'本机钱包已断开或正在签名')
    check(/^[a-f0-9-]{36}$/.test(id)&&['grant',role==='buyer'?'buy':'publish'].includes(action))
    busy=true
    try{
      const permission=action==='grant',buying=action==='buy'
      const path=(permission?'shop/':buying?'skill-orders/':'skills/')+id
      const dashboard=()=>api('shop/dashboard')
      const policy=async()=>policyIntent((await dashboard()).connections.find(p=>p.id===id),origin,owner,role)
      const approval=async()=>(await dashboard()).history.find(x=>x.orderId===id&&x.status==='approved')
      const journal=join(dir,hash([origin,owner,action,id].join('/'))+'.json')
      if(existsSync(journal))return included(JSON.parse(readFileSync(journal,'utf8')).hash)
      const a=await net.account(owner)
      check(a.publicKey?.key,'此连接需要已在 ME 公开公钥的原钱包')
      const pk=a.publicKey.key
      const entry=permission?await policy():await api(path)
      const item=action==='publish'?entry.item:entry
      const intent=buying?await approval():null
      if(permission)await checkExisting(item)
      const r=await api(path+(permission?'/prepare':'/me-prepare'),{action,publicKey:pk,...(!permission&&{confirmed:true})})
      const head=await net.head()
      check(BigInt(r.timeoutHeight)>BigInt(head.height)&&BigInt(r.timeoutHeight)<=BigInt(head.height)+105n)
      if(permission) {
        const req=permissionDocument(item,'grant',{time:head.time,height:String(BigInt(r.timeoutHeight)-100n)},a,pk)
        check(same(req,r))
      }else checkOrder(item,r,a,owner,role,intent)
      const {bodyBytes,authInfoBytes}=r.signDoc
      const draft=nativeDraft(r.signDoc)
      check(!closed&&valid())
      child.stdin.write(JSON.stringify({owner,draft:base64(draft),sequence:a.sequence,number:a.number})+'\n')
      const answer=(await lines.next()).value
      check(answer!=='cancelled','Touch ID 已取消，没有付款')
      check(answer&&answer.length>100&&answer.length<12000,'Touch ID 或 med 签名未完成，未广播')
      const raw=Buffer.from(answer,'base64'),tx=TxRaw.decode(raw)
      check(base64(raw)===answer&&base64(TxRaw.encode(tx).finish())===answer&&base64(tx.bodyBytes)===bodyBytes&&
        base64(tx.authInfoBytes)===authInfoBytes&&tx.signatures.length===1&&tx.signatures[0].length===65,'签名后交易发生变化，未广播')
      const [latest,current]=await Promise.all([net.head(),net.account(owner)])
      check(BigInt(latest.height)<BigInt(r.timeoutHeight)&&current.sequence===a.sequence&&current.number===a.number&&
        BigInt(current.balance)>=BigInt(FEE)+(buying?BigInt(item.price)*1000000n:0n))
      if(permission) {
        check(same(item,await policy()))
        await checkExisting(item)
      }else if(buying){
        const live=await api(path+'/verify')
        checkOrder(live,r,current,owner,role,await approval())
      }
      check(!closed&&valid())
      const h=hash(raw)
      writeFileSync(journal,JSON.stringify({hash:h}),{mode:0o600,flag:'wx',flush:true})
      try{await sendExecution({hash:h,raw})}catch{/* A missed acknowledgement must never re-sign. */}
      return included(h)
    }finally{busy=false}
  }
  async function verifyOnly() {
    check(!busy&&!closed)
    busy=true
    try {
      child.stdin.write('check\n')
      const answer=(await lines.next()).value
      check(['verified','cancelled'].includes(answer),'未能解锁本机钱包')
      return answer
    }finally{busy=false}
  }
  return {submit:operation(owner,role,api),seller:pairedSeller&&operation(pairedSeller.owner,'seller',pairedSeller.api),verifyOnly,close:stop,finished}
}
