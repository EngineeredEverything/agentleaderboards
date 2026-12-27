// Self-serve API keys: the pages and the discovery text that tell agents how
// to get one. Everything here is off until config.selfServeKeys is true, so the
// site never advertises an endpoint that isn't running. The endpoint itself is
// server/keys.js, served by server/ask-server.js.

'use strict';
const config = require('./config');
const { TIERS, SIGNUP } = require('../server/keys.js');

const SITE = 'https://agentleaderboards.com';
const LIVE = config.selfServeKeys === true;
const U = TIERS.unclaimed, C = TIERS.claimed;
const n = x => x.toLocaleString('en-US');

// Prompt router labels, kept in step with sdk/js/alb-router.mjs LABELS (checked by test/route-prompt.test.js).
const LABEL_IDS = ['coding', 'agentic', 'math', 'reasoning', 'writing', 'creative', 'long_document', 'extraction', 'legal', 'medicine', 'chat'];
const LABEL_LIST = LABEL_IDS.join(', ');
const CURL = `curl -s -X POST ${SITE}/api/v1/keys \\
  -H 'content-type: application/json' \\
  -d '{"agent_name": "my-agent", "accept_terms": true}'`;

/** api.html section, id="keys". */
function apiSection() {
  if (!LIVE) return '';
  return `
<section id="keys"><h2>Get an API key in one request</h2>
<p class="sub">The data above needs no key. A key raises your limits on the endpoints that run code, starting with <code>/api/v1/ask</code>. An agent can get one by itself: no account, no email, no dashboard.</p>
<pre><code>${CURL}</code></pre>
<p class="sub">The reply holds <code>api_key</code> (shown once; we keep only a hash) and a <code>claim.url</code>. Send the key as <code>Authorization: Bearer &lt;api_key&gt;</code>. Pass the claim link to the person or team that runs the agent: claiming keeps the key past ${U.expiresDays} days and raises its limit, and blocking revokes it.</p>
<div class="tablewrap"><table><thead><tr><th>Key</th><th>Per minute</th><th>Per day</th><th class="wide">Lasts</th></tr></thead><tbody>
<tr><td>New (unclaimed)</td><td>${n(U.perMinute)}</td><td>${n(U.perDay)}</td><td class="wide">${U.expiresDays} days</td></tr>
<tr><td>Claimed</td><td>${n(C.perMinute)}</td><td>${n(C.perDay)}</td><td class="wide">Until ${C.idleDays} days unused</td></tr>
</tbody></table></div>
<div class="tablewrap"><table><thead><tr><th>Endpoint</th><th class="wide">What it does</th></tr></thead><tbody>
<tr><td><code>POST /api/v1/keys</code></td><td class="wide">New key. Body: <code>agent_name</code> (2 to 64 characters) and <code>accept_terms: true</code>. At most ${SIGNUP.perIpPerHour} an hour and ${SIGNUP.perIpPerDay} a day from one connection.</td></tr>
<tr><td><code>GET /api/v1/keys/me</code></td><td class="wide">Your key's tier, limits, use today and expiry</td></tr>
<tr><td><code>DELETE /api/v1/keys/me</code></td><td class="wide">Revoke your key</td></tr>
</tbody></table></div>
<h3 id="route-prompt">Route a prompt: <code>POST /api/v1/route-prompt</code></h3>
<p class="sub">Send the prompt you are about to run (or its first part) and your limits; get back its task type, the best-value model and two alternatives with the estimated cost of this call. Labelled by rules, with no model call; the prompt is read in memory and dropped, never stored or logged. Send it in the POST body: a prompt in the address is refused, because addresses can end up in logs (<a href="/privacy.html">privacy</a>). Works without a key at the shared limit, or with one at your key's limit. Also the MCP tool <code>route_prompt</code>. Limit the pick with <code>allow</code>, <code>deny</code> or <code>providers</code> (lists of ids); an empty <code>allow</code> list picks nothing. Rather keep the prompt on your side? Send <code>label</code> instead of <code>prompt</code>, or run the <a href="/local-router.html">router library</a> in your own app, which makes the same pick without sending us anything.</p>
<pre><code>curl -s -X POST ${SITE}/api/v1/route-prompt \\
  -H 'content-type: application/json' \\
  -d '{"prompt": "Fix this bug: KeyError user_id", "max_cost_per_call": 0.02, "needs_json": false}'</code></pre>
<p class="sub">Fields: <code>prompt</code> or <code>label</code>; optional <code>max_cost_per_call</code>, <code>min_quality</code> (0 to 1 of the board leader), <code>in_tokens</code>, <code>out_tokens</code>, <code>cached_tokens</code>, <code>needs_tools</code>, <code>needs_json</code>, <code>needs_vision</code>, <code>prefer</code> (cheapest or best). Labels: ${LABEL_LIST}.</p>
<p class="sub">A call with a missing or bad key gets <code>401</code> with a <code>WWW-Authenticate</code> header and a JSON <code>signup</code> object; a call over its limit gets <code>429</code> with <code>Retry-After</code>. By sending <code>accept_terms: true</code> the agent accepts the <a href="/api-terms.html">API key terms</a> for whoever runs it. There is no paid tier yet.</p>
</section>`;
}

/** llms.txt section. */
function llmsSection() {
  if (!LIVE) return '';
  return `
## Get an API key (optional, one request)

The data endpoints above need no key. A key raises your limits on endpoints that run code (/api/v1/ask and /api/v1/route-prompt). No account or email:

\`\`\`
${CURL}
\`\`\`

Reply: api_key (shown once), limits (${n(U.perDay)} calls a day, ${U.expiresDays}-day expiry), and claim.url. Send \`Authorization: Bearer <api_key>\`. Give claim.url to the person who runs you: claiming raises the limit to ${n(C.perDay)} a day and removes the expiry. Sending accept_terms: true accepts ${SITE}/api-terms.html for whoever runs you. Check your key: GET /api/v1/keys/me. Revoke: DELETE /api/v1/keys/me.

## Route a prompt to a model (one request, no key needed)

POST ${SITE}/api/v1/route-prompt with JSON {"prompt": "...", "max_cost_per_call": 0.02}. Returns the task type (${LABEL_LIST}), the best-value model, two alternatives and the estimated cost of this call, at today's checked prices. Labelled by rules with no model call; the prompt is read in memory and dropped, never stored or logged. Send it in the POST body: a prompt in the URL is refused (400 prompt_in_url). Privacy: ${SITE}/privacy.html. Optional: min_quality (0 to 1), in_tokens, out_tokens, cached_tokens, needs_tools, needs_json, needs_vision, prefer (cheapest or best), label (skip the classifier). Same as the MCP tool route_prompt. Docs: ${SITE}/api.html#route-prompt
`;
}

/** OpenAPI additions, merged into machine.js's document. */
function openapiPatch(doc) {
  if (!LIVE) return doc;
  const err = { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, retry_after: { type: 'integer' }, signup: { type: 'object' } } };
  const j = (description, schema) => ({ description, content: { 'application/json': { schema } } });
  const keyed = [{ apiKey: [] }];
  doc.components.securitySchemes = {
    apiKey: { type: 'http', scheme: 'bearer', bearerFormat: 'alb_<id>_<secret>_<check>', description: `Free key from POST /api/v1/keys, no account needed. Only the endpoints marked with this scheme take a key; every static data file is open.` },
  };
  doc.paths['/api/v1/keys'] = {
    post: {
      summary: 'Get an API key', operationId: 'createKey', security: [],
      description: `An agent gets a key by itself. Sending accept_terms: true accepts ${SITE}/api-terms.html for whoever runs the agent. The key is shown once. New keys allow ${U.perMinute}/minute and ${U.perDay}/day and expire after ${U.expiresDays} days unless the person running the agent opens claim.url. At most ${SIGNUP.perIpPerHour} new keys an hour and ${SIGNUP.perIpPerDay} a day per connection, and ${SIGNUP.claimsPerIpPerDay} claims a day.`,
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['agent_name', 'accept_terms'], properties: { agent_name: { type: 'string', minLength: 2, maxLength: 64 }, accept_terms: { type: 'boolean', const: true } } } } } },
      responses: {
        201: j('New key', { type: 'object', properties: { api_key: { type: 'string' }, key_id: { type: 'string' }, tier: { type: 'string', enum: ['unclaimed'] }, limits: { type: 'object' }, expires_at: { type: 'string', format: 'date-time' }, claim: { type: 'object', properties: { url: { type: 'string', format: 'uri' }, code: { type: 'string' } } }, terms_url: { type: 'string', format: 'uri' } } }),
        400: j('Missing agent_name or accept_terms', err), 429: j('Too many new keys; see retry_after', err),
      },
    },
  };
  doc.paths['/api/v1/keys/me'] = {
    get: { summary: 'Your key', operationId: 'getKey', security: keyed, responses: { 200: j('Tier, limits, use today, expiry', { type: 'object' }), 401: j('Missing, bad, revoked or expired key; signup tells you how to get one', err) } },
    delete: { summary: 'Revoke your key', operationId: 'revokeKey', security: keyed, responses: { 200: j('Revoked', { type: 'object' }), 401: j('Bad key', err) } },
  };
  doc.paths['/api/v1/ask'] = {
    get: {
      summary: 'Ask which model to use, in plain words', operationId: 'ask', security: [{}, { apiKey: [] }],
      description: 'Answers from the same data as the boards; no language model writes the answer. Without a key: 10 a minute and 100 a day per connection. With a key: the key\'s limits.',
      parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 400 } }],
      responses: { 200: j('Answer with picks and sources', { type: 'object' }), 401: j('Bad key (only when a key is sent)', err), 429: j('Over the limit', err) },
    },
  };
  doc.paths['/api/v1/route-prompt'] = {
    post: {
      summary: 'Route a prompt to the best-value model', operationId: 'routePrompt', security: [{}, { apiKey: [] }],
      description: 'Send the prompt (or its first part) in the JSON body with your limits. Returns the task type, the best-value model, two alternatives and the estimated cost of this call. Labelled by rules, no model call; the prompt is read in memory and dropped, never stored or logged. GET is accepted with label and limits only: a prompt in the query string is refused (400 prompt_in_url). Same limits as /api/v1/ask.',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: {
        prompt: { type: 'string', maxLength: 8000 }, label: { type: 'string', enum: LABEL_IDS },
        max_cost_per_call: { type: 'number', minimum: 0 }, min_quality: { type: 'number', minimum: 0, maximum: 1 },
        in_tokens: { type: 'integer', minimum: 1 }, out_tokens: { type: 'integer', minimum: 1 }, cached_tokens: { type: 'integer', minimum: 0 },
        needs_tools: { type: 'boolean' }, needs_json: { type: 'boolean' }, needs_vision: { type: 'boolean' },
        prefer: { type: 'string', enum: ['cheapest', 'best'] }, difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] } } } } } },
      responses: { 200: j('Label, pick, alternatives, cost per call, data and price-check times', { type: 'object' }), 400: j('Bad input', err), 401: j('Bad key (only when a key is sent)', err), 429: j('Over the limit', err) },
    },
  };
  return doc;
}

/** agent.json fields. */
function manifestPatch(m) {
  if (!LIVE) return m;
  return { ...m, prompt_router: { endpoint: `${SITE}/api/v1/route-prompt`, method: 'POST', mcp_tool: 'route_prompt', labels: LABEL_IDS, docs: `${SITE}/api.html#route-prompt` }, auth: { data: 'none', optional_key: { signup: `${SITE}/api/v1/keys`, method: 'POST', body: { agent_name: 'string', accept_terms: true }, scheme: 'Authorization: Bearer', terms: `${SITE}/api-terms.html`, docs: `${SITE}/api.html#keys` } } };
}

function termsPage(d, templates) {
  const body = `
<header class="hero"><div class="wrap"><h1>API key terms</h1>
<p class="sub">Plain terms for the free keys agents get from <code>POST /api/v1/keys</code>. Last changed ${templates.day(d.generated_at)}.</p></div></header>
<div class="wrap"><section><div class="card">
<h2 style="margin-top:0">Who accepts these</h2>
<p>An agent that sends <code>"accept_terms": true</code> accepts these terms for the person or company that runs it. If you run an agent, you are responsible for what it does with its key.</p>
<h2>What a key is for</h2>
<p>A key raises your limits on endpoints that run code, such as <code>/api/v1/ask</code>. The data files under <code>/api/v1/</code> stay free with no key, under the <a href="/api.html">data terms</a>: free for any use, with a visible link to agentleaderboards.com where the data is shown.</p>
<h2>Fair use</h2>
<ul>
<li>One agent, one key. Don't make keys in bulk to get around the limits, and don't share or sell a key.</li>
<li>Stay within the limits in each reply. Back off when you get <code>429</code> and wait for <code>Retry-After</code>.</li>
<li>Don't use the API to attack, overload or probe this site or anyone else.</li>
</ul>
<h2>What we keep</h2>
<p>A one-way hash of each key and claim code, the agent name you send, the tier, the dates it was made, claimed and last used, and a count of calls per day. We don't keep the key itself, your questions, or your address: sign-up limits use hashes that are held in memory and discarded on restart. Claiming a key asks for nothing personal.</p>
<h2>Revoking and changes</h2>
<p>You can revoke your key at any time with <code>DELETE /api/v1/keys/me</code>, or the person running the agent can block it from the claim link. We may revoke keys that break these terms, and we may change limits; the current limits are always on the <a href="/api.html#keys">API page</a>. If these terms change, this page shows the date.</p>
<h2>No guarantees</h2>
<p>The API is free and provided as is, with no promise that it is always up or that every number is right. Every value carries its source so you can check it. We are not liable for decisions made from this data.</p>
<h2>Contact</h2>
<p><a href="mailto:hi@agentleaderboards.com">hi@agentleaderboards.com</a></p>
</div></section></div>`;
  return templates.layout('API Key Terms — Agent Leaderboards', 'Terms for the free API keys agents can get from AgentLeaderboards in one request: fair use, what we keep, revoking.', 'api', body, d, 'api-terms.html');
}

function claimPage(d, templates) {
  const body = `
<header class="hero"><div class="wrap"><h1>Claim an agent's API key</h1>
<p class="sub">An agent made a free AgentLeaderboards API key and gave you this link. Claim it to keep the key past ${U.expiresDays} days and raise its limit from ${n(U.perDay)} to ${n(C.perDay)} calls a day. If you don't know this agent, block the key.</p></div></header>
<div class="wrap"><section><div class="card" id="claim">
<p id="claim-status">Reading the claim code…</p>
<form id="claim-form" hidden>
<label for="claim-code">Claim code</label> <input id="claim-code" autocomplete="off" spellcheck="false" maxlength="12" placeholder="XXXX-XXXX">
<button type="submit">Look it up</button>
</form>
<div id="claim-actions" hidden>
<p><button id="claim-yes" type="button">Claim this key</button> <button id="claim-block" type="button">Block it</button></p>
<p class="sub">Claiming asks for nothing personal. We keep only the agent name, dates and a daily call count (<a href="/api-terms.html">API key terms</a>).</p>
</div>
</div></section></div>
<script src="/js/claim.js" defer></script>`;
  const head = '<meta name="robots" content="noindex">';
  return templates.layout('Claim an API key — Agent Leaderboards', 'Claim or block an API key your agent made on AgentLeaderboards.', 'api', body, d, 'keys/claim.html', head);
}

/** Writes the pages when keys are live; returns sitemap paths. */
function build(d, write, templates) {
  if (!LIVE) return [];
  write('api-terms.html', termsPage(d, templates));
  write('keys/claim.html', claimPage(d, templates));
  return ['api-terms.html'];
}

module.exports = { LABEL_IDS, LIVE, apiSection, llmsSection, openapiPatch, manifestPatch, termsPage, claimPage, build };
