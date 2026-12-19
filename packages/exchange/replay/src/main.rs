//! 对同一份可部署二进制做独立校验。只接收不含原文的离线执行计划，不调用节点。
use cosmwasm_std::{Addr, BankMsg, Coin, CosmosMsg, Empty, Response, Timestamp};
use cosmwasm_vm::{
    call_execute, call_instantiate, call_query,
    testing::{mock_env, mock_info, mock_instance_with_gas_limit},
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{self, Read};

const WASM: &[u8] = include_bytes!("../../artifacts/praxis_exchange.wasm");
const LIMIT: u64 = 2_000_000_000_000;

fn main() {
    let mut data = Vec::new();
    io::stdin().take(262145).read_to_end(&mut data).unwrap();
    assert!(data.len() <= 262144);
    let doc: Value = serde_json::from_slice(&data).expect("expected replay plan on stdin");
    assert_eq!(doc["wasmSha256"], format!("{:x}", Sha256::digest(WASM)));
    assert_eq!(doc["chainId"], "mechain_400-1");
    assert_eq!(doc["mode"], "offline");
    let cases = doc["orders"].as_array().unwrap();
    assert!(!cases.is_empty() && cases.len() <= 32);
    for case in cases {
        let mut vm = mock_instance_with_gas_limit(WASM, LIMIT);
        let mut env = mock_env();
        env.block.chain_id = "mechain_400-1".into();
        env.contract.address =
            Addr::unchecked(case["contract"].as_str().unwrap_or("did:praxis:contract"));
        let admin = mock_info("did:praxis:studio", &[]);
        assert_eq!(
            case["state"]["skill"].is_object(),
            case["verifier"].is_string()
        );
        let args = serde_json::to_vec(&json!({"verifier":case["verifier"]})).unwrap();
        let init: Response<Empty> = call_instantiate(&mut vm, &env, &admin, &args)
            .unwrap()
            .unwrap();
        assert!(init.messages.is_empty());
        let mut last = 0_u64;
        let txs = case["calls"].as_array().unwrap();
        assert!((2..=7).contains(&txs.len()));
        for call in txs {
            let time: u64 = call["timeNs"].as_str().unwrap().parse().unwrap();
            assert!(time >= last);
            last = time;
            env.block.height += 1;
            env.block.time = Timestamp::from_nanos(time);
            let funds: Vec<Coin> = serde_json::from_value(call["funds"].clone()).unwrap();
            let info = mock_info(call["sender"].as_str().unwrap(), &funds);
            let msg = serde_json::to_vec(&call["msg"]).unwrap();
            let out: Response<Empty> = call_execute(&mut vm, &env, &info, &msg).unwrap().unwrap();
            let transfers: Vec<Value> = out
                .messages
                .into_iter()
                .map(|m| match m.msg {
                    CosmosMsg::Bank(BankMsg::Send { to_address, amount }) => {
                        json!({"to_address": to_address, "amount": amount})
                    }
                    _ => panic!("unexpected submessage"),
                })
                .collect();
            assert!(call["transfers"] == json!(transfers), "transfers differ");
        }
        let query = serde_json::to_vec(&case["query"]).unwrap();
        let bytes = call_query(&mut vm, &env, &query).unwrap().unwrap();
        let state: Value = serde_json::from_slice(bytes.as_slice()).unwrap();
        assert!(case["state"] == state, "state differs");
        println!(
            "cosmwasm-vm 1.5.11 | {} calls | {} | {} umec | state and transfers OK",
            txs.len(),
            state["phase"],
            state["price"]
        );
    }
}
