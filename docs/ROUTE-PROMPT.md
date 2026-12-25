# Prompt router: `POST /api/v1/route-prompt` and MCP `route_prompt`

An agent sends the prompt it is about to run (or just its first part) and its
limits. It gets back the task type, the best-value model and two
alternatives, each with an estimated cost for this call.

- Code: `server/route-prompt.js`, mounted in `server/ask-server.js` and `server/mcp.js`
- Classifier: the router library's rules (`sdk/js/alb-router.mjs` `classify`), about a millisecond, **no model call, $0**
- Labels: `coding, agentic, math, reasoning, writing, creative, long_document, extraction, legal, medicine, chat`, the same labels the library, the task boards and the Gauntlet use, so cost per successful task slots in after the first paid Gauntlet run
- Limits: same as `/api/v1/ask` (shared per-connection limit without a key; the key's own limit with one)
- Privacy: the prompt is labelled in memory and dropped; never logged, stored or echoed. Only the first 8,000 characters are read; send `in_tokens` for the full size
- Tests: `npm run test:route` (11 checks, no network)
- Deploy: `deploy/nginx-route-prompt.conf` (nginx location with a 48k body limit) and a restart of `alb-api.service`

## Request

```json
POST /api/v1/route-prompt
{ "prompt": "Fix this bug: Traceback ...", "max_cost_per_call": 0.02, "min_quality": 0.9,
  "out_tokens": 800, "cached_tokens": 0, "needs_tools": false, "needs_json": false,
  "needs_vision": false, "prefer": "cheapest" }
```

All fields but `prompt` are optional. `label` replaces the classifier.
`difficulty` (easy, medium, hard) overrides the classifier's guess, which sets
the default quality floor (0.6, 0.9, 1.0 of the board leader). GET works with `label` and the
limits as query parameters, but refuses `prompt` (400 `prompt_in_url`): a
prompt in the address would land in web server logs.

## Response (trimmed)

```json
{ "label": "coding", "board": "coding",
  "intuition": { "confidence": 0.95, "difficulty": "medium", "signals": ["code or stack trace"], "method": "rules, no model call" },
  "pick": { "id": "...", "est_cost_per_call_usd": 0.0012, "input_per_mtok": 1, "output_per_mtok": 4, "cache_read_per_mtok": 0.1 },
  "quality_vs_leader": 0.94, "alternatives": [ ... ],
  "cost_per_success_usd": null, "cost_per_success_note": "...",
  "data_as_of": "...", "prices_checked_at": "..." }
```

Pin the pick for the rest of a conversation: switching models mid-way throws
away prompt-cache savings.
