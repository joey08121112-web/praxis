# Using a per-use Skill in Codex and Claude Code

[中文版](agent-install.zh-CN.md)

To connect once, then discover skills across listings, buy within an authorized budget and read results, use the [agent shopping MCP](agent-shopping.md). This page covers the per-listing flow, where the owner confirms each result before it is sent.

On a **Pay per use** skill's page, choose **Download client ZIP**. The package can be copied freely. Each new judgment still needs the buyer's own order and confirmation on the web page. Ordinary file listings keep delivering the file, and this feature cannot recall a source file that has already been sent.

## Install and use

1. Download only from a Praxis site you trust. The browser checks the version, the site and the ZIP's SHA-256. After unzipping, open a terminal in the folder that contains `SKILL.md`. The client needs Node.js 22 or later on macOS, Linux or WSL.
2. Run `node scripts/invoke.mjs install codex`, `node scripts/invoke.mjs install claude` or `node scripts/invoke.mjs install both` as needed. The installer writes three files into a dedicated folder under `~/.agents/skills/` and `~/.claude/skills/`. If a folder with the same name but different content exists, it stops and does not overwrite anything.
3. Restart the client and use the full skill name shown on the download page: `$skill-name` in Codex, `/skill-name` in Claude Code. Run it where the skill is installed, with the original site reachable. If the address is `127.0.0.1`, the Praxis service and the client must run where they can reach the same loopback address.
4. Open the link the client gives you, check the domain and request ID, sign in to the buyer account and enter the 8-digit pairing code you just started. Connecting alone does not place an order. Check the conditions, price and exceptions on the page and confirm the purchase yourself. ME orders also need your signature and the seller's delivery.
5. On the order page, check this result and the request ID shown on your device, then choose **Send this result once**. Go back to the client and let it collect the result; stay signed in until it does. The approval lasts 5 minutes and closes after one collection. To cancel an approval that has not been collected, choose **Disconnect**.
6. If a pairing expires, start again, open the same delivered order on the skill page and confirm sending the original result again. No new payment is needed. A new judgment with different conditions needs a new order.

If the client cannot run commands, open a terminal as the same user in the skill folder and run `node scripts/invoke.mjs start`. After confirming on the web page, run `node scripts/invoke.mjs result <request ID>`, replacing the placeholder with the 32-character `id` returned. Never copy passwords, wallet credentials, sign-in tokens or local tickets into a model.

By default, no workspace material is sent with a request. With the owner's consent, `start --facts` can read a short JSON suggestion from standard input to prefill the form. Return review and visual QA accept only booleans and non-negative integers or null, such as `{"gate":true,"value":12}` or `{"gate":false,"value":null}`. Two-option choices accept only `{"condition":true}` or `{"condition":false}`. Checklists must be confirmed item by item on the web page. No free text, files, sensitive information, prices or authorization fields are allowed. If the prefilled conditions differ from the chosen order, the client receives `inputAdjusted: true`, and the order the buyer chose on the web page wins.

## Why copying does not carry the purchase right

- The package contains only a fixed `SKILL.md`, `manifest.json` and `scripts/invoke.mjs`. The manifest records only the protocol version, skill type, name, site, listing ID and publication certificate. Seller rules, user input, credentials, receipts and results are never in the package. The script can only connect to the HTTPS site named in the manifest or a local loopback service, and does not follow redirects.
- Each `start` creates a new 32-byte random credential, stored under `~/.praxis-requests/` for the current operating-system user, with 0700 on the folder and 0600 on each file. Only the credential's SHA-256 digest is registered with the server. The 8-digit code is for pairing and cannot collect data. The link contains only a random request ID.
- Pairing requests live in the memory of a single instance, up to 1024 entries. They are valid for 30 minutes and close after 5 wrong attempts in a row. The web page binds a request to the current signed-in session, and only that session can approve an order or revoke. Candidate input is used only for that request; the browser never writes it to the URL, session storage or persistent local storage.
- The server checks the buyer, listing, version, order stage, remaining uses, delivery digest and execution receipt twice, at approval and at collection. Locally it replays the Wasm contract. For ME orders it re-queries and checks the on-chain delivery state; if the node is unavailable, an unexpired request is kept for retry. Nothing is returned unless the checks pass.
- Collection uses a separate request credential. After all asynchronous checks finish, the original sign-in session is checked again and the request is consumed in a synchronous section, so only one of several concurrent collections can succeed. Signing out, changing the password, a refund, a revocation, a timeout or a service restart blocks a collection that has not finished. After collection the local ticket is deleted, and the next start removes tickets older than one hour.

This authorization relies on a trusted execution service, a trusted install source and isolation between local users. Someone with the same local user's permissions could read an unused ticket, and a buyer can forward a result they have seen. Site checks and on-chain receipts cannot stop users from running a tampered third-party program, sharing an account or reselling results. The client receives the result and digest after web-side verification; to check the original evidence independently, go back to the order page. A multi-instance deployment needs shared authorization state and atomic consumption.

## API and checks

| Endpoint | Required permission and purpose |
| --- | --- |
| `GET /api/skills/:id/client` | Download the public client after signing in; per-use listings only |
| `POST /api/skills/agent-start` | Register a one-time digest and optional conditions; returns the request ID, code and expiry |
| `POST /api/skills/agent-connect` | Sign in and check the ID and code; binds the browser session |
| `POST /api/skills/agent-share` | The same buyer session confirms the order ID and result digest |
| `POST /api/skills/agent-cancel` | The same session closes the request |
| `POST /api/skills/agent-result` | Separate collection credential; returns only a waiting state or the chosen result, with no payment, acceptance or execution functions |

Run `node --test apps/studio/test/agent-install.test.mjs tests/e2e/agent-install.test.mjs` to check the ZIP, isolation after copying, session and version constraints, concurrency, refunds, network loss, the ME contract sandbox, and sign-in and approval in Chrome.

On a Mac with both clients installed, run `node scripts/test-installed-skills.mjs`. The script installs the ZIP into a temporary HOME, blocks network access for both CLIs, and checks Codex's `skills/list` and Claude Code's command list. It only verifies discovery and calls no real model or wallet.
