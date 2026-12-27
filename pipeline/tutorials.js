// Hands-on tutorials that use the free AgentLeaderboards API. Each tutorial page
// ships with a ready-to-import file, generated from the same source the page
// shows, so the code on the page and the download never drift apart.

const fs = require('fs');
const path = require('path');
const { layout, breadcrumbLd, esc, usd, day } = require('./templates');

const SITE = 'https://agentleaderboards.com';
const CODE = fs.readFileSync(path.join(__dirname, 'tutorials', 'n8n-price-drop-alert.code.js'), 'utf8');

/** The n8n workflow: daily schedule -> fetch models.json -> compare -> Slack. */
function n8nWorkflow() {
  const nodes = [
    { id: 'b1f1a0de-0001-4c1e-9a11-a1b2c3d4e501', name: 'Every day at 7am', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [0, 0],
      parameters: { rule: { interval: [{ field: 'days', triggerAtHour: 7 }] } } },
    { id: 'b1f1a0de-0002-4c1e-9a11-a1b2c3d4e502', name: 'Get model prices', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [240, 0],
      parameters: { url: `${SITE}/api/v1/models.json`, options: {} } },
    { id: 'b1f1a0de-0003-4c1e-9a11-a1b2c3d4e503', name: 'Find models that dropped under budget', type: 'n8n-nodes-base.code', typeVersion: 2, position: [480, 0],
      parameters: { jsCode: CODE } },
    { id: 'b1f1a0de-0004-4c1e-9a11-a1b2c3d4e504', name: 'Post to Slack', type: 'n8n-nodes-base.slack', typeVersion: 2.3, position: [720, 0],
      parameters: { select: 'channel', channelId: { __rl: true, value: '#model-prices', mode: 'name' }, text: '={{ $json.text }}', otherOptions: {} } },
  ];
  const connections = {};
  for (let i = 0; i < nodes.length - 1; i++) connections[nodes[i].name] = { main: [[{ node: nodes[i + 1].name, type: 'main', index: 0 }]] };
  return { name: 'AgentLeaderboards: Slack alert when a model drops under my budget', nodes, connections,
    settings: { executionOrder: 'v1' }, pinData: {}, meta: { source: `${SITE}/tutorials/n8n-price-drop-alert.html` } };
}

function n8nPage(d) {
  const tools = d.models.filter(m => m.tool_calling && m.price_blended_per_mtok != null);
  const under2 = tools.filter(m => m.price_blended_per_mtok <= 2).length;
  const body = `
<header class="hero"><div class="wrap">
<h1>Get a Slack alert when an AI model drops under your budget, with n8n</h1>
<p class="answer">Build a four-node n8n workflow that checks AgentLeaderboards' free price feed every morning, compares it with yesterday, and posts to Slack only when a model you could use falls under your budget. About 10 minutes, no API key.</p>
<p class="stamp">Written <b>2026-12-23</b> · data as of ${esc(day(d.generated_at))}</p>
</div></header>
<div class="wrap">
<section><h2>Why bother</h2>
<p class="sub">Model prices move often. Today ${tools.length} tool-calling models on our board have a price, and ${under2} of them cost $2.00 or less per million blended tokens. A price cut can make a stronger model affordable for your agent overnight, and nobody checks a pricing page every day. This workflow checks for you and stays quiet when nothing changed.</p></section>

<section><h2>What you need</h2><div class="card"><ul style="padding-left:18px">
<li>n8n, on n8n Cloud or self-hosted.</li>
<li>A Slack workspace where you can add the n8n app, and a channel for the alerts (the workflow uses <code>#model-prices</code>).</li>
<li>Nothing from us: the price feed at <code>${SITE}/api/v1/models.json</code> is free, needs no key and refreshes daily.</li>
</ul></div></section>

<section><h2>1. Import the workflow</h2>
<p class="sub">Download <a href="/tutorials/n8n-price-drop-alert.json" download>n8n-price-drop-alert.json</a>. In n8n, create a new workflow, open the menu at the top right and choose <b>Import from File</b>. You get four nodes:</p>
<div class="card"><ol style="padding-left:18px">
<li><b>Every day at 7am</b>: a Schedule Trigger.</li>
<li><b>Get model prices</b>: an HTTP Request that GETs <code>/api/v1/models.json</code>.</li>
<li><b>Find models that dropped under budget</b>: a Code node (below) that compares today with yesterday.</li>
<li><b>Post to Slack</b>: sends the message the Code node wrote.</li>
</ol></div></section>

<section><h2>2. Set your budget</h2>
<p class="sub">Open the Code node and change the settings at the top. <code>BUDGET</code> is the blended price per million tokens, which weights input 3:1 against output, the same number our <a href="/router.html">model picker</a> shows. Leave <code>WATCH</code> empty to watch every model, or list the ids you care about.</p>
<pre><code>${esc(CODE)}</code></pre>
<p class="sub">How it remembers yesterday: <code>$getWorkflowStaticData('global')</code> is a small store n8n keeps with the workflow. The node saves today's prices there and reads them back tomorrow. An alert fires only when a model was above your budget yesterday and is at or under it today, so you hear about each drop once.</p></section>

<section><h2>3. Connect Slack</h2>
<p class="sub">Open <b>Post to Slack</b>, create a Slack credential (OAuth2 is the quickest), and pick your channel. The message text is already set to <code>{{ $json.text }}</code>.</p></section>

<section><h2>4. Test it, then turn it on</h2>
<p class="sub">n8n only saves that store during runs of an <b>active</b> workflow, so a manual test run always looks like day one and sends nothing. To see a sample alert, set <code>TEST_MODE = true</code>, click <b>Test workflow</b>, check Slack, then set it back to <code>false</code>. Finally switch the workflow to <b>Active</b>. The first scheduled run only remembers prices; alerts start from the second day.</p>
<div class="card note"><b>A sample message</b><br><code>📉 2 models dropped under your $2.00 budget: • Model A (Provider): $3.00 → $1.50 per 1M tokens …</code></div></section>

<section><h2>Make it yours</h2><div class="card"><ul style="padding-left:18px">
<li><b>Email instead of Slack:</b> swap the last node for Gmail or Send Email and use the same <code>{{ $json.text }}</code>.</li>
<li><b>Only strong models:</b> fetch <code>/api/v1/route/coding.json</code> instead, which ranks models for coding, and keep only the top 10 before comparing prices.</li>
<li><b>Price rises too:</b> add a second filter for models that went above your budget, so a cheap default doesn't get expensive without you noticing.</li>
</ul></div></section>

<section><h2>About the data</h2><div class="card">Prices come from OpenRouter's public model catalog and refresh once a day; every field is documented on our <a href="/api.html">API page</a>. Free for any use with a visible link back. See <a href="/methodology.html">methodology</a>.</div></section>
</div>`;
  return layout('Slack alert when an AI model drops under your budget (n8n tutorial) — Agent Leaderboards',
    'Step-by-step n8n workflow: check AI model prices daily from the free AgentLeaderboards API, compare with yesterday, and post to Slack when a model drops under your budget. Import file included.',
    'api', body, d, 'tutorials/n8n-price-drop-alert.html',
    breadcrumbLd([['AgentLeaderboards', ''], ['Tutorials', 'tutorials/'], ['n8n price-drop alert', 'tutorials/n8n-price-drop-alert.html']]));
}

function indexPage(d) {
  const body = `
<header class="hero"><div class="wrap"><h1>Tutorials</h1>
<p class="sub">Hands-on builds that use the free AgentLeaderboards API. Each one comes with a file you can import.</p></div></header>
<div class="wrap"><section><div class="card"><ul style="padding-left:18px">
<li><a href="/tutorials/n8n-price-drop-alert.html">Get a Slack alert when an AI model drops under your budget, with n8n</a></li>
</ul></div></section></div>`;
  return layout('Tutorials — Agent Leaderboards', 'Hands-on tutorials for building with the free AgentLeaderboards model data API.', 'api', body, d, 'tutorials/');
}

/** Writes the tutorial pages and import files; returns sitemap paths. */
function buildTutorials(d, write) {
  write('tutorials/n8n-price-drop-alert.json', JSON.stringify(n8nWorkflow(), null, 2));
  write('tutorials/n8n-price-drop-alert.html', n8nPage(d));
  write('tutorials/index.html', indexPage(d));
  return ['tutorials/', 'tutorials/n8n-price-drop-alert.html'];
}

module.exports = { buildTutorials, n8nWorkflow };
