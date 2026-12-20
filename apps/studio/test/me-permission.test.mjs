import test from 'node:test'
import assert from 'node:assert/strict'
import { AuthInfo, TxBody, TxRaw } from 'cosmjs-types/cosmos/tx/v1beta1/tx'
import { parsePermission, draftBytes, checkSigned, checkExisting } from '../../../scripts/me-permission.mjs'
import { permissionDocument } from '../../../packages/exchange/delegation.mjs'
import { PLAIN, skillExample, FEE } from '../../../packages/exchange/testnet.mjs'
import { buyerAddress, otherAddress, publicKey } from './me-file-fixture.mjs'

const time=Date.parse('2026-11-20T00:00:00Z')
const policy={format:'praxis-me-permission-v1',origin:'https://market.example.org',chainId:'mechain_400-1',
  contract:PLAIN,action:'grant',wallet:buyerAddress,delegate:otherAddress,role:'buyer',files:1,calls:0,
  perOrder:1,feeCount:1,expires:time+86400000,skillContract:null}
const head={time:new Date(time).toISOString(),height:'5500000'}
const account={number:'12',sequence:'1',balance:'1200000'}
test('med permission · declarative policy only, exact network, limits, expiry and local target',()=>{
  assert.deepEqual(parsePermission(policy,time),policy)
  const patch={...policy,skillContract:skillExample.contract,calls:2}
  assert.deepEqual(parsePermission(patch,time,skillExample),patch)
  assert.throws(()=>parsePermission(patch,time))
  assert.doesNotThrow(()=>parsePermission({...patch,action:'revoke'},policy.expires))
  for(const changes of [
    {contract:skillExample.contract},{action:'buy'},{action:'accept'},{method:'buy'},{rpc:'http://localhost'},
    {origin:'https://example.org/a'},{origin:'https://a:b@example.org'},{origin:'http://insecure.example.org'},
    {delegate:policy.wallet},{wallet:PLAIN},{chainId:'mainnet'},{role:'seller'},{expires:time},{expires:time+1},
    {expires:time+32*86400000},{perOrder:2},{perOrder:0},{feeCount:0},{feeCount:101},{skillContract:PLAIN},
    {files:0},{files:10001},{files:0.1},{role:'seller',perOrder:0,files:101},{signDoc:{}},{messages:[]}
  ])assert.throws(()=>parsePermission({...policy,...changes},time))
})
test('med permission · CLI unsigned and signed protobuf match local intent, including both revocations',()=>{
  for(const action of ['grant','revoke','revoke-fees']){
    const p=parsePermission({...policy,action},time)
    const draft=TxRaw.decode(draftBytes(p,head))
    const {signDoc}=permissionDocument(p,action,head,account,publicKey)
    assert.equal(draft.signatures.length,0)
    assert.equal(Buffer.from(draft.bodyBytes).toString('base64'),signDoc.bodyBytes)
    assert.equal(TxBody.decode(draft.bodyBytes).messages.length,action==='grant'?2:1)
    const auth=AuthInfo.decode(draft.authInfoBytes)
    assert.equal(auth.signerInfos.length,0)
    assert.deepEqual(auth.fee.amount,[{denom:'umec',amount:FEE}])
    const original={...draft,authInfoBytes:Buffer.from(signDoc.authInfoBytes,'base64'),signatures:[Buffer.alloc(65)]}
    const raw=x=>TxRaw.encode(x).finish()
    assert.match(checkSigned(raw(original),p,head,account).hash,/^[A-F0-9]{64}$/)
    for(const x of [{signatures:[]},{bodyBytes:Buffer.from([1])},{authInfoBytes:draft.authInfoBytes}]){
      assert.throws(()=>checkSigned(raw({...original,...x}),p,head,account))
    }
    assert.throws(()=>checkSigned(raw(original),p,head,{...account,sequence:'2'}))
    if(action==='grant')assert.throws(()=>checkSigned(raw(original),{...p,files:2},head,account))
  }
})
test('med permission · reject prior delegations, used devices and ambiguous gateway failures',async()=>{
  const none=[{status:200,json:{grants:[]}},{status:500,json:{code:13,message:'fee-grant not found: not found'}},
    {status:404,json:{code:5,message:'account '+otherAddress+' not found'}}]
  const serve=(...responses)=>async url=>{
    assert.ok(url.startsWith('https://beta-hub-1317.explorer-testnet.me/cosmos/'))
    return responses.shift()
  }
  const auth={status:200,json:{grants:[{authorization:{'@type':'/cosmwasm.wasm.v1.ContractExecutionAuthorization'}}]}}
  const fee={status:200,json:{allowance:{granter:buyerAddress,grantee:otherAddress}}}
  await checkExisting(policy,serve(...none))
  for(const [i,response] of [[0,auth],[1,fee],[0,{status:503}],[1,{status:500,json:{code:13,message:'unknown'}}],
    [2,{status:404,json:{code:5,message:'upstream missing'}}],[2,{status:200,json:{account:{address:otherAddress,sequence:'1'}}}]]){
    const mock=none.slice()
    mock[i]=response
    await assert.rejects(checkExisting(policy,serve(...mock)))
  }
  await checkExisting({...policy,action:'revoke'},serve(auth))
  await checkExisting({...policy,action:'revoke-fees'},serve(fee))
  await assert.rejects(checkExisting({...policy,action:'revoke'},serve(none[0])))
  await assert.rejects(checkExisting({...policy,action:'revoke-fees'},serve(none[1])))
})
