# Praxis on ME Network — Testnet Run Record (plain orders)

**Date:** 2026-12-19 (UTC+8)  ·  **Network:** ME testnet `mechain_400-1`  ·  **Contract:** Praxis per-call exchange v1.2.0

This file records the on-chain evidence for the Praxis exchange contract on ME Network: code upload, instance creation, and two complete orders (one settled to the author, one refunded to the buyer). Every hash below can be checked against the public testnet RPC.

> **Honesty note.** All content is synthetic (a demo "return-review" capability). Funds are ME testnet tokens with no monetary value. The contract verifies escrow, single-use licensing, delivery commitments, settlement and refunds. It does **not** verify the quality of the advice or observe the off-chain execution. This instance was created with `{}` and accepts plain orders only. Skill orders with service-signed certificates use a separate instance, see [me-testnet-skill.md](me-testnet-skill.md).

## Deployed artifacts

| Item | Value |
| --- | --- |
| Code ID | `199` |
| On-chain code checksum | `7fd72f025a58f99d2b53db1a1befaf296a02039fd743fde378b1b2b5b82f5d7c` (matches `packages/exchange/artifacts/SHA256SUMS`) |
| Contract address | `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt` |
| Label / admin | `praxis-exchange-1.2-plain` / none (immutable) |
| On-chain config | version `1.2.0`, denom `umec`, quote window 300 s, delivery and acceptance phases 86,400 s each, author share 100 %, 1 call per purchase |
| Author address | `me1vrt86as7ytjjztmt8m8qlzd9ut5gkg7lzy78yd` |
| Buyer address | `me1cqdapa7c5j86q6cl0w905zgs86laa8q7tzd3ra` |

## Transactions (all `code 0`)

| # | Step | Signer | Tx hash | Height |
| --- | --- | --- | --- | --- |
| 1 | Store code 199 | author | `7EC014A3CB7E1BD6801692F463A72D575388A15053B1A1485CB4BFC3C3CF8D43` | 5928012 |
| 2 | Instantiate contract | author | `F5A269022B11902C40933CE7F1C64B43C375F3666B5AE75CF5AFE926D4B4BFC7` | 5928062 |
| 3 | Fund demo wallets (multi-send, 0.8 MEC each) | author | `C0118F0D5E25090610D87BCDC8229BE94FCDDA7E9F236B23E936F7A790060B8F` | 5928159 |
| 4 | `publish` capability version, price 0.35 MEC | author | `6DF213078C993DFED741E15B2FD30E1381408882D16DAA8A357AA6B5360A301B` | 5928179 |
| 5 | Order 1 `buy` (0.35 MEC into escrow) | buyer | `214B1983ECD4012974265BB4BB689C66B74EE492BB8B509C9BA57595813ABA76` | 5928194 |
| 6 | Order 1 `claim` (single-use license 1 → 0) | author | `DCB3FA59556597532509D3C845FE93579340C0C2358314F408D7C6A1594F7478` | 5928255 |
| 7 | Order 1 `deliver` (report commitment) | author | `CCB79F2DD94261BC9D1C91F0B2DA2CBF6A785E9BC398F081EDCF6A4A7E2713D3` | 5928260 |
| 8 | Order 1 `accept` (escrow released to author) | buyer | `C4007016ED59E56A466A4698D744A0E9648AFB66B0DE0E8CB212D33414F9BBE2` | 5928267 |
| 9 | Order 2 `buy` (0.35 MEC into escrow) | buyer | `05DFC5E227658B122724DE8F1F314CBCC256086AC6712CE4D77503808F5F4288` | 5928271 |
| 10 | Order 2 `refund` (full refund to buyer) | buyer | `9233D198D9B0F814EE11BEE59B332C5197EA656BAD3D991B869D4F703AD6F901` | 5928276 |

## Final on-chain state

| Check | Result |
| --- | --- |
| Order 1 `715b90b2c50d4592acaa4aadd3324112` | `completed`, remaining calls 0 |
| Order 2 `b5d76d4766124bcebfa9163cdddd9820` | `refunded`, remaining calls 0 |
| Contract escrow balance | 0 |
| Net effect | Author +0.35 MEC, buyer −0.35 MEC (plus network fees) |

Commitments (`version`, `terms`, `task`, `report`) were computed with `packages/exchange/commitments.mjs` and bound to the real chain ID, contract address and author address. The random salts stay on the operator's machine. Private content never appears in messages, events or memos.

## How to verify

```sh
NODE=https://beta-hub-26657.explorer-testnet.me:443
C=me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt
med q wasm code-info 199 --node $NODE
med q wasm contract-state smart $C '{"config":{}}' --node $NODE
med q wasm contract-state smart $C '{"order":{"buyer":"me1cqdapa7c5j86q6cl0w905zgs86laa8q7tzd3ra","id":"715b90b2c50d4592acaa4aadd3324112"}}' --node $NODE
med q tx C4007016ED59E56A466A4698D744A0E9648AFB66B0DE0E8CB212D33414F9BBE2 --node $NODE
```

REST equivalent: `https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/<hash>`.

## Notes for deployers (gaps found in public docs, 2026-12-19)

- `med` has no prebuilt release. Build from `github.com/openmetaearth/me-hub` with Go (`make install`, v2.0.20). The docs only show Linux steps; macOS arm64 builds fine.
- The RPC URL must include `:443` (`https://beta-hub-26657.explorer-testnet.me:443`), otherwise `med` fails with "missing port in address".
- On-chain denom metadata gives **1 MEC = 10^8 umec**. The testnet guide's "10^6" is wrong.
- Minimum gas price is `0.02umec`. Storing this 257 KB contract used about 7.8 M gas.
- `buy` requires `valid_until` within 300 s of block time, so build the buy message right before signing.
