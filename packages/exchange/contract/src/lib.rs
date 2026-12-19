//! 按次使用许可，限定 ME 测试网。身份来自链验证的签名发送者。
//! ABI 只接受固定类型的交易字段。技能、规则、问题、报告及各自的盐都不进入合约。
use cosmwasm_schema::{cw_serde, QueryResponses};
use cosmwasm_std::{
    coin, entry_point, to_json_binary, Addr, BankMsg, Binary, Deps, DepsMut, Env, MessageInfo,
    Response, StdError, StdResult, Timestamp, Uint128,
};
use cw_storage_plus::{Item, Map};

pub const CHAIN: &str = "mechain_400-1";
pub const DENOM: &str = "umec";
pub const CENT: u128 = 1_000_000; // 1 MEC = 10^8 umec
pub const QUOTE_SECONDS: u64 = 300;
pub const PHASE_SECONDS: u64 = 86400;
const OFFERS: Map<(&Addr, &str), Offer> = Map::new("offers");
const ORDERS: Map<(&Addr, &str), Order> = Map::new("orders");
// 实例固定的服务验签公钥。没有配置时只接收普通订单，卖方不能自选验签人。
const VERIFIER: Item<Binary> = Item::new("skill_verifier");

#[cw_serde]
pub struct InstantiateMsg {
    pub verifier: Option<Binary>,
}

#[cw_serde]
pub struct SkillBinding {
    pub build: String,
    pub validation: String,
    pub executor: String,
}

#[cw_serde]
pub enum License {
    SingleUse,
}

#[cw_serde]
pub enum ExecuteMsg {
    Publish {
        skill_id: String,
        revision: u32,
        version: String,
        terms: String,
        price: Uint128,
        license: License,
        skill: Option<SkillBinding>,
        certificate: Option<Binary>,
    },
    Retire {
        version: String,
    },
    Revoke {
        version: String,
    },
    Buy {
        id: String,
        author: String,
        version: String,
        terms: String,
        task: String,
        valid_until: Timestamp,
        skill: Option<SkillBinding>,
    },
    Claim {
        buyer: String,
        id: String,
        version: String,
        task: String,
        skill: Option<SkillBinding>,
    },
    Deliver {
        buyer: String,
        id: String,
        report: String,
        receipt: Option<Binary>,
    },
    Accept {
        id: String,
        report: String,
        receipt: Option<Binary>,
    },
    /// 交付前随时可退。交付后只能在验收期限内拒收。
    Refund {
        id: String,
    },
    /// 已撤销，或交付前逾期后，任何人可代为触发，收款方始终是原买家。
    ReturnFunds {
        buyer: String,
        id: String,
    },
    /// 已交付且验收期限届满、买家未拒收时，任何人可代为触发，收款方始终是该版作者。
    Release {
        buyer: String,
        id: String,
    },
}

#[cw_serde]
#[derive(QueryResponses)]
pub enum QueryMsg {
    #[returns(Config)]
    Config {},
    #[returns(Offer)]
    Offer { author: String, version: String },
    #[returns(Order)]
    Order { buyer: String, id: String },
}

#[cw_serde]
pub struct Config {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verifier: Option<Binary>,
    pub chain_id: String,
    pub denom: String,
    pub version: String,
    pub quote_seconds: u64,
    pub phase_seconds: u64,
    pub author_bps: u16,
    pub calls_per_purchase: u8,
}

#[cw_serde]
pub struct Offer {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skill: Option<SkillBinding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub certificate: Option<Binary>,
    pub author: Addr,
    pub skill_id: String,
    pub revision: u32,
    pub version: String,
    pub terms: String,
    pub price: Uint128,
    pub license: License,
    pub listed: bool,
    pub revoked: bool,
}

#[cw_serde]
pub enum Phase {
    Escrow,
    Running,
    Delivered,
    Completed,
    Refunded,
}

#[cw_serde]
pub struct Order {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skill: Option<SkillBinding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub receipt: Option<Binary>,
    pub buyer: Addr,
    pub id: String,
    pub author: Addr,
    pub version: String,
    pub terms: String,
    pub price: Uint128,
    pub task: String,
    pub remaining: u8,
    pub phase: Phase,
    pub deadline: Timestamp,
    pub report: Option<String>,
}

fn require(pass: bool, reason: &str) -> StdResult<()> {
    if pass {
        Ok(())
    } else {
        Err(StdError::generic_err(reason))
    }
}

fn check_hex(s: &str, len: usize) -> StdResult<()> {
    require(
        s.len() == len
            && s.bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            && s.bytes().any(|b| b != b'0'),
        "invalid identifier or commitment",
    )
}

fn target(env: &Env) -> StdResult<()> {
    require(env.block.chain_id == CHAIN, "ME testnet only")
}

#[entry_point]
pub fn instantiate(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: InstantiateMsg,
) -> StdResult<Response> {
    target(&env)?;
    require(info.funds.is_empty(), "unexpected funds")?;
    if let Some(key) = msg.verifier {
        require(
            key.len() == 32 && key.iter().any(|b| *b != 0),
            "invalid verifier",
        )?;
        VERIFIER.save(deps.storage, &key)?;
    }
    Ok(Response::new()
        .add_attribute("action", "instantiate")
        .add_attribute("chain", CHAIN))
}

// 与 exchange/attestation.mjs 共用固定顺序的 UTF-8 JSON 字符串数组。
// 核验的是受信执行服务的声明，私有规则和输入不会交给合约。
fn verify(deps: Deps, fields: &[&str], signature: &Option<Binary>) -> StdResult<()> {
    let key = VERIFIER.load(deps.storage)?;
    let sig = signature
        .as_ref()
        .ok_or_else(|| StdError::generic_err("missing attestation"))?;
    let msg = to_json_binary(fields)?;
    require(
        sig.len() == 64 && deps.api.ed25519_verify(&msg, sig, &key).unwrap_or(false),
        "invalid skill attestation",
    )
}

// 每次转换写一次订单，并给离线核对提供不含原文的事件。
fn commit(deps: DepsMut, o: &Order, action: &str, recipient: Option<&Addr>) -> StdResult<Response> {
    ORDERS.save(deps.storage, (&o.buyer, &o.id), o)?;
    let mut response = Response::new()
        .add_attribute("action", action)
        .add_attribute("id", &o.id)
        .add_attribute("author", &o.author)
        .add_attribute("buyer", &o.buyer)
        .add_attribute("version", &o.version)
        .add_attribute("terms", &o.terms)
        .add_attribute("task", &o.task)
        .add_attribute("amount", o.price.to_string())
        .add_attribute("denom", DENOM);
    if let Some(report) = &o.report {
        response = response.add_attribute("report", report);
    }
    if let Some(skill) = &o.skill {
        response = response
            .add_attribute("build", &skill.build)
            .add_attribute("validation", &skill.validation)
            .add_attribute("executor", &skill.executor);
    }
    if let Some(to) = recipient {
        response = response
            .add_message(BankMsg::Send {
                to_address: to.to_string(),
                amount: vec![coin(o.price.u128(), DENOM)],
            })
            .add_attribute("recipient", to);
    }
    Ok(response)
}

fn usable(deps: Deps, o: &Order, now: Timestamp) -> StdResult<()> {
    require(now < o.deadline, "phase expired")?;
    let offer = OFFERS.load(deps.storage, (&o.author, &o.version))?;
    require(!offer.revoked, "license revoked")
}

fn open(o: &Order) -> StdResult<()> {
    require(
        !matches!(o.phase, Phase::Refunded | Phase::Completed),
        "order closed",
    )
}

#[entry_point]
pub fn execute(deps: DepsMut, env: Env, info: MessageInfo, msg: ExecuteMsg) -> StdResult<Response> {
    use ExecuteMsg::*;
    target(&env)?;
    if !matches!(msg, Buy { .. }) {
        require(info.funds.is_empty(), "unexpected funds")?;
    }
    let sender = info.sender;
    let now = env.block.time;
    match msg {
        Publish {
            skill_id,
            revision,
            version,
            terms,
            price,
            license,
            skill,
            certificate,
        } => {
            check_hex(&skill_id, 32)?;
            check_hex(&version, 64)?;
            check_hex(&terms, 64)?;
            require(revision > 0 && version != terms, "invalid revision")?;
            require(
                price.u128() % CENT == 0 && (CENT..=1000 * CENT).contains(&price.u128()),
                "invalid price",
            )?;
            let key = (&sender, version.as_str());
            require(!OFFERS.has(deps.storage, key), "immutable release")?;
            if let Some(s) = &skill {
                for hash in [&s.build, &s.validation, &s.executor] {
                    check_hex(hash, 64)?;
                }
                verify(
                    deps.as_ref(),
                    &[
                        "praxis/skill/1/publish",
                        CHAIN,
                        env.contract.address.as_str(),
                        sender.as_str(),
                        &skill_id,
                        &revision.to_string(),
                        &version,
                        &terms,
                        &price.to_string(),
                        DENOM,
                        "single_use",
                        &s.build,
                        &s.validation,
                        &s.executor,
                    ],
                    &certificate,
                )?;
            } else {
                require(certificate.is_none(), "unexpected certificate")?;
            }
            OFFERS.save(
                deps.storage,
                key,
                &Offer {
                    skill,
                    certificate,
                    author: sender.clone(),
                    skill_id: skill_id.clone(),
                    revision,
                    version: version.clone(),
                    terms: terms.clone(),
                    price,
                    license,
                    listed: true,
                    revoked: false,
                },
            )?;
            Ok(Response::new()
                .add_attribute("action", "publish")
                .add_attribute("author", sender)
                .add_attribute("skill_id", skill_id)
                .add_attribute("version", version)
                .add_attribute("terms", terms)
                .add_attribute("amount", price.to_string())
                .add_attribute("denom", DENOM))
        }
        Retire { ref version } | Revoke { ref version } => {
            let revoke = matches!(msg, Revoke { .. });
            let key = (&sender, version.as_str());
            let mut offer = OFFERS.load(deps.storage, key)?;
            require(!offer.revoked && (offer.listed || revoke), "already closed")?;
            offer.listed = false;
            offer.revoked = revoke;
            OFFERS.save(deps.storage, key, &offer)?;
            Ok(Response::new()
                .add_attribute("action", if revoke { "revoke" } else { "retire" })
                .add_attribute("author", sender)
                .add_attribute("version", version))
        }
        Buy {
            id,
            author,
            version,
            terms,
            task,
            valid_until,
            skill,
        } => {
            check_hex(&id, 32)?;
            check_hex(&task, 64)?;
            check_hex(&version, 64)?;
            check_hex(&terms, 64)?;
            require(
                now < valid_until && valid_until <= now.plus_seconds(QUOTE_SECONDS),
                "invalid quote window",
            )?;
            let author = deps.api.addr_validate(&author)?;
            require(
                author != sender && author != env.contract.address,
                "invalid provider",
            )?;
            let offer = OFFERS.load(deps.storage, (&author, &version))?;
            require(skill == offer.skill, "wrong skill binding")?;
            require(
                offer.listed && !offer.revoked && offer.terms == terms,
                "release unavailable",
            )?;
            require(
                info.funds == [coin(offer.price.u128(), DENOM)],
                "exact deposit required",
            )?;
            require(!ORDERS.has(deps.storage, (&sender, &id)), "duplicate order")?;
            let order = Order {
                skill,
                receipt: None,
                buyer: sender,
                id,
                author,
                version,
                terms,
                price: offer.price,
                task,
                remaining: 1,
                phase: Phase::Escrow,
                deadline: now.plus_seconds(PHASE_SECONDS),
                report: None,
            };
            commit(deps, &order, "buy", None)
        }
        Claim {
            buyer,
            id,
            version,
            task,
            skill,
        } => {
            let buyer = deps.api.addr_validate(&buyer)?;
            let mut order = ORDERS.load(deps.storage, (&buyer, &id))?;
            require(
                order.author == sender && order.phase == Phase::Escrow && order.remaining == 1,
                "cannot claim",
            )?;
            require(order.version == version && order.task == task, "wrong task")?;
            require(order.skill == skill, "wrong execution version")?;
            usable(deps.as_ref(), &order, now)?;
            order.phase = Phase::Running;
            order.remaining = 0;
            commit(deps, &order, "claim", None)
        }
        Deliver {
            buyer,
            id,
            report,
            receipt,
        } => {
            check_hex(&report, 64)?;
            let buyer = deps.api.addr_validate(&buyer)?;
            let mut order = ORDERS.load(deps.storage, (&buyer, &id))?;
            require(
                order.author == sender && order.phase == Phase::Running,
                "cannot deliver",
            )?;
            usable(deps.as_ref(), &order, now)?;
            if let Some(s) = &order.skill {
                verify(
                    deps.as_ref(),
                    &[
                        "praxis/skill/1/deliver",
                        CHAIN,
                        env.contract.address.as_str(),
                        order.author.as_str(),
                        buyer.as_str(),
                        &id,
                        &order.version,
                        &order.terms,
                        &order.price.to_string(),
                        DENOM,
                        &s.build,
                        &s.validation,
                        &s.executor,
                        &order.task,
                        &report,
                    ],
                    &receipt,
                )?;
            } else {
                require(receipt.is_none(), "unexpected receipt")?;
            }
            order.receipt = receipt;
            order.phase = Phase::Delivered;
            order.report = Some(report);
            order.deadline = now.plus_seconds(PHASE_SECONDS);
            commit(deps, &order, "deliver", None)
        }
        Accept {
            id,
            report,
            receipt,
        } => {
            let mut order = ORDERS.load(deps.storage, (&sender, &id))?;
            require(order.receipt == receipt, "wrong execution receipt")?;
            require(
                order.phase == Phase::Delivered && order.report.as_ref() == Some(&report),
                "wrong delivery",
            )?;
            usable(deps.as_ref(), &order, now)?;
            order.phase = Phase::Completed;
            commit(deps, &order, "accept", Some(&order.author))
        }
        Refund { ref id } | ReturnFunds { ref id, .. } => {
            let buyer = if let ReturnFunds { ref buyer, .. } = msg {
                deps.api.addr_validate(buyer)?
            } else {
                sender.clone()
            };
            let mut order = ORDERS.load(deps.storage, (&buyer, id))?;
            open(&order)?;
            let delivered = order.phase == Phase::Delivered;
            if matches!(msg, ReturnFunds { .. }) {
                let offer = OFFERS.load(deps.storage, (&order.author, &order.version))?;
                require(
                    offer.revoked || (now >= order.deadline && !delivered),
                    "not returnable yet",
                )?;
            } else if delivered {
                // 验收期限届满后托管归作者，买家不能再与 Release 抢先退款。
                require(now < order.deadline, "acceptance window closed")?;
            }
            order.phase = Phase::Refunded;
            order.remaining = 0;
            commit(deps, &order, "refund", Some(&order.buyer))
        }
        Release { buyer, id } => {
            let buyer = deps.api.addr_validate(&buyer)?;
            let mut order = ORDERS.load(deps.storage, (&buyer, &id))?;
            require(order.phase == Phase::Delivered, "not delivered")?;
            require(now >= order.deadline, "acceptance window open")?;
            let offer = OFFERS.load(deps.storage, (&order.author, &order.version))?;
            require(!offer.revoked, "license revoked")?;
            order.phase = Phase::Completed;
            commit(deps, &order, "release", Some(&order.author))
        }
    }
}

#[entry_point]
pub fn query(deps: Deps, env: Env, msg: QueryMsg) -> StdResult<Binary> {
    target(&env)?;
    match msg {
        QueryMsg::Config {} => to_json_binary(&Config {
            verifier: VERIFIER.may_load(deps.storage)?,
            chain_id: CHAIN.into(),
            denom: DENOM.into(),
            version: env!("CARGO_PKG_VERSION").into(),
            quote_seconds: QUOTE_SECONDS,
            phase_seconds: PHASE_SECONDS,
            author_bps: 10000,
            calls_per_purchase: 1,
        }),
        QueryMsg::Offer { author, version } => {
            let key = deps.api.addr_validate(&author)?;
            to_json_binary(&OFFERS.load(deps.storage, (&key, &version))?)
        }
        QueryMsg::Order { buyer, id } => {
            let key = deps.api.addr_validate(&buyer)?;
            to_json_binary(&ORDERS.load(deps.storage, (&key, &id))?)
        }
    }
}
