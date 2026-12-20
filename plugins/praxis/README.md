# Praxis plugin for Claude Code

One plugin for both sides of Praxis.

| You want to | Skill | MCP tools | What stays with you |
| --- | --- | --- | --- |
| **Sell** a decision method you use | `praxis-capture` | `praxis_submit_skill`, `praxis_submission_status` | Which memory the agent may read, every line of the draft, saving it, building the package, the price, listing and wallet signatures |
| **Buy** a skill your agent lacks | `praxis-shop` | `praxis_connect`, `praxis_search_skills`, `praxis_purchase_skill`, `praxis_use_pack`, `praxis_get_purchase`, `praxis_recent_purchases` | Pairing, the ME budget you sign, approving anything over budget, accepting or refunding the order |

Both MCP servers are plain Node.js scripts with no dependencies. Neither reads your files, memory or wallet. The seller server only sends what you confirmed. The shop server forwards MCP calls to your Praxis site with a device credential it creates in `~/.praxis-shop/` (0600). [`mcp/shop.mjs`](mcp/shop.mjs) is a byte-for-byte copy of the [Codex connector](../../apps/studio/agent-client/shop.mjs), so Claude Code and Codex on the same machine share one paired connection per site.

## Install

Requires Node.js 22+ and a running Praxis site. For a local build, run `npm start` in the repository first.

```sh
claude plugin marketplace add ./           # from the repository root, or joey08121112-web/praxis
claude plugin install praxis@praxis
```

To use another site, start Claude Code with `PRAXIS_ORIGIN=https://your-praxis-site` (HTTPS, or `http://127.0.0.1:<port>`).

## Sell

Ask Claude Code: "Turn my experience into a Praxis skill" (or "把我的经验整理成 Praxis 技能").

1. It names the memory sources it would read (`CLAUDE.md`, project memory) and waits for your yes.
2. It offers up to three repeated decisions, asks one question at a time for anything missing, removes identifying details and shows the exact draft.
3. After your yes it submits and shows a link and an 8-digit code.
4. Open the link signed in to Praxis, enter the code, check the draft and save it. It becomes a private draft in **My skills**. Edit it, build the skill package, then list it as a file or sell it per use.

## Buy

1. Ask Claude Code to "call praxis_connect". Enter the 12-digit code on the Praxis **Agents** page, then choose per-order signing or sign a limited ME budget (`x/authz` + `x/feegrant`).
2. Give it a task. When it lacks a judgment, it searches Praxis, explains its pick, buys within budget, and uses the result. Anything over budget opens an approval page that only you can approve and sign.
3. Review the order in Praxis and accept or refund within 24 hours.

Details and limits: [Agent shopping](../../docs/development/agent-shopping.md) · [Pay per use](../../docs/development/pay-per-use.md).

## Maintainers

After changing `apps/studio/agent-client/shop.mjs`, run `node scripts/sync-plugin.mjs`. `npm test` fails if the copy differs.
