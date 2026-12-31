// Growth surfaces: pages and files built so that other people link to, embed and
// share the rankings. Everything here is a view of the same measured data the
// rest of the site uses; nothing is hand-written opinion, and every page states
// what it does and does not measure.
//
//   /badges.html + /badge/...svg      rank badges for READMEs and model cards
//   /compare/                         model-vs-model and agent-vs-agent pages
//   /changes.html, /api/v1/changes.json  what moved since last week / last month
//
// Pure generation from the canonical data object (plus data/history/ dailies if
// present). No network calls.

const fs = require('fs');
const path = require('path');
const { layout, breadcrumbLd, esc, num, usd, day, ctx } = require('./templates');

const SITE = 'https://agentleaderboards.com';

const standing = require('./standing');
// Gap to the board leader in that board's own terms: "−5.3 pts" on agent boards,
// "48% win" (head-to-head vs the leader) on Elo boards. Never "% of leader".
const vsLeader = (m, r, i) => standing.short(m, r, i === 0);
const slug = id => String(id).toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');

// ---------------------------------------------------------------- badges

// Approximate Verdana 11px advance widths, enough to size a flat badge.
function textWidth(s) {
  let w = 0;
  for (const ch of String(s)) {
    if ('il.,:;|!\'`'.includes(ch)) w += 3.5;
    else if ('fjrt()[]{} '.includes(ch)) w += 4.5;
    else if ('mwMW'.includes(ch)) w += 10;
    else if (ch === '#') w += 8;
    else if (/[A-Z0-9]/.test(ch)) w += 7.5;
    else w += 6.5;
  }
  return Math.ceil(w);
}

/** Flat, shields.io-style SVG. Static file, so it costs nothing to serve. */
function badgeSvg(label, value, color, title) {
  const lw = textWidth(label) + 12, vw = textWidth(value) + 12, w = lw + vw;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${esc(label)}: ${esc(value)}">
<title>${esc(title || `${label}: ${value}`)}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<clipPath id="r"><rect width="${w}" height="20" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#0e1729"/><rect x="${lw}" width="${vw}" height="20" fill="${color}"/><rect width="${w}" height="20" fill="url(#s)"/></g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
<text x="${lw / 2}" y="15" fill="#010101" fill-opacity=".3">${esc(label)}</text><text x="${lw / 2}" y="14">${esc(label)}</text>
<text x="${lw + vw / 2}" y="15" fill="#010101" fill-opacity=".3">${esc(value)}</text><text x="${lw + vw / 2}" y="14">${esc(value)}</text>
</g></svg>`;
}

const rankColor = n => n === 1 ? '#a3501f' : n <= 3 ? '#276b3f' : n <= 10 ? '#2a4d8a' : '#5a6170';
const BADGE_LABEL = 'AgentLeaderboards';

/**
 * Returns [{ path, content }] for every badge plus the catalog the badges page
 * uses. Model badges: one per task the model ranks top 25 on, plus a "best rank"
 * badge. Framework badges: rank within its category by GitHub stars, labelled
 * as such, because stars measure adoption and not capability.
 */
function buildBadges(d) {
  const files = [], catalog = { models: [], frameworks: [] };
  const routes = Object.values(d.routes ?? {});
  const best = new Map(); // model id -> { rank, task }
  for (const r of routes) {
    r.models.slice(0, 25).forEach((m, i) => {
      const rank = i + 1, file = `badge/model/${r.task}/${slug(m.id)}.svg`;
      files.push({ path: file, content: badgeSvg(BADGE_LABEL, `#${rank} ${r.task}`, rankColor(rank),
        `Ranked #${rank} of ${r.models.length} models for ${r.label.toLowerCase()} on AgentLeaderboards (${day(d.generated_at)})`) });
      const cur = best.get(m.id);
      if (!cur || rank < cur.rank) best.set(m.id, { rank, task: r.task, label: r.label, name: m.name });
    });
  }
  for (const [id, b] of best) {
    const file = `badge/model/${slug(id)}.svg`;
    files.push({ path: file, content: badgeSvg(BADGE_LABEL, `#${b.rank} ${b.task}`, rankColor(b.rank),
      `Best rank on AgentLeaderboards: #${b.rank} for ${b.label.toLowerCase()} (${day(d.generated_at)})`) });
    catalog.models.push({ id, name: b.name, best_rank: b.rank, best_task: b.task, badge: `/${file}`,
      page: `/best-model-for-${b.task}.html`,
      tasks: routes.map(r => ({ task: r.task, rank: r.models.findIndex(m => m.id === id) + 1 })).filter(t => t.rank > 0 && t.rank <= 25) });
  }
  catalog.models.sort((a, b) => a.best_rank - b.best_rank || a.name.localeCompare(b.name));

  const catShort = { 'personal-assistant': 'personal agent', 'coding-agent': 'coding agent', 'orchestration-sdk': 'agent SDK' };
  const catLabel = { 'personal-assistant': 'personal agents', 'coding-agent': 'coding agents', 'orchestration-sdk': 'agent SDKs' };
  const byCat = {};
  for (const f of d.frameworks) if (f.github?.stars) (byCat[f.category] ??= []).push(f);
  for (const [cat, list] of Object.entries(byCat)) {
    list.sort((a, b) => b.github.stars - a.github.stars).forEach((f, i) => {
      const rank = i + 1, file = `badge/framework/${slug(f.id)}.svg`;
      const value = `#${rank} ${catShort[cat] ?? cat} · stars`;
      files.push({ path: file, content: badgeSvg(BADGE_LABEL, value, rankColor(rank),
        `#${rank} of ${list.length} ${catLabel[cat] ?? cat} by GitHub stars on AgentLeaderboards (${day(d.generated_at)})`) });
      catalog.frameworks.push({ id: f.id, name: f.name, rank, of: list.length, category: cat, badge: `/${file}`, page: '/frameworks.html' });
    });
  }
  return { files, catalog };
}

function badgesPage(d, catalog) {
  const payload = JSON.stringify(catalog).replace(/</g, '\\u003c');
  const body = `
<header class="hero"><div class="wrap">
<h1>Rank badges</h1>
<p class="sub">Show where your model or agent ranks, in your README, model card or docs. Each badge is a static image that our daily build redraws, so the rank stays current without you touching it. Free to use; the badge links back here.</p>
<p class="stamp">Ranks as of <b>${esc(day(d.generated_at))}</b></p>
</div></header>
<div class="wrap">
<div class="controls">
  <div class="ctl"><label for="b-kind">Type</label><select id="b-kind"><option value="models">Model</option><option value="frameworks">Agent or framework</option></select></div>
  <div class="ctl"><label for="b-item">Name</label><select id="b-item"></select></div>
  <div class="ctl"><label for="b-task">Board</label><select id="b-task"></select></div>
</div>
<section><h2>Preview</h2><div class="card"><a id="b-link" href="/"><img id="b-img" alt="AgentLeaderboards rank badge" height="20"></a></div></section>
<section><h2>Markdown</h2><pre><code id="b-md"></code></pre>
<h3>HTML</h3><pre><code id="b-html"></code></pre></section>
<div class="card note"><b>What the rank means.</b> Model badges show the rank on one of our per-task boards (capability from the Arena dataset, priced against live API rates; see <a href="/methodology.html">methodology</a>). Agent and framework badges rank by GitHub stars within a category, which measures adoption, not capability, and the badge says so. A rank can go down as well as up. We never sell ranks or badges; see <a href="/conflicts.html">conflicts of interest</a>.</div>
</div>
<script>
(function(){
var C=${payload},S='${SITE}';
var k=document.getElementById('b-kind'),it=document.getElementById('b-item'),tk=document.getElementById('b-task');
function opt(v,t){var o=document.createElement('option');o.value=v;o.textContent=t;return o;}
function fillItems(){it.innerHTML='';C[k.value].forEach(function(x,i){it.appendChild(opt(i,x.name+' (#'+(x.best_rank||x.rank)+')'));});fillTasks();}
function fillTasks(){tk.innerHTML='';var x=C[k.value][it.value];if(!x)return;
 if(k.value==='models'){tk.appendChild(opt('','Best rank'));x.tasks.forEach(function(t){tk.appendChild(opt(t.task,t.task+' (#'+t.rank+')'));});tk.disabled=false;}
 else{tk.appendChild(opt('','By GitHub stars'));tk.disabled=true;}upd();}
function upd(){var x=C[k.value][it.value];if(!x)return;
 var img=x.badge,page=x.page;
 if(k.value==='models'&&tk.value){img='/badge/model/'+tk.value+'/'+x.badge.split('/').pop();page='/best-model-for-'+tk.value+'.html';}
 document.getElementById('b-img').src=img;document.getElementById('b-link').href=page;
 document.getElementById('b-md').textContent='[![AgentLeaderboards rank]('+S+img+')]('+S+page+')';
 document.getElementById('b-html').textContent='<a href="'+S+page+'"><img src="'+S+img+'" alt="AgentLeaderboards rank" height="20"></a>';}
k.addEventListener('change',fillItems);it.addEventListener('change',fillTasks);tk.addEventListener('change',upd);fillItems();
})();
</script>`;
  return layout('Rank badges for AI models and agents — Agent Leaderboards',
    'Free, self-updating rank badges for READMEs and model cards: show where your AI model or agent ranks on AgentLeaderboards.',
    'api', body, d, 'badges.html');
}

// ---------------------------------------------------------------- compare pages

function comparableModels(d, limit = 14) {
  const pick = [];
  const add = id => { if (!pick.includes(id) && pick.length < limit) pick.push(id); };
  const g = d.routes.general?.models ?? [], c = d.routes.coding?.models ?? [], a = d.routes.agentic?.models ?? [];
  for (let i = 0; i < 25 && pick.length < limit; i++) [g[i], c[i], a[i]].forEach(m => m && add(m.id));
  return pick.map(id => d.models.find(m => m.id === id)).filter(Boolean);
}

function modelRanks(d, id) {
  return Object.values(d.routes).map(r => {
    const i = r.models.findIndex(m => m.id === id);
    return { task: r.task, label: r.label, rank: i >= 0 ? i + 1 : null, of: r.models.length, vs: i >= 0 ? vsLeader(r.models[i], r, i) : null };
  });
}

function modelPairPage(d, a, b) {
  const ra = modelRanks(d, a.id), rb = modelRanks(d, b.id);
  let winsA = 0, winsB = 0;
  const rows = ra.map((x, i) => {
    const y = rb[i];
    const w = x.rank && y.rank ? (x.rank < y.rank ? 'a' : 'b') : x.rank ? 'a' : y.rank ? 'b' : '';
    if (x.rank && y.rank) (w === 'a' ? winsA++ : winsB++);
    const cell = (r, me) => r.rank ? `<td class="r"${w === me ? ' style="font-weight:700"' : ''} data-v="${r.rank}">#${r.rank} <span class="src">(${esc(r.vs)})</span></td>` : '<td class="r" data-v="999">no score</td>';
    return `<tr><td><a href="/best-model-for-${esc(x.task)}.html">${esc(x.label)}</a></td>${cell(x, 'a')}${cell(y, 'b')}</tr>`;
  }).join('');
  const pa = a.price_blended_per_mtok, pb = b.price_blended_per_mtok;
  const cheaper = pa != null && pb != null && pa !== pb ? (pa < pb ? a : b) : null;
  const cheapPct = cheaper ? Math.round((1 - Math.min(pa, pb) / Math.max(pa, pb)) * 100) : 0;
  const coding = [ra.find(x => x.task === 'coding'), rb.find(x => x.task === 'coding')];
  const agentic = [ra.find(x => x.task === 'agentic'), rb.find(x => x.task === 'agentic')];
  const lead = (pair, label) => {
    const [x, y] = pair;
    if (!x?.rank && !y?.rank) return `Neither has a published ${label} score.`;
    if (!y?.rank) return `For ${label}, only ${a.name} has a score (#${x.rank}).`;
    if (!x?.rank) return `For ${label}, only ${b.name} has a score (#${y.rank}).`;
    return x.rank < y.rank ? `For ${label}, ${a.name} ranks higher (#${x.rank} vs #${y.rank}).` : `For ${label}, ${b.name} ranks higher (#${y.rank} vs #${x.rank}).`;
  };
  const verdict = `${lead(coding, 'coding')} ${lead(agentic, 'agent work')} Across the ${winsA + winsB} boards where both have a score, ${a.name} leads on ${winsA} and ${b.name} on ${winsB}.${cheaper ? ` ${cheaper.name} is ${cheapPct}% cheaper per blended million tokens.` : ''}`;
  const fact = (label, f) => `<tr><td>${label}</td><td class="r">${f(a)}</td><td class="r">${f(b)}</td></tr>`;
  const facts = [
    fact('Provider', m => esc(m.provider_name)),
    fact('Blended price / 1M tokens', m => usd(m.price_blended_per_mtok)),
    fact('Input / output per 1M', m => `${usd(m.price_input_per_mtok)} / ${usd(m.price_output_per_mtok)}`),
    fact('Context window', m => ctx(m.context_length)),
    fact('Tool calling', m => m.tool_calling ? 'yes' : 'no'),
    fact('Released (on OpenRouter)', m => esc(m.released)),
  ].join('');
  const month = day(d.generated_at).slice(0, 7);
  const body = `
<header class="hero"><div class="wrap">
<h1>${esc(a.name)} vs ${esc(b.name)}</h1>
<p class="sub">${esc(verdict)}</p>
<p class="stamp">Data as of <b>${esc(day(d.generated_at))}</b> · refreshed daily</p>
</div></header>
<div class="wrap">
<section><h2>Rank on each task board</h2>
<p class="sub">Rank among models with a published score on that board; in brackets is the gap to that board's leader: points of Arena's agent score behind on agent boards, the chance of winning a head-to-head vote against the leader on the others (50% = even odds). Bold marks the higher rank.</p>
<div class="tablewrap"><table><thead><tr><th class="sort">Task</th><th class="r sort">${esc(a.name)}</th><th class="r sort">${esc(b.name)}</th></tr></thead><tbody>${rows}</tbody></table></div></section>
<section><h2>Price and specs</h2>
<div class="tablewrap"><table><thead><tr><th><span class="sr">Fact</span></th><th class="r">${esc(a.name)}</th><th class="r">${esc(b.name)}</th></tr></thead><tbody>${facts}</tbody></table></div>
<p class="src">Capability: Arena leaderboard dataset (CC-BY-4.0). Pricing: OpenRouter, retrieved ${esc(day(d.sources.openrouter.retrieved_at))}. See <a href="/methodology.html">methodology</a>.</p></section>
<section><h2>Pick by budget instead</h2><div class="card">Two models are rarely the whole choice. <a href="/router.html">Set a task and a price ceiling</a> to see every model on the capability-versus-cost frontier, or fetch <code>/api/v1/route/coding.json</code>. <a href="/compare/">More comparisons</a>.</div></section>
</div>`;
  return layout(`${a.name} vs ${b.name}: which is better? (${month}) — Agent Leaderboards`,
    `${a.name} vs ${b.name} compared on ${winsA + winsB} task boards, price and context window. ${verdict}`.slice(0, 300),
    'models', body, d, `compare/${slug(a.id)}-vs-${slug(b.id)}.html`,
    breadcrumbLd([['AgentLeaderboards', ''], ['Compare', 'compare/'], [`${a.name} vs ${b.name}`, `compare/${slug(a.id)}-vs-${slug(b.id)}.html`]]));
}

function swebenchMentions(d, f) {
  const keys = { 'claude-code': ['claude code'], codex: ['codex cli', 'codex-cli'], 'gemini-cli': ['gemini cli', 'gemini-cli'],
    openhands: ['openhands'], cline: ['cline'], aider: ['aider'] }[f.id] ?? [f.name.toLowerCase()];
  const out = [];
  for (const [board, b] of Object.entries(d.swebench ?? {})) {
    for (const e of b.top ?? []) if (keys.some(k => e.name.toLowerCase().includes(k))) out.push({ board, ...e });
  }
  return out.sort((x, y) => y.resolved_pct - x.resolved_pct).slice(0, 5);
}

function agentPairPage(d, a, b) {
  const fact = (label, f) => `<tr><td>${label}</td><td class="r">${f(a)}</td><td class="r">${f(b)}</td></tr>`;
  const facts = [
    fact('GitHub stars', f => num(f.github?.stars)),
    fact('Forks', f => num(f.github?.forks)),
    fact('Open issues', f => num(f.github?.open_issues)),
    fact('Last push', f => day(f.github?.pushed_at)),
    fact('Language', f => esc(f.language ?? '—')),
    fact('License', f => esc(f.github?.license ?? 'none stated')),
    fact('Repository', f => f.repo ? `<a href="${esc(f.repo)}">GitHub</a>` : '—'),
  ].join('');
  const sw = f => {
    const m = swebenchMentions(d, f);
    return m.length ? `<ul>${m.map(e => `<li>${esc(e.name)}: <b>${e.resolved_pct}%</b> on SWE-bench ${esc(e.board)} (${esc(e.date ?? '—')})</li>`).join('')}</ul>`
      : `<p class="sub">No ${esc(f.name)} entry on the SWE-bench boards we track.</p>`;
  };
  const top = (d.routes.coding?.models ?? []).slice(0, 3).map((m, i) => `${i + 1}. ${esc(m.name)} (${usd(m.price.blended_per_mtok)}/1M)`).join(' · ');
  const tb = f => require('./agents').bestLine(d, f.id, { esc });
  const more = a.github && b.github ? (a.github.stars > b.github.stars ? a : b) : null;
  const lede = more ? `${more.name} has more GitHub stars (${num(more.github.stars)} vs ${num((more === a ? b : a).github.stars)}). Stars show adoption, not which agent finishes more tasks; the benchmark results below are the closest public measure, and the model you run inside the agent matters as much as the agent.`
    : 'Stars show adoption, not which agent finishes more tasks.';
  const body = `
<header class="hero"><div class="wrap">
<h1>${esc(a.name)} vs ${esc(b.name)}</h1>
<p class="sub">${esc(lede)}</p>
<p class="stamp">GitHub data retrieved <b>${esc(day(d.sources.github.retrieved_at))}</b></p>
</div></header>
<div class="wrap">
<section><h2>Adoption</h2><div class="tablewrap"><table><thead><tr><th><span class="sr">Fact</span></th><th class="r">${esc(a.name)}</th><th class="r">${esc(b.name)}</th></tr></thead><tbody>${facts}</tbody></table></div>
<p class="src">Source: GitHub REST API, retrieved ${esc(day(d.sources.github.retrieved_at))}.</p></section>
<section><h2>Published benchmark results</h2>
<div class="grid"><div class="card"><h3 style="margin-top:0">${esc(a.name)}</h3>${tb(a)}${sw(a)}</div><div class="card"><h3 style="margin-top:0">${esc(b.name)}</h3>${tb(b)}${sw(b)}</div></div>
<p class="src">Source: <a href="${esc(d.sources.swebench.url)}">swebench.com</a>, board last updated ${esc(d.sources.swebench.board_last_updated ?? '—')}${d.sources.terminal_bench ? `; <a href="${esc(d.sources.terminal_bench.url)}">${esc(d.sources.terminal_bench.label)}</a>, newest result ${esc(d.sources.terminal_bench.board_last_updated)}` : ''}.</p></section>
<section><h2>The model matters too</h2><div class="card">Most coding agents can run more than one model. Strongest coding models on our board today: ${top}. <a href="/best-model-for-coding.html">Full coding board</a> · <a href="/frameworks.html">all agent standings</a> · <a href="/compare/">more comparisons</a>.</div></section>
</div>`;
  return layout(`${a.name} vs ${b.name} (${day(d.generated_at).slice(0, 7)}) — Agent Leaderboards`,
    `${a.name} vs ${b.name}: GitHub adoption, licence, activity and published SWE-bench results, side by side. Updated daily.`,
    'frameworks', body, d, `compare/${slug(a.id)}-vs-${slug(b.id)}.html`,
    breadcrumbLd([['AgentLeaderboards', ''], ['Compare', 'compare/'], [`${a.name} vs ${b.name}`, `compare/${slug(a.id)}-vs-${slug(b.id)}.html`]]));
}

function buildCompare(d) {
  const pages = [], links = { models: [], agents: [] };
  const ms = comparableModels(d);
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const p = `compare/${slug(ms[i].id)}-vs-${slug(ms[j].id)}.html`;
    pages.push({ path: p, content: modelPairPage(d, ms[i], ms[j]) });
    links.models.push({ path: p, label: `${ms[i].name} vs ${ms[j].name}` });
  }
  const agents = d.frameworks.filter(f => f.category === 'coding-agent' && f.github?.stars).sort((x, y) => y.github.stars - x.github.stars);
  for (let i = 0; i < agents.length; i++) for (let j = i + 1; j < agents.length; j++) {
    const p = `compare/${slug(agents[i].id)}-vs-${slug(agents[j].id)}.html`;
    pages.push({ path: p, content: agentPairPage(d, agents[i], agents[j]) });
    links.agents.push({ path: p, label: `${agents[i].name} vs ${agents[j].name}` });
  }
  const list = arr => `<div class="card"><ul style="columns:2;padding-left:18px">${arr.map(l => `<li><a href="/${esc(l.path)}">${esc(l.label)}</a></li>`).join('')}</ul></div>`;
  const body = `
<header class="hero"><div class="wrap"><h1>Compare AI models and coding agents</h1>
<p class="sub">Side-by-side pages for the most-ranked models and the coding agents people ask about most. Every number comes from the same daily data as the rest of the site.</p>
<p class="stamp">Updated <b>${esc(day(d.generated_at))}</b></p></div></header>
<div class="wrap">
<section><h2>Coding agents</h2>${list(links.agents)}</section>
<section><h2>Models</h2>${list(links.models)}</section>
</div>`;
  pages.push({ path: 'compare/index.html', content: layout('Compare AI models and coding agents — Agent Leaderboards',
    'Side-by-side comparisons of top AI models and coding agents: task ranks, price, context, GitHub adoption and SWE-bench results. Updated daily.', 'models', body, d, 'compare/') });
  return { pages, links };
}

// ---------------------------------------------------------------- what moved

// Daily snapshots are YYYY-MM-DD.json; run.sh gzips those older than 30 days
// (YYYY-MM-DD.json.gz). Both are read; nothing is ever deleted.
function loadHistory(root, generatedAt, daysBack) {
  const dir = path.join(root, 'data', 'history');
  if (!fs.existsSync(dir)) return null;
  const target = new Date(new Date(generatedAt).getTime() - daysBack * 86400e3).toISOString().slice(0, 10);
  const files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json(\.gz)?$/.test(f) && f.slice(0, 10) <= target)
    .sort((a, b) => a.slice(0, 10) < b.slice(0, 10) ? -1 : a.slice(0, 10) > b.slice(0, 10) ? 1 : (a.endsWith('.gz') ? -1 : 1));
  if (!files.length) return null;
  return readSnapshot(path.join(dir, files[files.length - 1]));
}

function readSnapshot(file) {
  try {
    let buf = fs.readFileSync(file);
    if (file.endsWith('.gz')) buf = require('zlib').gunzipSync(buf);
    return JSON.parse(buf.toString('utf8'));
  } catch { return null; }
}

function diff(cur, old) {
  if (!old) return null;
  const oldIds = new Set(old.models.map(m => m.id)), curIds = new Set(cur.models.map(m => m.id));
  const added = cur.models.filter(m => !oldIds.has(m.id)).map(m => ({ id: m.id, name: m.name }));
  const dropped = old.models.filter(m => !curIds.has(m.id)).map(m => ({ id: m.id, name: m.name }));
  const leaders = [], movers = [];
  for (const task of ['coding', 'agentic', 'general']) {
    const r = cur.routes?.[task], o = old.routes?.[task];
    if (!r || !o) continue;
    const was = o.models[0], now = r.models[0];
    if (was && now && was.id !== now.id) leaders.push({ task, label: r.label, from: was.name, to: now.name });
    r.models.slice(0, 10).forEach((m, i) => {
      const j = o.models.findIndex(x => x.id === m.id);
      if (j === -1) movers.push({ task, label: r.label, name: m.name, from: null, to: i + 1 });
      else if (j - i >= 3) movers.push({ task, label: r.label, name: m.name, from: j + 1, to: i + 1 });
    });
  }
  const prices = [];
  for (const m of cur.models) {
    const o = old.models.find(x => x.id === m.id);
    // Older snapshots kept prices to the cent, so compare at that precision:
    // a price shown more exactly today is not a price change.
    if (o && o.price_blended_per_mtok && m.price_blended_per_mtok != null && Math.abs(o.price_blended_per_mtok - m.price_blended_per_mtok) >= 0.01) {
      prices.push({ name: m.name, from: o.price_blended_per_mtok, to: m.price_blended_per_mtok, pct: Math.round((m.price_blended_per_mtok / o.price_blended_per_mtok - 1) * 100) });
    }
  }
  const stars = cur.frameworks.map(f => {
    const o = old.frameworks.find(x => x.id === f.id);
    return f.github?.stars && o?.github?.stars ? { name: f.name, gained: f.github.stars - o.github.stars, from: o.github.stars } : null;
  }).filter(Boolean).sort((x, y) => y.gained - x.gained).slice(0, 5);
  return { since: old.generated_at, added, dropped, leaders, movers, prices, stars };
}

function changesSection(title, c) {
  if (!c) return `<section><h2>${esc(title)}</h2><div class="card"><p class="sub">Not enough daily history yet for this comparison. It fills in as the daily archive grows.</p></div></section>`;
  const li = a => a.length ? `<ul style="padding-left:18px">${a.join('')}</ul>` : '<p class="sub">None.</p>';
  return `<section><h2>${esc(title)} <span class="tag">since ${esc(day(c.since))}</span></h2>
<div class="grid">
<div class="card"><h3 style="margin-top:0">New #1s</h3>${li(c.leaders.map(l => `<li><b>${esc(l.label)}:</b> ${esc(l.to)} took #1 from ${esc(l.from)}</li>`))}</div>
<div class="card"><h3 style="margin-top:0">Big movers into the top 10</h3>${li(c.movers.slice(0, 8).map(m => `<li><b>${esc(m.name)}</b> ${m.from ? `#${m.from} → #${m.to}` : `new at #${m.to}`} on ${esc(m.label.toLowerCase())}</li>`))}</div>
<div class="card"><h3 style="margin-top:0">New models tracked</h3>${li(c.added.slice(0, 10).map(m => `<li>${esc(m.name)}</li>`))}</div>
<div class="card"><h3 style="margin-top:0">Price changes</h3>${li(c.prices.slice(0, 8).map(p => `<li><b>${esc(p.name)}</b> ${usd(p.from)} → ${usd(p.to)} (${p.pct > 0 ? '+' : ''}${p.pct}%)</li>`))}</div>
<div class="card"><h3 style="margin-top:0">Fastest-growing agents (stars)</h3>${li(c.stars.map(s => `<li><b>${esc(s.name)}</b> +${num(s.gained)}</li>`))}</div>
</div></section>`;
}

function buildChanges(d, root) {
  const week = diff(d, loadHistory(root, d.generated_at, 7));
  const month = diff(d, loadHistory(root, d.generated_at, 30));
  const body = `
<header class="hero"><div class="wrap"><h1>What moved in AI model and agent rankings</h1>
<p class="sub">New leaders, big climbers, new models and price changes, worked out automatically from our daily snapshots. Free to quote with a link.</p>
<p class="sub">A rank change is a change in ordering, not in capability: a model can move because others moved, and a gap to the leader describes that day's standings only.</p>
<p class="stamp">Updated <b>${esc(day(d.generated_at))}</b></p></div></header>
<div class="wrap">${changesSection('This week', week)}${changesSection('This month', month)}
<div class="card note">Also as JSON: <a href="/api/v1/changes.json">/api/v1/changes.json</a>. To hear about each new model and price change within about 15 minutes, follow the <a href="/feed.xml">Atom feed</a> (works in feed readers and in Slack, Discord, n8n, Make and Zapier RSS steps) or read <a href="/api/v1/events.json">/api/v1/events.json</a>.</div></div>`;
  return {
    html: layout(`What moved in AI model rankings (${day(d.generated_at).slice(0, 7)}) — Agent Leaderboards`,
      'New #1 models, biggest climbers, new releases and price changes in AI model and agent rankings this week and this month. Updated daily.',
      'models', body, d, 'changes.html'),
    json: JSON.stringify({ generated_at: d.generated_at, week, month }),
  };
}

// ---------------------------------------------------------------- entry point

/** Writes every growth surface; returns extra sitemap paths. */
function buildGrowth(d, write, root) {
  const { files, catalog } = buildBadges(d);
  for (const f of files) write(f.path, f.content);
  write('api/v1/badges.json', JSON.stringify({ generated_at: d.generated_at, ...catalog }));
  write('badges.html', badgesPage(d, catalog));
  const cmp = buildCompare(d);
  for (const p of cmp.pages) write(p.path, p.content);
  const ch = buildChanges(d, root);
  write('changes.html', ch.html);
  write('api/v1/changes.json', ch.json);
  return ['changes.html', 'badges.html', 'embed.html', ...cmp.pages.map(p => p.path.replace(/index\.html$/, ''))];
}

module.exports = { buildGrowth, badgeSvg, slug, loadHistory, readSnapshot };
