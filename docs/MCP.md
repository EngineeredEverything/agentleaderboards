# AgentLeaderboards MCP server

A free, read-only MCP server so AI assistants (Claude, Cursor, VS Code, any MCP
client) can pick a model for a task from our rankings while they work.

- Endpoint: `https://agentleaderboards.com/mcp` (Streamable HTTP, stateless, POST only)
- Code: `server/mcp.js`, mounted by `server/ask-server.js` at `/mcp`
- Docs page: `/mcp.html`, built by `pipeline/mcp-pages.js` when `config.mcpServer` is true
- Privacy page: `/privacy.html`, always built (directories ask for one)
- Registry entry draft: `mcp/server.json` (not published)
- Tests: `npm run test:mcp` (13 checks, no network); `npm run test:route` for route_prompt

## Tools

All six are read-only (`readOnlyHint: true`, `destructiveHint: false`), each
with a `title`, which the Claude directory requires.

| Tool | What it answers |
|---|---|
| `route_prompt` | Send a prompt (or its start) and limits; get its task type, the best-value model, two alternatives and cost per call. See ROUTE-PROMPT.md |
| `choose_model` | Best models for a task under a price cap, a strength floor, tool use or open weights |
| `get_model` | One model's ranks on every board, price and page link |
| `compare_models` | Two models side by side, board by board |
| `list_tasks` | The task boards and what each measures |
| `recent_changes` | New models, dropped models and price changes in the last N days (from `/api/v1/events.json`, also `/feed.xml`) |
| `agent_results` | Agents (tool + model) by tasks solved and cost per solve |
| `ask` | A plain-English question, answered by the same engine as the site's Ask box |

## Limits

Same as the API: 10 calls a minute and 100 a day per address without a key.
With a key (`Authorization: Bearer alb_...`) the key's own daily allowance
applies. A limit comes back as a tool error with the sign-up link, so the
assistant can tell its user.

## What we keep

Nothing from the tool arguments. The API process keeps per-key daily counts
and, for the Ask tool, a per-intent monthly counter, as it already does for
`/api/v1/ask`.

## Listing checklist (each step is public and waits for Clay's yes)

1. Deploy: nginx location (`deploy/nginx-mcp.conf`), `mcpServer: true`, restart alb-api.
2. Official MCP Registry: publish `mcp/server.json` with `mcp-publisher`. The
   name `com.agentleaderboards/*` needs domain proof: a DNS TXT record or a
   file at `https://agentleaderboards.com/.well-known/mcp-registry-auth`.
   Glama and other directories copy the registry.
3. Claude Connectors Directory: submission form; needs the privacy page URL,
   the docs URL (`/mcp.html`), a support contact and an icon.
4. Smithery and mcp.so: add the remote URL.
5. Awesome lists: `jaw9c/awesome-remote-mcp-servers` (remote servers only).
