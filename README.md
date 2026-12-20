# Praxis · Personal Intelligence Economy

[中文版](README.zh-CN.md) · **HARBOR 2026 judges: start with the [project description](docs/hackathon/Praxis-Project-Description.md)** ([中文](docs/hackathon/Praxis-Project-Description.zh-CN.md)), then [evidence and Q&A](docs/hackathon/HARBOR-submission.md). Links marked *(Chinese)* point to internal design notes that have not been translated yet.

**Praxis Studio opens in English by default.** The globe button on the sign-in card and in the top bar switches between English and 中文, and the browser remembers the choice. This README uses the English interface labels.

The [public Render demo](docs/decisions/render-demo.md) *(Chinese)* runs on its own temporary server data with simulated settlement. Use only fictional details. Accounts and orders are cleared when the server restarts. The marketplace comes with 10 per-use skills labelled **Sample** (fictional sellers, rules written by the project), so you can try buying, verifying and refunding a single use straight away. The demo can be configured with [Zhipu GLM-5.3-Flash chat](docs/decisions/render-demo.md#可选的智谱采访追问) *(Chinese)*. When it is configured, a checkbox under the AI chat input is ticked by default and states what is sent: each turn sends up to the last 50 rounds of the chat and the goal of the next question to Zhipu. Answers that look personal or sensitive are left out, and replies are filtered to a single language. Visitors can untick it at any time to get preset questions instead. The notes below on local data and memory apply to the local build.

Praxis lets the experience, judgment, knowledge and decision methods that people build over years be distilled, verified, licensed, traded and reused with the help of AI, forming a personal intelligence economy.

> One line: a judgment method that one person has used and checked can be used by someone else, one call at a time.
> Personal experience → personal AI agent (MCP) → experience draft inbox → owner review and consent → Skill distillation → trial runs → marketplace and orders → escrow settlement on Meta Earth → usage feedback and continuous improvement.

The marketplace defaults to **pay per use**. A seller can offer one run or a prepaid pack of 2–100 runs. Buyers receive the output of each task. The author's private method stays on the server. Structured methods run in a fixed interpreter. A configured Mac can also use its offline model to follow a standalone `SKILL.md`. Previous file purchases remain available under their original terms. The legacy file market requires `PRAXIS_FILE_SALES=1`. See [pricing and execution](docs/development/pay-per-use.md).

## Implemented features (2026-12-20)

| Module | Status | Notes |
| --- | --- | --- |
| Praxis main app (`apps/studio`) | ✅ Implemented | Marketplace (home, skill details, seller pages), Orders (escrow status, contract records, verification and receipts), My skills (list, active listings, purchases), and the ME Testnet contract record page in the top bar. See [apps/studio](apps/studio/README.md) *(Chinese)* |
| Single use and prepaid packs | Local simulation or a configured ME service | The first result is the escrow delivery. Further runs are recorded and signed by Praxis. A pack's total price and size are bound to the same release. See [usage and integration](docs/development/pay-per-use.md). |
| Buying and selling skill files | Off by default, code kept | File listings no longer appear in the marketplace, Agent shopping or the listing entry points. `PRAXIS_FILE_SALES=1` restores both settlement modes: simulated listings run the Wasm contract locally, and ME testnet listings use signed listing, payment, claim, delivery record and acceptance or refund. Purchased files and historical on-chain orders can still be viewed, downloaded and verified |
| Local accounts and data isolation | ✅ Implemented | Sign up, sign in, sign out, change password. Each account has its own personal agent, memory notes, experiences, interviews, drafts, orders and revocable MCP grants |
| Cross-user escrow orders (capability quotes) | Backend kept, UI removed | The older capability quote, escrow, delivery, acceptance or refund flow. The API, contract and `npm run demo:a2a` still work. Skill file orders use the same contract, see the row above |
| Agent shopping MCP | Works locally and on a standalone site | Connect Codex once; it searches ME skills, buys within the authorized budget, hands anything over budget to the owner and reads the verified delivery. [Setup and checks](docs/development/agent-shopping.md) |
| Original buyer MCP and A2A 1.0 | ✅ Tested with real clients | Codex and Claude Code can search, request quotes, hand over tasks and collect results. Sellers can deliver with a separate process, an external agent or by hand. Money only moves in the owner's own Studio session |
| Capability certificates and ME settlement | ✅ Contract deployed to the ME testnet | The standard instance of code 199 handles signed file orders; service-signed per-use executions use a separate instance. The web app separates the user's own orders from deployment examples. [File orders](docs/deployments/me-testnet-files.md) · [Standard orders](docs/deployments/me-testnet.md) · [Skill order](docs/deployments/me-testnet-skill.md) · [Deployment manual](packages/exchange/README.md) |
| Review | ⛔ Not open | Reviewing requires a qualification that is not available yet. The Field trading desk keeps the original review flow to demonstrate on-chain escrow |
| Draft a skill with AI (`packages/interview`) | ✅ Implemented | A second-level entry in **My skills** that opens the chat directly. The AI asks one question at a time, first repeating what you said and naming the field it was recorded in, then guiding you to the next step (on the Render demo, Zhipu can phrase the full reply). At the end the AI restates its understanding in the chat and asks for each missing required field; the author adds, rewrites or deletes entries in the chat, with no form. After confirmation a Cangjie-style compiler (`packages/skill-production`, market compiler `praxis-market/1`) builds a ZIP with `SKILL.md` and `references/criteria.json`. The build digest goes into the listed version's contract commitment and the skill is sold through the escrow contract. The older capability confirmation and calibration pages have not been restored |
| Personal Skill | Backend kept, UI removed | Supports return review, visual QA, two-option choice and step guidance. The author verifies and approves each version; the execution service signs receipts. Not independently evaluated |
| Capability calibration and licensing | Backend kept, UI removed | Candidate → confirmed → calibrating → verified → published; submitted to the draft inbox over MCP before sale |
| Personal agent interview Skill | ✅ Implemented | `skills/praxis-interview/SKILL.md`, sharing one strategy with the platform interview (tests keep them in sync) |
| Memory observation | Backend kept, UI removed | Supports a separate local Persome memory source. Without binding, the owner's own notes and discovery cards labelled **Sample** can be used |
| MCP draft inbox (`apps/inbox`) | ✅ Implemented | Five MCP tools (create draft, add case, validate, preview, feedback), stdio and Streamable HTTP, SQLite storage |
| Author review (draft inbox web page) | ✅ Implemented | Check drafts, confirm line by line, add cases, export `.md`, share comments, delete |
| Cross-window handoff (`packages/shared`) | ✅ Implemented | Draft inbox "Send to Field for a trial run" → Field author page "Receive four sentences from the inbox", one-time ID plus MessageChannel |
| Experience distillation (`apps/field`) | ✅ Implemented | Sentence-by-sentence consent (choose source sentences), local distillation, rule confirmation, trial run |
| Field marketplace and orders | ✅ Implemented | Search and quote, escrow order, independent execution, re-check, accept and pay / reject and refund (simulated umec settlement) |
| Field smart contract | ✅ Implemented (simulated) | CosmWasm escrow contract source plus local host replay; read-only checks against the testnet |
| Registration and review | ✅ Implemented | Skill version registration, independent review, source revision and duplicate-source checks |
| End-to-end integration | ✅ Implemented | MCP submission → review and send → Field receives → distill and trial run, with no manual file transfer |

## ME testnet run records

Exchange contract v1.2.0 is deployed on the Meta Earth testnet `mechain_400-1`. Two independent instances were created from the same code and settled five real on-chain orders on 2026-12-19. The content is synthetic and the funds are test MEC with no real value. Every transaction was signed by the owner with the `med` command line.

| Item | On-chain value |
| --- | --- |
| Contract code | code `199`, checksum `7fd72f02…5d7c`, matching `packages/exchange/artifacts/SHA256SUMS` |
| Standard instance | `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt` (initialized with `{}`, no admin, not upgradeable) |
| Standard order 1 | publish → buy with 0.35 MEC in escrow → claim → deliver → accept, paying the author; final state `completed`. Acceptance tx `C4007016…F9BBE2` |
| Standard order 2 | buy with 0.35 MEC in escrow → full refund to the buyer; final state `refunded`. Refund tx `9233D198…F901` |
| Studio file orders | One listed version, two orders of 0.01 MEC each, both claimed and delivered. The first was fully refunded after delivery (`153BD331…ACB1B5`); the second was accepted and paid (`AC185DE4…DB4977`). See the [nine transactions and how to verify them](docs/deployments/me-testnet-files.md) |
| Skill-order instance | `me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a` (pinned execution-service Ed25519 key `RzWo…i+w=`, no admin, not upgradeable) |
| Skill order | publish (with build, validation and executor commitments and a service certificate) → buy with 0.01 MEC in escrow → claim → off-chain Skill execution → deliver (with a service receipt) → accept, paying the author; final state `completed`. The contract verified the certificate and receipt against the pinned key. Acceptance tx `66ED0BF9…FBDF96` |

The 10 transactions of the first two standard orders are in [docs/deployments/me-testnet.md](docs/deployments/me-testnet.md). The Skill-order instantiation, its 5 calls and a signature-check script are in [docs/deployments/me-testnet-skill.md](docs/deployments/me-testnet-skill.md). An earlier test order on the Skill instance still holds 0.01 MEC in escrow and is not counted; that record explains why.

On 2026-12-20 Codex bought skills through the agent shopping MCP on the same standard instance, within an ME-enforced budget and with owner approval over budget. See [Codex MCP purchases](docs/deployments/me-testnet-files.md#codex-mcp-purchases-on-2026-12-20).

The contract checks escrow, versions, the single-use license, delivery commitments, service signatures, payouts and refunds. It can only prove that the trusted execution service signed; it does not prove Skill quality and cannot observe off-chain execution.

## Tech stack

- **Runtime**: Node.js ≥ 24 (uses the built-in `node:sqlite`, no native build)
- **Field app**: plain Node with no framework, plus native browser JS (CommonJS)
- **MCP**: `@modelcontextprotocol/sdk` + `zod` (ESM)
- **Storage**: SQLite. Studio encrypts order contents and seller publication snapshots; Inbox drafts are plaintext; Field has its own encrypted store.
- **Contracts**: Rust and CosmWasm. The Studio per-use contract is in `packages/exchange/contract/`; the Field template contract is in `apps/field/contract/`.
- **Tests**: `node:test` + Playwright (real Chrome)

## Using the marketplace

Run `npm run sandbox` (temporary data, deleted on exit) or `npm run dev`, open the address printed in the terminal and create an account.

**Try selling per use.** `npm run try:call`, or double-clicking [试用双账号交易.command](试用双账号交易.command), opens two temporary Chrome windows. The seller previews and approves a return-review rule; the buyer confirms the conditions and gets one result. Click **Verify contract** to check the execution receipt and the remaining uses. You can also click **Sell per use** on the home page or in **My skills** and start from a template or your own AI chat package. Simulated credits are used by default and no transaction is broadcast.

1. Select **Sell per use**, choose a template or a private SKILL.md, set the number of runs and the total price, and review the examples. Approve only a version you have the right to sell.
2. Submit the first task. The price covers every run in the pack. Open the original order for additional tasks. Reviewing previous results is free.
3. **My skills.** Shows the simulated balance, earnings and sales, and the delivered result of each per-use order. Files bought while file sales were on can still be downloaded again while the license is valid.

Both trials need Chrome and Playwright; add `-- --check` to run them headless. `npm run try:a2a` is the older file trading demo and turns on file sales only inside its temporary sandbox.

The trials use 10.00 local test MEC by default. Testnet orders use wallet balances, and each signature pays a network fee.

### Using skills in Codex or Claude Code

Connect [Praxis shopping MCP](docs/development/agent-shopping.md) once. Codex can find skills, use any remaining credits on the same connection and buy within the user’s wallet delegation. Purchases above the limit require the owner’s confirmation. Use `praxis_use_pack` for another prepaid task. No per-skill installation is needed.

For the optional manual workflow, download the client ZIP from a per-use skill's page, unzip it and run `node scripts/invoke.mjs install both`. The package contains neither the seller's rules nor any purchase credential. To call it, pair with your own buyer account, check the conditions and price on the web page, and after delivery confirm sending the result to the client once. [Install, authorize and recover](docs/development/agent-install.md)

### Using the deployed ME contract

These steps are the older file order flow and need `PRAXIS_FILE_SALES=1` on the site. Per-use listings use the separate Skill instance, and the seller must also click **Run approved version** after claiming. [Configure the service key, check the contract and verify receipts](docs/development/pay-per-use.md). Historical orders can be checked without a wallet: open **Testnet activity** and choose **Fill single-use example**.

1. In a Studio instance that keeps order data, the seller chooses the ME testnet wallet-signing option when listing and enters their public address. An existing own listing or built-in sample can use **List a copy on ME**. The new version is priced separately and is listed by signing from its details page.
2. The buyer opens a listing marked **ME testnet** with another account and wallet, checks the order and signs **Pay into escrow**. The seller signs **Claim order** and then **Record delivery** under **Orders**.
3. The buyer downloads and checks the file, then signs the payout, or requests a full refund within the review window. A refund is also possible before delivery. Settling after a deadline needs a separate transaction. After each signature, refresh the order to see every transaction link.
4. Check independently with a buyer address and order ID on the **ME Testnet** page in the top bar, or run `npm run me:order -- ./receipt.json`. Replay a simulated receipt offline with `npm run me:verify -- ./simulated-receipt.json`.

Signing works with local `med` or a compatible wallet that supports Ethermint Direct signing. Never enter a mnemonic, private key or wallet password into a web page or a chat. The [signing steps, fees and recovery](apps/studio/README.md#me-测试网文件订单) *(Chinese)* explain the risks of a temporary server.

### Features removed from the UI

These pages were removed: the capability confirmation page after an interview, capability calibration, personal Skill trial and per-version sale, the old capability quote orders, Persome invitations, the old Codex draft connection, and the old agent authorization and privacy settings. The new **Agents** page uses its own permissions. The matching server APIs, data and tests remain, and existing data is unaffected. Demos that need no browser still run: `npm run demo:a2a` (one payout, one refund) and `npm run demo:skill` (Skill version differences), replayed with `npm run me:verify -- <plan.json>`. For the buyer MCP and A2A, see [trading clients](docs/architecture/mcp-flow.md#交易客户端) *(Chinese)*; note that the confirmation link returned with a quote points to a page that no longer exists.

## Quick start (macOS)

```sh
npm install      # install dependencies and sync protocol copies
npm run dev      # start Praxis (18760) + Field trading desk (18761) + draft inbox (18762) and open Praxis
npm run seed     # optional: set up this account's MCP grant, then submit two fictional drafts
npm run stop     # stop the three services (data kept)
npm run status   # show running status
npm run sandbox  # one-off environment: temp directory + random ports, deleted on exit, can run beside the old demo
```

Open [local Praxis](http://127.0.0.1:18760/) and click **Create an account**. Account names are 3–32 characters; passwords are 12–128 characters. After signing in you land on the marketplace.
Older databases without an owner stay where they are, and signing up does not claim old data. Each sign-in lasts up to 8 hours. Changing the password ends all sessions of that account and revokes its MCP grants.

The first `npm run dev` also creates four demo roles for the separate Field trading desk (buyer, author, reviewer, witness), with initial passwords in `.run/field-accounts.txt`. If ports 18760–18762 are taken by the old demo, the launcher refuses to start and says so, without stopping the other process. First run the original "停止演示.command" and "停止草稿箱.command" in the old project folder, then run `npm run dev`.

**Original flow (registration-timeout template)**: `npm run seed` → in the draft inbox, choose the draft about avoiding duplicate places after a registration timeout → tick to confirm → "Send to Field for a trial run" → sign in as `author` in the new window (password in `.run/field-accounts.txt`) → "Receive four sentences from the inbox" → choose source sentences one by one → "Distill locally" → "Confirm rules and run trial". Nothing in this flow involves payment, registration or on-chain actions.

## MCP integration

### Let Codex buy skills

1. For local development, run `npm start` and `npm run mcp:shop:install` in the repository. For another site, download the connector from that site's **Agents** page and follow the on-page steps. Use one of the two.
2. Start a new Codex session and say "call praxis_connect". Sign in on the [local Agents page](http://127.0.0.1:18760/#/agents) or on the site you connected to, and enter the pairing code you started. Each order is signed by you by default. For automatic purchases, set a per-order cap, totals by type, a fee count and an expiry, and sign the limited delegation in your ME testnet wallet.
3. For example, tell Codex: "Check whether this return needs a supervisor's review. If you lack the rule, find a suitable skill on Praxis, buy and apply it within my authorization, and send me the approval link if it costs more." What actually happens depends on the listings for sale, the input and the client's tool permissions. Sellers can separately delegate automatic claim and delivery.

The testnet accepts only test MEC. Users can authorize with a compatible browser wallet or [local med](docs/development/agent-shopping.md#sign-or-revoke-a-delegation-with-local-med); acceptance and refunds stay with the owner. The temporary Render demo only supports signing each order. See [two live purchases and the re-check](docs/deployments/me-testnet-files.md#codex-mcp-purchases-on-2026-12-20) and the [five MCP tools](docs/architecture/mcp-flow.md#agent-采购-mcp) *(Chinese)*.

On a Mac with Touch ID, the [local purchase window](scripts/touch-wallet/README.md) connects to a standalone persistent site. This client only supports ME testnet file purchases, so it only works on a site with file sales turned on. Biometrics happen only on the Mac, and the Render site never asks for a keyring password.

### Claude Code plugin

The [Praxis plugin for Claude Code](plugins/praxis/README.md) installs both sides at once: `praxis-capture` turns the owner's agent memory into a draft skill with consent, and `praxis-shop` adds the same five buyer tools as the Codex connector.

### Original trading and draft tools

The original buyer and seller use a separate trading-agent grant that can be revoked per client or per published version. See [trading clients](docs/architecture/mcp-flow.md#交易客户端) *(Chinese)*. The notes below apply to the personal draft tools.

Each client needs its own grant, which states the expiry, allows writing only de-identified drafts and lets the owner check what that grant submitted. The grant API `POST /api/mcp/grants` still exists, but the page for creating grants was removed in the redesign, so for now it has to be called directly.
The token is shown once and can be stored in a 0600 file owned by the current system user. The old shared credential and `PRAXIS_CHANNEL` no longer work.
A local agent can use this stdio configuration.

```json
{
  "praxis": {
    "command": "node",
    "args": ["<repo path>/apps/inbox/src/server.mjs"],
    "env": { "PRAXIS_DATA": "<repo path>/.run/inbox", "PRAXIS_MCP_TOKEN_FILE": "<absolute path to this client's private file>" }
  }
}
```

- `PRAXIS_DATA` must match the data directory of `npm run dev`, or drafts will not appear in the inbox.
- Over HTTP: after `npm run dev`, connect to `http://127.0.0.1:18762/mcp` with the header `Authorization: Bearer <this client's own token>`. Use the client's secure credential settings.
- To connect Persome, a local administrator first binds a separate memory directory to the account ID, and then the owner turns it on. See [account and memory boundaries](docs/decisions/local-account-isolation.md) *(Chinese)*.
- Tool contracts: [docs/architecture/mcp-flow.md](docs/architecture/mcp-flow.md) *(Chinese)*.
- Example prompts for connected agents: `apps/inbox/README.md` *(Chinese)*.

## Current limitations

- For purchase delegations, the Praxis service holds a separate delegate key. ME limits each grant's contract, methods, total amount or call count, fees and expiry. The per-order cap and the choice of purchase still rely on the trusted service. A delegation only works on the current site; after disabling a local connection, also check both on-chain revocations.
- Markdown execution requires the site's verified local model. Scripts, tools, external references and arbitrary file trees are unsupported. Generated answers can be inaccurate. Buyers can copy individual results or infer parts of a method. The operator and the service ledger must be trusted.
- With file sales turned on, file orders use the settlement mode the seller chose. The contract checks escrow, the single-use license, the delivery digest, payout and refund, but cannot judge file quality. Files are stored in plaintext in the trading database, and their content and format are not reviewed. A refund closes download access, but copies already downloaded cannot be recalled.
- Seller page URLs use the account name, which is shown publicly to other accounts.
- Local multi-account use on one trusted host. Services listen only on loopback. The personal work database and draft database are not encrypted as a whole; the same system user can reach the databases and local keys, so they should not be exposed to the internet directly.
- Field and Studio have separate sign-ins. The cross-window handoff cannot prove that both accounts belong to the same person; check the trading desk account before sending.
- Only the registration-timeout template supports distillation trial runs; general experiences stay in the draft inbox (see the roadmap).
- Only listings marked ME testnet use wallet signatures. The chain publicly shows both addresses, the amount, version, order ID and digests. In-app simulated orders and Field template orders keep using local credits.
- Paid models (Bailian) and on-chain signatures are never triggered automatically; the production launcher does not pass the related keys.
- The distiller has a known risk with negated sentences; the four-sentence allowlist only protects content imported from the draft inbox.
- The local model only takes part in some follow-up questions in the standard interview. On timeout, overload or failed validation, the rule-based question is kept. Distillation follows the step each answer belongs to; generation and trial do not depend on a model. Meaning, scope and sensitive information still need the owner's review.
- Discovery cards labelled **Sample** are kept separate from real Persome invitations. The latter rely only on recent work and study summaries and may miss or misjudge things, so the owner needs to correct them. Sample labels are separate from other accounts' real orders.
- Studio's old capability quotes and A2A shared orders use local credits and a local DID. Field keeps its own templates and sign-in.
- Reviewer qualification is not open. Automatic delivery matches text rules the author approved separately and may misread meaning. After delivery the buyer can reject and get a refund within the 24-hour review window, so authors still risk being read and not paid. If nothing happens by the deadline, escrow settles to the author (contract 1.2, see [settlement after the review window](docs/decisions/agent-exchange.md#为什么验收期满后结算给作者12) *(Chinese)*).

## Roadmap

The registration-timeout case is only the first validation case. Priorities below (details in [section 11 of the redesign](docs/product/redesign-v2.md) *(Chinese)*):

1. **Independent evaluation.** Private trials are connected. Next, separate consistency with the author from independent evaluation, covering target hosts, counterexamples, wrong triggers and per-question regressions; see the [phase plan](docs/architecture/skill-production.md#实施顺序与验收) *(Chinese)*.
2. **Interview quality.** Collect consented blind-test material and compare the local model with rule-based questions on relevance, leading questions and time.
3. **Assisted purchasing.** Add multi-seller quote comparison, quality assessment and organizational budget rules to the buyer MCP.
4. **Skill usage feedback and continuous improvement**: feed trial and real usage results back as evidence for version revisions.
5. **More personal memory sources**: local Persome is supported; other consented summary sources can follow.
6. **Multi-user cloud deployment**: HTTPS service, origin checks, per-user authorization and revocation.
7. **Review before going live on the testnet.** Verify each target wallet's support for Ethermint Direct signing, testnet node reliability and order recovery after a service restart. Mainnet funds additionally need an audit and dispute handling.

Docs: [Architecture](docs/architecture/README.md) *(Chinese)* · [Development](docs/development/README.md) *(Chinese)* · [Decision records](docs/decisions/README.md) *(Chinese)* · [Collaboration rules](AGENTS.md) *(Chinese)*
