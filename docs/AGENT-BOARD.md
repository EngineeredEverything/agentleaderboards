# Agent leaderboard

Ranks whole agents (tool + model + effort), not bare models. Live at `/agents.html`,
one page per agent at `/agent/<id>.html`, top ten on the homepage.

**Why it exists.** Many sites average model benchmarks into one score. We found none that keeps
published agent results together, dated, with the cost of a solved task. That is the job our name promises.

| Part | Where |
|---|---|
| Fetch + parsers | `pipeline/agent-sources.js`, run by `fetch.js` in the nightly refresh. One source by hand: `node pipeline/fetch.js agent_terminalbench` |
| Rank, picks, pages, data | `pipeline/agents.js` |
| Open data | `/api/v1/agent-results.json`, `.csv`, `/api/v1/schema/agent-result.json` |
| MCP tool | `agent_results` in `server/mcp.js` |
| Checks | `npm run test:agents` |

## Rules
- Never average or compare scores across benchmarks, or across versions of one benchmark.
- Derived numbers are only `cost_per_solve_usd` (run cost / tasks solved) and `frontier`. Both are labelled.
- A board's age is its newest result, not our fetch date. Active: 60 days. Slowing: 180. Then "Not updating".
- Terminal-Bench `metadata.date` is the model's release date. Use `created_at`.
- tau-bench submission files hold contact names and e-mails. The parser drops them; keep it so.
- Parsers throw on a changed page, and `fetch.js` keeps the last good snapshot. The visible sign is a board whose
  "retrieved" date stops moving, also `stale: true` in `/api/v1/status.json`.
- `/api/v1/agents.json` is the old site's retired endpoint. Leave it.

## Sources
Terminal-Bench (public page; no data licence stated, so we publish the figures with credit and a link),
SWE-bench Verified, tau-bench submissions (MIT), Open Agent Leaderboard (CDLA-Permissive-2.0).

## Next
- Add a benchmark: a parser, a `BOARDS` entry and a `finish()` block. Computer-use and web agents are the gap.
- Our own runs (PR #4, Gauntlet) would be the first numbers nobody else has.
