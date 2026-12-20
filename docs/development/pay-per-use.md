# Single runs and prepaid packs on Praxis

[中文版](pay-per-use.zh-CN.md)

Select **Sell per use**. Set one run for a single purchase or 2–100 for a prepaid pack. Price is the total for the whole order. Old file sales require `PRAXIS_FILE_SALES=1`. Existing file orders keep their original download rights.

## Hosting a standalone SKILL.md

On the host Mac with Apple Silicon, run `npm run setup:interviewer` to install the pinned local model if needed, then restart the service. The model download is required once. Hosts without the offline runner disable the Markdown option. No third-party inference service receives the file.

Choose **Private SKILL.md**. Paste plain text or upload a UTF-8 file up to 32 KiB and 24,000 characters. Optional front matter is stripped. Scripts, tools, network access and sibling files are unavailable. Write a separate public description and input prompt. Provide two different non-sensitive sample tasks, inspect both actual outputs, then approve this release. Do not include credentials or personal data. Future generated answers can vary. Templates still use the fixed interpreter.

## Verifying a pack

A three-run pack at 0.01 test MEC costs 0.01 once. Delivery of the first task leaves two runs. Use the original order in **Orders** or the [shopping MCP](agent-shopping.md) for later inputs. Opening a prior result is free. A refund closes the pack. Delisting preserves prepaid uses. There is no automatic renewal.

ME code 199 records one escrow purchase and one initial delivery. The signed terms digest commits to the price, release and total count. Contract `remaining` tracks the initial claim only. Praxis keeps subsequent uses off chain. Each additional receipt binds the buyer, order, index, prior signature and salted input/output digest. The browser verifies the sequence. A duplicate request ID with identical facts returns the original result. Changed facts are rejected. The final write rechecks order state and balance in one SQL transaction.

The operator can access inputs and private methods. Encrypted snapshots, the usage ledger and protected keys need durable backups. The chain alone cannot restore content or enforce later usage. Buyers can share individual results and infer parts of a method. The original whole-order review and refund rules still apply during the 24 hours after delivery. There is no pro rata on-chain payout or refund for unused runs.

Run `node --test apps/studio/test/call-packs.test.mjs tests/e2e/pay-per-use.test.mjs` for synthetic model, wallet, concurrency, recovery and browser checks. On the host with the pinned model, run `npm run test:skill-model` for actual offline inference, isolated Wasm checkout, replay after restart and exhaustion. Neither command uses real wallets. The persistent site also runs a synthetic model check before enabling Markdown sales at startup.

## Reproduce it with two temporary accounts

From the repository root, with Node.js 24 or later, Chrome and Playwright:

```sh
npm run try:call
```

1. The seller's window is prefilled with an e-commerce return example. Click **Preview results**. With a CNY 100 limit, check the three branches in turn (missing evidence, CNY 100 and CNY 101), then tick the sale approval for this version separately.
2. The buyer's window opens the listing, prefilled with complete evidence and CNY 120. Confirm the scope and run it; the account is charged 0.35 test MEC of available credit. At this point the seller only has a pending amount.
3. The order shows "supervisor review" and 0 uses left. Click **Verify contract** to see the contract replay and signature check. After the buyer accepts, the seller refreshes **My skills** to see the earnings. A refund closes result viewing and client collection, but content the buyer has already seen cannot be withdrawn.
4. Close either window to exit; the temporary data is deleted. `npm run try:call -- --check` runs this simulated example automatically. Neither command uses a wallet.

For everyday use, run `npm run dev`. Choose **Sell per use** on the home page or in **My skills**, or use the button of the same name on your own AI chat build result. Codex or Claude Code drafts that the owner claimed on the web page follow the same flow. Claiming a draft does not list it: you still need to check the fields, build the skill package, check the preview and approve this version for sale. Chat transcripts are never copied into the public description automatically. Check the title, description, exceptions, buyer questions and every recommendation yourself. If a method can't be expressed as a supported conditional decision, add execution steps and rebuild; per-use checklists only deliver the first step.

| Method | What the buyer confirms | What is delivered |
| --- | --- | --- |
| Return review | Whether the evidence is complete, and if so, the amount as an integer | Complete the evidence, fast review or supervisor review |
| Visual QA | Whether the image is clear, and if so, the number of defects | The matching branch recommendation approved by the author |
| Custom two-option choice | Whether one public condition from the author holds | One of the two recommendations the author approved |
| Standalone SKILL.md | Applicable scope and a non-sensitive task | Screened text generated for this task by the offline model |
| Chat checklist | Every public condition, checked item by item | The approved first-step recommendation |

Confirm the scope and exceptions before buying. Structured skills accept booleans, integers or checklists. Markdown accepts 2–1,600 characters of non-sensitive task text. A connected shopping agent needs no per-skill download. The optional [client ZIP](agent-install.md) contains a generic caller, public metadata and instructions.

## How the contract and the service split the work

| Step | Server checks | Contract records |
| --- | --- | --- |
| Publish | Chat, template or text method, valid review ticket, approval covering price and run count | Version and terms commitments, price, single-use license, execution-service certificate |
| Buy | Signed-in account, public version, original quote or request ID, structured conditions or a text task | Buyer and seller addresses, input commitment, escrow amount, 1 use left |
| Claim | Role, unexpired order, approved execution snapshot | The single-use license goes from 1 to 0 |
| Execute and deliver | Recheck the snapshot. Templates use approved outputs. Markdown results are screened. Retries reuse the signed result. | The receipt and result commitment the execution service signed for this order |
| Additional pack run | Recheck the order and balance. Sign one usage receipt per distinct request. | No transaction. Praxis records the balance. |
| Accept or refund | Compare the order, receipt and current transaction state | Pay the registered author or refund the buyer |

**Local simulation** uses the same Wasm as ME code 199 and settles in-app credits. One quote creates at most one order. Execution and delivery go through a local task handoff; if the handoff fails, retry the same order or refund. The exported full local receipt contains the buyer's conditions and the delivered text, so keep it safe. Replay it offline with `npm run me:verify -- ./receipt.json`. The service key embedded in the receipt only supports checking that the material is internally consistent.

**The ME testnet** uses a separate contract. The wallet signs each step, and the service identity only signs release, execution and usage statements. After the buyer signs the payment, the seller can click **Sync testnet orders** on the order page, then **Claim order**, **Run approved version** and **Record delivery** in turn. The buyer refreshes the on-chain record and can only view the result and choose to accept or refund after verification passes. Execution itself broadcasts no transaction. The delivery record contains the result digest and the execution receipt, and acceptance must reference the same receipt and digest. Refunds are possible before delivery and within 24 hours after it; accepting ends the right to a refund. If delivery times out, funds return to the buyer; if acceptance times out, funds go to the seller. Either way someone has to trigger the settlement transaction. Amounts convert at 0.01 MEC = 1,000,000 umec, and the web page currently previews a network fee of 50,000 umec per transaction. Network fees are separate, and a refund returns only the escrow.

On ME, anyone can look up addresses, amounts, order IDs, commitments, signatures and where the funds went. Rules, raw input, result text and random salts stay on the server. The execution service can read plaintext, and in local simulation the conditions are also shown to the seller after claiming. Encrypted snapshots protect copies of the database but not against someone who controls the service host. The author's ordinary chat history stays in their personal workspace.

## Check a historical order without a wallet

Open **Testnet activity**, choose **Fill single-use example** and click **Verify order on ME**. Or run the read-only command:

```sh
npm run me:order -- --skill-example me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 1dfbfed768b94bbcace244ea009ab20a
```

The [historical deployment record](../deployments/me-testnet-skill.md) gives the instance address, pinned public key and transaction hashes. This 0.01 test MEC order went through `publish`, `buy`, `claim`, `deliver` and `accept`, and paid the seller. The check compares RPC, REST, contract code and configuration, raw transactions, state, transfer events and both kinds of service signature. It relies on the chain state returned by the chosen node and does not independently verify block consensus.

## Enabling new ME per-use orders on a persistent service

The historical instance pinned an execution-service public key when it was created, and public records cannot recover the service's private key. Only an operator who already holds the protected service identity that matches the instance can use it directly. The standard file contract does not accept these statements. Without a matching identity, create a separate instance for a new identity. Temporary sandboxes and the Render demo cannot play this role.

1. On the repository and host meant for long-term use, the operator runs `npm run me:service -- --init` by hand. The command creates or reuses a separate `me-skill-service.key` under the protected `.run/studio/`, with 0600 permissions, and prints only the public configuration and init data. It signs no wallet transaction. Keep the whole working directory and protected backups safe, and never put any key, database or order content into Git.
2. With a wallet or `med` on `mechain_400-1`, check code 199 and the printed Wasm SHA-256, use the `init` object returned by the command as the instantiate message, with no attached funds and `--no-admin`, and review and sign it in your own terminal. Broadcast only after you decide to pay the testnet fee. Wait until it is included and take the contract address from the instantiate event. Keep the new instance separate from the historical read-only example.
3. In the terminal that starts Studio, set the public values: the contract address and the service public key. Never enter a private key.

```sh
export PRAXIS_ME_SKILL_CONTRACT='<ME contract address of the new instance>'
export PRAXIS_ME_SKILL_VERIFIER='<init.verifier from the init output>'
npm run me:service -- --check
```

4. `--check` compares the local identity with the public configuration, then checks online the chain, block freshness, the contract admin, code and contract configuration. After it passes, start `npm run dev` from the same environment. A service that is already running should be restarted by the operator at a suitable time, so users in the middle of signing are not interrupted. Never switch instances while old orders are unsettled.
5. The seller creates a per-use version with their own testnet public address and signs the listing. The buyer buys with a separate account and wallet, checking the addresses before creating the order. Verify an exported per-use ME receipt with `npm run me:order -- --skill ./receipt.json` in a terminal with the public configuration above. The tool trusts only the configured instance and the pinned node, and never visits URLs named in the receipt.

**Drafts and mistakes.** If you notice a wrong address or condition before signing, you can close the unsigned listing draft or the unpaid order draft and fill it in again. The service checks the chain first. If a transaction preview was generated, wait until it expires and check again. If you already signed, refresh the original order and check whether it was included. Closing a draft cannot cancel a transaction already sent. If the contract query height is behind the block height at the start of the check, the service asks you to try again later.

**Reconcile before clearing.** If a buyer closes the page right after paying, the server may still show the order as unpaid. Before clearing the workspace, the seller first delists on ME and confirms inclusion, then clicks **Sync testnet orders** under **Orders** and settles any trade still in escrow or under review. The service starts checking from the block of the delisting transaction. Payment drafts not yet checked up to that height block clearing. Drafts confirmed as unpaid no longer hold the seller's execution version. Each sync checks up to six per-use orders; repeat it for more.

**Browser verification.** The ME order page uses Web Crypto to verify both kinds of Ed25519 signature against the pinned key, and recomputes the digests of the terms, input and recommendation text. The buyer's private check material is returned only with signed-in requests; the result salt is provided only after delivery is confirmed and never enters the public ME receipt. If text verification fails, payout and result sending are disabled, though a refund is still possible if the chain state allows it. The browser must support Ed25519. This still relies on the application code and configuration the site serves; use the command above to check public transactions independently.

Without this configuration, the web app still allows local simulation and read-only historical verification. Setting `PRAXIS_PRIVATE_SKILLS=0` disables new private executions. Don't shut down the execution service while orders are open. If the chain state is briefly inconsistent, a node is down, or you signed but the page has not updated, refresh the original order and check the transaction hash first, to avoid signing twice. If the service signing key is lost, new executions are rejected, and orders already in escrow on the original instance still follow the contract's refund rules. If the order database, encryption keys or original version are lost, the public commitments alone cannot recover the content.

## Reviewing the code

- The [publish entry point](../../apps/studio/src/call-skills.mjs) binds the preview, the author's confirmation, the terms commitment and the encrypted snapshot to one version. The ten-minute check ticket is valid only for the current session, so a client cannot swap the price or claim to have passed an external review.
- [ME orders](../../apps/studio/src/me-call-orders.mjs) check the role, transaction step, delivery deadline and on-chain state before every write, and give the text only to the buyer after the latest verification passes. After execution and before the signed delivery, the seller sees only the digest and receipt.
- [Buyer-side verification](../../apps/studio/web/views/me-proof.js) rebuilds the on-chain signed message and this order's input and output commitments in a fixed field order. The English page keeps the expandable signed text.
- [Contract checks](../../packages/exchange/testnet.mjs) inspect the instance and transaction history. [Pre-signing checks](../../apps/studio/web/views/me-sign.js) rebuild the wallet message from the preview and check public fields, receipts, the signing account, network, fees and the bytes to be signed.
- [Regression tests](../../apps/studio/test/me-call.test.mjs) use synthetic identities, an in-memory node and pinned Wasm. [Browser tests](../../tests/e2e/pay-per-use.test.mjs) cover the desktop seller, the mobile buyer and the wallet preview.

Two good questions to start a review: when the seller clicks **Run approved version** twice, which transaction ensures the second click gets the same receipt? When a buyer holds an old receipt from a refunded order, what does the client use to refuse collection?

A service signature proves that the service committed to this version and this result. It cannot prove originality, a correct judgment or that the execution environment was never compromised. Users can copy advice they have seen and might infer the rules by buying many times. For files that must work fully offline, the platform only does limited same-site duplicate checks.
