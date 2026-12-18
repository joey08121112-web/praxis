//! Single-service testnet escrow. All times use block time in nanoseconds.
use cosmwasm_std::{entry_point, to_json_binary, BankMsg, Binary, Coin, Deps, DepsMut,
    Env, MessageInfo, Response, StdError, StdResult, Timestamp, Uint128};
use cw_storage_plus::{Item, Map};
use serde::{Deserialize, Serialize};

const DENOM: &str = "umec";
const REVIEWER: Item<String> = Item::new("reviewer");
const OFFERS: Map<(&str,&str), Offer> = Map::new("offers");
const ORDERS: Map<(&str,&str), Order> = Map::new("orders");

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Init { reviewer:String }
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Pick { author:String, version:String, task:String, amount:Uint128 }
#[derive(Serialize, Deserialize)]
#[serde(rename_all="snake_case", deny_unknown_fields)]
pub enum Execute {
    Publish{version:String, terms:String, price:Uint128, runner:String, mix:bool},
    Attest{author:String, version:String, evidence:String, expires:Timestamp},
    Retire{author:String, version:String},
    Pause{author:String, version:String},
    Buy{id:String, valid_until:Timestamp, items:Vec<Pick>},
    Claim{id:String,buyer:String,line:u8,version:String,task:String},
    Deliver{id:String,buyer:String,line:u8,report:String},
    Accept{id:String,reports:Vec<String>},
    Refund{id:String},
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all="snake_case", deny_unknown_fields)]
pub enum Query { Config{}, Offer{author:String,version:String}, Order{buyer:String,id:String} }
#[derive(Serialize)]
struct Config {reviewer:String,denom:String,deliver_seconds:u64,review_seconds:u64}
#[derive(Serialize, Deserialize)]
struct Offer {
    author:String, version:String, terms:String, price:Uint128, runner:String, mix:bool,
    evidence:Option<String>, expires:Timestamp, paused:bool, retired:bool
}
#[derive(Serialize, Deserialize)]
struct Row {pick:Pick,runner:String,claimed:bool,report:Option<String>}
#[derive(Serialize, Deserialize)]
struct Order {
    buyer:String,id:String,rows:Vec<Row>,total:Uint128,state:String,
    deadline:Timestamp,closed_at:Option<Timestamp>
}
fn require(ok:bool, reason:&str)->StdResult<()> {
    if ok { Ok(()) } else { Err(StdError::generic_err(reason)) }
}
fn hex(s:&str,n:usize)->StdResult<()> {
    require(s.len()==n && s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
        && s.bytes().any(|b|b!=b'0'),"invalid digest or id")
}
fn after(t:Timestamp,secs:u64)->StdResult<Timestamp>{
    t.nanos().checked_add(secs*1_000_000_000).map(Timestamp::from_nanos)
        .ok_or_else(||StdError::generic_err("time overflow"))
}
#[entry_point]
pub fn instantiate(deps:DepsMut,_env:Env,info:MessageInfo,msg:Init)->StdResult<Response>{
    require(info.funds.is_empty(),"unexpected funds")?;
    deps.api.addr_validate(&msg.reviewer)?;
    REVIEWER.save(deps.storage,&msg.reviewer)?;
    Ok(Response::new().add_attribute("action","instantiate"))
}
#[entry_point]
pub fn execute(deps:DepsMut,env:Env,info:MessageInfo,msg:Execute)->StdResult<Response>{
    let now=env.block.time;
    let sender=info.sender.to_string();
    let reviewer=REVIEWER.load(deps.storage)?;
    if !matches!(&msg,Execute::Buy{..}) { require(info.funds.is_empty(),"unexpected funds")?; }
    let mut res=Response::new();
    let action=match msg {
        Execute::Publish{version,terms,price,runner,mix}=>{
            hex(&version,64)?; hex(&terms,64)?;
            deps.api.addr_validate(&runner)?;
            require(sender!=runner && sender!=reviewer && runner!=reviewer,"role conflict")?;
            require(!mix && !price.is_zero(),"invalid terms")?;
            let key=(sender.as_str(),version.as_str());
            require(!OFFERS.has(deps.storage,key),"duplicate version")?;
            OFFERS.save(deps.storage,key,&Offer{author:sender.clone(),version:version.clone(),
                terms,price,runner,mix,evidence:None,expires:now,paused:false,retired:false})?;
            "publish"
        },
        Execute::Attest{author,version,evidence,expires}=>{
            require(sender==reviewer,"reviewer only")?; hex(&evidence,64)?;
            let key=(author.as_str(),version.as_str());
            let mut a=OFFERS.load(deps.storage,key)?;
            require(!a.paused && !a.retired && a.evidence.is_none() && expires>now,"attestation invalid")?;
            a.evidence=Some(evidence);a.expires=expires;
            OFFERS.save(deps.storage,key,&a)?;"attest"
        },
        m @ Execute::Pause{..} | m @ Execute::Retire{..}=>{
            let pause=matches!(&m,Execute::Pause{..});
            let (author,version)=match &m{
                Execute::Pause{author,version}|Execute::Retire{author,version}=>(author,version),
                _=>return Err(StdError::generic_err("invalid operation"))
            };
            require(sender.as_str()==author.as_str() || (pause && sender==reviewer),"not authorized")?;
            let key=(author.as_str(),version.as_str());
            let mut a=OFFERS.load(deps.storage,key)?;
            require(!a.paused && (pause || !a.retired),"already disabled")?;
            if pause {a.paused=true} else {a.retired=true}
            OFFERS.save(deps.storage,key,&a)?;
            if pause {"pause"} else {"retire"}
        },
        Execute::Buy{id,valid_until,mut items}=>{
            hex(&id,32)?;
            require(items.len()==1,"one item only")?;
            let pick=items.remove(0);
            hex(&pick.task,64)?;
            let a=OFFERS.load(deps.storage,(&pick.author,&pick.version))?;
            require(!a.paused && !a.retired && a.evidence.is_some(),"inactive")?;
            require(now<valid_until && valid_until<=a.expires && valid_until<=after(now,120)?,"quote expired")?;
            require(sender!=a.runner && sender!=reviewer && sender!=a.author,"buyer role conflict")?;
            require(pick.amount==a.price && info.funds==vec![Coin::new(a.price.u128(),DENOM)],"wrong funds")?;
            let key=(sender.as_str(),id.as_str());
            require(!ORDERS.has(deps.storage,key),"duplicate order")?;
            let row=Row{pick,runner:a.runner,claimed:false,report:None};
            ORDERS.save(deps.storage,key,&Order{buyer:sender.clone(),id:id.clone(),rows:vec![row],
                total:a.price,state:"escrow".into(),deadline:after(now,900)?,closed_at:None})?;
            res=res.add_attribute("id",id);"buy"
        },
        op=>{
            let (buyer,id)=match &op{
                Execute::Claim{buyer,id,..}|Execute::Deliver{buyer,id,..}=>(buyer.as_str(),id.as_str()),
                Execute::Accept{id,..}|Execute::Refund{id}=>(sender.as_str(),id.as_str()),
                _=>return Err(StdError::generic_err("invalid action"))
            };
            let key=(buyer,id);
            let mut order=ORDERS.load(deps.storage,key)?;
            require(order.closed_at.is_none(),"already final")?;
            let row=&mut order.rows[0];
            let offer=OFFERS.load(deps.storage,(&row.pick.author,&row.pick.version))?;
            if !matches!(&op,Execute::Refund{..}){
                require(!offer.paused,"paused")?;
                require(now<order.deadline,"expired")?;
            }
            let action=match &op{
                Execute::Claim{line,version,task,..}=>{
                    require(sender==row.runner && *line==0,"wrong runner or line")?;
                    require(order.state=="escrow" && !row.claimed,"already claimed")?;
                    require(version==&row.pick.version && task==&row.pick.task,"input mismatch")?;
                    row.claimed=true;order.state="running".into();"claim"
                },
                Execute::Deliver{line,report,..}=>{
                    require(sender==row.runner && *line==0,"wrong runner or line")?;
                    require(order.state=="running" && row.claimed && row.report.is_none(),"not deliverable")?;
                    hex(report,64)?; row.report=Some(report.clone());order.state="review".into();
                    order.deadline=after(now,600)?;"deliver"
                },
                Execute::Accept{..}|Execute::Refund{..}=>{
                    let (to,state,label)=if let Execute::Accept{reports,..}=&op{
                        require(order.state=="review" && reports.len()==1 && row.report.as_ref()==reports.first(),"report mismatch")?;
                        (row.pick.author.clone(),"settled","accept")
                    }else{
                        require(offer.paused || now>=order.deadline || order.state=="review","refund too early")?;
                        (sender.clone(),"refunded","refund")
                    };
                    order.closed_at=Some(now);order.state=state.into();
                    res=res.add_message(BankMsg::Send{to_address:to,amount:vec![Coin::new(order.total.u128(),DENOM)]});
                    label
                },
                _=>return Err(StdError::generic_err("invalid action"))
            };
            ORDERS.save(deps.storage,key,&order)?;
            res=res.add_attribute("id",id);action
        }
    };
    Ok(res.add_attribute("action",action))
}
#[entry_point]
pub fn query(deps:Deps,_env:Env,msg:Query)->StdResult<Binary>{
    match msg{
        Query::Config{}=>to_json_binary(&Config{reviewer:REVIEWER.load(deps.storage)?,denom:DENOM.into(),deliver_seconds:900,review_seconds:600}),
        Query::Offer{author,version}=>to_json_binary(&OFFERS.load(deps.storage,(&author,&version))?),
        Query::Order{buyer,id}=>to_json_binary(&ORDERS.load(deps.storage,(&buyer,&id))?)
    }
}
#[cfg(test)]
mod tests;
