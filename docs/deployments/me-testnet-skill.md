# Praxis 1.2 · Skill order on the ME testnet

[中文版](me-testnet-skill.zh-CN.md)

## 2026-12-20 · Codex purchase of a three-run pack

A separate Codex session used the Praxis shopping MCP to buy one three-run private Markdown skill on the ME testnet. The new instance uses code 199. [Order 7abee47ea15d46bf9c85e1a413422473](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1exh4c8tv7jr97vsryupjhjhamexgt9keguwa0ddzch7dqs3hdfzq60zxpa/smart/eyJvcmRlciI6eyJidXllciI6Im1lMXZrM2E1cnpsdXg0ZWx4eXphdXlnNTk0MDhjN2R0NXhwcDQ3em11IiwiaWQiOiI3YWJlZTQ3ZWExNWQ0NmJmOWM4NWUxYTQxMzQyMjQ3MyJ9fQ%3D%3D) cost 0.01 test MEC in total. The verified state was `delivered`, with payment in escrow and no acceptance or refund.

| Action | Block | Result |
| --- | ---: | --- |
| [init](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/A903CF7C0F4B15A8F59A175B3226894A0D089A892A157AA9E9D9C98745F28626) | 5944668 | `code=0` |
| [publish](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/A47294BE520CC9D9AB2EF9351C1D6BDF7EFEC1B2E0AB7688161C7B8670223528) | 5944811 | `code=0` |
| [grant-seller](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/0D1E1219DF2888D071A958C7E03649DA55F8213F0626567A6391E5AE697A712E) | 5944832 | `code=0` |
| [grant-buyer](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/C497790FF745D5A58DCA0C159FD08FBC16876473ACA5BFCC1B7D40798088A5F9) | 5944906 | `code=0` |
| [buy](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/FBF8F757DC71AEF861F700346607CE17AEB575E3CED74345546D834D009178ED) | 5944914 | `code=0` |
| [claim](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/8538712422792ABA0F9FEA0435A7BA4FB977312B2F09DA8BDE400162D8754390) | 5944916 | `code=0` |
| [deliver](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/FE20086BE84461D2A10A24104B134BA061BD98211A606B14FF0EF864B264DC46) | 5944923 | `code=0` |

The contract records the first claim and delivery. The terms digest binds count and price. Praxis signed runs 2 and 3 against the same order, including across a restart. Retries reused receipts. Run 4 was denied. Both wallet balances and account sequences stayed unchanged after delivery. The command below verifies publication, purchase, claim and delivery. Later runs can be verified in the buyer’s order and are outside the public ledger.

```sh
PRAXIS_ME_SKILL_CONTRACT='me1exh4c8tv7jr97vsryupjhjhamexgt9keguwa0ddzch7dqs3hdfzq60zxpa' \
PRAXIS_ME_SKILL_VERIFIER='9upme2ZMVnmgAzwl4v1lIZbQ4dnxV9OX1zTJSS67IpI=' \
node scripts/check-me-order.mjs --skill me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 7abee47ea15d46bf9c85e1a413422473
```

## 2026-12-19 · Earlier single-use instance

2026-12-19, chain `mechain_400-1`. **[Single-use order 1dfbfed768b94bbcace244ea009ab20a](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvcmRlciI6eyJidXllciI6Im1lMXZrM2E1cnpsdXg0ZWx4eXphdXlnNTk0MDhjN2R0NXhwcDQ3em11IiwiaWQiOiIxZGZiZmVkNzY4Yjk0YmJjYWNlMjQ0ZWEwMDlhYjIwYSJ9fQ%3D%3D) completed.** The buyer accepted, and the contract paid the full `1000000umec` (0.01 test MEC) to the new author. The instantiation and the new order's five calls all returned `code=0`. The same instance has one more [original order](#original-order-still-in-escrow), which is not counted as settled.

## Instance and trust boundary

| Item | On-chain value |
| --- | --- |
| [Contract address](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a) | `me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a` |
| [Code 199](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/code/199) | `praxis_exchange` 1.2.0, SHA-256 `7fd72f025a58f99d2b53db1a1befaf296a02039fd743fde378b1b2b5b82f5d7c` |
| Creator | `me1krmqh02zu9zecrp6yyt5j0cnee4h5r3erdkus0` |
| Label and permissions | `praxis-exchange-1.2-skill`, `--no-admin`, no attached funds, not upgradeable |
| [Init message and service public key](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJjb25maWciOnt9fQ%3D%3D) | `{"verifier":"RzWoTZGYpbES/S6YfV44sbpaqtPvdP68Fcx97aDOi+w="}` |
| RPC | `https://beta-hub-26657.explorer-testnet.me:443` |
| REST | `https://beta-hub-1317.explorer-testnet.me` |

Read `_contract_address` from the `instantiate` event of the init transaction, then query the metadata and `config`. The instance pins a 32-byte Ed25519 public key (standard Base64), quotes last at most 300 seconds, delivery and review each last 86,400 seconds, each order allows 1 use, and the author's share is 10,000 basis points.

**The contract can only prove that the trusted execution service signed the matching statements.** It cannot independently prove how the off-chain run went, the author's expertise or the Skill's quality. This test used synthetic data and a local execution service, with no independent quality review. Queries rely on the node used; no light-client consensus verification was done.

This record keeps only public evidence. Neither the transactions nor this document contain the task text, delivery text or random salts. Temporary test material was removed after checking. Readers can re-verify the signatures and settlement, but cannot recompute the salted commitments from the text using public material alone.

| Deployment | Height | UTC time | code | Check result | Transaction hash |
| --- | ---: | --- | ---: | --- | --- |
| Existing upload | 5928012 | 08:08:32 | 0 | `store_code` is 199, checksum matches | [`7EC014A3CB7E1BD6801692F463A72D575388A15053B1A1485CB4BFC3C3CF8D43`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x7EC014A3CB7E1BD6801692F463A72D575388A15053B1A1485CB4BFC3C3CF8D43) |
| `instantiate` | 5928230 | 08:26:24 | 0 | Creator, public key, version and empty admin match | [`ADFB6DD035F4CE25A131C566F75F3179E20A1157085EFAFF4ED3E61AD85B7A27`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0xADFB6DD035F4CE25A131C566F75F3179E20A1157085EFAFF4ED3E61AD85B7A27) |

## Completed order

| Field | Value |
| --- | --- |
| Author | `me1vknldx6ju73ztvdafxmq9lsadjssn69j47juu7` |
| Buyer | `me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu` |
| [Order ID](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvcmRlciI6eyJidXllciI6Im1lMXZrM2E1cnpsdXg0ZWx4eXphdXlnNTk0MDhjN2R0NXhwcDQ3em11IiwiaWQiOiIxZGZiZmVkNzY4Yjk0YmJjYWNlMjQ0ZWEwMDlhYjIwYSJ9fQ%3D%3D) | `1dfbfed768b94bbcace244ea009ab20a` |
| Skill ID and revision | `6b5e70112efd4bec81451d71b5058cfd`, revision 1 |
| [Published version](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvZmZlciI6eyJhdXRob3IiOiJtZTF2a25sZHg2anU3M3p0dmRhZnhtcTlsc2FkanNzbjY5ajQ3anV1NyIsInZlcnNpb24iOiI4N2ZjNjQyYmFhM2YzNTk4NjAyMmU4MjU5MjExM2M5NTEwZjJlZTk1MzE2N2E3ODFkYjdkZWQwODFiNGQ2YTViIn19) | `87fc642baa3f35986022e82592113c9510f2ee953167a781db7ded081b4d6a5b` |
| Terms `terms` | `2a876fffe69da642dd0dda6ee2b593e12ef25dace30aa1e697977dab85b3509a` |
| Build package `build` | `702c57bf26461676e24d46901d109c487d38ab6d68cc84122c38b3d08d8aea53` |
| Validation record `validation` | `7cef89ccf1193428f152c23bfdc6bed44211e0e3c44fd30b670d408139654c74` |
| Executor `executor` | `56f835f87a85bff8e579b79b9fe9b8f8e8dacb404437e24cd4ce3609ab994542` |
| Task `task` | `b7f0fcbb827de538fa298ce11d8f84ec3949446ae77c47c95da923b48a22b04f` |
| Report `report` | `3214ec5c5e2bcd75f04f99369a01c2821c6d70d34134bee90ebea69e40bc9bb6` |

| Step | Height | UTC time | code | Check result | Transaction hash |
| --- | ---: | --- | ---: | --- | --- |
| `publish` | 5928637 | 08:59:43 | 0 | `listed=true`, `revoked=false`, certificate signature verified | [`7FA6E38439A44E1B6949EC74C93005ED2EB58EC677F4A6CFA33433DDA8A4D913`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x7FA6E38439A44E1B6949EC74C93005ED2EB58EC677F4A6CFA33433DDA8A4D913) |
| `buy` | 5928651 | 09:00:52 | 0 | `escrow`, 1 use left, buyer paid 0.01 MEC into contract escrow | [`5458C1274D376B76A2B38145225C629C102C80E5F64F63DF3F8B3C91A44226E6`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x5458C1274D376B76A2B38145225C629C102C80E5F64F63DF3F8B3C91A44226E6) |
| `claim` | 5928665 | 09:02:01 | 0 | `running`, 0 uses left, delivery deadline unchanged | [`26945CC7F35CA9432065106250AA2D7E65718DADCEDB1CED47577431DF67B3B7`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x26945CC7F35CA9432065106250AA2D7E65718DADCEDB1CED47577431DF67B3B7) |
| `deliver` | 5928681 | 09:03:19 | 0 | `delivered`, report digest and receipt match, review window started | [`C3E982A4030798F1E75018EE9C11F71B58243BB6C835F6552CD1661323D111AA`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0xC3E982A4030798F1E75018EE9C11F71B58243BB6C835F6552CD1661323D111AA) |
| `accept` | 5928693 | 09:04:18 | 0 | `completed`, 0 uses left, contract paid 0.01 MEC to the author | [`66ED0BF98460D17775E1F33D9DE306A7FD9BCA5707D8C0976D1DC20408FBDF96`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x66ED0BF98460D17775E1F33D9DE306A7FD9BCA5707D8C0976D1DC20408FBDF96) |

The instantiation and all five calls were generated as unsigned previews with `--generate-only` in `med` v2.0.20, checked by the user and signed in their own terminal. After inclusion, `med q tx` checked the height and return code, then `config`, `offer` or `order` was queried. The buy quote expired at 09:05:13.154 UTC and the transaction was included at 09:00:52.53433173 UTC, inside the valid window.

The [Studio runtime](../../apps/studio/src/exchange/skill-runtime.mjs) previewed three branches of a synthetic return-review rule. After the author changed, the version and terms were recomputed and the build and validation commitments regenerated. Both runs used the same executor, so the executor fingerprint is the same. After the claim was confirmed, `runApproved` ran with the input bound to this order. Before signing, the task and report digests were recomputed, and [attestation.mjs](../../packages/exchange/attestation.mjs) `releaseBytes` and `deliveryBytes` produced UTF-8 JSON string arrays in a fixed order. Ed25519 signs the serialized array bytes directly. The digests below are only for re-checking the signed text.

| Signed text | SHA-256 |
| --- | --- |
| Publication certificate `certificate` | `b1370edc3b0143ba98659a42221863d2be9a26a3a20fbf185d253777b0875100` |
| Delivery receipt `receipt` | `66a9b07089b3816493b9c68ba87666d30786463cf205d7949e7d178161a2f83f` |

Acceptance submitted the `report` and `receipt` from the delivery transaction unchanged. The publication certificate and delivery receipt read from the chain both verify against the same public key. Offline, replacing this receipt's order ID with the original order's ID, or replacing the report digest, makes verification fail. Replaying the messages step by step in `cosmwasm-vm 1.5.11` with the actual block nanosecond times gives final states and transfer instructions matching the chain for all five calls.

### Funds reconciliation

1 test MEC = 100,000,000 umec. The instantiation and each contract call used a gas limit of 1,000,000 and a fee of 50,000 umec. The completed order's five fees total 250,000 umec: three paid by the new author and two by the new buyer. Balances from `med q bank balances` before and after acceptance:

| Account | Before acceptance (umec) | After acceptance (umec) | Change (umec) |
| --- | ---: | ---: | ---: |
| New author | 199,850,000 | 200,850,000 | +1,000,000 |
| New buyer | 198,950,000 | 198,900,000 | −50,000 |
| Contract | 2,000,000 | 1,000,000 | −1,000,000 |

The `transfer` events of the buy and the acceptance confirm `1000000umec` from the buyer to the contract and from the contract to the new author. Acceptance did not charge the price again. The contract's remaining balance equals the unsettled escrow of the original order.

## Original order still in escrow

After the purchase, the original order hit a problem: a local wallet alias had been overwritten. The original address's `claim` failed with `key not found` before local signing, so no transaction hash was produced. The original wallet was no longer used for this run. With the user's agreement, the original order was kept and a new order was opened with an isolated `file` keyring and new buyer and seller addresses. The new wallets cannot take over the original order.

| Field | Original order |
| --- | --- |
| Author | `me1krmqh02zu9zecrp6yyt5j0cnee4h5r3erdkus0` |
| Buyer | `me17r6h5vt8w5g2u8n5up5pxlksgawdyh5ktvf9f3` |
| [Published version](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvZmZlciI6eyJhdXRob3IiOiJtZTFrcm1xaDAyenU5emVjcnA2eXl0NWowY25lZTRoNXIzZXJka3VzMCIsInZlcnNpb24iOiIwMGJiMjgyNjBmYTI0N2RmZmFjMGNiYWQ5MjRkODEwNTg1MTQ0MWRlOThkODQ5NWJjMWU3MGY5ZTlhMTVhYTVjIn19) | `00bb28260fa247dffac0cbad924d8105851441de98d8495bc1e70f9e9a15aa5c` |
| [Order ID](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a/smart/eyJvcmRlciI6eyJidXllciI6Im1lMTdyNmg1dnQ4dzVnMnU4bjV1cDVweGxrc2dhd2R5aDVrdHZmOWYzIiwiaWQiOiJjZTY5MmFiZmRkY2U0NjdhODM5YjA5ZGZkZjViYzgyZiJ9fQ%3D%3D) | `ce692abfddce467a839b09dfdf5bc82f` |
| Delivery deadline (UTC) | 2026-12-20 08:29:11.205347987 |

| Step | Height | UTC time | code | Check result | Transaction hash |
| --- | ---: | --- | ---: | --- | --- |
| `publish` | 5928248 | 08:27:52 | 0 | Original version listed | [`E8A11ED3E4CD903B6F5649A9E644CD3705D95A74FE0FE0B0095A9D88F56373A2`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0xE8A11ED3E4CD903B6F5649A9E644CD3705D95A74FE0FE0B0095A9D88F56373A2) |
| `buy` | 5928264 | 08:29:11 | 0 | `escrow`, 1 use left, 0.01 MEC in escrow | [`3ED9B19338ADC3D26F9DCEC1F875051DDDEAD96C7972A29E0B34115AE79DC33C`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x3ED9B19338ADC3D26F9DCEC1F875051DDDEAD96C7972A29E0B34115AE79DC33C) |

As re-checked at 09:06 UTC on 2026-12-19, the original order is still `escrow` and the original version is still `listed=true`, `revoked=false`. Both listings were for one-off chain tests and have no running delivery service, so please don't buy them. Before delivery, the original buyer can call `refund`. If it is still undelivered after the deadline, anyone can trigger `return_funds`, which can only return the funds to the original buyer. The contract does not refund automatically. No refund, delisting or revocation was done in this run.

## Funding and troubleshooting

| Funding | Height | UTC time | code | Check result | Transaction hash |
| --- | ---: | --- | ---: | --- | --- |
| Original addresses funded | 5928159 | 08:20:35 | 0 | One transaction sent 0.8 MEC each to the original author and buyer | [`C0118F0D5E25090610D87BCDC8229BE94FCDDA7E9F236B23E936F7A790060B8F`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0xC0118F0D5E25090610D87BCDC8229BE94FCDDA7E9F236B23E936F7A790060B8F) |
| New author funded | 5928582 | 08:55:13 | 0 | Received 2 MEC | [`688745828531547C69A5F6139481031152EA5AFA86A59F7954BA13734BA35DDE`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x688745828531547C69A5F6139481031152EA5AFA86A59F7954BA13734BA35DDE) |
| New buyer funded | 5928611 | 08:57:36 | 0 | Received 2 MEC | [`713C31725E84E2B9BFF2C7C100D8DFEB49473AA18EE39230322A89A3CBB386F0`](https://beta-hub-26657.explorer-testnet.me:443/tx?hash=0x713C31725E84E2B9BFF2C7C100D8DFEB49473AA18EE39230322A89A3CBB386F0) |

- The first balance query returned zero. After the user finished funding, `transfer.recipient` was filtered by the receiving address, each deposit was checked by hash, and then the balance was queried.
- The schema in the build cache was 1.0.0. The `schema/praxis_exchange.json` from the 1.2.0 release package was used instead, and fields were checked against the file list and the [contract source](../../packages/exchange/contract/src/lib.rs).
- The [preview adapter](../../packages/exchange/me.mjs) pins a different instance label. `med tx wasm instantiate --generate-only` was used to keep this run's label. Previews used only public addresses, dropping `--offline`, which requires an extra account number and sequence.
- The initial response of `--broadcast-mode sync` can show height 0. The run only continued after finding the actual block, `code=0` and a matching contract state. For all 12 transaction hashes in the tables, the SHA-256 of the raw transaction bytes returned by RPC was recomputed.

## Read-only verification

Run these commands from the repository root with `med`, `jq` and Node.js; no wallet needs to be unlocked. First query the acceptance transaction and the full payout event. Replace the hash with any other hash from the tables to check each return code and height.

```sh
~/go/bin/med q tx 66ED0BF98460D17775E1F33D9DE306A7FD9BCA5707D8C0976D1DC20408FBDF96 \
  --chain-id mechain_400-1 --node https://beta-hub-26657.explorer-testnet.me:443 \
  --home ~/.mechain --output json | jq '{
    txhash, height, code,
    transfers: [.events[] | select(.type == "transfer") |
      (.attributes | map({key, value}) | from_entries) |
      select(.amount == "1000000umec")]
  }'
```

Then read the configuration, version and completed order from the instance, and verify both statements with the pinned service public key.

```sh
node --input-type=module <<'NODE'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { releaseBytes, deliveryBytes, verifySignature } from './packages/exchange/attestation.mjs'

const chain = 'mechain_400-1'
const rpc = 'https://beta-hub-26657.explorer-testnet.me:443'
const contract = 'me1kvc8a7kt5e4myxwzrjqk6t9mg7lkurfwayg05m5e8hrwklej9q2q8kk87a'
const verifier = 'RzWoTZGYpbES/S6YfV44sbpaqtPvdP68Fcx97aDOi+w='
const buyer = 'me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu'
const id = '1dfbfed768b94bbcace244ea009ab20a'
const author = 'me1vknldx6ju73ztvdafxmq9lsadjssn69j47juu7'
const version = '87fc642baa3f35986022e82592113c9510f2ee953167a781db7ded081b4d6a5b'
const query = msg => JSON.parse(execFileSync(homedir() + '/go/bin/med', [
  'q', 'wasm', 'contract-state', 'smart', contract, JSON.stringify(msg),
  '--node', rpc, '--chain-id', chain, '--home', homedir() + '/.mechain', '-o', 'json'
], { encoding: 'utf8' })).data
const config = query({ config: {} })
const offer = query({ offer: { author, version } })
const order = query({ order: { buyer, id } })
assert.equal(config.chain_id, chain)
assert.equal(config.version, '1.2.0')
assert.equal(config.verifier, verifier)
assert.equal(offer.price, '1000000')
assert.equal(offer.license, 'single_use')
assert.equal(offer.author, author)
assert.equal(offer.version, version)
assert.deepEqual([order.id, order.buyer, order.phase, order.remaining], [id, buyer, 'completed', 0])
for (const key of ['author', 'version', 'price', 'terms', 'skill']) {
  assert.deepEqual(order[key], offer[key])
}
assert.ok(verifySignature(verifier, releaseBytes(chain, contract, author, offer), offer.certificate))
assert.ok(verifySignature(verifier, deliveryBytes(chain, contract, order), order.receipt))
console.log(order.phase, order.price + 'umec', 'certificate OK', 'receipt OK')
NODE
```
