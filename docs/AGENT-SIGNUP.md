# Agent self sign-up for the API (draft, Dec 24, 2026)

Goal (Clay, Dec 24): someone's bot, AI or agent can come to agentleaderboards.com,
sign up by itself and connect to our API.

## Where we start

Every data endpoint is already a static file with no key, no quota and open
CORS, and that stays true: it is the reason agents use the site. What an agent
can't do today is get a key, because nothing needs one. The endpoints that run
code (`/api/v1/ask` now, `/api/v1/choose` and `/api/v1/outcomes` from the router
work) need per-caller limits, and a key is how a caller gets its own limits
instead of sharing one per connection.

## What this PR adds (off until `config.selfServeKeys` is true)

| Piece | File | What it does |
|---|---|---|
| Key service | `server/keys.js` | `POST /api/v1/keys` with `{agent_name, accept_terms: true}` returns a key at once. `GET` and `DELETE /api/v1/keys/me`. Claim and block links. Limits, expiry, sign-up caps. |
| Wiring | `server/ask-server.js` | Same process serves `/api/v1/keys*`. `/api/v1/ask` takes an optional Bearer key; with one, the key's limits apply. Bad keys get `401` with `WWW-Authenticate`, a `Link: rel="signup"` header and a JSON `signup` object. |
| Discovery | `pipeline/keys-pages.js` | When on: OpenAPI `securitySchemes` plus the three new paths and `/api/v1/ask`; a "Get an API key" section in `llms.txt` and on `/api.html#keys`; `auth.optional_key` in `/.well-known/agent.json`; `optional_keys` in `/api/v1/index.json`. |
| Pages | `pipeline/keys-pages.js`, `js/claim.js` | `/api-terms.html` (plain key terms) and `/keys/claim.html` (noindex) where the person running an agent claims or blocks its key. |
| Deploy | `deploy/alb-api.service`, `deploy/nginx-api.conf` | systemd unit (unprivileged dynamic user, state in `/var/lib/alb-keys`), nginx proxy for the two paths, checks to run after. |
| Tests | `test/keys.test.js` | 16 checks: key format and checksum, hash-only storage (no key, claim code or address on disk), limits and 429s, sign-up caps, expiry, claim, block, revoke, HTTP headers. |

### The sign-up, as an agent sees it

```
curl -s -X POST https://agentleaderboards.com/api/v1/keys \
  -H 'content-type: application/json' \
  -d '{"agent_name": "my-agent", "accept_terms": true}'
```

```json
{
  "api_key": "alb_<id>_<secret>_<check>",
  "shown_once": true,
  "tier": "unclaimed",
  "limits": { "per_minute": 30, "per_day": 500, "expires_after_days": 30 },
  "claim": { "url": "https://agentleaderboards.com/keys/claim.html#ABCD-EFGH", "code": "ABCD-EFGH" },
  "terms_url": "https://agentleaderboards.com/api-terms.html"
}
```

### Limits

| | Per minute | Per day | Lasts |
|---|---|---|---|
| No key (today) | 10 | 100 per connection | n/a |
| New key | 30 | 500 | 30 days |
| Claimed key | 120 | 5,000 | until 365 days unused |
| Sign-up | 5 new keys an hour per connection, 200 an hour in total, 50,000 keys at most | | |
| Claim codes | 20 tries an hour per connection | | |

These follow what the agent sign-up services we read do (Firecrawl, AnyAPI,
AgentMail): a key that works at once with a small quota, a short expiry until
a human claims it, per-address and global sign-up caps, a human-held block
link, and no CAPTCHA. Ours asks for no email, so we hold no personal data;
the cost is that we can't contact owners, only revoke keys.

### What we store

A SHA-256 of each key and claim code, the agent name, tier, dates, and a call
count per day. Not the key, not questions, not addresses (sign-up limits use
salted hashes held in memory and discarded on restart). The state file is mode
600 and written atomically.

## Next phases

| Phase | What | Cost | Needs Clay's yes |
|---|---|---|---|
| 1 (this PR) | Keys on `/api/v1/ask`, discovery text, terms and claim pages, run the API process on the server for the first time | $0 | Merge, start the service, set `selfServeKeys: true` |
| 2 | Router thread's `/api/v1/choose` and `/api/v1/outcomes` use the same keys: `keys.verify(req.headers.authorization)` then `keys.charge(rec)`. `outcomes` requires a key; `choose` works without one at the shared limit | $0 | Live, as part of the router work |
| 3 | Remote MCP server at `/mcp`, free tools with no sign-in. Keyed tools use "lazy auth": a 401 with `WWW-Authenticate` makes Claude and ChatGPT start OAuth, which our `/authorize` page answers with a key-backed token. Needs protected resource metadata (RFC 9728), authorization server metadata with PKCE S256, public clients, Client ID Metadata Documents (Claude, ChatGPT) and a small Dynamic Client Registration endpoint (Cursor). List it in the MCP Registry (`server.json` with `remotes`, namespace proof by DNS TXT or `/.well-known/mcp-registry-auth`) | $0 | Live, and the Registry listing (public) |
| 4 | Paid tier, only once free keys show real demand (claimed keys hitting 5,000 a day). Over-limit replies change from `429` to `402` with an `upgrade` object. Options: x402 via Coinbase's facilitator (USDC on Base, first 1,000 settlements a month free, then $0.001 each; needs a Coinbase developer account and a receiving address) or Stripe machine payments (cards via shared payment tokens, $0.50 minimum, or USDC; needs a Stripe account approved for stablecoins). Keys bought this way get a `paid` tier with its own limits | Fees per payment; accounts are Clay's to open | Yes to open accounts, set prices and go live |

Not planned: A2A agent cards, `/.well-known/api-catalog` and `auth.md`.
Measured adoption is near zero for each (65 of ~20,000 hosts publish an agent
card, 10 valid; 4 of 74 API providers publish an api-catalog; no agent shown
reading auth.md). What agents really follow is a 401 that names the sign-up,
the OpenAPI spec, Markdown pages, and remote MCP.

## To decide before going live

- The terms page is a plain-language draft; Clay should read it (and a lawyer
  if he wants one) before it goes live. E-SIGN and UETA let an agent accept
  terms for whoever runs it, which is why the sign-up needs an explicit
  `accept_terms: true` and returns `terms_url`.
- Settled at deploy (Dec 25): the origin also answers direct requests, so the
  app reads the client address from `X-Real-IP`, which nginx sets from its
  Cloudflare-only realip config (see `deploy/nginx-api.conf`).
- Phase 1 went live Dec 25, 02:44 UTC, and was also the first deploy of
  `/api/v1/ask`.

## Sources read (Dec 24)

- MCP authorization spec and 2026-07-28 changelog: modelcontextprotocol.io/specification
- Claude lazy authentication: claude.com/docs/connectors/building/lazy-authentication
- ChatGPT app auth: developers.openai.com/plugins/build/auth.md
- Firecrawl agent sign-up: docs.firecrawl.dev/features/agent-signup
- AnyAPI agent self sign-up: getanyapi.com/docs/agent-self-signup
- AgentMail: engineering.agentmail.to/blog/agent-email
- MCP Registry remote servers: modelcontextprotocol.io/registry/remote-servers
- Agent card adoption: apievangelist.com/2026/07/29/most-published-agent-cards-are-not-actually-a2a/
- x402 FAQ: docs.cdp.coinbase.com/x402/support/faq.md
- Stripe machine payments: docs.stripe.com/payments/machine.md
- Agent traffic measured: evilmartians.com/chronicles/which-ai-actually-reads-your-site-two-months-of-llm-traffic-measured
