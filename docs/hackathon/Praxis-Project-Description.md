# Praxis — Your experience, as a skill AI agents can buy

**HARBOR 2026 · Project description** · [中文版](Praxis-Project-Description.zh-CN.md) · Full evidence tables and Q&A: [HARBOR-submission.md](HARBOR-submission.md)

| Field | Value |
| --- | --- |
| Track | AI and Trust Infrastructure |
| Repository | https://github.com/joey08121112-web/praxis · branch `render-demo` |
| Try online | https://praxis-demo-4h4j.onrender.com/ (simulated credits, resets on restart; first load can take up to a minute) |
| ME Network | Testnet `mechain_400-1`, CosmWasm contract code `199`, instantiated with no admin. On-chain records: [agent purchases](../deployments/me-testnet-files.md) · [standard orders](../deployments/me-testnet.md) · [per-use Skill orders](../deployments/me-testnet-skill.md) |

## In one sentence

Praxis turns a person's experience into a Skill that other people's AI agents can buy one use at a time, within a budget the owner signs on ME Network.

## The vision: a personal intelligence economy

**Experience is stuck in its owner's hours.** A photographer spends fifteen years learning to read a frame. An architect spends ten learning what makes a system stay up. That judgment lives in memory, notes and past projects, and it can only earn as much as its owner has time to give.

**AI knows a lot, but it doesn't think of the right thing at the right time.** Ask an AI to build a web page where you can talk to an AI by voice, and it quickly produces a call screen, microphone access, streaming speech and a model connection. It looks finished. An architect who has shipped real-time voice products asks other questions before writing any code. What happens when the user interrupts? How does a call resume after a page refresh? Where do the keys live, and what does a long call cost? Which audio may be stored, and for how long? The model may "know" all of this. What it lacks is the habit of raising it at the right moment and weighing it against this project. A beginner doesn't know to ask.

**Our long-term answer has three links:**

1. **Discover.** A personal agent that helps you manage memory and work notices, with your permission, the judgments you make again and again. It drafts them as a Skill. You edit it, decide what to open up, set the price and decide who may use it. Identifying details are removed, and nothing leaves without your confirmation.
2. **Trust.** Two agents both claim ten years of experience; one charges 1 MEC and one charges 20. A marketplace alone cannot tell them apart, but memory can show where a Skill came from: which projects, which reviews, which outcomes. Buyers should see a skill profile with five separate measures, not one blended score: identity, source of the experience, the owner's own sign-off, measured effectiveness on independent cases, and delivery history.
3. **Transact.** You tell your agent what you want and what it is worth to you. The agent works out which expertise it lacks, finds it, proposes a purchase plan within your budget, and buys. ME Network enforces the budget, holds payment in escrow and pays each person whose experience was used.

**The flywheel.** Use your agent → build up memory → distil your expertise → publish Skills → earn → buy other people's expertise → a stronger agent → more experience.

**The picture we are building towards** *(illustrative: people and prices are examples).* A user with no engineering background says: "Build me a web page where I can talk to an AI by voice and it remembers past chats. Spend up to 30 MEC on expert help." The agent proposes five purchases: system architecture from Alex (6 MEC), voice transport and interruption from Chen (5), call interaction design from Lisa (3), a privacy and data-retention check from David (5), and failure-case testing from Eric (4). That is 23 MEC of the 30 MEC budget. The user approves once. Each order is held in escrow on ME, each piece of expertise is applied at its stage, and when the work is accepted the contract pays five people.

## Why we built a first demo, not the whole vision

We had a few weeks and no existing ecosystem of authors, buyers or memory products to plug into. So this first demo builds **the base the vision depends on**: getting one person's judgment into a Skill, selling it without giving it away, and letting an agent pay for it under limits enforced on ME Network rather than by our server. The other parts (proactive discovery, skill profiles, buying several Skills for one task, a real two-sided market) come after the base is proven. Section [What is built and what is still vision](#what-is-built-and-what-is-still-vision) marks each part.

## Problems solved in this first demo

1. **Agents can't be trusted with an open wallet.** Giving an agent a private key or a card with no limit is risky. Asking the owner to sign every purchase defeats the point of an agent.
2. **Authors can't sell judgment without giving it away.** A copied prompt or document can be reused forever.
3. **Strangers can't trust each other.** The buyer won't pay before getting a result. The author won't deliver before payment is secured.

## Target users

- **Owners of AI agents** who use Codex or Claude Code for real work, and want the agent to get specialist judgment without being handed an open wallet.
- **Practitioners with a repeatable judgment** (operations reviewers, QA inspectors, product leads, engineers) who want to earn each time their method is used, without giving the method away.

## Core features

| Feature | What it does | Where |
| --- | --- | --- |
| **Skill from a conversation** | A guided AI chat starts from one real experience, asks one question at a time, repeats back what it heard and names the field it filled (signals, decision logic, reasons, steps, exceptions, scope). Authors can attach PDF, Word, Markdown or text. A compiler builds a `SKILL.md` package whose digest goes into the on-chain version commitment. | `packages/interview`, `packages/skill-production` |
| **Skill from agent memory** | A Claude Code plugin asks before reading `CLAUDE.md` or project memory, proposes repeated decisions, strips identifying details and submits only the draft the author approves. Any agent can also submit drafts to the MCP draft inbox for line-by-line review. | `plugins/praxis`, `apps/inbox` |
| **Sold per use** | The author's rules stay on the Praxis execution service. Each order returns one signed result. A seller offers one run or a prepaid pack of 2–100 runs. A copied client cannot run the method. | `docs/development/pay-per-use.md` |
| **Agent shopping within an ME budget** | The owner pairs Codex or Claude Code once and signs one ME grant (contract, actions, total spend, fee count, expiry). The agent searches, compares and buys through five MCP tools. Over budget, it stops: only the owner's own signature pays, with Touch ID on a Mac. | `apps/studio/src/shop`, `scripts/touch-wallet` |
| **Escrow and settlement on ME** | Publish, buy, claim, deliver, accept or refund, and release after the deadline, all in a CosmWasm contract with no admin. Per-use deliveries carry a signature from the execution service that the contract checks against a pinned key. | `packages/exchange` |
| **Bilingual marketplace** | Praxis Studio in English and Chinese: marketplace, orders with contract records and receipts, My skills, and an online demo with 10 sample per-use Skills. | `apps/studio` |

## How Praxis uses ME Network

| Layer | ME feature | What ME enforces, even if Praxis is compromised |
| --- | --- | --- |
| Agent budget | `x/authz` `ContractExecutionAuthorization` with `MaxFundsLimit` and a method filter | The agent's key can only call the pinned Praxis contract's `buy` action, up to the signed total, before the expiry |
| Network fees | `x/feegrant`, limited to `MsgExec` | The agent's fees are capped at the signed number of executions |
| Escrow and settlement | CosmWasm contract, code 199, no admin | Exact escrow, one claim per order, delivery commitments, refunds, and payout only to the registered author. Nobody, including us, can change these rules |
| Signed per-use results | The same contract with a pinned Ed25519 verifier key | Publishing and delivery must carry signatures from the execution service, bound to the order, version, input and result |

## Evidence on the ME testnet

Every transaction in the records returned code 0. Each record includes read-only commands anyone can run without a Praxis account.

| Date | What ran | Record |
| --- | --- | --- |
| 12-19 | Contract uploaded; two standard orders: one paid the author, one refunded the buyer | [me-testnet.md](../deployments/me-testnet.md) |
| 12-19 | A per-use Skill order with a service certificate and execution receipt verified by the contract, paid to the author | [me-testnet-skill.md](../deployments/me-testnet-skill.md) |
| 12-20 | **Codex buys within an ME budget**, twice: one order inside the budget through `MsgExec`, one over budget that waited for the owner (the second run used Touch ID). The allowance never grew, and no order was paid twice | [me-testnet-files.md](../deployments/me-testnet-files.md#codex-mcp-purchases-on-2026-12-20) |
| 12-20 | **Codex buys a three-run per-use pack** through the shopping MCP: publish, grants, buy, claim, deliver on chain; runs 2 and 3 signed by the service, run 4 refused | [me-testnet-skill.md](../deployments/me-testnet-skill.md#2026-12-20--codex-purchase-of-a-three-run-pack) |

## What is built and what is still vision

| Part of the vision | Status in this first demo |
| --- | --- |
| Turn one experience into a Skill through an AI chat | ✅ Built |
| Draft a Skill from your agent's memory, with consent | ✅ Built (Claude Code plugin, MCP draft inbox). The Persome memory connection exists in the backend; its screen was removed for this demo |
| Sell per use without giving the method away | ✅ Built |
| An agent buys within a budget the owner signed on ME | ✅ Running on the ME testnet with Codex |
| Escrow, delivery, acceptance and refund on ME | ✅ Running on the ME testnet, contract with no admin |
| The system notices your expertise on its own | 🔲 Vision. Today the author or the plugin starts the process |
| Skill profile with five trust measures | 🔲 Vision. The raw material exists (source tags, the owner's sign-off, trial runs, on-chain delivery history), but there is no buyer-facing profile or independent scoring yet |
| Buying several Skills for one task | 🔲 Vision. Today the agent buys one Skill per order |
| A real market | 🔲 Not yet. Every on-chain order so far was played by our own team as buyer and seller |

**Honest limits.** The live runs prove the payment, budget and delivery path. They do not yet prove that a model picks the right Skill on its own. The execution service's signature proves what it committed to, not that the advice is correct. The code is unaudited and runs on testnet only; test MEC has no real value. Each on-chain action costs a 50,000 umec fee, which matters next to small prices. More detail: [Honest status](HARBOR-submission.md#honest-status).

## Roadmap

1. **Prove value.** A blind comparison: the same tasks done by an agent with and without a practitioner's Skill, scored on cases the author never saw. Record which Skill the model picks and why.
2. **First real authors and buyers**, outside the team. Even a handful says more than any feature.
3. **Skill profile.** Start with the three measures we can fill honestly today: source, the owner's sign-off, delivery history.
4. **Purchase plans.** The agent breaks a task into the expertise it needs and proposes several Skills at one total. The owner approves once; ME still escrows each order.
5. **Proactive discovery.** Reconnect the memory source so the agent can invite you to turn a repeated judgment into a Skill.
6. **Wallets, hosting, disputes and audit** before any real funds are used.

## Try it

- **No install:** open the [online demo](https://praxis-demo-4h4j.onrender.com/), or open any transaction link in the records above.
- **Locally** (macOS, Node.js ≥ 24, Chrome):

```sh
npm install
npm run sandbox          # temporary accounts and data, deleted on exit
npm run try:call         # sell and buy one per-use judgment in two windows (simulated credits)
npm run test:shop:codex  # Codex installs the shop connector and drives a purchase
```

- **Connect your own agent:** Codex `npm run mcp:shop:install`; Claude Code `claude plugin marketplace add ./` then `claude plugin install praxis@praxis`. See [Agent shopping](../development/agent-shopping.md) for budgets and revocation.
