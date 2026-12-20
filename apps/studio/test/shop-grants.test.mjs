import test from 'node:test'
import assert from 'node:assert/strict'
import { MsgGrant, MsgRevoke, MsgExec } from 'cosmjs-types/cosmos/authz/v1beta1/tx'
import { MsgGrantAllowance, MsgRevokeAllowance } from 'cosmjs-types/cosmos/feegrant/v1beta1/tx'
import { BasicAllowance, AllowedMsgAllowance } from 'cosmjs-types/cosmos/feegrant/v1beta1/feegrant'
import { AcceptedMessageKeysFilter, MaxCallsLimit, MaxFundsLimit, ContractExecutionAuthorization } from 'cosmjs-types/cosmwasm/wasm/v1/authz'
import { MsgExecuteContract } from 'cosmjs-types/cosmwasm/wasm/v1/tx'
import { permissionMessages, checkAllowance, readAllowance, FeeGrantMissing } from '../../../packages/exchange/delegation.mjs'
import { PLAIN, skillExample, FEE } from '../../../packages/exchange/testnet.mjs'
import { buyerAddress, sellerAddress, otherAddress } from './me-file-fixture.mjs'

const at = Date.parse('2026-11-01T01:00:00Z')
const p={role:'buyer',wallet:buyerAddress,delegate:otherAddress,expires:at+86400000,files:35,calls:60,
  skillContract:skillExample.contract,feeCount:6,perOrder:30}

function decode(type, any) {
  assert.equal(any.typeUrl,type.typeUrl)
  return type.decode(any.value)
}
test('ME shop · two separate on-chain totals, only buy, scoped fee grant, distinct delivery and revocations',()=>{
  const [primary,fees]=permissionMessages(p,'grant')
  const grant=decode(MsgGrant,primary)
  const auth=decode(ContractExecutionAuthorization,grant.grant.authorization)
  assert.equal(grant.granter,p.wallet)
  assert.equal(grant.grantee,p.delegate)
  assert.equal(Number(grant.grant.expiration.seconds)*1000,p.expires)
  assert.deepEqual(auth.grants.map(x=>x.contract),[PLAIN,p.skillContract])
  assert.deepEqual(auth.grants.map(x=>decode(MaxFundsLimit,x.limit).amounts),[
    [{denom:'umec',amount:'35000000'}],[{denom:'umec',amount:'60000000'}]])
  for(const g of auth.grants) assert.deepEqual(decode(AcceptedMessageKeysFilter,g.filter).keys,['buy'])
  const outer=decode(AllowedMsgAllowance,decode(MsgGrantAllowance,fees).allowance)
  assert.deepEqual(outer.allowedMessages,[MsgExec.typeUrl])
  const basic=decode(BasicAllowance,outer.allowance)
  assert.deepEqual(basic.spendLimit,[{denom:'umec',amount:String(Number(FEE)*6)}])
  assert.equal(Number(basic.expiration.seconds)*1000,p.expires)
  const revoke=decode(MsgRevoke,permissionMessages(p,'revoke')[0])
  assert.equal(revoke.msgTypeUrl,MsgExecuteContract.typeUrl)
  assert.equal(revoke.grantee,p.delegate)
  assert.equal(decode(MsgRevokeAllowance,permissionMessages(p,'revoke-fees')[0]).grantee,p.delegate)
  const [delivery]=permissionMessages({...p,role:'seller',wallet:sellerAddress,perOrder:0,calls:0},'grant')
  const [g]=decode(ContractExecutionAuthorization,decode(MsgGrant,delivery).grant.authorization).grants
  assert.deepEqual(decode(AcceptedMessageKeysFilter,g.filter).keys,['claim','deliver'])
  assert.equal(decode(MaxCallsLimit,g.limit).remaining,35n)
  assert.throws(()=>permissionMessages({...p,skillContract:PLAIN},'grant'))
  assert.throws(()=>permissionMessages({...p,delegate:p.wallet},'grant'))
})

test('ME shop · only matching narrow on-chain grants with live expiry and bounded fees are accepted',()=>{
  const expiration=new Date(p.expires).toISOString()
  const row={contract:PLAIN,filter:{'@type':AcceptedMessageKeysFilter.typeUrl,keys:['buy']},
    limit:{'@type':MaxFundsLimit.typeUrl,amounts:[{denom:'umec',amount:'30000000'}]}}
  const grant={authorization:{'@type':ContractExecutionAuthorization.typeUrl,grants:[row]},expiration}
  const fee={granter:p.wallet,grantee:p.delegate,allowance:{'@type':AllowedMsgAllowance.typeUrl,
    allowed_messages:[MsgExec.typeUrl],allowance:{'@type':BasicAllowance.typeUrl,expiration,spend_limit:[{denom:'umec',amount:'100000'}]}}}
  const verify=(g=grant,f=fee,now=at)=>checkAllowance(p,{grants:[g]},{allowance:f},now)
  assert.deepEqual(verify(),{remaining:{[PLAIN]:30},feeCount:2})
  assert.throws(()=>verify(grant,fee,p.expires))
  for (const change of [
    a=>a['@type']='/cosmos.authz.v1beta1.GenericAuthorization',
    a=>a.grants.push(row),a=>a.grants[0].contract=p.wallet,
    a=>a.grants[0].filter.keys.push('accept'),a=>a.grants[0].filter.keys=['refund'],
    a=>a.grants[0].limit.amounts[0].amount='36000000',a=>a.grants[0].limit.amounts[0].denom='other'
  ]) {
    const x=structuredClone(grant)
    change(x.authorization)
    assert.throws(()=>verify(x))
  }
  for(const change of [
    f=>f.grantee=sellerAddress,f=>f.granter=otherAddress,
    f=>f.allowance.allowed_messages.push('/cosmos.bank.v1beta1.MsgSend'),
    f=>f.allowance.allowance.expiration=null,f=>f.allowance.allowance.spend_limit[0].amount='350000',
    f=>f.allowance.allowance.spend_limit=[]
  ]) {
    const x=structuredClone(fee)
    change(x)
    assert.throws(()=>verify(grant,x))
  }
})

test('ME shop · distinguish the gateway’s specific missing fee grant from any other node error',async t=>{
  const row={contract:PLAIN,filter:{'@type':AcceptedMessageKeysFilter.typeUrl,keys:['buy']},
    limit:{'@type':MaxFundsLimit.typeUrl,amounts:[{denom:'umec',amount:'35000000'}]}}
  const grant={authorization:{'@type':ContractExecutionAuthorization.typeUrl,grants:[row]},expiration:new Date(p.expires).toISOString()}
  const net={head:async()=>({time:new Date(at).toISOString()})}
  let feeError={code:13,message:'fee-grant not found: not found'}
  t.mock.method(globalThis,'fetch',async url=>url.includes('/feegrant/')
    ? Response.json(feeError,{status:500}) : Response.json({grants:[grant]}))
  await assert.rejects(readAllowance(p,net),FeeGrantMissing)
  row.filter.keys=['accept']
  await assert.rejects(readAllowance(p,net),/ME 委托范围/)
  row.filter.keys=['buy']
  for(const e of [{code:13,message:'temporary error'},{code:14,message:'fee-grant not found: not found'},{}]){
    feeError=e
    await assert.rejects(readAllowance(p,net),/ME 授权查询失败/)
  }
})
