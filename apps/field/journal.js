'use strict'
const {terms,addresses,ns,must}=require('./service')
const {author,runner,price:amount,denom}=terms
const {buyer,reviewer}=addresses
const defs=require('./contract/me-contract.schema.json').$defs
function matches(s,x){
 if(s.$ref)return matches(defs[s.$ref.split('/').pop()],x)
 if(s.oneOf)return s.oneOf.filter(v=>matches(v,x)).length===1
 if(s.const!==undefined&&s.const!==x)return false
 if(s.enum&&!s.enum.includes(x))return false
 if(s.type==='null')return x===null
 if(s.type==='object')return !!x&&typeof x==='object'&&!Array.isArray(x)&&(s.required||[]).every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>Object.hasOwn(s.properties||{},k)&&matches(s.properties[k],x[k]))
 if(s.type==='array')return Array.isArray(x)&&x.length>=(s.minItems??0)&&x.length<=(s.maxItems??100)&&x.every(i=>matches(s.items,i))
 if(s.type==='integer')return Number.isSafeInteger(x)
 return typeof x===s.type&&(!s.pattern||new RegExp(s.pattern).test(x))
}
function totals(s){
 let held=0n,paid=0n,returned=0n,inflow=0n
 for(const e of s.journal||[]){
  if(e.msg.buy)inflow+=BigInt(e.funds[0].amount)
  if(e.msg.accept)paid+=BigInt(s.releases[s.orders[e.msg.accept.id].version].terms?.price||amount)
  if(e.msg.refund)returned+=BigInt(s.releases[s.orders[e.msg.refund.id].version].terms?.price||amount)
 }
 let actualPaid=0n,actualReturned=0n
 for(const o of Object.values(s.orders)){
  const amount=s.releases[o.version].terms?.price||terms.price
  if(o.state==='settled')actualPaid+=BigInt(amount)
  else if(o.state==='refunded')actualReturned+=BigInt(amount)
  else held+=BigInt(amount)
 }
 must(inflow===held+paid+returned&&paid===actualPaid&&returned===actualReturned,'ORDER_MISMATCH',409)
 return {inflow:String(inflow),held:String(held),paid:String(paid),returned:String(returned)}
}
function record(s,url,role,result,t){
 const buyer=s.identity||addresses.buyer
 const events=s.journal??=[]
 const id=result.orderId,version=result.version||result.evidence?.version
 const {author,price:amount}=s.releases[version]?.terms||terms
 function add(sender,msg,funds=[]){
  must(matches(defs.ExecuteMsg,msg)&&funds.every(x=>matches(defs.Coin,x)))
  events.push({sender,msg,funds,blockTimeNs:ns(t),mode:'LOCAL_ONLY'})
 }
 const op=url.split('/').pop()
 if(op==='publish')add(author,{publish:{version,terms:result.termsHash,price:amount,runner,mix:false}})
 if(op==='checks'&&result.evidence.passed){
  add(reviewer,{attest:{author,version,evidence:result.evidenceHash,expires:result.evidence.expiresNs}})
 }
 if(op==='retire')add(author,{retire:{author,version}})
 if(op==='blocks')add(role==="author"?author:addresses[role],{pause:{author,version}})
 if(op==='hold')add(buyer,{buy:{id,valid_until:s.quotes[id].validUntilNs,items:[{author,version,task:result.taskHash,amount}]}},[{denom,amount}])
 if(op==='jobs'){add(runner,{claim:{id,buyer,line:0,version,task:result.taskHash}});events.at(-1).tx=result.claimTx}
 if(op==='input'){add(runner,{deliver:{id,buyer,line:0,report:result.reportHash}});events.at(-1).tx=s.orders[id].delivery.deliveryTx}
 if(op==='accept')add(buyer,{accept:{id,reports:[result.reportHash]}})
 if(op==='refund')add(buyer,{refund:{id}})
 totals(s)
}
module.exports={record,totals,matches,defs}
