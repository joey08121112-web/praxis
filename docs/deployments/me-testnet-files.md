# Studio file purchases on the ME testnet

On 2026-12-19, a seller listed one copy of the example guide “Assessing Risk in Early-Stage Projects” on the existing standard contract. The buyer placed two orders for 0.01 test MEC each. The first order was refunded after delivery. The buyer accepted the second delivery, and the contract paid the seller. Each action was signed locally using `med`. Both orders use the same listing. The original 5.00 simulated listing was unchanged.

| Field | Verified value |
| --- | --- |
| Network | `mechain_400-1` |
| Standard contract | `me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt` |
| Code ID | `199` |
| Wasm SHA-256 | `7fd72f025a58f99d2b53db1a1befaf296a02039fd743fde378b1b2b5b82f5d7c` |
| Seller | `me1vknldx6ju73ztvdafxmq9lsadjssn69j47juu7` |
| Buyer | `me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu` |
| Listing | [38d02d28bdcf406137c4b44cfd4a039f7508872bb70b4984bec19d6a2506b65a](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt/smart/eyJvZmZlciI6eyJhdXRob3IiOiJtZTF2a25sZHg2anU3M3p0dmRhZnhtcTlsc2FkanNzbjY5ajQ3anV1NyIsInZlcnNpb24iOiIzOGQwMmQyOGJkY2Y0MDYxMzdjNGI0NGNmZDRhMDM5Zjc1MDg4NzJiYjcwYjQ5ODRiZWMxOWQ2YTI1MDZiNjVhIn19) |
| Refund order | [342dbb8dcc1a4b3aa2010e8c38b327d9](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt/smart/eyJvcmRlciI6eyJidXllciI6Im1lMXZrM2E1cnpsdXg0ZWx4eXphdXlnNTk0MDhjN2R0NXhwcDQ3em11IiwiaWQiOiIzNDJkYmI4ZGNjMWE0YjNhYTIwMTBlOGMzOGIzMjdkOSJ9fQ%3D%3D) |
| Payout order | [94516f4de20749928095080392dc74a9](https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1877hqla3akmzluydvpjy8m7rm93upxqzdjeev37r9e35hn7vng7q85hunt/smart/eyJvcmRlciI6eyJidXllciI6Im1lMXZrM2E1cnpsdXg0ZWx4eXphdXlnNTk0MDhjN2R0NXhwcDQ3em11IiwiaWQiOiI5NDUxNmY0ZGUyMDc0OTkyODA5NTA4MDM5MmRjNzRhOSJ9fQ%3D%3D) |
| Downloaded ZIP SHA-256 | `0f76281da6ea7938f9ec1bc904ffe1f7f4bf75f8cc3ab07fb3d329d1c7d2401c` |

## Transactions

| # | Record | Action | Signer | Block | Node response |
| --- | --- | --- | --- | --- | --- |
| 1 | Listing | `publish` | Seller | 5933078 | [8DD6F7B7D1…FFD02635](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/8DD6F7B7D1E331F88EB8380E17FB59DB3DEFBB4A47E2B61C0F1B6F04FFD02635) |
| 2 | Refund order | `buy` | Buyer | 5933087 | [D8E7CAC777…D246B51D](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/D8E7CAC7776A6B2D20D114AF69431340750833674C9E6B11BFF67A33D246B51D) |
| 3 | Refund order | `claim` | Seller | 5933097 | [4333ADB567…62666B3D](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/4333ADB567FE5CECBED5F8B05CCF91732D0B6E4D77CF25B3ED7548A562666B3D) |
| 4 | Refund order | `deliver` | Seller | 5933114 | [9E4B4F86F0…842453BD](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/9E4B4F86F0C2D4299DCB8191771ECFFFE06759842FC7F6516FB63C0A842453BD) |
| 5 | Refund order | `refund` | Buyer | 5933125 | [153BD33152…FCACB1B5](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/153BD33152C78328BC0C595AD534F3256B87A4968B99FF962B708D98FCACB1B5) |
| 6 | Payout order | `buy` | Buyer | 5933148 | [B88F138C88…C0911FEA](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/B88F138C88613220E9E749E423F7D5B159836C65FBEC90324FA52FA3C0911FEA) |
| 7 | Payout order | `claim` | Seller | 5933157 | [0D32A83710…925472C4](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/0D32A8371067E23AC91B15D6C5F05E47FC9B1A78806EF6CF6F1B576D925472C4) |
| 8 | Payout order | `deliver` | Seller | 5933161 | [DC5840522E…38F10CF8](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/DC5840522E6518477129001C85B6546FA52426E2C37CA68C9CB26EBA38F10CF8) |
| 9 | Payout order | `accept` | Buyer | 5933168 | [AC185DE4A9…D9DB4977](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/AC185DE4A9231252B3CBD673E0830356AAFBAA578EB73AD276035A39D9DB4977) |

Each buy transferred 1,000,000 umec into escrow. The refund returned 1,000,000 umec to the buyer. Acceptance paid 1,000,000 umec to the seller. Neither order retains a balance. The nine transactions each charged 50,000 umec, for a total of 450,000 umec (0.0045 test MEC).

## Independent verification

Use the public order lookup on the ME Testnet page in Studio or run these read-only commands from the repository root. They require network access. No wallet or Studio account is needed for the command line.

```sh
npm run me:order -- me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 342dbb8dcc1a4b3aa2010e8c38b327d9
npm run me:order -- me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 94516f4de20749928095080392dc74a9
```

The verifier checks the deployed Wasm, contract configuration, raw transactions, success codes, senders, message contents, order history and bank transfers against the public RPC and REST endpoints. It relies on those nodes for chain state. It does not independently prove consensus finality.

The file stayed off chain. The two delivery commitments differ because each binds its own order and salt. Studio checked the ZIP against its stored commitment before showing the file. This exercise does not establish the quality of the guide or the compatibility of every browser wallet.

## Codex MCP purchases on 2026-12-20

A separate, persistent Praxis site served the marketplace and the MCP endpoint over a temporary HTTPS tunnel. The buyer and seller had separate accounts and reused the test wallets above. Both roles were controlled for this exercise. The skills were purpose-written Markdown guides. There was no third-party seller, mainnet payment or card purchase.

Codex CLI 0.179.0-alpha.5.1 used an isolated configuration and the downloaded, byte-checked stdio connector. The Codex app-server called the five procurement tools. The owner confirmed pairing and signed using med v2.0.20 in a local terminal. A local handoff prepared the live transactions. The reusable med policy download was added after this run and tested separately. No wallet credentials were entered in chat or on the website.

1. The buyer granted one day of access to buy files for a total of 0.01 test MEC plus one execution fee. The seller delegated four actions covering claim and delivery for both orders. Only the pinned standard instance was authorized.
2. Codex searched for duplicate-payment review, checked delivery availability, bought the first skill via MsgExec and read the verified result. A search by buyer, contract, version and buy action found one successful payment.
3. The second search returned a fee reconciliation guide priced at 0.01 test MEC. The approval dialog reported zero budget. Before approval there was no order ID. After the owner approved, there was an unpaid order with no balance change. Only the separate wallet signature paid it. The resulting allowance stayed at zero.
4. Both deliveries reached ready. We applied the first guide to check payment counts and the second to reconcile the balances below. The returned text matched the original file hashes. No seller scripts were run.
5. After restarting the site behind the same tunnel, the original Codex connection retrieved both purchases. Replaying each exact request ID returned the same order, payment hash, delivery commitment and content. At block 5940509 each listing still had one payment from this buyer. At block 5940513 both phases were delivered. No acceptance, refund or release was requested. The testnet records can change after this snapshot.

| Order | Action | Signed by | Block | Node response |
| --- | --- | --- | --- | --- |
| 1 | publish | seller wallet | 5940364 | [D88796751B…5016A0C9](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/D88796751B59D89C05F9E82C8EEEDF7F9933CBDDF308E0C81A6C250C5016A0C9) |
| 2 | publish | seller wallet | 5940370 | [EF09EA8CA5…5A1592B1](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/EF09EA8CA5B1B3E84B2A3FA3A9E03CDCCDE371B4E5C609F358E644B25A1592B1) |
| Both | grant | seller wallet | 5940410 | [E00EF8F2B3…BED0D5F6](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/E00EF8F2B374274ED241D9258378526B74C3A6FFE24DD174C31CCC8DBED0D5F6) |
| Both | grant | buyer wallet | 5940416 | [998F5C55BA…D1500A16](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/998F5C55BAD1D8517947700ADAA01F1CBD9AFC19C0E70D6B114CC473D1500A16) |
| 1 | buy | buyer delegate | 5940422 | [7A5E72C6AB…20A1A6E3](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/7A5E72C6AB911C5E0D5DD38FA71DF79E747BB9BCD5AA65A4A78CF56F20A1A6E3) |
| 1 | claim | seller delegate | 5940424 | [8EE3BF943C…ECECD192](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/8EE3BF943C5FD6EED9017DF52D262C0C3F22D647753D969E9DD73F63ECECD192) |
| 1 | deliver | seller delegate | 5940425 | [52E7E6A21E…175CFBFF](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/52E7E6A21E63B640076D6F6D83D142BF3B9A91675A9DCA3308DE3103175CFBFF) |
| 2 | buy | buyer wallet | 5940454 | [0A687C13B2…E96C6B78](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/0A687C13B2449EB49162E2CA5B89B57EC740AB89DEEB9D0611381C72E96C6B78) |
| 2 | claim | seller delegate | 5940457 | [8B04082E96…804A8333](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/8B04082E961FA309E076CFE5069D2B58499FA13AE00D7595D16DA285804A8333) |
| 2 | deliver | seller delegate | 5940459 | [3C776CA5C1…DAEE0438](https://beta-hub-1317.explorer-testnet.me/cosmos/tx/v1beta1/txs/3C776CA5C19F1C9C78E83A28C740D2C0DDFB75574A49EDB9D1857CFFDAEE0438) |

All ten transaction hashes were recomputed from RPC bytes. RPC and REST agreed on height and success code 0. One network fee of 50,000 umec applied per transaction, including the grants containing two messages. Accounting used the fee amount, fee granter and coin_spent event. Multiple downstream fee recipients do not represent additional charges.

| Role | Opening test MEC | Paid into escrow | Fees paid | Closing test MEC | Difference |
| --- | ---: | ---: | ---: | ---: | ---: |
| Buyer | 1.9770 | 0.0200 | 0.0015 | 1.9555 | 0 |
| Seller | 2.0160 | 0 | 0.0035 | 2.0125 | 0 |

The buyer and seller grants were consumed. The node returned empty contract grant lists and a specific missing fee-grant response for both delegates. The 0.0200 test MEC remained in escrow. Review deadlines were 2026-12-21 at 01:05:36 and 01:08:23 UTC, respectively. Each order can be checked independently with the commands below.

```sh
npm run me:order -- me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 38da984a7cab4d19881373e9da338d92
npm run me:order -- me1vk3a5rzlux4elxyzauyg59408c7dt5xpp47zmu 8ade765e849d4318a180cef4e5af50eb
```
