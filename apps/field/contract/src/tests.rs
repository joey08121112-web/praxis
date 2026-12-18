use super::*;
use cosmwasm_std::testing::{mock_dependencies,mock_env,mock_info};
use cosmwasm_std::{from_json,CosmosMsg};
use serde_json::Value;

fn fixture()->Value {serde_json::from_str(include_str!("../me-messages.json")).unwrap()}
fn apply(deps:DepsMut, tx:&Value)->StdResult<Response>{
    let mut env=mock_env();
    env.block.time=Timestamp::from_nanos(tx["blockTimeNs"].as_str().unwrap().parse().unwrap());
    let funds:Vec<Coin>=serde_json::from_value(tx["funds"].clone()).unwrap();
    execute(deps,env,mock_info(tx["sender"].as_str().unwrap(),&funds),
        serde_json::from_value(tx["msg"].clone()).unwrap())
}
fn verify(deps:Deps,case:&Value){
    let r=query(deps,mock_env(),serde_json::from_value(case["request"].clone()).unwrap()).unwrap();
    let expected:Value=serde_json::from_slice(r.as_slice()).unwrap();
    assert_eq!(expected,case["response"]);
}
#[test]
fn team_vectors(){
    let m=fixture();let mut d=mock_dependencies();
    instantiate(d.as_mut(),mock_env(),mock_info("creator",&[]),
        from_json(m["instantiate"].to_string().as_bytes()).unwrap()).unwrap();
    let a=&m["success"];let q=&m["queries"];let b=&m["timeout"];
    verify(d.as_ref(),&q[0]);
    apply(d.as_mut(),&a[0]).unwrap();
    assert!(apply(d.as_mut(),&a[2]).is_err());
    apply(d.as_mut(),&a[1]).unwrap();
    verify(d.as_ref(),&q[1]);
    let mut bad=a[2].clone();bad["funds"][0]["denom"]="wrong".into();
    assert!(apply(d.as_mut(),&bad).is_err());
    apply(d.as_mut(),&a[2]).unwrap();verify(d.as_ref(),&q[2]);
    apply(d.as_mut(),&b[0]).unwrap();
    assert!(apply(d.as_mut(),&a[4]).is_err());
    apply(d.as_mut(),&a[3]).unwrap();verify(d.as_ref(),&q[3]);
    assert!(apply(d.as_mut(),&a[3]).is_err());
    apply(d.as_mut(),&a[4]).unwrap();verify(d.as_ref(),&q[4]);
    for (tx,i,recipient) in [(&a[5],5,&a[0]["sender"]),(&b[1],6,&b[0]["sender"])]{
        let resp=apply(d.as_mut(),tx).unwrap();
        assert_eq!(resp.messages.len(),1);
        assert_eq!(resp.messages[0].msg,CosmosMsg::Bank(BankMsg::Send{
            to_address:recipient.as_str().unwrap().to_string(),amount:vec![Coin::new(1000000,"umec")]}));
        verify(d.as_ref(),&q[i]);
        assert!(apply(d.as_mut(),tx).is_err());
    }
}
#[test]
fn pause_overrides_retirement(){
    let m=fixture();let mut d=mock_dependencies();
    instantiate(d.as_mut(),mock_env(),mock_info("creator",&[]),
        serde_json::from_value(m["instantiate"].clone()).unwrap()).unwrap();
    for x in m["success"].as_array().unwrap().iter().take(4){apply(d.as_mut(),x).unwrap();}
    apply(d.as_mut(),&m["independentAlternatives"][0]).unwrap();
    apply(d.as_mut(),&m["independentAlternatives"][1]).unwrap();
    assert!(apply(d.as_mut(),&m["success"][4]).is_err());
    let mut refund=m["timeout"][1].clone();
    refund["msg"]["refund"]["id"]=m["success"][2]["msg"]["buy"]["id"].clone();
    refund["blockTimeNs"]="1797300043000000000".into();
    apply(d.as_mut(),&refund).unwrap();
}

fn at(tx:&Value,start:&Value,delta:u64)->Value{
    let mut v=tx.clone();
    let base=start["blockTimeNs"].as_str().unwrap().parse::<u64>().unwrap();
    v["blockTimeNs"]=(base+delta*1_000_000_000).to_string().into();
    v
}
#[test]
fn reject_invalid_escrow_and_claim(){
    let m=fixture();let a=&m["success"];let mut d=mock_dependencies();
    instantiate(d.as_mut(),mock_env(),mock_info("creator",&[]),
       serde_json::from_value(m["instantiate"].clone()).unwrap()).unwrap();
    let mut mixed=a[0].clone();mixed["msg"]["publish"]["mix"]=true.into();
    assert!(apply(d.as_mut(),&mixed).is_err());
    apply(d.as_mut(),&a[0]).unwrap();apply(d.as_mut(),&a[1]).unwrap();
    let mut two=a[2].clone();
    two["msg"]["buy"]["items"].as_array_mut().unwrap().push(a[2]["msg"]["buy"]["items"][0].clone());
    let mut cheap=a[2].clone();cheap["funds"][0]["amount"]="1".into();
    for tx in [two,cheap,at(&a[2],&a[2],100)]{
        assert!(apply(d.as_mut(),&tx).is_err());
    }
    apply(d.as_mut(),&a[2]).unwrap();
    assert!(apply(d.as_mut(),&a[2]).is_err());
    let mut wrong=a[3].clone();wrong["sender"]=a[2]["sender"].clone();
    assert!(apply(d.as_mut(),&wrong).is_err());
    apply(d.as_mut(),&a[3]).unwrap();
}
#[test]
fn exact_review_and_timeout_boundaries(){
    let m=fixture();let a=&m["success"];let b=&m["timeout"];
    for seconds in [599u64,600u64]{
        let mut d=mock_dependencies();
        instantiate(d.as_mut(),mock_env(),mock_info("creator",&[]),
           serde_json::from_value(m["instantiate"].clone()).unwrap()).unwrap();
        for tx in [&a[0],&a[1],&a[2],&b[0],&a[3]]{apply(d.as_mut(),tx).unwrap();}
        let delivery=at(&a[4],&a[2],899);
        apply(d.as_mut(),&delivery).unwrap();
        assert!(apply(d.as_mut(),&at(&b[1],&b[0],899)).is_err());
        assert_eq!(apply(d.as_mut(),&at(&b[1],&b[0],900)).unwrap().messages.len(),1);
        let accept=at(&a[5],&delivery,seconds);
        let mut refund=at(&b[1],&delivery,seconds);
        refund["msg"]["refund"]["id"]=a[2]["msg"]["buy"]["id"].clone();
        if seconds==599{
            assert_eq!(apply(d.as_mut(),&accept).unwrap().messages.len(),1);
            assert!(apply(d.as_mut(),&refund).is_err());
        }else{
            assert!(apply(d.as_mut(),&accept).is_err());
            assert_eq!(apply(d.as_mut(),&refund).unwrap().messages.len(),1);
        }
        assert!(apply(d.as_mut(),&accept).is_err());
    }
}


#[test]
fn same_id_two_buyers_and_independent_refunds() {
    let m = fixture();
    let mut d = mock_dependencies();
    instantiate(d.as_mut(), mock_env(), mock_info("creator",&[]),
        serde_json::from_value(m["instantiate"].clone()).unwrap()).unwrap();
    let a=&m["success"];
    for i in 0usize..3 { apply(d.as_mut(),&a[i]).unwrap(); }
    let mut other=a[2].clone();
    other["sender"]="independentbuyer".into();
    other["msg"]["buy"]["items"][0]["task"]="f".repeat(64).into();
    apply(d.as_mut(), &other).unwrap();
    assert!(apply(d.as_mut(), &other).is_err());
    let mut wrong=a[3].clone();
    wrong["msg"]["claim"]["buyer"]=other["sender"].clone();
    assert!(apply(d.as_mut(), &wrong).is_err());
    apply(d.as_mut(), &a[3]).unwrap();
    let mut refund=at(&m["timeout"][1], &other, 900);
    refund["sender"]=other["sender"].clone();
    refund["msg"]["refund"]["id"]=other["msg"]["buy"]["id"].clone();
    let res=apply(d.as_mut(),&refund).unwrap();
    assert_eq!(res.messages[0].msg,CosmosMsg::Bank(BankMsg::Send{
        to_address:"independentbuyer".to_string(),amount:vec![Coin::new(1000000,"umec")]}));
    assert!(apply(d.as_mut(), &refund).is_err());
    verify(d.as_ref(),&m["queries"][3]);
}

