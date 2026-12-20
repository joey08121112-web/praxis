# Praxis purchase window with Touch ID

[中文版](README.zh-CN.md)

This is a local testing client for macOS that only handles file purchases on the ME public testnet. It uses an existing encrypted `med` file keyring and creates no new user wallet. The public [ME Pass bridge documentation](https://mepassportal-open.mec.me/en-US/docs/article_2) lists `sendAuthSign` and contract execution, but does not promise the two-message grant and Mac fingerprint signing needed here. This implementation therefore uses local `med`, and does not claim that ME Pass supports Touch ID natively.

## For buyers

From the repository root with dependencies installed, run the command below. Replace the two placeholders with the HTTPS origin of a persistent site you trust and your buyer public address. The origin has no path or trailing slash. Never put a passphrase or private key in the terminal arguments.

```sh
node scripts/touch-wallet/desktop.mjs 'https://market.example.org' '<buyer ME public address>'
```

The free Render demo loses pairings when it restarts and does not offer automatic purchase delegations. Don't use it as the authorizing site for local fingerprint purchases.

- Requires Touch ID with an enrolled fingerprint, the Secure Enclave, Swift, Node.js 24+, Chrome, Playwright and a `~/go/bin/med` you trust on this Mac. The wallet must already have been used on the ME testnet, so that its public key is on chain. Only authorize on a trusted standalone site.
- The local entry point opens a separate Chrome window. Connect with your own Praxis account and the Codex device code, and enter the original buyer address, file budget, fee count, per-purchase cap and expiry. Files only. When saving the connection, check the site and the delegate address.
- The first connection shows a native secure input box asking for the `med` file-keyring passphrase you used at the earlier "Enter keyring passphrase" prompt. The web page, chat and environment variables never receive this passphrase. It may also unlock other accounts in the keyring. If you have forgotten it, cancel first and keep the original keyring; don't overwrite or delete it. Touch ID cannot recover the passphrase.
- The owner checks the grant and touches the sensor. Purchases within budget go through ME's native delegation. For a purchase over budget, check the price, version, buyer and seller, and expiry in the signed-in purchase window. **Approve once** only creates the order; payment still needs local Touch ID. Don't run a backup command at the same time.
- If you cancel the fingerprint prompt, nothing is broadcast from this Mac. If the web page already created an unpaid order, go back to that order and check it. If the broadcast result is unknown, the transaction hash is saved locally, and the next check queries that original hash. Never sign a second order to find out the status.

## Permissions and limits

The client only accepts the pinned origin, the main frame, the account signed in earlier and the specified ME file contract. As a buyer it only handles the purchase grant and orders the owner approved. Acceptance, refunds, arbitrary transfers and generic signing methods are never given to the agent. The seller mode used for testing requires naming the seller and only allows publishing at 0.01 test MEC and setting up four claim-and-deliver actions. A new grant creates a service delegate address. The per-purchase cap is enforced by the site; the chain limits the total, contract, messages, expiry and fees.

The keyring passphrase is taken through a local Swift secure input box and kept only inside the local process, encrypted. Each personal signature creates a new `LAContext`, unsealed by a Secure Enclave policy tied to the current fingerprint set, and handed briefly to local `med` over an anonymous pipe. Ethereum-compatible signing is done by `med`. Closing the dedicated purchase window ends the wallet process, and the next connection asks for the passphrase again. No password is written to the system Keychain and no wallet private key is exported. You still have to trust this Mac, the wallet program, the client and its build environment. Not independently audited; not for mainnet.

Closing the window does not revoke the on-chain grant. To stop, disable the connection in Praxis and check the contract and fee grants separately. You can also revoke from the original wallet yourself. Transaction data only proves the on-chain signature; whether Touch ID actually appeared has to be shown by the local verification record.
