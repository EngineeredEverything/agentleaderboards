// The agent board: whole agents (tool + model + effort) ranked on public agent
// benchmarks, each benchmark on its own. Writes /agents.html, one page per
// agent under /agent/, and the open data: /api/v1/agent-results.json, agent-results.csv and
// the JSON Schema of one result.
//
// Rules, the same ones the rest of the site keeps:
//  - Scores from different benchmarks are never averaged into one number.
//  - A missing number is null. Two numbers are derived, by plain division, and
//    say so: cost_per_solve_usd and the frontier flag.
//  - A board's age is the date of its newest result, not the day we fetched it.

'use strict';
const SITE = 'https://agentleaderboards.com';
const FORMAT = 'agent-result/1.0';

const slugify = s => String(s).toLowerCase().replace(/[τ²]/g, 't').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const round = (n, d) => (n == null ? null : +n.toFixed(d));
const daysBetween = (a, b) => Math.floor((Date.parse(b) - Date.parse(a)) / 864e5);

// One tool, several spellings upstream. Only spellings seen in the sources.
const AGENT_ALIASES = {
  'mini-swe-agent': ['mini-SWE-agent', 'mini-swe-agent'],
  'claude-code-cli': ['Claude Code', 'claude-code'],
  'codex': ['Codex CLI', 'codex'],
};
function agentOf(label) {
  const [name, id] = AGENT_ALIASES[slugify(label)] || [label, slugify(label)];
  return { name, id };
}

/** Our model page for a source's model name: exact name only, never a near match. */
function modelLinker(models) {
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9.]+/g, '');
  const byName = new Map();
  for (const m of models) { const k = norm(m.name); byName.set(k, byName.has(k) ? null : m.id); }
  return (name, org) => byName.get(norm(name)) || (/^anthropic$/i.test(org || '') && byName.get(norm(`Claude ${name}`))) || null;
}

// Every public agent leaderboard we know, and what we do with it. `check` rows
// are read by hand on the date given; the others are dated by their own data.
const BOARDS = {
  'terminal-bench': { name: 'Terminal-Bench', by: 'Stanford, Harbor and the Laude Institute', url: 'https://www.tbench.ai/', what: 'Hard jobs done in a terminal: coding, systems, data and research work', runs: 'agent + model' },
  'swe-bench-verified': { name: 'SWE-bench Verified', by: 'Princeton and Stanford', url: 'https://www.swebench.com/', what: '500 real GitHub issues to fix', runs: 'agent + model' },
  'tau-bench-banking': { name: 'τ-bench banking', by: 'Sierra', url: 'https://taubench.com/', what: 'Customer-service jobs that need a bank\'s policy documents, with a simulated customer', runs: 'mostly one reference agent, plus custom systems' },
  'open-agent': { name: 'Open Agent Leaderboard', by: 'IBM Research', url: 'https://huggingface.co/spaces/open-agent-leaderboard/leaderboard', what: 'The same models inside different agents, on six task sets', runs: 'agent + model grid' },
};
const ALSO = [
  { name: 'Agent Arena', by: 'Arena', url: 'https://arena.ai/leaderboard/agent', what: 'Real agent sessions; ranks models, not agents', status: 'active', note: 'On our model boards', link: '/best-model-for-agentic.html' },
  { name: 'HAL', by: 'Princeton', url: 'https://hal.cs.princeton.edu/', what: 'Nine agent benchmarks with cost, run by one team', status: 'paused', note: 'HAL says it has paused adding new models (read 2026-12-31)' },
];

const statusOf = age => (age == null ? 'unknown' : age <= 60 ? 'active' : age <= 180 ? 'slow' : 'stale');
const STATUS_LABEL = { active: 'Active', slow: 'Slowing', stale: 'Not updating', paused: 'Paused', unknown: 'Unknown' };

/** Rank (equal scores share a rank), cost per solve and the cost/score frontier. */
function finish(board, rows, today) {
  rows.sort((a, b) => b.score_pct - a.score_pct || (a.cost_per_solve_usd ?? 1e9) - (b.cost_per_solve_usd ?? 1e9) || a.agent.localeCompare(b.agent));
  rows.forEach((r, i) => { r.rank = i && rows[i - 1].score_pct === r.score_pct ? rows[i - 1].rank : i + 1; });
  // The frontier and the value pick mean something only where nearly every result has a cost.
  const costed = rows.filter(r => r.cost_per_solve_usd != null).length >= 0.9 * rows.length;
  let cheapest = Infinity;
  for (const r of rows) {
    r.frontier = null;
    if (!costed || r.cost_per_solve_usd == null) continue;
    r.frontier = r.cost_per_solve_usd < cheapest;
    if (r.frontier) cheapest = r.cost_per_solve_usd;
  }
  const newest = rows.map(r => r.date).filter(Boolean).sort().pop() || null;
  const age = newest ? daysBetween(newest, today) : null;
  const top = rows[0];
  const priced = costed ? rows.filter(r => r.cost_per_solve_usd != null) : [];
  const low = r => r.score_pct + r.ci95_pts >= top.score_pct - top.ci95_pts;
  const cheapestOf = list => [...list].sort((a, b) => a.cost_per_solve_usd - b.cost_per_solve_usd)[0] || null;
  const picks = {
    top_score: top.id,
    // Overlapping 95% intervals: this data can't separate them from the leader.
    cheapest_near_top: top.ci95_pts == null ? null : cheapestOf(priced.filter(r => r.ci95_pts != null && low(r)))?.id ?? null,
    best_value: cheapestOf(priced.filter(r => r.score_pct >= 0.75 * top.score_pct))?.id ?? null,
  };
  return { ...board, newest_result: newest, age_days: age, status: statusOf(age), count: rows.length, picks, results: rows };
}

function buildAgents({ tbench, tau, open, swe, models, today }) {
  const link = modelLinker(models);
  const boards = {};
  const row = (benchmark, version, o) => {
    const a = agentOf(o.agent);
    const cps = o.cost_usd > 0 && o.solved > 0 ? round(o.cost_usd / o.solved, 4) : null;
    return { id: `${benchmark}:${slugify([a.id, o.model, o.effort, o.key].filter(Boolean).join(' '))}`, benchmark, benchmark_version: version,
      agent: a.name, agent_id: a.id, agent_org: o.agent_org ?? null, model: o.model, model_org: o.model_org ?? null, model_id: link(o.model, o.model_org), effort: o.effort ?? null, setup: o.setup ?? null,
      score_pct: round(o.score, 2), ci95_pts: round(o.ci95 ?? null, 2), solved: o.solved ?? null, trials: o.trials ?? null,
      cost_usd: o.cost_usd > 0 ? round(o.cost_usd, 2) : null, cost_per_solve_usd: cps, avg_seconds: o.avg_seconds ?? null,
      date: o.date ?? null, checked: o.checked ?? null, evidence_url: o.evidence_url ?? null, source_url: BOARDS[benchmark].url };
  };
  if (tbench) {
    const p = tbench.payload;
    boards['terminal-bench'] = finish({ id: 'terminal-bench', ...BOARDS['terminal-bench'], version: p.version, retrieved_at: tbench.retrieved_at,
      score_meaning: 'Share of task attempts solved' },
    p.entries.map(e => row('terminal-bench', p.version, { ...e, effort: e.effort === 'none' ? null : e.effort })), today);
  }
  if (swe) {
    const v = (swe.payload.find(b => b.name === 'Verified')?.results || []).filter(r => r.agent && r.model_display && r.resolved != null);
    if (v.length) boards['swe-bench-verified'] = finish({ id: 'swe-bench-verified', ...BOARDS['swe-bench-verified'], version: null, retrieved_at: swe.retrieved_at,
      score_meaning: 'Share of the 500 issues fixed. Total cost only where the board publishes it' },
    v.map(r => row('swe-bench-verified', null, { key: r.folder, agent: r.agent, agent_org: r.agent_org, model: r.model_display === 'Multiple' ? 'Several models' : r.model_display, model_org: r.model_display === 'Multiple' ? null : r.model_org,
      effort: r.reasoning_effort, score: +r.resolved, solved: Math.round(r.resolved * 5), trials: 500, cost_usd: r.cost, date: r.date, checked: r.checked === true,
      evidence_url: /^https:\/\//.test(r.logs || '') ? r.logs : null })), today);
  }
  if (tau) {
    const v = tau.payload.entries.filter(e => e.domains.banking_knowledge && e.name);
    if (v.length) boards['tau-bench-banking'] = finish({ id: 'tau-bench-banking', ...BOARDS['tau-bench-banking'], version: null, retrieved_at: tau.retrieved_at,
      score_meaning: 'Share of conversations handled correctly on one try. Document search differs between entries (the setup field), so gaps are not purely the model' },
    v.map(e => row('tau-bench-banking', e.version, { key: e.date, agent: e.type === 'custom' ? e.name : 'τ-bench reference agent', agent_org: e.type === 'custom' ? e.org : 'Sierra',
      model: e.type === 'custom' ? 'Not stated on the board' : e.name, model_org: e.type === 'custom' ? null : e.org, effort: /^(none|enabled)$/.test(e.effort || '') ? null : e.effort, setup: e.domains.banking_knowledge.setup,
      score: e.domains.banking_knowledge.pass_1, date: e.date,
      evidence_url: `https://github.com/sierra-research/tau2-bench/tree/main/web/leaderboard/public/submissions/${e.id}` })), today);
  }
  if (open) {
    // The source's own "overall": tau airline, retail and telecom 1/12 each, the other three sets 1/4 each.
    const W = { appworld_test_normal: 1 / 4, browsecompplus: 1 / 4, swebench: 1 / 4, tau2_airline: 1 / 12, tau2_retail: 1 / 12, tau2_telecom: 1 / 12 };
    const NAMES = [[/deepseek-v3\.2/i, 'DeepSeek V3.2', 'DeepSeek'], [/kimi-k2\.5/i, 'Kimi K2.5', 'Moonshot AI'], [/gpt-5\.2/i, 'GPT-5.2', 'OpenAI'], [/claude-opus-4-5/i, 'Claude Opus 4.5', 'Anthropic'], [/gemini-3-pro/i, 'Gemini 3 Pro', 'Google']];
    const g = new Map();
    for (const r of open.payload.rows) { const k = `${r.agent}|${r.model}`; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
    const rows = [];
    for (const list of g.values()) {
      const by = Object.fromEntries(list.map(r => [r.benchmark, r]));
      // A pair that skipped a task set has no overall score: averaging the rest would flatter it.
      if (!Object.keys(W).every(k => by[k])) continue;
      const n = NAMES.find(([re]) => re.test(list[0].model));
      rows.push(row('open-agent', null, { agent: list[0].agent, model: n ? n[1] : list[0].model, model_org: n?.[2], score: 100 * Object.entries(W).reduce((s, [k, w]) => s + w * by[k].score, 0),
        solved: list.every(r => r.solved != null) ? list.reduce((s, r) => s + r.solved, 0) : null, trials: list.reduce((s, r) => s + (r.sessions || 0), 0),
        cost_usd: list.every(r => r.cost_usd != null) ? list.reduce((s, r) => s + r.cost_usd, 0) : null, date: open.payload.last_modified }));
    }
    if (rows.length) boards['open-agent'] = finish({ id: 'open-agent', ...BOARDS['open-agent'], version: null, retrieved_at: open.retrieved_at,
      score_meaning: 'The board\'s own weighted average over six task sets. The date is the day the dataset last changed' }, rows, today);
  }
  const agents = new Map();
  for (const b of Object.values(boards)) for (const r of b.results) {
    if (!agents.has(r.agent_id)) agents.set(r.agent_id, { id: r.agent_id, name: r.agent, org: r.agent_org, results: 0, boards: {} });
    const a = agents.get(r.agent_id); a.results++; a.org ??= r.agent_org;
    a.boards[b.id] ??= { best_rank: r.rank, of: b.count, best_score_pct: r.score_pct, with_model: r.model, result: r.id };
  }
  return { format: FORMAT, boards, agents: [...agents.values()].sort((a, b) => b.results - a.results || a.name.localeCompare(b.name)) };
}

// ---------- open data ----------
const FIELDS = {
  id: ['string', 'Stable id of this result'], benchmark: ['string', 'Board id'], benchmark_version: ['string|null', 'Version of the benchmark. Scores from different versions are not comparable'],
  agent: ['string', 'The tool that did the work'], agent_id: ['string', 'Same tool, same id, on every board'], agent_org: ['string|null', 'Who makes the agent'],
  model: ['string', 'The model inside it, as the source names it'], model_org: ['string|null', 'Who makes the model'], model_id: ['string|null', 'Id in /api/v1/models.json when the name matches exactly'],
  effort: ['string|null', 'Reasoning effort setting'], setup: ['string|null', 'Anything else that makes the run different, such as the document search used'],
  score_pct: ['number', 'Share of the work done correctly, 0 to 100. Compare only inside one benchmark and version'], ci95_pts: ['number|null', 'Half-width of the 95% interval in points, when the source publishes it'],
  solved: ['integer|null', 'Attempts solved'], trials: ['integer|null', 'Attempts made'], cost_usd: ['number|null', 'What the whole run cost'],
  cost_per_solve_usd: ['number|null', 'Derived: cost_usd / solved. Failed attempts are paid for, so they count'], avg_seconds: ['number|null', 'Average time per attempt'],
  date: ['string|null', 'Day the source posted or dated the result (for the Open Agent Leaderboard, the day its dataset last changed)'], checked: ['boolean|null', 'true when the benchmark\'s maintainers re-ran it; null when the source does not say'],
  evidence_url: ['string|null', 'Logs or submission files'], source_url: ['string', 'The board the result comes from'],
  rank: ['integer', 'Place on its board; equal scores share a place'], frontier: ['boolean|null', 'Derived: no result with a higher or equal score costs less per solve. null where the board gives costs for few results'],
};
const schema = () => ({ $schema: 'https://json-schema.org/draft/2020-12/schema', $id: `${SITE}/api/v1/schema/agent-result.json`, title: 'Agent result',
  description: `One published result of an AI agent (tool + model) on one benchmark. Format ${FORMAT}.`, type: 'object',
  required: ['benchmark', 'agent', 'model', 'score_pct', 'source_url'],
  properties: Object.fromEntries(Object.entries(FIELDS).map(([k, [t, d]]) => [k, { type: t.includes('|') ? t.split('|') : t, description: d, ...(k === 'score_pct' ? { minimum: 0, maximum: 100 } : {}) }])) });

function buildData(d, write) {
  const a = d.agent_boards;
  write('api/v1/agent-results.json', JSON.stringify({ generated_at: d.generated_at, format: FORMAT, schema: '/api/v1/schema/agent-result.json',
    note: 'Each board ranks on its own; scores from different boards must not be averaged or compared. cost_per_solve_usd = cost_usd / solved.',
    attribution: 'Free to use with a link back to https://agentleaderboards.com. Credit each board by its url too.', boards: a.boards, agents: a.agents }));
  write('api/v1/schema/agent-result.json', JSON.stringify(schema(), null, 2));
  const cols = Object.keys(FIELDS);
  // A cell starting with = + - @ runs as a formula in a spreadsheet; these names come from other sites.
  const cell = v => { if (v == null) return ''; let s = String(v); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  write('api/v1/agent-results.csv', [cols, ...Object.values(a.boards).flatMap(b => b.results.map(r => cols.map(c => r[c])))].map(r => r.map(cell).join(',')).join('\n') + '\n');
}

// ---------- pages ----------
const money = n => (n == null ? '—' : n >= 100 ? `$${Math.round(n).toLocaleString('en-US')}` : `$${n.toFixed(2)}`);
const pct = n => `${n.toFixed(1)}%`;
const pagePath = id => `agent/${id}.html`;
/** Agents that get a page: on Terminal-Bench, or with five results or more. Test scaffolds with no name of their own don't. */
const NO_PAGE = new Set(['t-bench-reference-agent', 'tools', 'rag-baseline']);
const paged = a => a.agents.filter(x => /^[a-z0-9-]+$/.test(x.id) && !NO_PAGE.has(x.id) && (x.boards['terminal-bench'] || x.results >= 5));

function helpers(d, T) {
  const { esc, modelSlug, day } = T;
  const has = new Set(paged(d.agent_boards).map(a => a.id));
  const agent = r => (has.has(r.agent_id) ? `<a href="/${pagePath(r.agent_id)}">${esc(r.agent)}</a>` : esc(r.agent));
  const model = r => (r.model_id ? `<a href="/model/${modelSlug(r.model_id)}.html">${esc(r.model)}</a>` : esc(r.model));
  const sys = r => `${esc(r.agent)} with ${esc(r.model)}${r.effort ? ` (${esc(r.effort)})` : ''}`;
  const score = r => `${pct(r.score_pct)}${r.ci95_pts != null ? ` <span class="src">±${r.ci95_pts.toFixed(1)}</span>` : ''}`;
  const get = (b, k) => b.results.find(r => r.id === b.picks[k]) || null;
  return { esc, day, agent, model, sys, score, get };
}

const HEAD = (b, me) => `<tr><th>#</th>${me ? '' : '<th class="sort">Agent</th>'}<th class="sort">Model</th><th class="sort">Effort</th><th class="r sort">Solved</th>${b.results.some(r => r.cost_per_solve_usd != null) ? '<th class="r sort">Cost per solve</th>' : ''}${b.results.some(r => r.setup) ? '<th>Search setup</th>' : ''}<th class="sort">Posted</th>${b.id === 'swe-bench-verified' ? '<th>Evidence</th>' : ''}</tr>`;
function rowHtml(h, b, r, me) {
  const cost = b.results.some(x => x.cost_per_solve_usd != null), setup = b.results.some(x => x.setup);
  return `<tr><td class="rank">${r.rank}</td>${me ? '' : `<td><b>${h.agent(r)}</b></td>`}<td>${h.model(r)}${r.frontier ? ' <span class="tag yes" title="Nothing that scores as high costs less per solve">best for its cost</span>' : ''}</td><td>${h.esc(r.effort ?? '—')}</td><td class="r" data-v="${r.score_pct}">${h.score(r)}</td>`
    + (cost ? `<td class="r" data-v="${r.cost_per_solve_usd ?? ''}">${money(r.cost_per_solve_usd)}</td>` : '') + (setup ? `<td>${h.esc(r.setup ?? '—')}</td>` : '') + `<td data-v="${r.date ?? ''}">${h.esc(r.date ?? '—')}</td>`
    + (b.id === 'swe-bench-verified' ? `<td>${r.checked ? '<span class="tag yes">checked</span>' : '<span class="tag">self-reported</span>'}${r.evidence_url ? ` <a href="${h.esc(r.evidence_url)}">logs</a>` : ''}</td>` : '') + '</tr>';
}
const table = (h, b, rows, me) => `<div class="tablewrap"><table><thead>${HEAD(b, me)}</thead><tbody>${rows.map(r => rowHtml(h, b, r, me)).join('')}</tbody></table></div>`;

/** Score against cost per solve, log cost. Copper = nothing better costs less; only those are named. */
function chart(h, b) {
  const pts = b.results.filter(r => r.cost_per_solve_usd != null && r.score_pct >= 5);
  if (pts.length < 8) return '';
  const W = 900, H = 430, L = 52, R = 24, T = 18, B = 46;
  const costs = pts.map(r => r.cost_per_solve_usd);
  const lo = Math.log10(Math.min(...costs) * 0.8), hi = Math.log10(Math.max(...costs) * 1.25);
  const yMax = Math.min(100, Math.ceil((Math.max(...pts.map(r => r.score_pct)) + 24) / 20) * 20);
  const x = v => L + (Math.log10(v) - lo) / (hi - lo) * (W - L - R), y = v => H - B - v / yMax * (H - T - B);
  const xt = [0.1, 0.3, 1, 3, 10, 30, 100, 300, 1000].filter(v => Math.log10(v) >= lo && Math.log10(v) <= hi);
  const grid = Array.from({ length: yMax / 10 + 1 }, (_, i) => i * 10).filter(v => v % 20 === 0).map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--border)"/><text x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v}%</text>`).join('')
    + xt.map(v => `<text x="${x(v).toFixed(1)}" y="${H - B + 20}" text-anchor="middle">$${v}</text>`).join('');
  const dot = r => `<circle cx="${x(r.cost_per_solve_usd).toFixed(1)}" cy="${y(r.score_pct).toFixed(1)}" r="${r.frontier ? 6 : 4.5}" fill="var(${r.frontier ? '--accent' : '--muted'})"${r.frontier ? '' : ' fill-opacity=".55"'} stroke="var(--panel)" stroke-width="2"><title>${h.sys(r)}: ${pct(r.score_pct)} solved, ${money(r.cost_per_solve_usd)} per solve</title></circle>`;
  const front = pts.filter(r => r.frontier).sort((p, q) => p.cost_per_solve_usd - q.cost_per_solve_usd);
  // Nothing plots above the frontier (it would be better and cheaper), so labels stack up
  // there, each above the one to its left. A dot too near the left edge is labelled below.
  let floor = Infinity;
  const labels = front.map(r => {
    const name = `${r.agent} + ${r.model}`, cx = x(r.cost_per_solve_usd), cy = y(r.score_pct);
    if (cx - name.length * 7 < L) return `<text class="lb" x="${(cx + 8).toFixed(1)}" y="${(cy + 18).toFixed(1)}">${h.esc(name)}</text>`;
    const ly = Math.max(T + 8, Math.min(cy - 18, floor - 18)); floor = ly;
    return `<line x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${(ly + 3).toFixed(1)}" y2="${(cy - 7).toFixed(1)}" stroke="var(--accent)" stroke-opacity=".5"/><text class="lb" x="${(cx + 3).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="end">${h.esc(name)}</text>`;
  }).join('');
  return `<figure class="card ag-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Share of tasks solved against cost per solved task, ${pts.length} agent and model pairs. The full numbers are in the table below.">
${grid}<path d="M${front.map(r => `${x(r.cost_per_solve_usd).toFixed(1)} ${y(r.score_pct).toFixed(1)}`).join('L')}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-opacity=".5"/>
${pts.filter(r => !r.frontier).map(dot).join('')}${front.map(dot).join('')}${labels}
<text x="${W - R}" y="${H - 6}" text-anchor="end">Cost per solved task, US dollars (each step is about 3 times the last)</text></svg>
<figcaption class="src"><b style="color:var(--accent)">●</b> Best for its cost: nothing that scores as high costs less per solve. <b>●</b> Everything else. Higher is better, further left is cheaper.${b.results.length > pts.length ? ` ${b.results.length - pts.length} results under 5% or without a cost are only in the table.` : ''}</figcaption></figure>`;
}

const STYLE = '\n<style>.ag-chart svg{width:100%;height:auto;display:block}.ag-chart text{font:12px var(--sans);fill:var(--muted)}.ag-chart text.lb{font-weight:600;fill:var(--text);paint-order:stroke;stroke:var(--panel);stroke-width:4px;stroke-linejoin:round}.ag-chart{overflow-x:auto}@media(max-width:700px){.ag-chart svg{min-width:680px}}</style>';

/** One plain paragraph that answers "which agent is best?" from the live board. */
function answer(h, b) {
  const top = h.get(b, 'top_score'), near = h.get(b, 'cheapest_near_top'), val = h.get(b, 'best_value');
  return `On ${h.esc(b.name)} ${h.esc(b.version ?? '')}, <b>${h.sys(top)}</b> solves the most: ${pct(top.score_pct)} of attempts${top.cost_per_solve_usd ? `, at ${money(top.cost_per_solve_usd)} per solved task` : ''}.`
    + (near && near.id !== top.id ? ` <b>${h.sys(near)}</b> scores ${pct(near.score_pct)}, too close for this data to separate, at ${money(near.cost_per_solve_usd)}.` : '')
    + (val && val.id !== top.id && val.id !== near?.id ? ` <b>${h.sys(val)}</b> solves ${pct(val.score_pct)} at ${money(val.cost_per_solve_usd)}.` : '');
}
function pickCards(h, b) {
  const card = (k, cls, tag, note) => { const r = h.get(b, k); return r ? `<div class="pickcard ${cls}"><div class="pk-tag">${tag}</div><div class="pk-name">${h.agent(r)}</div><div class="pk-prov">${h.model(r)}${r.effort ? `, ${h.esc(r.effort)} effort` : ''}</div><div class="pk-price">${pct(r.score_pct)} <span>solved</span></div><div class="pk-note"><b>${money(r.cost_per_solve_usd)}</b> per solved task. ${note}</div></div>` : ''; };
  const same = b.picks.cheapest_near_top === b.picks.top_score;
  return `<div class="picks">${card('top_score', 'best', 'Highest score', 'The most tasks solved on this board.')}${same ? '' : card('cheapest_near_top', '', 'Cheapest near the top', 'Its 95% interval overlaps the leader\'s, so this data can\'t separate them.')}${card('best_value', 'value', 'Best value', 'Cheapest per solve among agents with at least three quarters of the top score.')}</div>`;
}

/** The homepage block: today's top ten agents. */
function homeSection(d, T) {
  const b = d.agent_boards?.boards['terminal-bench'];
  if (!b) return '';
  const h = helpers(d, T);
  return `<section><h2>Agent leaderboard: which agent gets the job done?</h2>
<p class="sub">An agent is a tool plus the model inside it. ${answer(h, b)}</p>
${table(h, b, b.results.slice(0, 10))}
<p class="sub" style="margin-top:10px"><a href="/agents.html"><b>See all ${Object.values(d.agent_boards.boards).reduce((n, x) => n + x.count, 0)} agent results on ${Object.keys(d.agent_boards.boards).length} benchmarks →</b></a></p>
<p class="src">Source: <a href="${T.esc(b.url)}">${T.esc(b.name)} ${T.esc(b.version)}</a>, newest result ${T.esc(b.newest_result)}, retrieved ${T.day(b.retrieved_at)}. Cost per solve is our division: total run cost ÷ tasks solved.</p></section>`;
}

/** Same model, different agent: the spread on the one board that runs a full grid. */
function harnessSection(h, b) {
  if (!b) return '';
  const by = new Map();
  for (const r of b.results) { if (!by.has(r.model)) by.set(r.model, []); by.get(r.model).push(r); }
  const rows = [...by].filter(([, l]) => l.length >= 3).map(([m, l]) => ({ m, hi: l[0], lo: l[l.length - 1], n: l.length, gap: l[0].score_pct - l[l.length - 1].score_pct })).sort((p, q) => q.gap - p.gap);
  if (!rows.length) return '';
  const w = rows[0];
  return `<section id="agent-effect"><h2>How much does the agent matter?</h2>
<p class="sub">A lot. ${h.esc(w.m)} scores ${pct(w.lo.score_pct)} inside ${h.esc(w.lo.agent)} and ${pct(w.hi.score_pct)} inside ${h.esc(w.hi.agent)}: same model, same task sets, ${w.gap.toFixed(0)} points apart. The ${h.esc(b.name)} is the one board here that runs each model in several agents.</p>
<div class="tablewrap"><table><thead><tr><th class="sort">Model</th><th class="r">Agents tried</th><th>Best agent</th><th class="r sort">Score</th><th>Weakest agent</th><th class="r sort">Score</th><th class="r sort">Gap</th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${h.model(r.hi)}</b></td><td class="r">${r.n}</td><td>${h.esc(r.hi.agent)}</td><td class="r">${pct(r.hi.score_pct)}</td><td>${h.esc(r.lo.agent)}</td><td class="r">${pct(r.lo.score_pct)}</td><td class="r">${r.gap.toFixed(1)} pts</td></tr>`).join('')}</tbody></table></div>
<p class="src">Source: <a href="${h.esc(b.url)}">${h.esc(b.name)}</a>, dataset last changed ${h.esc(b.newest_result)}. No intervals are published for these scores, so small gaps may be noise.</p></section>`;
}

function agentsPage(d, T) {
  const h = helpers(d, T), a = d.agent_boards, bs = Object.values(a.boards), main = a.boards['terminal-bench'] || bs[0];
  const total = bs.reduce((n, b) => n + b.count, 0);
  const st = (s, extra = '') => `<span class="tag${s === 'active' ? ' yes' : s === 'paused' || s === 'stale' ? ' nc' : ''}">${STATUS_LABEL[s]}</span>${extra}`;
  const dir = bs.map(b => `<tr><td><b><a href="#${b.id}">${h.esc(b.name)}${b.version ? ` ${h.esc(b.version)}` : ''}</a></b><br><span class="src">${h.esc(b.by)}</span></td><td class="wide">${h.esc(b.what)}</td><td class="r">${b.count}</td><td>${h.esc(b.newest_result ?? '—')}</td><td>${st(b.status)}</td></tr>`).join('')
    + ALSO.map(b => `<tr><td><b><a href="${h.esc(b.url)}">${h.esc(b.name)}</a></b><br><span class="src">${h.esc(b.by)}</span></td><td class="wide">${h.esc(b.what)}</td><td class="r">—</td><td class="wide">${b.link ? `<a href="${b.link}">${h.esc(b.note)}</a>` : h.esc(b.note)}</td><td>${st(b.status)}</td></tr>`).join('');
  const section = b => `<section id="${b.id}"><h2>${h.esc(b.name)}${b.version ? ` ${h.esc(b.version)}` : ''} ${st(b.status)}</h2>
<p class="sub">${h.esc(b.what)}. ${h.esc(b.score_meaning)}.${b.status === 'stale' || b.status === 'slow' ? ` <b>The newest result is ${b.age_days} days old</b>, so recent agents and models may be missing.` : ''}</p>
${table(h, b, b.results.slice(0, b === main ? 100 : 20))}
<p class="src">Source: <a href="${h.esc(b.url)}">${h.esc(b.name)}</a> (${h.esc(b.by)}), newest result ${h.esc(b.newest_result ?? '—')}, retrieved ${h.day(b.retrieved_at)}.${b.count > 20 && b !== main ? ` Top 20 of ${b.count}; all of them are in <a href="/api/v1/agent-results.json">the JSON</a> and <a href="/api/v1/agent-results.csv">the CSV</a>.` : ''}</p></section>`;
  const body = `
<header class="hero"><div class="wrap">
<h1>AI agent leaderboard</h1>
<p class="answer">${answer(h, main)}</p>
<p class="sub">${total} published results for whole agents (a tool plus the model inside it) on ${bs.length} public benchmarks, with what each solved task costs. Every board stands alone: we never blend them into one score.</p>
<p class="stamp">Newest result <b>${h.esc(bs.map(b => b.newest_result).filter(Boolean).sort().pop())}</b> · checked daily</p>
</div></header>
<div class="wrap">
${pickCards(h, main)}
<section><h2>What a solved task costs</h2>
<p class="sub">Failed attempts cost money too, so we divide the whole bill by the tasks that got solved.</p>
${chart(h, main)}</section>
${section(main)}
${harnessSection(h, a.boards['open-agent'])}
<section id="boards"><h2>Which agent leaderboards are still updated?</h2>
<p class="sub">Benchmarks go quiet, and old rankings keep getting quoted. We date each board by its newest result: active within 60 days, slowing within 180, otherwise not updating.</p>
<div class="tablewrap"><table><thead><tr><th>Leaderboard</th><th class="wide">What it measures</th><th class="r">Results</th><th>Newest result</th><th>Status</th></tr></thead><tbody>${dir}</tbody></table></div></section>
${bs.filter(b => b !== main).map(section).join('\n')}
<section><h2>By agent</h2><div class="card">${paged(a).map(x => `<a href="/${pagePath(x.id)}">${h.esc(x.name)}</a> <span class="src">${x.results}</span>`).join(' · ')}</div>
<p class="src">The number is how many results we hold. For GitHub stars and activity, see <a href="/frameworks.html">agent frameworks</a>.</p></section>
<section id="format"><h2>Use this data</h2>
<div class="card"><p>Free, no key, with a link back: <a href="/api/v1/agent-results.json">agent-results.json</a> · <a href="/api/v1/agent-results.csv">agent-results.csv</a>. Agents can call the <code>agent_results</code> tool on our <a href="/mcp.html">MCP server</a>.</p>
<p style="margin-top:8px">Every result uses one open format with a <a href="/api/v1/schema/agent-result.json">JSON Schema</a>: benchmark and version, agent, model, effort, score, interval, cost, date and a link to the evidence. Publish your benchmark in it and other tools can read it too.</p>
<p style="margin-top:8px"><b>Cite as:</b> Agent Leaderboards, AI agent leaderboard, ${SITE}/agents.html, data of ${h.day(d.generated_at)}. Credit the benchmark as well.</p>
<p style="margin-top:8px">Missing or wrong result? Email <a href="mailto:hi@agentleaderboards.com">hi@agentleaderboards.com</a> with a link to the published run.</p></div></section>
<section><h2>Read it with care</h2><div class="card"><ul>
<li>A score belongs to the pair. The same model can do better or worse in another tool, and most boards test each model in only one.</li>
<li>Scores compare only inside one benchmark and one version of it.</li>
<li>Where intervals overlap, the data can't say which agent is better.</li>
<li>Cost is what the run cost at the time, at the effort shown. Your tasks and prices will differ.</li>
<li>We publish these results. We did not run them.</li></ul></div></section>
</div>`;
  const top = h.get(main, 'top_score');
  return T.layout('AI Agent Leaderboard: Agents Ranked by Tasks Solved and Cost', `${total} results for AI agents on ${bs.length} benchmarks. ${top.agent} with ${top.model} leads ${main.name} at ${pct(top.score_pct)}. See what each solved task costs.`,
    'agents', body, d, 'agents.html', STYLE + T.breadcrumbLd([['Agent Leaderboards', ''], ['AI agent leaderboard', 'agents.html']]) + T.rankedListLd(`${main.name} ${main.version ?? ''}: AI agents by tasks solved`, main.results.map(r => `${r.agent} with ${r.model}${r.effort ? ` (${r.effort})` : ''}`))
    + T.ldScript({ '@context': 'https://schema.org', '@type': 'Dataset', name: 'AI agent benchmark results', description: 'Published results of AI agents (tool plus model) on public agent benchmarks, with score, 95% interval, cost per solved task, date and source.', url: `${SITE}/agents.html`, isAccessibleForFree: true, license: `${SITE}/api.html`, creator: { '@type': 'Organization', name: 'Agent Leaderboards', url: `${SITE}/` },
      distribution: [{ '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE}/api/v1/agent-results.json` }, { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${SITE}/api/v1/agent-results.csv` }] }));
}

function agentPage(d, T, x) {
  const h = helpers(d, T), a = d.agent_boards;
  const mine = Object.values(a.boards).map(b => [b, b.results.filter(r => r.agent_id === x.id)]).filter(([, l]) => l.length);
  const [b0, l0] = mine[0], best = l0[0];
  const value = l0.filter(r => r.cost_per_solve_usd != null && r.score_pct >= 0.75 * best.score_pct).sort((p, q) => p.cost_per_solve_usd - q.cost_per_solve_usd)[0];
  const fw = d.frameworks.find(f => f.id === x.id && f.github);
  const lede = `${h.esc(x.name)}'s best published result on ${h.esc(b0.name)}${b0.version ? ` ${h.esc(b0.version)}` : ''} is <b>${pct(best.score_pct)}</b> with ${h.esc(best.model)}${best.effort ? ` (${h.esc(best.effort)} effort)` : ''}, #${best.rank} of ${b0.count}${best.cost_per_solve_usd ? `, at ${money(best.cost_per_solve_usd)} per solved task` : ''}.`
    + (value && value.id !== best.id ? ` Its cheapest option within three quarters of that score is ${h.esc(value.model)}: ${pct(value.score_pct)} at ${money(value.cost_per_solve_usd)}.` : '');
  const body = `
<header class="hero"><div class="wrap"><h1>${h.esc(x.name)}: benchmark results and cost</h1><p class="answer">${lede}</p>
<p class="stamp">Newest result <b>${h.esc(mine.flatMap(([, l]) => l.map(r => r.date)).filter(Boolean).sort().pop() ?? '—')}</b></p></div></header>
<div class="wrap">
${mine.map(([b, l]) => `<section><h2>${h.esc(b.name)}${b.version ? ` ${h.esc(b.version)}` : ''}</h2><p class="sub">${h.esc(b.what)}. # is the place among all ${b.count} results.${b.status === 'active' ? '' : ` The board's newest result is ${b.age_days} days old.`}</p>
${table(h, b, l, true)}
<p class="src">Source: <a href="${h.esc(b.url)}">${h.esc(b.name)}</a>, retrieved ${h.day(b.retrieved_at)}.</p></section>`).join('\n')}
${fw ? `<section><h2>Adoption</h2><div class="card">${T.num(fw.github.stars)} GitHub stars, last push ${h.day(fw.github.pushed_at)}. Stars measure attention, not tasks solved. <a href="/frameworks.html">All frameworks</a></div></section>` : ''}
<section><div class="card"><a href="/agents.html"><b>← The full AI agent leaderboard</b></a></div></section>
</div>`;
  return T.layout(`${x.name} Benchmark Results and Cost per Task`, `${x.name}: ${pct(best.score_pct)} on ${b0.name} with ${best.model}, #${best.rank} of ${b0.count}. Every published result by model, with cost per solved task.`,
    'agents', body, d, pagePath(x.id), T.breadcrumbLd([['Agent Leaderboards', ''], ['AI agent leaderboard', 'agents.html'], [x.name, pagePath(x.id)]]));
}

/** Writes pages and data; returns the paths for the sitemap. */
function build(d, write, T) {
  if (!d.agent_boards || !Object.keys(d.agent_boards.boards).length) return [];
  buildData(d, write);
  write('agents.html', agentsPage(d, T));
  const pages = paged(d.agent_boards);
  for (const x of pages) write(pagePath(x.id), agentPage(d, T, x));
  return ['agents.html', ...pages.map(x => pagePath(x.id))];
}

/** Plain-text block for llms.txt and leaderboard.md. */
function textSection(d) {
  const b = d.agent_boards?.boards['terminal-bench'];
  if (!b) return '';
  return `Top AI agents (tool + model) on ${b.name} ${b.version} (source: tbench.ai, newest result ${b.newest_result}; cost per solve = run cost / tasks solved):
${b.results.slice(0, 10).map(r => `${r.rank}. ${r.agent} + ${r.model}${r.effort ? ` (${r.effort})` : ''} — ${pct(r.score_pct)} solved, ${money(r.cost_per_solve_usd)} per solve`).join('\n')}
Best value: ${(r => `${r.agent} + ${r.model} — ${pct(r.score_pct)} solved, ${money(r.cost_per_solve_usd)} per solve`)(b.results.find(r => r.id === b.picks.best_value) || b.results[0])}
`;
}

/** Best Terminal-Bench line for one agent, for the compare pages. */
function bestLine(d, id, T) {
  const b = d.agent_boards?.boards['terminal-bench'];
  const r = b?.results.find(x => x.agent_id === id);
  return r ? `<p><b>${T.esc(b.name)} ${T.esc(b.version)}</b>: ${pct(r.score_pct)} with ${T.esc(r.model)}, #${r.rank} of ${b.count}, ${money(r.cost_per_solve_usd)} per solved task. <a href="/${pagePath(id)}">All results</a></p>` : '';
}

module.exports = { bestLine, build, buildAgents, homeSection, textSection, modelLinker, agentOf, schema, FIELDS, paged, pagePath, statusOf };
