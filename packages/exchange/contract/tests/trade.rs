use cosmwasm_std::{coin, coins, from_json, Addr, Binary, Coin, Empty, Timestamp, Uint128};
use cw_multi_test::{App, AppBuilder, Contract, ContractWrapper, Executor};
use praxis_exchange::{
    execute, instantiate, query, Config, ExecuteMsg as M, InstantiateMsg, License, Offer, Order,
    Phase, QueryMsg as Q, SkillBinding, CENT, CHAIN, DENOM, PHASE_SECONDS,
};

const SELLER: &str = "seller";
const BUYER: &str = "buyer";
const OTHER: &str = "other";
const PRICE: u128 = 35 * CENT;
const INITIAL: u128 = 1000 * CENT;
fn code() -> Box<dyn Contract<Empty>> {
    Box::new(ContractWrapper::new(execute, instantiate, query))
}
fn addr(name: &str) -> Addr {
    Addr::unchecked(name)
}
fn offer() -> M {
    M::Publish {
        skill: None,
        certificate: None,
        skill_id: "1".repeat(32),
        revision: 1,
        version: "2".repeat(64),
        terms: "3".repeat(64),
        price: PRICE.into(),
        license: License::SingleUse,
    }
}
fn id() -> String {
    "4".repeat(32)
}
fn claim() -> M {
    M::Claim {
        skill: None,
        buyer: BUYER.into(),
        id: id(),
        version: "2".repeat(64),
        task: "5".repeat(64),
    }
}
fn deliver() -> M {
    M::Deliver {
        receipt: None,
        buyer: BUYER.into(),
        id: id(),
        report: "6".repeat(64),
    }
}
fn accept() -> M {
    M::Accept {
        receipt: None,
        id: id(),
        report: "6".repeat(64),
    }
}
fn refund() -> M {
    M::Refund { id: id() }
}
fn returns() -> M {
    M::ReturnFunds {
        buyer: BUYER.into(),
        id: id(),
    }
}
fn payout() -> M {
    M::Release {
        buyer: BUYER.into(),
        id: id(),
    }
}
fn revoke() -> M {
    M::Revoke {
        version: "2".repeat(64),
    }
}
fn price() -> Vec<Coin> {
    coins(PRICE, DENOM)
}

struct World {
    app: App,
    contract: Addr,
}
impl World {
    fn new() -> Self {
        let mut w = Self::empty(None);
        w.ok(SELLER, offer(), &[]);
        w
    }
    fn empty(verifier: Option<Binary>) -> Self {
        let mut app = AppBuilder::new().build(|router, _, storage| {
            for name in [BUYER, OTHER, SELLER] {
                router
                    .bank
                    .init_balance(
                        storage,
                        &addr(name),
                        vec![coin(INITIAL, DENOM), coin(PRICE, "other")],
                    )
                    .unwrap();
            }
        });
        app.update_block(|b| b.chain_id = CHAIN.to_owned());
        let code_id = app.store_code(code());
        let contract = app
            .instantiate_contract(
                code_id,
                addr(OTHER),
                &InstantiateMsg { verifier },
                &[],
                "praxis",
                None,
            )
            .unwrap();
        Self { app, contract }
    }
    fn buy(&self) -> M {
        M::Buy {
            skill: None,
            id: id(),
            author: SELLER.into(),
            version: "2".repeat(64),
            terms: "3".repeat(64),
            task: "5".repeat(64),
            valid_until: self.app.block_info().time.plus_seconds(300),
        }
    }
    fn ok(&mut self, from: &str, msg: M, funds: &[Coin]) {
        self.app
            .execute_contract(addr(from), self.contract.clone(), &msg, funds)
            .unwrap();
    }
    fn reject(&mut self, from: &str, msg: M, funds: &[Coin]) {
        let before = self.balances();
        self.app
            .execute_contract(addr(from), self.contract.clone(), &msg, funds)
            .unwrap_err();
        assert_eq!(
            self.balances(),
            before,
            "rejected call must roll back all transfers"
        );
    }
    fn balances(&self) -> [u128; 4] {
        [BUYER, SELLER, OTHER, self.contract.as_str()].map(|who| {
            self.app
                .wrap()
                .query_balance(who, DENOM)
                .unwrap()
                .amount
                .u128()
        })
    }
    fn order(&self) -> Order {
        self.app
            .wrap()
            .query_wasm_smart(
                &self.contract,
                &Q::Order {
                    buyer: BUYER.into(),
                    id: id(),
                },
            )
            .unwrap()
    }
    fn release(&self) -> Offer {
        self.app
            .wrap()
            .query_wasm_smart(
                &self.contract,
                &Q::Offer {
                    author: SELLER.into(),
                    version: "2".repeat(64),
                },
            )
            .unwrap()
    }
    fn deposit(&mut self) {
        self.ok(BUYER, self.buy(), &price());
    }
    fn expire(&mut self) {
        self.app
            .update_block(|b| b.time = b.time.plus_seconds(PHASE_SECONDS));
    }
}

#[test]
fn one_purchase_one_claim_one_exact_payout() {
    let mut w = World::new();
    let cfg: Config = w
        .app
        .wrap()
        .query_wasm_smart(&w.contract, &Q::Config {})
        .unwrap();
    assert_eq!(
        (
            cfg.chain_id.as_str(),
            cfg.author_bps,
            cfg.calls_per_purchase
        ),
        (CHAIN, 10000, 1)
    );
    assert!(w.release().listed);
    w.deposit();
    assert_eq!(w.balances(), [INITIAL - PRICE, INITIAL, INITIAL, PRICE]);
    assert_eq!(w.order().remaining, 1);
    w.reject(BUYER, w.buy(), &price());
    w.reject(SELLER, deliver(), &[]);
    w.reject(OTHER, claim(), &[]);
    w.reject(BUYER, accept(), &[]);
    let mut wrong = claim();
    if let M::Claim { task, .. } = &mut wrong {
        *task = "8".repeat(64);
    }
    w.reject(SELLER, wrong, &[]);
    w.ok(SELLER, claim(), &[]);
    assert_eq!(w.order().remaining, 0);
    w.reject(SELLER, claim(), &[]);
    w.reject(OTHER, deliver(), &[]);
    w.ok(SELLER, deliver(), &[]);
    w.reject(SELLER, deliver(), &[]);
    assert_eq!(w.order().phase, Phase::Delivered);
    assert_eq!(w.balances(), [INITIAL - PRICE, INITIAL, INITIAL, PRICE]);
    w.reject(SELLER, accept(), &[]);
    w.reject(OTHER, accept(), &[]);
    w.reject(
        BUYER,
        M::Accept {
            receipt: None,
            id: id(),
            report: "7".repeat(64),
        },
        &[],
    );
    w.reject(BUYER, accept(), &price());
    w.ok(BUYER, accept(), &[]);
    assert_eq!(w.order().phase, Phase::Completed);
    assert_eq!(w.balances(), [INITIAL - PRICE, INITIAL + PRICE, INITIAL, 0]);
    w.reject(BUYER, accept(), &[]);
    w.reject(BUYER, refund(), &[]);
    w.expire();
    w.reject(OTHER, returns(), &[]);
    w.reject(OTHER, payout(), &[]);
}

#[test]
fn only_buyer_can_cancel_open_escrow_and_no_replay() {
    for stage in 0..3 {
        let mut w = World::new();
        w.deposit();
        if stage >= 1 {
            w.ok(SELLER, claim(), &[]);
        }
        if stage == 2 {
            w.ok(SELLER, deliver(), &[]);
        }
        w.reject(OTHER, refund(), &[]);
        w.reject(SELLER, returns(), &[]);
        w.reject(OTHER, payout(), &[]);
        w.ok(BUYER, refund(), &[]);
        assert_eq!(w.balances(), [INITIAL, INITIAL, INITIAL, 0]);
        assert_eq!((w.order().phase, w.order().remaining), (Phase::Refunded, 0));
        w.reject(BUYER, refund(), &[]);
        w.reject(BUYER, w.buy(), &price());
        w.reject(SELLER, claim(), &[]);
        w.reject(SELLER, deliver(), &[]);
        w.reject(BUYER, accept(), &[]);
    }
}

#[test]
fn retirement_preserves_existing_sales_revocation_disables_and_returns_to_buyer() {
    let mut w = World::new();
    w.deposit();
    w.reject(OTHER, revoke(), &[]);
    w.ok(
        SELLER,
        M::Retire {
            version: "2".repeat(64),
        },
        &[],
    );
    assert!(!w.release().listed && !w.release().revoked);
    w.reject(OTHER, w.buy(), &price());
    w.ok(SELLER, claim(), &[]);
    w.ok(SELLER, deliver(), &[]);
    w.ok(BUYER, accept(), &[]);
    w.ok(SELLER, revoke(), &[]);
    w.reject(OTHER, returns(), &[]);
    for stage in 0..3 {
        let mut w = World::new();
        w.deposit();
        if stage >= 1 {
            w.ok(SELLER, claim(), &[]);
        }
        if stage == 2 {
            w.ok(SELLER, deliver(), &[]);
        }
        w.ok(SELLER, revoke(), &[]);
        assert!(w.release().revoked);
        w.reject(SELLER, offer(), &[]);
        w.reject(OTHER, w.buy(), &price());
        w.reject(SELLER, claim(), &[]);
        w.reject(SELLER, deliver(), &[]);
        w.reject(BUYER, accept(), &[]);
        w.expire();
        w.reject(OTHER, payout(), &[]);
        w.ok(OTHER, returns(), &[]);
        assert_eq!(w.balances(), [INITIAL, INITIAL, INITIAL, 0]);
    }
}

#[test]
fn undelivered_deadline_unlocks_only_for_original_buyer() {
    for stage in 0..2 {
        let mut w = World::new();
        w.deposit();
        if stage >= 1 {
            w.ok(SELLER, claim(), &[]);
        }
        w.expire();
        w.reject(SELLER, claim(), &[]);
        w.reject(SELLER, deliver(), &[]);
        w.reject(BUYER, accept(), &[]);
        w.reject(OTHER, payout(), &[]);
        w.ok(OTHER, returns(), &[]);
        w.reject(OTHER, returns(), &[]);
        assert_eq!(w.balances(), [INITIAL, INITIAL, INITIAL, 0]);
    }
}

#[test]
fn buyer_can_reject_only_within_acceptance_window() {
    let mut w = World::new();
    w.deposit();
    w.ok(SELLER, claim(), &[]);
    w.app.update_block(|b| b.time = b.time.plus_seconds(300));
    w.ok(SELLER, deliver(), &[]);
    assert_eq!(
        w.order().deadline,
        w.app.block_info().time.plus_seconds(PHASE_SECONDS)
    );
    w.app
        .update_block(|b| b.time = b.time.plus_seconds(PHASE_SECONDS - 1));
    w.reject(OTHER, payout(), &[]);
    w.reject(OTHER, returns(), &[]);
    w.ok(BUYER, refund(), &[]);
    assert_eq!(w.balances(), [INITIAL, INITIAL, INITIAL, 0]);
    w.reject(OTHER, payout(), &[]);
}

#[test]
fn silence_after_delivery_releases_escrow_to_author() {
    let mut w = World::new();
    w.deposit();
    w.ok(SELLER, claim(), &[]);
    w.ok(SELLER, deliver(), &[]);
    w.reject(OTHER, payout(), &[]);
    w.expire();
    w.reject(BUYER, refund(), &[]);
    w.reject(OTHER, returns(), &[]);
    w.reject(BUYER, accept(), &[]);
    w.reject(OTHER, payout(), &price());
    w.ok(OTHER, payout(), &[]);
    assert_eq!(
        (w.order().phase, w.order().remaining),
        (Phase::Completed, 0)
    );
    assert_eq!(w.balances(), [INITIAL - PRICE, INITIAL + PRICE, INITIAL, 0]);
    w.reject(OTHER, payout(), &[]);
    w.reject(BUYER, refund(), &[]);
    w.reject(OTHER, returns(), &[]);
}

#[test]
fn reject_wrong_network_unknown_fields_invalid_terms_overfunding_and_late_quotes() {
    let mut app = App::default();
    let code_id = app.store_code(code());
    app.instantiate_contract(
        code_id,
        addr(BUYER),
        &InstantiateMsg { verifier: None },
        &[],
        "praxis",
        None,
    )
    .unwrap_err();
    assert!(from_json::<M>(br#"{"refund":{"id":"id","problem":"redacted"}}"#).is_err());
    let mut w = World::new();
    w.reject(SELLER, offer(), &[]);
    let mut bad = offer();
    if let M::Publish { price, .. } = &mut bad {
        *price = Uint128::new(1);
    }
    w.reject(OTHER, bad, &[]);
    w.reject(SELLER, w.buy(), &price());
    w.reject(BUYER, w.buy(), &[]);
    w.reject(BUYER, w.buy(), &coins(PRICE - 1, DENOM));
    w.reject(BUYER, w.buy(), &coins(PRICE + 1, DENOM));
    w.reject(BUYER, w.buy(), &coins(PRICE, "other"));
    w.reject(BUYER, w.buy(), &[coin(PRICE, DENOM), coin(1, "other")]);
    let mut wrong = w.buy();
    if let M::Buy { terms, .. } = &mut wrong {
        *terms = "7".repeat(64);
    }
    w.reject(BUYER, wrong, &price());
    for invalid in [
        Timestamp::from_seconds(0),
        w.app.block_info().time,
        w.app.block_info().time.plus_seconds(301),
    ] {
        let mut bad = w.buy();
        if let M::Buy { valid_until, .. } = &mut bad {
            *valid_until = invalid;
        }
        w.reject(BUYER, bad, &price());
    }
    let late = w.buy();
    w.app.update_block(|b| b.time = b.time.plus_seconds(300));
    w.reject(BUYER, late, &price());
    assert_eq!(w.balances(), [INITIAL, INITIAL, INITIAL, 0]);
}

#[test]
fn different_buyers_can_use_the_same_reference_without_interference() {
    let mut w = World::new();
    w.ok(OTHER, w.buy(), &price());
    w.deposit();
    assert_eq!(
        w.balances(),
        [INITIAL - PRICE, INITIAL, INITIAL - PRICE, 2 * PRICE]
    );
    w.ok(OTHER, refund(), &[]);
    assert_eq!(w.order().phase, Phase::Escrow);
    w.ok(SELLER, claim(), &[]);
    w.ok(SELLER, deliver(), &[]);
    w.ok(BUYER, accept(), &[]);
    assert_eq!(w.balances(), [INITIAL - PRICE, INITIAL + PRICE, INITIAL, 0]);
}

use ed25519_zebra::{SigningKey, VerificationKey};

fn sign(key: &SigningKey, fields: &[&str]) -> Binary {
    let signature: [u8; 64] = key.sign(&serde_json::to_vec(fields).unwrap()).into();
    Binary::from(signature)
}
fn pinned() -> (World, SigningKey, SkillBinding) {
    // Synthetic test identity. An instance cannot accept a signer selected by the seller.
    let key = SigningKey::from([24u8; 32]);
    let public: [u8; 32] = VerificationKey::from(&key).into();
    let w = World::empty(Some(Binary::from(public)));
    (
        w,
        key,
        SkillBinding {
            build: "a".repeat(64),
            validation: "b".repeat(64),
            executor: "c".repeat(64),
        },
    )
}
fn certified(w: &World, key: &SigningKey, s: &SkillBinding) -> M {
    let mut msg = offer();
    if let M::Publish {
        skill, certificate, ..
    } = &mut msg
    {
        *skill = Some(s.clone());
        *certificate = Some(sign(
            key,
            &[
                "praxis/skill/1/publish",
                CHAIN,
                w.contract.as_str(),
                SELLER,
                &"1".repeat(32),
                "1",
                &"2".repeat(64),
                &"3".repeat(64),
                &PRICE.to_string(),
                DENOM,
                "single_use",
                &s.build,
                &s.validation,
                &s.executor,
            ],
        ));
    }
    msg
}

#[test]
fn only_pinned_verifier_can_certify_exact_release_and_price() {
    let (mut w, key, s) = pinned();
    let good = certified(&w, &key, &s);
    let mut unconfigured = World::empty(None);
    unconfigured.reject(SELLER, good.clone(), &[]);
    w.reject(OTHER, good.clone(), &[]);
    w.reject(
        SELLER,
        certified(&w, &SigningKey::from([22u8; 32]), &s),
        &[],
    );
    for i in 0..7 {
        let mut bad = good.clone();
        if let M::Publish {
            skill,
            certificate,
            price,
            terms,
            revision,
            ..
        } = &mut bad
        {
            match i {
                0 => *certificate = None,
                1 => *skill = None,
                2 => *price = (PRICE + CENT).into(),
                3 => *terms = "9".repeat(64),
                4 => skill.as_mut().unwrap().validation = "e".repeat(64),
                5 => skill.as_mut().unwrap().build = "e".repeat(64),
                _ => *revision = 2,
            }
        }
        w.reject(SELLER, bad, &[]);
    }
    w.ok(SELLER, good, &[]);
    assert_eq!(w.release().skill, Some(s));
}

#[test]
fn skill_order_requires_matching_claim_execution_receipt_and_acceptance() {
    let (mut w, key, s) = pinned();
    w.ok(SELLER, certified(&w, &key, &s), &[]);
    let mut wrong = s.clone();
    wrong.executor = "9".repeat(64);
    let mut buy = w.buy();
    w.reject(BUYER, buy.clone(), &price());
    if let M::Buy { skill, .. } = &mut buy {
        *skill = Some(wrong.clone());
    }
    w.reject(BUYER, buy.clone(), &price());
    if let M::Buy { skill, .. } = &mut buy {
        *skill = Some(s.clone());
    }
    w.ok(BUYER, buy, &price());
    let mut request = claim();
    w.reject(SELLER, request.clone(), &[]);
    if let M::Claim { skill, .. } = &mut request {
        *skill = Some(wrong);
    }
    w.reject(SELLER, request.clone(), &[]);
    if let M::Claim { skill, .. } = &mut request {
        *skill = Some(s.clone());
    }
    w.ok(SELLER, request, &[]);
    assert_eq!(w.order().skill, Some(s.clone()));
    w.reject(SELLER, deliver(), &[]);
    let make = |sig| M::Deliver {
        buyer: BUYER.into(),
        id: id(),
        report: "6".repeat(64),
        receipt: Some(sig),
    };
    let address = w.contract.to_string();
    let fields = [
        "praxis/skill/1/deliver",
        CHAIN,
        &address,
        SELLER,
        BUYER,
        &id(),
        &"2".repeat(64),
        &"3".repeat(64),
        &PRICE.to_string(),
        DENOM,
        &s.build,
        &s.validation,
        &s.executor,
        &"5".repeat(64),
        &"6".repeat(64),
    ];
    for i in 0..fields.len() {
        let mut corrupt = fields;
        corrupt[i] = "other";
        w.reject(SELLER, make(sign(&key, &corrupt)), &[]);
    }
    assert_eq!(w.order().phase, Phase::Running);
    let sig = sign(&key, &fields);
    w.ok(SELLER, make(sig.clone()), &[]);
    assert_eq!(w.order().receipt, Some(sig.clone()));
    w.reject(BUYER, accept(), &[]);
    let receive = |proof| M::Accept {
        id: id(),
        report: "6".repeat(64),
        receipt: Some(proof),
    };
    w.reject(BUYER, receive(Binary::from([4u8; 64])), &[]);
    w.ok(BUYER, receive(sig), &[]);
    assert_eq!(w.balances(), [INITIAL - PRICE, INITIAL + PRICE, INITIAL, 0]);
    w.reject(BUYER, refund(), &[]);
}
