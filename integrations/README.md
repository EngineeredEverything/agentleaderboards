# Add-ons for agent harnesses

All of them reuse the same pieces: the `choose-ai-model` skill (local routing with
the router library: prompts never leave the machine) and the free read-only MCP
server at https://agentleaderboards.com/mcp. Publishing any of these is a public
step and waits for the owner's yes.

| Folder | For | How it's published |
|---|---|---|
| `agent-skill/SKILL.md` | OpenClaw (ClawHub), Hermes, Claude Code, any SKILL.md client | ClawHub: `clawhub login` (GitHub) then `clawhub skill publish integrations/agent-skill`. Hermes: served from the site, `hermes skills install well-known:https://agentleaderboards.com/.well-known/skills/choose-ai-model` (no registry). |
| `agent-plugin/` | Agent Plugins 1.x clients: VS Code / GitHub Copilot, Grok Build (ex-Cursor), Codex, Kiro; entry point for Hermes' plugin catalog | Copilot: awesome-copilot marketplace PR. Grok Build: marketplace publish form (manual review, open source). Hermes: PR adding `plugin-catalog/agentleaderboards.yaml` to NousResearch/hermes-agent. |
| `claude-plugin/` + `/.claude-plugin/marketplace.json` | Claude Code | Anyone can add it now while the repo is public: `/plugin marketplace add EngineeredEverything/agentleaderboards`, then `/plugin install agentleaderboards@agentleaderboards`. Official directory: claude.ai/directory/manage (needs a support email). |

The MCP server is already in the official MCP Registry (`com.agentleaderboards/agentleaderboards`),
which GitHub's MCP registry and Glama read from.
