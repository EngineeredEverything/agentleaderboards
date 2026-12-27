// /local-router.html: the router library (sdk/) as a page people can find,
// share and start from in under a minute. Until now every "router library"
// link pointed at a raw README file.
//
// The library runs in the user's own app: it downloads our public rankings and
// prices (api/v1/route/all.json) and picks a model with local rules, so the
// prompt never leaves their machine. Pure generation, no network.

'use strict';

const SITE = 'https://agentleaderboards.com';
const LABELS = ['coding', 'agentic', 'math', 'reasoning', 'writing', 'creative', 'long_document', 'extraction', 'legal', 'medicine', 'chat'];

const FAQ = [
  ['Is it free?', 'Yes. The library is a single file you download, and the rankings it reads are free to use with a link back. There is no account, key or sign-up.'],
  ['Does my prompt get sent anywhere?', 'No. The library labels the prompt with rules on your machine and only downloads our public rankings and prices. It never calls a model and never sends us your prompt.'],
  ['How does it pick a model?', 'It labels the request (coding, math, writing and so on), reads that task board, and returns the cheapest model whose measured strength meets your quality floor and cost limit, plus fallbacks. You can pass the label yourself instead of the prompt.'],
  ['How fresh are the prices?', 'Prices are checked against the OpenRouter catalog every 15 minutes, and rankings are rebuilt daily. The library caches the download and refreshes it when it is older than its max age.'],
  ['Does it work with LiteLLM or OpenRouter?', 'Yes. The command line can export LiteLLM complexity tiers or an OpenRouter models array for a task, and the pick is an ordinary model id you can pass to any client.'],
  ['What if I would rather not run code?', 'Use the hosted router (POST /api/v1/route-prompt) or the MCP server, which make the same pick. The hosted router reads the prompt only to pick a model, then drops it.'],
];

function page(d, t) {
  const esc = t.esc;
  const faqLd = t.ldScript({
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  });
  const appLd = t.ldScript({
    '@context': 'https://schema.org', '@type': 'SoftwareSourceCode',
    name: 'Agent Leaderboards router library', programmingLanguage: ['Python', 'JavaScript'],
    description: 'Picks the best-value AI model for each request inside your app, from public rankings and live prices. Prompts never leave your machine.',
    url: `${SITE}/local-router.html`, isAccessibleForFree: true,
  });
  const body = `
<header class="hero"><div class="wrap">
<h1>Pick the right AI model inside your app. Your prompts never leave it.</h1>
<p class="answer">A free router library for Python and JavaScript. It reads today's rankings of ${esc(String(d.counts.models))} models and their live prices, then picks the cheapest model that's good enough for each request, with fallbacks. One file, no key, no sign-up, and it never sends your prompt anywhere.</p>
</div></header>
<div class="wrap">
<section><h2>Start in a minute</h2>
<div class="card"><h3 style="margin-top:0">Python 3.9+ (standard library only)</h3>
<pre><code>curl -O ${SITE}/sdk/python/alb_router.py</code></pre>
<pre><code>from alb_router import Router
r = Router()
pick = r.choose("Fix this KeyError in my parser", max_cost_per_call=0.02, min_quality=0.9)
print(pick.model, pick.fallbacks, pick.reason)</code></pre></div>
<div class="card"><h3 style="margin-top:0">JavaScript (Node 18+, Deno, browsers)</h3>
<pre><code>curl -O ${SITE}/sdk/js/alb-router.mjs</code></pre>
<pre><code>import { Router } from "./alb-router.mjs";
const r = new Router();
const pick = await r.choose({ prompt, maxCostPerCall: 0.02, minQuality: 0.9 });</code></pre></div>
<div class="card"><h3 style="margin-top:0">Command line</h3>
<pre><code>python3 alb_router.py "Write a poem about the tide" --max-cost 0.01
python3 alb_router.py --export litellm --label coding      # LiteLLM tiers
python3 alb_router.py --export openrouter --label coding   # OpenRouter models array</code></pre></div>
</section>
<section><h2>What it does</h2><div class="card"><ul style="padding-left:18px">
<li><b>Labels the request on your machine</b> as one of: ${LABELS.map(l => `<code>${l}</code>`).join(', ')}. Or pass <code>label=</code> yourself and skip the prompt entirely.</li>
<li><b>Reads that task board</b> from <a href="/api/v1/route/all.json">/api/v1/route/all.json</a> (cached, ETag-aware) and returns the cheapest model that meets your quality floor and cost per call, plus fallbacks.</li>
<li><b>Keeps one model per conversation</b> when you pass <code>session=</code>, so prompt-cache savings aren't lost.</li>
<li><b>Limits:</b> <code>allow</code>, <code>deny</code> and <code>providers</code> lists, tool calling, JSON mode, vision, and cached-token pricing.</li>
<li><b>Says when data is old:</b> <code>snapshot.stale</code> is true when the rankings are over two days old.</li>
</ul></div></section>
<section><h2>Three ways to get the same pick</h2><div class="tablewrap"><table><thead><tr><th>Way</th><th class="wide">Best for</th><th>Your prompt</th></tr></thead><tbody>
<tr><td><b>Router library</b> (this page)</td><td class="wide">Apps and agents you run yourself</td><td>Stays on your machine</td></tr>
<tr><td><a href="/api.html#route-prompt">Hosted router</a></td><td class="wide">No code to install: one POST</td><td>Read to pick, then dropped</td></tr>
<tr><td><a href="/mcp.html">MCP server</a></td><td class="wide">Claude, Cursor, VS Code and other AI assistants</td><td>Read to pick, then dropped</td></tr>
</tbody></table></div></section>
<section><h2>Questions</h2>
${FAQ.map(([q, a]) => `<div class="card"><h3 style="margin-top:0">${esc(q)}</h3><p>${esc(a)}</p></div>`).join('\n')}
</section>
<section><div class="card note">Full reference: <a href="/sdk/README.md">README</a> · rankings and method: <a href="/methodology.html">methodology</a>.</div></section>
</div>`;
  return t.layout('Free local LLM router: pick the best model in your app, prompts stay on your machine — Agent Leaderboards',
    'Free Python and JavaScript router library: picks the cheapest AI model that is good enough for each request from live rankings and prices. One file, no key, prompts never leave your machine.',
    'api', body, d, 'local-router.html', faqLd + '\n' + appLd);
}

function build(d, write, t) {
  write('local-router.html', page(d, t));
  return ['local-router.html'];
}

module.exports = { build, FAQ };
