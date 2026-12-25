# Ask: the Agentleaderboards question box

Visitors type "best model for coding under $5" and get an answer built only from
our own boards, with links to each board, model page and upstream source.

## How it works

| Piece | File | What it does |
|---|---|---|
| Ask index | `pipeline/ask-index.js` → `/api/v1/ask-index.json` | Written by the nightly build from `data/leaderboard.json`: every board's rows (rank, score, 95% interval, tier, price), models, frameworks, source dates. ~490 KB, ~80 KB gzipped with all 358 models. |
| Answer engine | `js/ask-engine.js` | Reads a question with fixed word lists (18 boards, model and brand names, price cap, images, context size, tool calling), then fills sentences from the index. Same file runs in the browser and in Node. |
| Page | `pipeline/ask-page.js` → `/ask.html`, `js/ask.js` | Answers in the browser. No server call, no model call. The question lives in the URL fragment (`#q=`), which is never sent to a server, so it never reaches an access log. |
| Bubble | `js/ask-bubble.js` on every page but /ask.html | A corner "Ask which model" button that opens a chat panel. Loads the engine and index only when first opened; steps aside while it would cover the homepage hero; Escape closes; nothing saved. |
| Endpoint (live since Dec 25, 2026, service alb-api) | `server/ask-server.js` | `GET/POST /api/v1/ask` for API users, bots and the planned MCP server. Rate limits, no question storage, optional language-model step with a monthly cap. |

### Why no language model writes the answer

A chatbot that writes free text will, sooner or later, name a model we don't
track or a score we never published. On a site whose whole value is "measured,
sourced, honest about uncertainty", one invented number costs more than the
feature earns. So:

* Every model name, number and link in an answer is copied from the index.
  `test/ask.test.js` checks every link and every quoted price against it.
* Uncertainty is stated from the data: when other models sit inside the
  leader's 95% interval, the answer says the data can't separate them.
* Places are on our own board ("#5 of 128"), the numbers the board pages
  show, never Arena's full-board rank, which counts models we don't list.
* Open-weight questions filter to open-weight models (catalog flag, licence
  from the Hugging Face model card when known).
* What we don't measure is said, not guessed: speed, hardware needs for
  self-hosting, privacy terms, per-language quality.
* Off-topic questions get a one-line "I only answer about AI models".
  Questions containing keys, emails or phone numbers are refused and never
  echoed.

The optional language-model step in `server/ask-server.js` is only a *reader*:
when the word lists can't tell what a question is about, a small model maps it
to a board id, filters and model ids from fixed lists, as JSON. Anything not on
those lists is dropped, and the engine writes the answer as usual.

## Cost

| Version | Per question | Per month at ~400-800 visitors/week |
|---|---|---|
| Browser Ask page (this PR) | $0 | $0 (static files on the existing server) |
| `/api/v1/ask` endpoint | $0 | $0 (one small Node process on the existing server, no dependencies) |
| + language-model reader, cheap model (GLM 5.3 Flash, the instruction-following budget pick, $0.04/$0.18 per 1M) | ~$0.00006 | ~$0.01-0.02 |
| + reader on a mid-tier model (Gemini Helium, $1.5/$7.5 per 1M) | ~$0.002 | ~$0.20-0.80 |

Assumptions: 10-20% of ~1,700-3,500 monthly visitors ask about 2 questions
(350-1,400 questions), and about a quarter need the reader. The reader prompt
is ~1,100 tokens in, ~60 out. Prices are from our own ask index (OpenRouter
catalog). The endpoint stops the reader for the month at
`ALB_ASK_MONTHLY_CAP_USD` (default $5).

## Limits and privacy (endpoint)

* 10 questions a minute and 100 a day per connection, 5,000 a day in total;
  questions over 400 characters refused.
* Connections are keyed by an HMAC with a random per-process salt, held in
  memory only. Questions are never written to disk or logs; the only state
  is monthly counts (`answers`, `by_intent`, reader calls and spend).
* `/api/v1/ask/health` shows those counts, never questions.

## How it fits the routing API and the MCP server

`ALBAsk.recommend(index, {task, maxPrice, images, tools, minCtx, provider})`
is the structured core: strongest, value, middle-ground and budget picks on one
board after filters. The paid routing API is that function behind a key with
higher limits; the MCP server exposes two tools, `ask` (plain question →
answer with sources) and `recommend` (structured), both calling this file. One
engine, three doors, the same answer everywhere.

## Money

* The free Ask page is the reason to come back and to link to us; it is
  where "which model is best for X" gets answered with sources.
* Paid: the keyed `/api/v1/ask` + `recommend` + MCP tools as part of the
  planned Developer tier, for teams that want the answer inside their own
  tools and agents.
* A clearly marked sponsor or affiliate box may sit *below* an answer (as the
  Railway box does today), never inside it, and never on a question it would
  bias. The conflicts page already promises no paid placement in rankings;
  the Ask box keeps that promise.

## Rollout

1. This PR: `/ask.html`, `/api/v1/ask-index.json`, a link from "Which model?".
   Static files only; deploys like any other PR.
2. Later, on a yes: run `server/ask-server.js` under systemd, proxy
   `/api/v1/ask` to it from nginx, then the MCP server on the same engine.
3. Later, on a yes and only if counts show many low-confidence questions:
   turn on the reader with a $5 monthly cap.

Sample answers: `docs/ask-sample-transcript.md`
(`node pipeline/build.js && node scripts/ask-transcript.js`).
