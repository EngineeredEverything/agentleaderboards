// /ask.html: plain-language questions answered in the browser by
// js/ask-engine.js from /api/v1/ask-index.json. No server call, no model call,
// and the question is kept in the URL fragment (#q=...), which browsers never
// send to a server, so it never reaches an access log.

const { layout, esc } = require('./templates');

const EXAMPLES = [
  'Best model for coding?',
  'Cheapest good model for agents',
  'Claude Fable 5.2 vs GPT-6.3 Astra for coding',
  'Best model that reads screenshots under $2',
  'Best open-weight model for coding',
  'Which agent frameworks are most used?',
];

const CSS = `
.askbox{display:flex;gap:10px;margin-top:18px;max-width:760px}
.askbox input{flex:1;min-width:0;padding:12px 14px;border-radius:8px;border:1px solid var(--border);background:var(--panel);color:var(--text);font:inherit}
.askbox input:focus{outline:2px solid var(--accent2);outline-offset:1px}
.askbox button{padding:0 18px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:var(--bg);font-weight:700;font:inherit;cursor:pointer}
.chips,.alb-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;max-width:760px}
.chips button,.alb-chips button{border:1px solid var(--border);background:var(--panel2);color:var(--text);border-radius:16px;padding:4px 12px;font-size:.88rem;cursor:pointer}
.chips button:hover,.alb-chips button:hover{border-color:var(--accent2)}
#ask-out{max-width:760px;margin-top:22px}
#ask-out .alb-readas{color:var(--muted);font-size:.88rem;margin-bottom:8px}
#ask-out .alb-readas b{color:var(--text);font-weight:600}
#ask-out p{margin:0 0 10px}
#ask-out details{margin-top:12px;color:var(--muted);font-size:.88rem}
#ask-out details li{margin:4px 0 0 18px}
#ask-out .alb-guess{color:var(--accent)}
.askfoot{color:var(--muted);font-size:.85rem;max-width:760px;margin-top:26px}
`;

function askPage(data) {
  const chips = EXAMPLES.map(q => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('');
  const body = `
<header class="hero"><div class="wrap">
<h1>Ask which model to use</h1>
<p class="sub">Type a question in plain words. The answer is put together from the same boards and prices you see on this site, with links to each source. No language model writes it, and what you type stays in your browser.</p>
<form class="askbox" id="ask-form" role="search" autocomplete="off">
  <label for="ask-q" class="sr" style="position:absolute;left:-9999px">Your question</label>
  <input id="ask-q" name="q" type="text" maxlength="400" placeholder="e.g. cheapest model for coding that is still near the top" required>
  <button type="submit">Ask</button>
</form>
<div class="chips" aria-label="Example questions">${chips}</div>
</div></header>
<div class="wrap">
<div id="ask-out" aria-live="polite"><noscript><p>This box needs JavaScript. The same answers are on <a href="/router.html">Which model?</a> and in the free <a href="/api.html">JSON API</a>.</p></noscript></div>
<p class="askfoot">Built ${esc(String(data.generated_at).slice(0, 10))}. Answers cover ${data.counts?.models ?? data.models.length} models on ${Object.keys(data.routes || {}).length} boards. Rankings are human preference votes and agent-session measurements from named sources, with their uncertainty; see <a href="/methodology.html">how we rank</a>. Bots and agents can read the same index at <a href="/api/v1/ask-index.json">/api/v1/ask-index.json</a>.</p>
</div>
<script src="/js/ask-engine.js" defer></script>
<script src="/js/ask.js" defer></script>`;
  return layout('Ask which AI model to use — Agent Leaderboards',
    'Ask in plain words which AI model is best for a task, at what price. Answers come only from measured leaderboard data, with sources.',
    'ask', body, data, 'ask.html', `\n<style>${CSS}</style>`);
}

module.exports = { askPage, EXAMPLES };
