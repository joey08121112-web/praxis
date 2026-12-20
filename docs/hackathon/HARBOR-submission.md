# Praxis — Agents buy human expertise, within budgets ME Network enforces

**HARBOR 2026 submission · Evidence and Q&A** · Start with the [project description](Praxis-Project-Description.md) for the product and vision; this page holds the full on-chain records, trust boundary and Q&A.

| Field | Value |
| --- | --- |
| Team name | _(fill in: team name from registration)_ |
| Team leader ME ID | _(fill in: ME ID from registration)_ |
| Track | AI and Trust Infrastructure (verifiable AI agents, data authorization) |
| Demo video | _(fill in: 3–5 minute video link, English narration or subtitles)_ |
| Repository | https://github.com/joey08121112-web/praxis (final commit: _fill in at submission_) |
| ME Network | ME testnet `mechain_400-1`, contract code ID `199` (CosmWasm, no admin). Standard instance `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt`. Certified-Skill instance `me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a` |
| On-chain records | [Agent purchases and file orders](../deployments/me-testnet-files.md) · [Standard orders](../deployments/me-testnet.md) · [Certified Skill order](../deployments/me-testnet-skill.md) |

## One-line summary

Praxis lets an AI agent find and buy the human expertise it lacks. The owner signs a spending budget once. **ME Network's native `x/authz` and `x/feegrant` modules cap what the agent can spend, and a CosmWasm escrow contract settles each purchase.** Anything over budget stops and waits for the owner.

## The problem

AI agents are good at general knowledge. They lack the tacit judgment practitioners build through years of work, such as when a return needs a supervisor or which of two product bets to test first. Three things stop an agent from buying that judgment today:

1. **Agents can't be trusted with an open wallet.** Handing an agent a private key, or a card with no limits, is risky. Asking the owner to sign every purchase defeats the point of an agent.
2. **Authors can't sell judgment without giving it away.** A copied prompt or document can be reused forever. Authors can't sell one use, lock a version or withdraw a method.
3. **Strangers can't trust each other.** The buyer won't pay before getting a result. The author won't deliver before payment is secured.

## Target users

- **Owners of AI agents** who use Codex or Claude Code for real work. They want the agent to get specialist judgment on its own, without handing it an open wallet.
- **Practitioners with a repeatable judgment**, such as operations reviewers, QA inspectors and product leads. They want to earn each time their method is used, without giving the method away.

## How it works

```text
Author                         Owner                          Owner's agent (Codex / Claude Code)
  │ AI chat turns one              │ connects the agent once        │ hits a task it lacks a method for
  │ experience into a Skill        │ signs an ME budget:            │ searches Praxis, compares terms
  │ sells it per use: rules stay   │  x/authz  (contract, actions,  │ buys within budget  ── MsgExec ──► ME escrow
  │ on the server                  │           total, expiry)       │ reads the verified delivery and uses it
  │                                │  x/feegrant (network fees)     │
  │                                │                                │ over budget? ──► approval page
  │                                │ approves or refuses            ◄─┘   owner approves and signs that one order
  │                                │ accepts or refunds the order (the agent cannot)
```

| Step | Who | What happens |
| --- | --- | --- |
| **1. Capture** | Author | A guided AI chat asks one question at a time, repeats back what it heard and names the field it filled. The author edits the summary in the chat, and a compiler builds a Skill package. A Claude Code plugin can draft the same from the author's agent memory, with consent. |
| **2. List** | Author | **Per use only.** The rules stay on the Praxis execution service and each order delivers one signed result, so a copied client cannot run the method. A downloaded file can be forwarded freely, so file sales are off by default. |
| **3. Budget** | Owner | Pairs Codex or Claude Code with a 12-digit code, then signs one ME grant: which contract, which actions, total spend, fee count and expiry. Pairing alone gives no payment rights. |
| **4. Buy and use** | Agent | Five MCP tools: `praxis_connect`, `praxis_search_skills`, `praxis_purchase_skill`, `praxis_get_purchase`, `praxis_recent_purchases`. Within budget, the agent pays through `MsgExec`. The delivery is checked against its on-chain commitment before the agent can read it. |
| **5. Over budget** | Owner | No order ID exists until the owner approves. Approving creates an unpaid order. Only the owner's own wallet signature pays it, and the agent's allowance does not grow. On a Mac, a local wallet window can ask for Touch ID instead of a terminal password. |
| **6. Settle** | Owner | Only the owner can accept or refund, within 24 hours of delivery. The agent has no tool for transfers, acceptance, refunds or raising its own limit. |

## Evidence: Codex buys skills on the ME testnet

On 2026-12-20 we ran the full loop twice on the public ME testnet with Codex. Each run had one purchase within budget and one over it. These runs bought Markdown guides as file orders, before we made per use the only product type later that day. The same site reproduces them with `PRAXIS_FILE_SALES=1`. Later that day a Codex session also bought a three-run per-use pack through the same shopping MCP ([record](../deployments/me-testnet-skill.md#2026-12-20--codex-purchase-of-a-three-run-pack)). The marketplace ran as a persistent Praxis site behind a temporary HTTPS tunnel. Buyer and seller used separate accounts and wallets.

**Run 1: the owner signs in a terminal** ([full record](../deployments/me-testnet-files.md#codex-mcp-purchases-on-2026-12-20))

| Step | Signed by | Block | Transaction |
| --- | --- | --- | --- |
| Seller delegates `claim` and `deliver` (4 calls) | seller wallet | 5940410 | [E00EF8F2B3…BED0D5F6](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/E00EF8F2B374274ED241D9258378526B74C3A6FFE24DD174C31CCC8DBED0D5F6) |
| Buyer grants a 0.01 test MEC budget and one fee | buyer wallet | 5940416 | [998F5C55BA…D1500A16](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/998F5C55BAD1D8517947700ADAA01F1CBD9AFC19C0E70D6B114CC473D1500A16) |
| **Order 1: the agent buys within budget** | buyer delegate (`MsgExec`) | 5940422 | [7A5E72C6AB…20A1A6E3](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/7A5E72C6AB911C5E0D5DD38FA71DF79E747BB9BCD5AA65A4A78CF56F20A1A6E3) |
| Order 1 delivered | seller delegate | 5940425 | [52E7E6A21E…175CFBFF](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/52E7E6A21E63B640076D6F6D83D142BF3B9A91675A9DCA3308DE3103175CFBFF) |
| **Order 2: over budget, the owner approves and pays** | buyer wallet | 5940454 | [0A687C13B2…E96C6B78](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/0A687C13B2449EB49162E2CA5B89B57EC740AB89DEEB9D0611381C72E96C6B78) |
| Order 2 delivered | seller delegate | 5940459 | [3C776CA5C1…DAEE0438](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/3C776CA5C19F1C9C78E83A28C740D2C0DDFB75574A49EDB9D1857CFFDAEE0438) |

**Run 2: Touch ID approval on a Mac** ([local wallet window](../../scripts/touch-wallet/README.md))

| Step | Signed by | Block | Transaction |
| --- | --- | --- | --- |
| Buyer grants the budget | buyer wallet | 5940697 | [3B659D5134…D97D5086](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/3B659D513473F1EE2AB91992BFB8AD468E3BA3C682D60385E0544F60D97D5086) |
| **Order 1: the agent buys within budget** | buyer delegate (`MsgExec`) | 5940787 | [C925BFB193…3E2EE4D](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/C925BFB193CF8B3ACE1B162BDFCCFB386981DC34539205DBFEDF885483E2EE4D) |
| **Order 2: over budget, approved with Touch ID** | buyer wallet | 5940811 | [4CCF822075…3349F4BE](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/4CCF82207566B2CC4923A87090448A1D44C0771C3CD5CC594E2AA9123349F4BE) |

What both runs showed:

- **The budget held.** When order 2 arrived, the remaining allowance was zero. There was no order ID before approval and no balance change after it. Only the owner's separate signature paid. The allowance stayed at zero afterwards, and the node reported the grants as used up.
- **No double payment.** After the site restarted, the same Codex connection retrieved both purchases. Replaying each request ID returned the same order and payment hash. A chain search found exactly one payment per listing.
- **The books balance.** In run 1 the buyer went from 1.9770 to 1.9555 test MEC: 0.0200 in escrow plus 0.0015 in fees, with a difference of 0. The seller's 0.0035 in fees also reconciles.
- **The agent used what it bought.** The deliveries matched their file hashes. Codex used the first guide to check payment counts and the second to reconcile the balances above. No seller script was run.
- **The owner keeps settlement.** All four orders stayed in escrow, waiting for the owner to accept or refund. The agent did not settle any of them.

Anyone can check these orders without a Praxis login:

```sh
npm run me:order -- me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 38da984a7cab4d19881373e9da338d92
npm run me:order -- me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 8ade765e849d4318a180cef4e5af50eb
```

## How Praxis uses ME Network (ME access methods)

Praxis uses ME for two jobs: limiting what an agent can spend, and settling each order without trusting Praxis's database.

| Layer | ME feature | What ME enforces, even if Praxis is compromised |
| --- | --- | --- |
| Agent budget | `x/authz` `ContractExecutionAuthorization` with `MaxFundsLimit` (buyer) or `MaxCallsLimit` (seller), plus a method filter | The delegate can only call the pinned Praxis contract, only the allowed actions (`buy`, or `claim` and `deliver`), up to the signed total, before the expiry |
| Network fees | `x/feegrant`, limited to `MsgExec` | The delegate's fees are capped at the signed number of executions |
| Escrow and settlement | CosmWasm contract, code 199, instantiated with no admin | Exact escrow, one claim per order, delivery commitments, refunds, and payout only to the registered author. Nobody, including Praxis, can upgrade these rules |
| Certified per-use Skills | The same contract with a pinned Ed25519 verifier key | Publishing and delivery must carry signatures from the execution service, bound to the order, version, input and result |

| Contract action | Who signs | What the contract checks |
| --- | --- | --- |
| `publish` | Author | Version and terms commitments, price in `umec`, single-use license. A version cannot be overwritten or repriced. |
| `buy` | Buyer or buyer's delegate | Exact escrow of the price. A quote expires within 300 s. Self-purchase, wrong amounts and duplicate orders are rejected. |
| `claim` | Author or author's delegate | Uses up the single license (1 → 0). It must match the order's version and task. |
| `deliver` | Author or author's delegate | Records the delivery commitment and starts a 24-hour acceptance window. |
| `accept` / `refund` | Buyer only | Accepting pays the author 100 % of the escrow. The buyer can get a full refund before delivery or within the window. |
| `release` / `return_funds` | Anyone | After the deadline, funds go only to the author (if delivered) or back to the original buyer (if not). |

**What Praxis enforces, not ME:** per-order spending caps, which product and version a request maps to, retries with the same request ID, and whether a seller can deliver automatically. These checks live in [permissions.mjs](../../apps/studio/src/shop/permissions.mjs), [requests.mjs](../../apps/studio/src/shop/requests.mjs) and [delegation.mjs](../../packages/exchange/delegation.mjs).

## All on-chain evidence (ME testnet)

Nearly 50 transactions, all with result code 0. Each record includes read-only verification commands.

| Date | What | Result | Record |
| --- | --- | --- | --- |
| 12-19 | Code 199 uploaded, standard instance created | The checksum matches the release artifact | [me-testnet.md](../deployments/me-testnet.md) |
| 12-19 | Two standard orders, 0.35 test MEC each | One paid the author, one refunded the buyer, escrow ended at 0 | [me-testnet.md](../deployments/me-testnet.md) |
| 12-19 | Certified Skill order on a separate instance | The service certificate and execution receipt verify against the pinned key. 0.01 test MEC paid to the author | [me-testnet-skill.md](../deployments/me-testnet-skill.md) |
| 12-19 | Two Studio file orders, 0.01 test MEC each | Refunded after delivery, then accepted and paid | [me-testnet-files.md](../deployments/me-testnet-files.md) |
| 12-20 | Codex agent purchases, run 1 | One within budget through `MsgExec`, one over budget signed by the owner | [me-testnet-files.md](../deployments/me-testnet-files.md#codex-mcp-purchases-on-2026-12-20) |
| 12-20 | Codex agent purchases, run 2 (Touch ID) | Same pattern. The over-budget order was approved with Touch ID | Table above |
| 12-20 | Codex buys a three-run per-use pack on a new code 199 instance | Publish, grants, buy, claim and deliver on chain. Runs 2 and 3 signed by the service, run 4 refused | [me-testnet-skill.md](../deployments/me-testnet-skill.md#2026-12-20--codex-purchase-of-a-three-run-pack) |

## Making the supply: how a Skill is created

- **Guided AI chat** ([packages/interview](../../packages/interview)). Starting from one real experience, the AI asks one question at a time. Each reply repeats what the author said and names the field it filled: signals, decision logic, reasons, steps, exceptions and scope. Missing fields are asked for in the chat, and the author can edit or delete any entry. The optional GLM-5.3-Flash phrasing is disclosed and can be switched off by the visitor.
- **Compiler** ([packages/skill-production](../../packages/skill-production)). It builds `SKILL.md` and structured criteria into a ZIP package. The package digest goes into the on-chain version commitment.
- **From agent memory.** The [Praxis plugin for Claude Code](../../plugins/praxis/README.md) asks before reading `CLAUDE.md` or project memory. It proposes repeated decisions, asks for what's missing, strips identifying details and submits only the draft the author approves. The same plugin installs the buyer tools, so one install can both sell and buy.
- **Per use only.** Every listing is sold per use, so the author's method never leaves the server ([details](../development/pay-per-use.md)). Only methods that can be written as condition checks can be sold this way. Free-form documents cannot.

## What is new in this event

Commit `74d37ba` imports an earlier Field prototype as the baseline. Everything else was built during the event:
- the Praxis Studio marketplace in English and Chinese
- the guided AI chat and Skill compiler
- per-use products (file products kept behind a switch for the recorded runs)
- the escrow contract, v1.0 to v1.2
- the ME testnet deployment
- browser checkout against the deployed contract
- the agent shopping MCP with ME-native budgets
- the Touch ID wallet window
- the Claude Code plugin

## Honest status

| Area | Status |
| --- | --- |
| Who took part | Every run was controlled by our team. We played buyer and seller. The two budget runs bought Markdown guides written for the test and sold as files; the later run bought a three-run per-use pack of a private Markdown skill, also written by the team. No third-party author or buyer has used Praxis yet. |
| Agent autonomy | In the live runs, the procurement tools were called through the Codex app-server. The runs prove the payment, budget and delivery path. They do not prove that a model chooses the right skill on its own. Measuring that is our first next step. |
| Signing | Owners signed with the ME `med` CLI or the local Touch ID window, both on the owner's Mac. The web checkout prepares transactions for an Ethermint-Direct-compatible browser wallet. Automated browser tests use a wallet substitute, and we have not verified every wallet extension. The ME Pass documentation does not cover the two-message grant used here, so we do not claim that ME Pass supports Touch ID. |
| Hosting | The agent runs used a persistent site behind a temporary tunnel. The public Render demo uses simulated credits, resets on restart and does not offer standing agent budgets. |
| Trust boundary | ME enforces escrow, versions, the contract and action filter, total spend and fees. Per-order caps and product matching rely on the Praxis service. Per-use Skills rely on the execution service to run the approved rules, and its signature proves what it committed to, not that the advice is correct. |
| Economics | Each on-chain action costs a 50,000 umec network fee. An order takes three to four actions, which is significant next to a 0.01 test MEC price. |
| Network | ME testnet `mechain_400-1`, the official test network listed in the ME developer documentation. CosmWasm, `x/authz` and `x/feegrant` are all registered in the ME Hub application ([`app/app.go`](https://github.com/openmetaearth/meta-earth/blob/main/app/app.go)). The code is unaudited and not for real funds. |

## Q&A

### What stops a compromised agent, or a compromised Praxis server, from draining my wallet?

**The ME grant you signed.** The delegate key can only call the Praxis contract's `buy` action, up to your signed total and fee count, before the expiry you chose. It cannot transfer funds, accept or refund orders, or call another contract. If Praxis's server or the delegate key were stolen, the worst case is spending the remaining allowance on listings in that contract. Revoking the grant on ME stops it. We recommend a dedicated low-balance wallet and short expiries.

### If a buyer downloads a Skill and resells the package, can someone else use it for free?

**For a per-use Skill, no.** Each new case needs a paid order. The package contains only a client. The author's rules run on the server, so the buyer learns that a CNY 120 return needs a supervisor's review, but never the threshold behind that decision. At pickup, Praxis checks the buyer, order, version, signed receipt and the latest contract state, so a refund blocks pickup. Our [browser test](../../tests/e2e/agent-install.test.mjs) unpacked the same ZIP in two home directories, and only the original client could collect the result. **Limits:** buyers can forward results they have seen, or pay to try many inputs and infer the rules. File sales, which would deliver a full copy, are off by default.

### If a database can track orders and limits, why use a blockchain?

**So the agent's spending limit and the money in escrow don't depend on trusting Praxis.** For a team that trusts one operator, a database and a payment provider would be simpler, and we still use SQLite for accounts and private records. Two things change with ME. The agent's budget is enforced by ME's `x/authz` and `x/feegrant`, outside our server. And once escrow refunds a buyer, no database edit can pay the author from the same escrow. Both instances have no admin, so we cannot change those rules. Anyone can verify the transfers on a public ME node without a Praxis login. The trade-off is signatures, fees and confirmation time.

### Why would an agent buy a Skill rather than search the web?

**Because it needs a specific, checked judgment, applied to its exact case, at a known price.** That is our hypothesis, and we have not proven it yet. Our next step is a blind comparison: the same tasks, done by an agent with and without a practitioner's Skill, scored on cases the author never saw.

### What is the long-term vision?

**A market where people earn each time an AI agent applies their expertise to a real decision.** Picture a founder asking, "Should we order the first 1,000 units?" With the founder's approval and budget, an agent could consult a product manager's demand check, a supply-chain specialist's unit-cost check and an investor's break-even review. It would explain where the findings agree, and the founder would decide. ME would enforce the budget and settle each order. One decision could pay several independent creators.

## Try it

Requirements: macOS, Node.js ≥ 24 and Chrome.

**Check the evidence (no wallet, no account).** Run the `npm run me:order` commands above, or open any transaction link.

**Browse the public demo.** https://praxis-demo-4h4j.onrender.com/ has example skills from fictional sellers and runs on simulated credits. It resets on restart.

**Run it locally.**

```sh
npm install
npm run sandbox          # temporary accounts and data, deleted on exit
npm run try:call         # sell and buy one per-use judgment in two windows (simulated credits)
npm run test:shop:codex  # Codex CLI installs the shop connector and drives a browser purchase
npm run test:shop:chain  # needs ME `med`: two agent orders on a throwaway local chain
```

**Connect your own agent.** For Codex, run `npm run mcp:shop:install`. For Claude Code, run `claude plugin marketplace add ./` and then `claude plugin install praxis@praxis`. See [Agent shopping](../development/agent-shopping.md) for budgets and revocation.

## Next steps

1. **Prove value.** Run a blind comparison of agent results with and without a real practitioner's Skill, on unseen cases. Record which skill the model picks and why.
2. **Bring in real authors.** Recruit a first group of practitioners outside the team, and measure how long capture takes and whether they would sell per use.
3. **Wallet and hosting.** Test ME-compatible browser wallets end to end. Then run a persistent site with a fixed domain, so judges and users can try agent budgets without our machine.
4. **Disputes and audit,** before any real funds are used.
