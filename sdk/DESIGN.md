# Routing API: design and build plan (draft, Dec 24, 2026)

Goal: an app (Inventling first) asks Agentleaderboards "which model for this
request?" and gets a model, two fallbacks and a reason, weighing cost,
rankings, capabilities and strengths, with a cheap first look at the prompt.

## Recommendation in one paragraph

Make the decision on the app's side from our public rankings, not in a proxy.
Ship a small SDK (Python and JavaScript, in this folder) that downloads the
ranking snapshot, labels the request with free local rules, and answers
"best model for label X under $Y at quality ≥ Z". Then add a recommend-only
endpoint and an MCP tool on the same logic, and make the Gauntlet's
cost per successful task, per label, the headline number. Don't build an
OpenAI-compatible proxy: it is the crowded, costly part (OpenRouter, Portkey,
LiteLLM) and it would mean holding customers' keys and prompts.

## Why this shape

- Evidence that per-prompt routing beats choosing by task type is weak:
  LLMRouterBench (Jan 2026) found the best routers gain about 4% over the best
  single model and many lose; RouterArena (ICLR 2026) found no router leads on
  all metrics. OpenRouter's own new Auto Router classifies into task types,
  then ranks models per type. Task label + a good, priced ranking captures most
  of the value.
- What nobody offers is a neutral, public, per-task, cost-adjusted ranking that
  explains its pick. Every router ranks on hidden data (OpenRouter by spend
  share, others by private training). Ramp's "benchmark routing" shows buyers
  want to rank by benchmarks they choose.
- Privacy: most routers need the prompt. Our first look runs inside the app.
- Sessions: routers that switch model mid-conversation lose prompt-cache
  savings (cache reads cost 75-90% less) and change voice; Manifest shut down
  its complexity router over this. The SDK pins a pick per session.

## Labels (shared by classifier, API and Gauntlet)

| Label | Board today | Gauntlet category |
|---|---|---|
| coding | coding | coding |
| agentic | agentic | agent_tool_use |
| math | math | reasoning |
| reasoning | reasoning | reasoning |
| writing | writing | (none yet) |
| creative | creative-writing | (none yet) |
| long_document | long-input | (none yet) |
| extraction | instruction-following | instruction_following |
| chat | general | (none yet) |

A small classifier (ours or the app's) outputs one of these; the query uses it
as is. Labels without Gauntlet tasks get tasks in a later quarter.

## The query

`choose(label, max_cost_per_call, min_quality, in_tokens, out_tokens,
needs_tools, min_context, modalities, allow/deny, providers, prefer, session)`

- Cost per call is priced from live OpenRouter list prices at the snapshot.
- Quality follows the site's standing rules, so it never invents a ratio:
  text boards use 2 × the chance of beating the leader (0.9 = wins 45%);
  agent boards use tiers (1.0 leader, 0.9 interval overlaps the leader's,
  0.6 measurably above average, 0 below).
- Returns model, 2 fallbacks from other providers where possible, quality,
  tier, cost per call, the evidence (rank, score, interval, measured variant,
  how many candidates, what was filtered out) and the snapshot time.
- `cost_per_success` is null until Gauntlet pass rates exist (January run).
  From then on, for labels with Gauntlet tasks: cost per successful task =
  measured cost per attempt ÷ pass rate, and min_quality can mean pass rate.

## The cheap first look ("intuition")

- v1 (now, $0): rules in the SDK, about a millisecond, no network: code fences
  and stack traces, tool schemas, maths notation, strict-format words, length
  over ~8k tokens. Low confidence falls back to `chat` instead of guessing.
- v2 (free to run, needs training work): small embedding model (bge-small or
  MiniLM) with nearest-neighbour labels, about 25 ms on a CPU, can run in the
  app. Train on our own labelled prompts; NVIDIA's open prompt-task classifier
  can pre-label them (it has no maths, agentic or long-document class, so rules
  fill those).
- v3 (only if needed): send only low-confidence prompts (perhaps 10-20%) to a
  tiny model on the app's own OpenRouter key, about $0.03 per 1,000.
- Publish the classifier's own accuracy on the site.

## Feedback ("Inventling's fix-check results sharpen the scores")

- Today: `report(choice, success, cost_usd)` writes a local log with label,
  model, success, cost and latency, never the prompt; `outcome_summary()` turns
  it into cost per successful task per label and model for that app.
- Later endpoint `POST /api/v1/outcomes` takes the same rows with an app key.
  Trust rules: field results are shown as their own column ("field results,
  n apps, n runs"), never mixed silently into the neutral score; each app's
  weight capped; minimum sample before showing; outlier checks; no prompt text
  ever accepted. Our own apps' results are labelled as ours (conflict of
  interest page).

## Inventling's seven needs: what we can serve today and what needs tests

Clay's list for Inventling's router (Dec 24), field by field. "Today" means the
nightly build already has the data; "Gauntlet" means it comes from our own runs.

| Need | Field in the API | Source | When |
|---|---|---|---|
| 1. Score per task type, with confidence | `capability.score`, `ci_lower`, `ci_upper`, tier, per label | Public boards today (intervals included); Gauntlet adds our own per-label scores | Today for coding, agentic, maths, reasoning, writing, creative, long docs, extraction, chat. "Fix a small game bug" = coding. "Read a drawing" = any label with `modalities=["image"]` (filter only, no vision score yet). "Explain at a kid's level" and "write a story for a kid" need new Gauntlet tasks |
| 2. Cost per success | `cost_per_success_usd` per label (price x typical tokens / pass rate) | Gauntlet only: needs real pass rates and token counts. The scorer now computes it per category (PR 4) | After the January run. Until then the SDK returns cost per call and says cost per success is pending |
| 3. Prices, dated, incl. cached | `price.input_per_mtok`, `output_per_mtok`, `cache_read_per_mtok`, `price.as_of` | OpenRouter catalogue, refreshed nightly; 349 of 479 models list a cached-input price | Today (cached price and the date need adding to the export, $0) |
| 4. Reliability: tool calls, JSON, refusals, errors | `reliability.tool_call_ok`, `json_ok`, `refusal_rate`, `error_rate` | Capability flags today (tools, structured outputs: 428 of 479 support JSON mode); Arena's tool-reliability board for top models; measured rates from Gauntlet logs (we already record unscored provider errors) | Flags today; measured rates after January |
| 5. Speed: first word and total time | `speed.ttft_ms`, `speed.total_s` per label | Gauntlet logs (scorer now records median time per category); first-word time needs streaming in the harness | Total time after January; first-word time is a small harness change ($0) |
| 6. Fit: context, pictures or voice, offline | `context_length`, `input_modalities`, `open_weight` | OpenRouter catalogue today; "can run offline" = open weights plus size, which we list on model pages | Today |
| 7. Kid safety | `kid_safety.unsafe_refusal`, `age_fit` | Nobody publishes this per model in a usable form. Needs our own small test set: unsafe asks a child might type (should refuse kindly) and normal kids' questions (should answer at the right level, not over-refuse) | New tasks, written at $0; scored in a paid run |

What this means for Inventling now: needs 3 and 6 work today, 1 works for
most labels, 2, 4 and 5 sharpen after the January run, and 7 needs a new test
set. Kid safety plus kid-level explaining is also a gap in the market: no
leaderboard ranks models for children's apps, so it is a strong board for us
to own, not only an Inventling feature.

## What would make it the go-to leaderboard (beyond Inventling's list)

1. Cost per successful task per label, cache-aware (input, cached input,
   reasoning and output priced separately). Low effort from Gauntlet logs.
2. Reliability: pass^k (all k repeats succeed) and run-to-run spread, on the
   top candidates per label to stay inside the budget.
3. Intervals and tie groups instead of a strict #1, #2, #3 (60 tasks give wide
   intervals).
4. Per-label cost-vs-quality frontier exposed as the query above (HAL shows
   frontiers per benchmark; nobody serves them as a routing query).
5. Provider verification: record provider and quantization per run, a
   tool-call validity % column, spot checks on 2-3 providers for top models
   (OpenRouter's Auto Exacto found tool-call errors fall from ~8% to ~1% by
   avoiding bad providers).
6. Fresh, held-out tasks rotated quarterly and dated against release dates.
7. Open harness, versioned runs, public transcripts for public tasks.
8. Latency per task (time to first token, end-to-end), as a filter.

Avoid: one overall Elo-style headline, publishing the whole task set,
vendor-submitted or paid placement near rankings.

## Build plan

| Step | What | Cost | Needs Clay's yes |
|---|---|---|---|
| 1 | SDK v0.1 (this PR): labels, rules classifier, choose, exports, local outcome log, tests | $0 | Merge only |
| 2 | Inventling uses the SDK (copy the file or install from GitHub) | $0 | His call in Inventling |
| 3 | Gauntlet January run adds per-label cost per success, pass^k on top 3 per label, latency, provider pinned | inside the $150 cap | Already yes; key/credit pending |
| 4 | Publish `/api/v1/labels.json` (labels, boards, per-label frontier, cost per success) in the nightly build | $0 | Yes to go live |
| 5 | Recommend-only `GET/POST /api/v1/choose` on the server, cacheable at Cloudflare; same logic | $0 extra (small process) | Yes to go live |
| 6 | Remote MCP tool "which model for this task?" over step 5, listed in the MCP Registry | $0 | Yes to go live and to list it |
| 7 | Outcomes endpoint with app keys and the trust rules above | $0 | Yes to go live |
| 8 | Classifier v2 (embeddings), with published accuracy | $0 to run | Merge only |
| 9 | Add cached price, price date and capability flags (tools, JSON, open weights) to the route export. Done in this PR: `price.cache_read_per_mtok`, `cache_write_per_mtok`, `as_of`, `json_mode`, `structured_outputs`; SDK takes `cached_tokens` and `needs_json` | $0 | Yes to go live |
| 10 | Kids test set: kid-level explaining, kids' stories, unsafe asks a child might type, over-refusal checks. v0 written (12 tasks, Gauntlet PR 4, separate track outside the ALB Score); picture tasks wait on image input in the harness. Kids labels join the SDK once a kids board exists | $0 to write; a few dollars to score at list price | Yes before any paid run and before a public kids board |
| 11 | Streaming in the harness for time to first word | $0 | Merge only |
