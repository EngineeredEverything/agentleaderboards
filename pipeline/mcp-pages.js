// Remote MCP server: the docs page, the discovery text and the privacy page.
// The MCP discovery text is off until config.mcpServer is true, so the site
// never points agents at /mcp before nginx sends it to the API process
// (server/mcp.js inside server/ask-server.js). The privacy page is always on:
// connector directories ask for one, and the site had none.

'use strict';
const config = require('./config');

const SITE = 'https://agentleaderboards.com';
const URL_ = `${SITE}/mcp`;
const LIVE = config.mcpServer === true;
const TOOLS = [
  ['route_prompt', 'Send the prompt you are about to run and your limits; get its task type, the best-value model and two alternatives. Labelled by rules, no model call, not stored.'],
  ['choose_model', 'Rank models for one task under your price, strength, tool-calling and open-weight limits.'],
  ['get_model', 'One model\'s prices, context, tool calling and its rank on every board.'],
  ['compare_models', 'Two models side by side on every board they share.'],
  ['list_tasks', 'The task boards, what each measures, and today\'s leader and best-value pick.'],
  ['recent_changes', 'New models, dropped models and price changes from the last few days, caught by a check every 15 minutes.'],
  ['agent_results', 'Whole agents (tool + model) ranked by tasks solved, with cost per solved task: filter by agent, model, score or cost.'],
  ['ask', 'A plain-language question ("best model for coding under $5"), answered only from our data, with sources.'],
];

function mcpPage(d, t) {
  const esc = t.esc;
  const body = `
<header class="hero"><div class="wrap">
<h1>Use AgentLeaderboards inside your AI assistant</h1>
<p class="answer">Add our MCP server and Claude, ChatGPT, Cursor or your own agent can pick a model for a task and budget from today's rankings, look up a model, or compare two, and cite where the numbers came from. Free, read-only, no sign-in.</p>
<p class="stamp">Server URL <b>${URL_}</b></p>
</div></header>
<div class="wrap">
<section><h2>Connect</h2><div class="card"><ul style="padding-left:18px">
<li><b>Claude (web or desktop):</b> Settings → Connectors → Add custom connector, and paste <code>${URL_}</code>.</li>
<li><b>Claude Code:</b> <code>claude mcp add --transport http agentleaderboards ${URL_}</code></li>
<li><b>Cursor:</b> add to <code>~/.cursor/mcp.json</code>: <code>{"mcpServers": {"agentleaderboards": {"url": "${URL_}"}}}</code></li>
<li><b>VS Code:</b> add to <code>.vscode/mcp.json</code>: <code>{"servers": {"agentleaderboards": {"type": "http", "url": "${URL_}"}}}</code></li>
<li><b>Hermes Agent:</b> in <code>~/.hermes/config.yaml</code>: <code>mcp_servers:</code> → <code>agentleaderboards:</code> → <code>url: ${URL_}</code></li>
<li><b>Windsurf:</b> in its MCP config: <code>{"mcpServers": {"agentleaderboards": {"serverUrl": "${URL_}"}}}</code></li>
<li><b>Open WebUI, Goose, Cline and others:</b> add a remote MCP server (Streamable HTTP) with the URL above. Open WebUI can also use the <a href="/api/v1/openapi.json">OpenAPI spec</a> as a tool server.</li>
<li><b>Anything else:</b> any MCP client that supports remote servers over Streamable HTTP. The server is stateless and answers JSON.</li>
</ul></div></section>
<section><h2>Or add it as a skill</h2><div class="card"><p>The <code>choose-ai-model</code> skill teaches your agent to pick a model with the free <a href="/local-router.html">router library</a>, which runs on your machine, so prompts never leave it.</p><ul style="padding-left:18px">
<li><b>Hermes Agent:</b> <code>hermes skills install well-known:${SITE}/.well-known/skills/choose-ai-model</code></li>
<li><b>Any agent that reads SKILL.md</b> (OpenClaw, Claude Code and others): save <a href="/.well-known/skills/choose-ai-model/SKILL.md">SKILL.md</a> into its skills folder as <code>choose-ai-model/SKILL.md</code>.</li>
</ul></div></section>
<section><h2>Tools</h2><div class="tablewrap"><table><thead><tr><th>Tool</th><th class="wide">What it does</th></tr></thead><tbody>
${TOOLS.map(([n, w]) => `<tr><td><code>${n}</code></td><td class="wide">${esc(w)}</td></tr>`).join('\n')}
</tbody></table></div>
<p class="sub">Every tool only reads: nothing is booked, sent or changed. Each answer includes the data date and links to the board it came from.</p></section>
<section><h2>Limits and keys</h2><div class="card">Without a key each connection gets ${'10'} tool calls a minute and ${'100'} a day. With a free key (one request, no account: see <a href="/api.html#keys">API keys</a>) your client sends <code>Authorization: Bearer &lt;key&gt;</code> and gets the key's higher limits.</div></section>
<section><h2>What we keep</h2><div class="card">No questions, prompts or tool arguments are stored. Every answer comes from our data. The <code>ask</code> tool may send a question our rules can't place to a language model to reword it; no other tool does. See the <a href="/privacy.html">privacy page</a>.</div></section>
<section><h2>Support</h2><div class="card">Problems or ideas: <a href="mailto:hi@agentleaderboards.com">hi@agentleaderboards.com</a>. Data and method: <a href="/methodology.html">methodology</a>.</div></section>
</div>`;
  return t.layout('MCP server: model choice inside your AI assistant — Agent Leaderboards',
    'Free, read-only MCP server: let Claude, ChatGPT, Cursor or your agent choose an AI model for a task and budget from live AgentLeaderboards rankings.',
    'api', body, d, 'mcp.html');
}

function privacyPage(d, t) {
  const llm = config.askLlmStep === true;
  const body = `
<header class="hero"><div class="wrap"><h1>Privacy</h1>
<p class="sub">What AgentLeaderboards keeps, for how long, and who else is in the path. Checked against the server on Dec 25, 2026. Last changed ${t.day(d.generated_at)}.</p></div></header>
<div class="wrap"><section><div class="card">
<h2 style="margin-top:0">The short version</h2>
<ul>
<li>We read a prompt or question only to answer it. We don't store it, log it, train on it or sell it.</li>
<li>We keep standard web server logs for 14 days, without the part of an address after the <code>?</code>.</li>
<li>No accounts, no ad trackers, no analytics scripts.</li>
<li>Most private: run the free <a href="/local-router.html">router library</a> in your own app. It downloads our public rankings and picks the model on your machine, so your prompt never leaves it. The hosted router and MCP tools are there for convenience, and the MCP tool choose_model needs no prompt at all.</li>
</ul>
<h2>Prompts and questions</h2>
<p>The prompt router (<code>/api/v1/route-prompt</code>), the Ask API (<code>/api/v1/ask</code>) and the MCP server (<code>/mcp</code>) read what you send in memory, answer, and drop it. Our application doesn't write it to disk or to its logs; its logs hold start-up and error lines only, never request contents. Send prompts in the body of a POST request: the router refuses a prompt in the address, because addresses can end up in logs along the way.${llm ? ' When a question to the Ask API or the MCP tool <code>ask</code> falls outside what our rules can answer, we may send its text to OpenRouter, a model gateway, which passes it to a language model to reword it. We ask OpenRouter to use only model hosts that don\'t store it or train on it. The answer still comes only from our data. OpenRouter and the model\'s host handle the text under their own privacy policies. Prompts sent to the prompt router are never passed on.' : ''}</p>
<p>Questions typed into the Ask box on the site are answered in your browser. The question stays in the page address after the <code>#</code>, which browsers never send to a server.</p>
<h2>Web server logs</h2>
<p>For each request our web server records the time, the address it came from, the site, the path (without anything after the <code>?</code>), the status, the size, the referring page and the browser's identifier. We keep these for 14 days to run the site and block abuse, then they are deleted. An automatic ban tool reads them to block address scanners.</p>
<h2>API keys</h2>
<p>For a key we keep a one-way hash of it (never the key itself), the agent name you send, its tier, a few dates and call counts. No email, no address. Rate limits use a scrambled form of your address that lives only in memory and is gone when the service restarts. A key that is revoked or expires is deleted, with its claim code, 90 days later. See the <a href="/api-terms.html">API key terms</a>.</p>
<h2>Services in the path</h2>
<p>Requests pass through Cloudflare, which protects and speeds up the site and keeps its own request logs under its own policy. Our server is hosted on a rented machine. We don't sell or share data with anyone else, and no other service receives your requests${llm ? ', apart from OpenRouter as described above' : ''}.</p>
<h2>What we don't promise</h2>
<p>We describe what our systems do and check it, but no system is perfect. If we find something that doesn't match this page, we fix it and update this page.</p>
<h2>Links to other sites</h2>
<p>Model and provider links go to their own sites, which have their own policies. Links marked Affiliate are explained on the <a href="/conflicts.html">conflicts page</a>.</p>
<h2>Contact</h2>
<p><a href="mailto:hi@agentleaderboards.com">hi@agentleaderboards.com</a></p>
</div></section></div>`;
  return t.layout('Privacy — Agent Leaderboards', 'What AgentLeaderboards keeps: prompts are read in memory and dropped, web logs for 14 days without query strings, no trackers.', 'api', body, d, 'privacy.html');
}

/** api.html section, id="mcp". */
function apiSection() {
  if (!LIVE) return '';
  return `
<section id="mcp"><h2>MCP server</h2>
<p class="sub">The same data as tools for AI assistants and agents: <code>${URL_}</code> (Streamable HTTP, stateless, read-only, no sign-in). Tools: ${TOOLS.map(([n]) => `<code>${n}</code>`).join(', ')}. Setup for Claude, Cursor and VS Code on the <a href="/mcp.html">MCP page</a>.</p>
</section>`;
}

/** llms.txt section. */
function llmsSection() {
  if (!LIVE) return '';
  return `
## MCP server (remote, free, read-only)

URL: ${URL_} (Streamable HTTP, stateless, JSON replies, no sign-in). Tools: ${TOOLS.map(([n, w]) => `${n} (${w})`).join('; ')}. Setup: ${SITE}/mcp.html
`;
}

/** agent.json fields. */
function manifestPatch(m) {
  if (!LIVE) return m;
  return { ...m, mcp: { url: URL_, transport: 'streamable-http', auth: 'none (optional Bearer key raises limits)', tools: TOOLS.map(([n]) => n), docs: `${SITE}/mcp.html` } };
}

/** Writes the pages; returns sitemap paths. */
function build(d, write, t) {
  write('privacy.html', privacyPage(d, t));
  if (!LIVE) return ['privacy.html'];
  write('mcp.html', mcpPage(d, t));
  // Public key that proves to the official MCP Registry that we own the
  // com.agentleaderboards namespace (HTTP domain verification).
  write('.well-known/mcp-registry-auth', 'v=MCPv1; k=ed25519; p=baKkUWn1aVYPdtOUibGfNGfleDMxWz/QfJWmD0gis1c=\n');
  return ['privacy.html', 'mcp.html'];
}

function footerLink() { return LIVE ? ' · <a href="/mcp.html">MCP server</a>' : ''; }

module.exports = {
  footerLink, LIVE, URL: URL_, TOOLS, apiSection, llmsSection, manifestPatch, build };
