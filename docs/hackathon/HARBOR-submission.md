# Praxis — Personal Intelligence Economy on ME Network

**HARBOR 2026 submission · Project description**

| Field | Value |
| --- | --- |
| Team name | _(fill in: team name from registration)_ |
| Team leader ME ID | _(fill in: ME ID from registration)_ |
| Repository | https://github.com/joey08121112-web/praxis (final commit: _fill in at submission_) |
| ME Network | ME testnet `mechain_400-1`, code ID `199`. Plain-order instance `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt`. Skill-order instance `me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a` |
| Run records | [Studio file orders](../deployments/me-testnet-files.md) · [Plain orders](../deployments/me-testnet.md) · [Skill order](../deployments/me-testnet-skill.md) |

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
| **Skill file market** | Sellers can list a file on the existing ME testnet contract. The seller signs `publish`, the buyer signs `buy`, then the seller signs `claim` and `deliver`. The buyer can download after the delivery digest is verified, then sign `accept` or `refund`. The order page links to each transaction and exports a JSON receipt. | Implemented in Studio. The separate simulation option uses local credits. [Verify the two purchases](../deployments/me-testnet-files.md). |
| **On-chain escrow on ME** | CosmWasm contract v1.2.0: version registration, single-use license, exact escrow, claim, delivery commitment, acceptance and payout, refunds, retire and revoke. Skill orders also check service-signed certificates and execution receipts. | **Deployed to ME testnet. Five orders settled on chain, including two Studio file orders and one certified Skill order** |

## How Praxis uses ME Network

One contract instance serves many authors, versions and orders. Interviews, rules, task text, reports and random salts stay off chain. ME records public order data, including wallet addresses, amounts, status and SHA-256 commitments. Certified Skill orders also carry service signatures.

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
- **Studio file purchases.** The seller published one example file version on the plain instance. A buyer paid 0.01 test MEC twice. Both deliveries were recorded on chain. The buyer received a full refund after the first delivery and accepted the second, paying the seller. The wallet owners signed all nine transactions locally using `med`. [View the transactions and verification commands](../deployments/me-testnet-files.md).
- **Skill-order instance.** A synthetic return-review Skill was compiled and run by the Studio Skill runtime. It went publish (with three commitments and a service certificate) → buy → claim → off-chain execution → deliver (with a service receipt) → accept, and paid the author 0.01 MEC. Both signatures verify against the pinned key. A receipt with a changed order ID or report digest fails verification. The transactions and a read-only verification script are in [me-testnet-skill.md](../deployments/me-testnet-skill.md). An earlier test order on this instance is still in escrow (0.01 MEC) and is excluded from the results. That record explains why.

## What is new in this event

Commit `74d37ba` imports an earlier Field prototype as the baseline. Work during the event added the Praxis Studio app, AI interviews, private Skill generation, the per-call exchange, buyer MCP and A2A, the shared exchange contract (v1.0 to v1.2), and the ME testnet deployment. The new file checkout connects Studio to the deployed contract and lets participants check transactions and export receipts.

## Honest status

| Layer | Status |
| --- | --- |
| On ME testnet | The standard contract settled four orders. Two of them exercised the Studio file checkout, with a refund after delivery and a payout after acceptance. A separate instance settled a certified Skill order. The owner signed the transactions with the `med` CLI. |
| Studio integration | The local Studio build supports testnet file purchases. The public demo has a separate release cycle. Use the local instructions below to verify this integration. Signing and broadcasting happen in a compatible user wallet or the local `med` CLI. The server verifies indexed messages, transfers and contract state. Automated browser tests use a wallet substitute. Local simulations and the original agent exchange keep their separate balances. |
| Trust boundary | The contract checks escrow, versions and commitments. It cannot check advice quality or observe off-chain execution. Skill orders rely on a trusted execution service that signs receipts. |

## Q&A

### If a buyer downloads a Skill and shares or resells the ZIP, can someone else use it for free?

**For a pay-per-use Skill, each new case requires a paid order, even with a copy of the ZIP.** The ZIP contains the client. The author’s rules run on the server. In our demo, the buyer learns that a CNY 120 return needs a supervisor’s review. The ZIP never contains the threshold that triggered that decision.

The buyer signs in to Praxis, pairs Codex or Claude Code with an eight-digit code and approves sending one specific result. The client has five minutes to collect it. At collection, Praxis rechecks the buyer, order, version and signed receipt. For ME orders it also reads the latest contract state, so a refund blocks collection even after approval.

**Limits.** Buyers can forward results they have already seen. Ordinary file sales deliver the full file, which buyers can copy. Authors who need to keep their method private should choose pay-per-use.

### What technologies protect the author’s work?

| Technology | What it protects |
| --- | --- |
| [Node.js Skill runtime](../../apps/studio/src/exchange/skill-runtime.mjs) | The server runs the rules the author approved. The ZIP contains only `SKILL.md`, a manifest and a [Node.js client](../../apps/studio/agent-client/invoke.mjs). |
| [SQLite and AES-256-GCM](../../apps/studio/src/exchange/vault.mjs) | Praxis encrypts the private Skill snapshot and order contents at rest with separate keys. The execution service can read them to run the Skill. |
| [Node.js crypto and SHA-256](../../apps/studio/src/agent-install.mjs) | The client generates a random 256-bit secret outside the ZIP. Praxis registers its hash and checks the secret at pickup. Each approval allows one successful pickup. |
| [Salted SHA-256 commitments](../../packages/exchange/commitments.mjs) | The contract records digests of the approved version, input and result. These let the parties detect changes without publishing the underlying content. |
| [Ed25519 signatures](../../apps/studio/src/exchange/attestor.mjs) | The execution service signs the published version and each execution receipt. The contract checks the signatures against its configured public key. |
| [Rust and CosmWasm on ME Network](../../packages/exchange/contract/src/lib.rs) | The contract holds payment in escrow. When the seller claims an order, the remaining uses fall from one to zero. A second claim fails. |

**Verification.** A [certified Skill order on the ME testnet](../deployments/me-testnet-skill.md) settled for 0.01 test MEC. In a separate [browser test](../../tests/e2e/agent-install.test.mjs), only the original client could collect the result after we unpacked the same ZIP in two isolated home directories. Our [authorization tests](../../apps/studio/test/agent-install.test.mjs) show that Praxis rejected a renamed client ZIP offered for resale and blocked collection after a refund in the local ME contract sandbox.

### If a database can track orders and enforce usage limits, why use a blockchain?

**We use ME so buyers and authors can settle a trade and verify where the money went without relying on Praxis’s records.** We already use SQLite for accounts and private records. For a team that trusts one operator, a database and a payment provider would be simpler.

Consider a refund. The buyer pays into a [CosmWasm escrow contract](../../packages/exchange/contract/src/lib.rs) that enforces who can receive the funds and when. Once it refunds the buyer, changing a row in SQLite to “accepted” cannot pay the author from the same escrow. Both testnet instances were deployed without a contract administrator, so Praxis cannot unilaterally upgrade those rules.

On the ME testnet, the same buyer paid 0.01 test MEC twice for the same file. The first order refunded the buyer at block `5933125`. The second paid the seller at block `5933168`. Anyone can [check both transfers on a public ME node](../deployments/me-testnet-files.md#independent-verification) using the buyer address and order IDs, without a Praxis login.

The trade-off is wallet signatures, network fees and confirmation time. We keep private rules and inputs off chain. For certified Skills, ME verifies the execution service’s signature. Buyers still rely on that service to run the rules correctly.

### What is the long-term vision for Praxis?

**Our vision is a marketplace where people can earn income each time an AI agent applies their expertise to a real decision.** Today, Praxis supports individual Skill orders. Here is how those Skills could work together in the future.

Imagine a founder asking, “Should we order the first 1,000 units of our new product?” With the founder’s approval, the agent could consult five Skills, each created by a different practitioner.

| Skill creator | Question their Skill would help answer |
| --- | --- |
| Product manager | What evidence shows that customers will pay to solve this problem? |
| Growth specialist | Which channel could keep bringing in customers at an affordable cost? |
| Supply chain specialist | What would each unit cost after manufacturing, freight and returns? |
| Investor | How many units would the business need to sell to break even, and is that realistic? |
| Industry practitioner | Which regulatory or operational risks could delay the launch? |

The agent would explain where the findings agree or conflict. If demand looks strong but shipping and customer acquisition costs leave little margin, it might recommend a small paid pilot before committing to 1,000 units. The founder would make the final decision.

People would turn their experience into Skills. AI would select the relevant Skills and combine their findings. ME Network would record each authorization and settle each order under its agreed terms. **One founder’s decision could generate income for five independent creators.**

## Try it

Requirements: macOS, Node.js ≥ 24, and Chrome for the browser demos.

```sh
npm install
npm run sandbox     # temporary accounts and data, deleted on exit
npm run try:a2a     # two-window simulation using local credits
npm run demo:skill  # same input, two Skill versions, each order keeps the version it bought
```

On the ME Testnet page, enter a public buyer address and order ID or select the payout or refund example. Check the result without connecting a wallet. These read-only commands verify the two Studio file orders.

```sh
npm run me:order -- me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 94516f4de20749928095080392dc74a9
npm run me:order -- me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 342dbb8dcc1a4b3aa2010e8c38b327d9
```

To test a new purchase, use two accounts, two funded ME testnet wallets and persistent Studio storage. Choose ME Testnet when listing. Only the wallets sign. Each transaction costs 50,000 umec in configured fees. The file stays on the server. The buyer can refund before delivery or within 24 hours after delivery. After that review window, settlement requires a separate release transaction.

The following command queries the deployed configuration with the Meta Earth `med` CLI.

```sh
med q wasm contract-state smart me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt '{"config":{}}' --node https://beta-hub-26657.explorer-testnet.me:443
```

## Next steps

1. **Prove value**: blind comparison of a real person's Skill against a general-purpose AI on new cases they have not seen.
2. **Wallet compatibility**. Verify each supported extension on the testnet and improve recovery after loss of local order data.
3. **Dispute rules and an audit** before any real funds are used.
