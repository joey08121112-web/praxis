# Praxis — Personal Intelligence Economy on ME Network

**HARBOR 2026 submission · Project description**

| Field | Value |
| --- | --- |
| Team name | _(fill in: team name from registration)_ |
| Team leader ME ID | _(fill in: ME ID from registration)_ |
| Repository | https://github.com/joey08121112-web/praxis (final commit: _fill in at submission_) |
| ME Network | ME testnet `mechain_400-1`, code ID `199`. Plain-order instance `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt`. Skill-order instance `me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a` |
| Run records | [Plain orders](../deployments/me-testnet.md) · [Skill order](../deployments/me-testnet-skill.md) |

## One-line summary

Praxis lets a person turn a judgment method they have used and checked into a versioned Skill that other people, or their AI agents, can buy **one call at a time**. Payment is escrowed and settled by a smart contract on ME Network.

## The problem

People build real decision methods at work: when a return request needs a supervisor, when a product defect needs a stricter re-inspection, which of two product bets to test first. These methods rarely get written down. When they do, there is no safe way to share them:

1. **Capture is hard.** People find it difficult to state what they do. Most tools expect a finished document.
2. **Sharing means giving it away.** A copied prompt or document can be reused forever. The author cannot sell one use, lock a version, or withdraw it.
3. **Strangers cannot trust each other.** The buyer does not want to pay before getting a result. The author does not want to deliver before payment is secured.

## Target users

- **Authors**: practitioners with a repeatable judgment in a narrow task, such as operations reviewers, QA inspectors and product leads. They want to keep control of their method and earn from each use.
- **Buyers and their agents**: people who need a specific, checked method applied to a concrete case, and the AI agents that act for them. They want a result for one task at a known price, with a refund if nothing is delivered.

## Core features

| Feature | What it does | Status |
| --- | --- | --- |
| **AI interview** | Turns one real experience into a structured method: signals, decision logic, reasons, steps, exceptions, outcome and scope. One question at a time across six guidance levels, from open questions to candidate answers that always include "none of these". Every field records its source (the person's own words, confirmed after guidance, or AI-inferred), and the person must confirm. An optional local Qwen3-4B model can phrase follow-ups. | Implemented, runs locally |
| **Personal memory as input** | With the owner's consent, a Personal Agent connected to Persome memory over MCP can spot repeated decisions and invite the owner to a short interview. Only summaries the owner confirms are saved. | Implemented, needs local binding |
| **Private Skill** | Generates a Skill package (`SKILL.md` plus structured rules) from the confirmed fields. The author can try it on new cases, revise it, download it or withdraw it. | Implemented for return review, visual QA, two-option choice and step guidance |
| **Self-calibration** | The author compares the Skill's output with their own judgment on two new scenarios before selling. This measures consistency with the author, **not** quality for buyers. | Implemented |
| **Per-call market** | The author approves one exact package version for sale. A buyer confirms the scope, exceptions and price. Each order is locked to the version it bought, so later edits or price changes do not affect it. | Implemented, two local accounts |
| **Agent-to-agent trading** | A buyer's agent (tested with Codex and Claude Code) searches, gets a quote and hands over the task through MCP and A2A. The human confirms payment and acceptance. | Implemented. Client tests passed with Codex and Claude Code (the Claude Code run used a mocked model response) |
| **Skill file market** | The main app's home page. A seller uploads a PDF, Markdown or any file (or writes the method directly) and sets a price. Listing registers the version with `publish`. A purchase runs `buy` → `claim` → `deliver` with the file's SHA-256 as the delivery commitment, so payment sits in escrow while the buyer downloads. The buyer accepts to pay the seller, or refunds within 24 hours; after the deadline it settles to the seller. Each order page replays the contract and exports a receipt that `npm run me:verify` checks offline. A header link shows the ME testnet deployment (code 199, instances, transactions). | Implemented, runs the same Wasm locally with test balances |
| **On-chain escrow on ME** | CosmWasm contract v1.2.0: version registration, single-use license, exact escrow, claim, delivery commitment, acceptance and payout, refunds, retire and revoke. Skill orders also check service-signed certificates and execution receipts. | **Deployed to ME testnet. Three orders run on chain, including one Skill order** |

## How Praxis uses ME Network

One contract instance serves many authors, versions and orders. Private content (interviews, rules, task text, reports, salts) stays off chain. Only SHA-256 commitments go on chain.

An instance created with `{"verifier": <Ed25519 public key>}` also accepts **Skill orders**. The author must publish the Skill's `build`, `validation` and `executor` commitments with a certificate signed by the execution service. Delivery must carry a receipt from the same service, bound to the order, version, task and report. The contract checks both signatures against the pinned key, and the buyer must accept the same report and receipt before funds are released.

| Contract action | Who signs | What ME Network enforces |
| --- | --- | --- |
| `publish` | Author | Version and terms commitments, price in `umec`, single-use license. A version cannot be overwritten or repriced. |
| `buy` | Buyer | Exact escrow of the price, with a quote that expires within 300 s. Self-purchase, wrong amounts and duplicate orders are rejected. |
| `claim` | Author | Uses up the one call (remaining 1 → 0). The claim must match the order's version and task. |
| `deliver` | Author | Records the report commitment. A 24-hour acceptance window starts. |
| `accept` / `refund` | Buyer | Accepting pays the author 100 % of the escrow. The buyer can get a full refund before delivery, or reject within the acceptance window. |
| `release` / `return_funds` | Anyone | After the deadline, settlement goes only to the author (if delivered) or back to the original buyer (if not). |

**Evidence on ME testnet (2026-12-19).** Code 199 was uploaded, and its checksum matches the release artifact. Two independent instances were created from it, both with no admin and not upgradeable.

- **Plain-order instance.** Order 1 went publish → buy → claim → deliver → accept and paid the author 0.35 MEC. Order 2 went buy → refund and returned 0.35 MEC to the buyer. Escrow ended at zero. All 10 transactions are in [me-testnet.md](../deployments/me-testnet.md).
- **Skill-order instance.** A synthetic return-review Skill was compiled and run by the Studio Skill runtime. It went publish (with three commitments and a service certificate) → buy → claim → off-chain execution → deliver (with a service receipt) → accept, and paid the author 0.01 MEC. Both signatures verify against the pinned key. A receipt with a changed order ID or report digest fails verification. The transactions and a read-only verification script are in [me-testnet-skill.md](../deployments/me-testnet-skill.md). An earlier test order on this instance is still in escrow (0.01 MEC) and is excluded from the results. That record explains why.

## What is new in this event

All application work in this repository was committed during the event window (`git log` from 2026-12-18). Commit `74d37ba` imports an earlier Field prototype as a baseline. Everything after it is new: the Praxis Studio app, the AI interview engine, private Skill generation, the per-call exchange, buyer MCP and A2A, the shared exchange contract (v1.0 to v1.2), and the ME testnet deployment.

## Honest status

| Layer | Status |
| --- | --- |
| On ME testnet | Contract deployed. Plain settlement, plain refund and a signed Skill order all ran on chain. Transactions were signed by the owner with the `med` CLI. |
| Local only | The Praxis app's own orders, including skill file purchases, run the same Wasm locally with test balances. The app does not connect a wallet or broadcast yet. |
| Trust boundary | The contract checks escrow, versions and commitments. It cannot check advice quality or observe off-chain execution. Skill orders rely on a trusted execution service that signs receipts. |

## Try it

Requirements: macOS, Node.js ≥ 24, and Chrome for the browser demos.

```sh
npm install
npm run sandbox     # temporary accounts and data, deleted on exit
npm run try:a2a     # two windows: seller lists a skill file, buyer pays into escrow and downloads
npm run demo:skill  # same input, two Skill versions, each order keeps the version it bought
```

Check the chain records (needs `med` from github.com/openmetaearth/me-hub):

```sh
med q wasm contract-state smart me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt '{"config":{}}' --node https://beta-hub-26657.explorer-testnet.me:443
```

## Next steps

1. **Prove value**: blind comparison of a real person's Skill against a general-purpose AI on new cases they have not seen.
2. **Wallet signing in the app**, so Studio orders settle on ME directly.
3. **Dispute rules and an audit** before any real funds are used.
