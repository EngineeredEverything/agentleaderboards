#!/usr/bin/env node
// Build stage: merge data/sources/*.json snapshots into the canonical
// data/leaderboard.json, then statically generate every human page and
// machine endpoint. Pure generation — no network calls here.

const fs = require('fs');
const path = require('path');
const config = require('./config');
const templates = require('./templates');
const matcher = require('./match');
const router = require('./router');
const growth = require('./growth');
const tutorials = require('./tutorials');
const hero = require('./hero');
const modelPages = require('./models');
const askIndex = require('./ask-index');
const askPage = require('./ask-page');
const keysPages = require('./keys-pages');
const mcpPages = require('./mcp-pages');
const agents = require('./agents');

const ROOT = path.join(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'data', 'sources');

function loadSnapshot(name, optional = false) {
  const file = path.join(SRC_DIR, `${name}.json`);
  if (optional && !fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const WRITTEN = new Set();
function write(rel, content) {
  WRITTEN.add(rel.replace(/\\/g, '/'));
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Write beside the file, then rename: the 15-minute refresh rebuilds while the
  // API and the web server are reading these files, and an in-place write let a
  // reader get half a file (a 500 from the API, or a broken all.json cached by an SDK).
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
  console.log(`✓ wrote ${rel} (${(content.length / 1024).toFixed(1)} KB)`);
}

// ---------- normalize models (OpenRouter) ----------
// Licences of open-weight models, read from each model's Hugging Face card by
// fetch.js (hf_licences.json). Missing or unreachable -> null, never guessed.
const hostPrices = require('./host-prices');
const schedulePrice = require('./schedule-price');
function loadHostPrices() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'sources', 'host_prices.json'), 'utf8')).payload || {}; }
  catch { return {}; }
}

function loadLicences() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'sources', 'hf_licences.json'), 'utf8')).payload || {}; }
  catch { return {}; }
}

// Display name for a provider slug: our own name where we have one, otherwise
// the catalog's own prefix ("NVIDIA: Nemotron ..." -> "NVIDIA"), otherwise the slug.
function providerName(slug, m) {
  if (config.providers[slug]) return config.providers[slug];
  const pre = /^([^:]{2,40}):\s/.exec(m.name || '');
  return pre ? pre[1].trim() : slug;
}

// USD per million tokens, kept to 4 decimals so cheap models aren't rounded
// away ($0.02475 used to read $0.02). A negative catalog price means "varies",
// and a model billed per request with zero token prices has no per-token price:
// both are null, never shown as free.
const licenceNames = require('./licences');
function perMtok(pricing, key) {
  if (!pricing || pricing[key] == null) return null;
  const v = parseFloat(pricing[key]);
  if (!Number.isFinite(v) || v < 0) return null;
  const perRequest = parseFloat(pricing.request || 0) > 0;
  if (v === 0 && perRequest && !(parseFloat(pricing.prompt) > 0 || parseFloat(pricing.completion) > 0)) return null;
  return +(v * 1e6).toFixed(4);
}

function buildModels(snap) {
  const seen = new Map(); // provider -> models
  const licences = loadLicences();
  const hostPriceData = loadHostPrices();
  for (const m of snap.payload) {
    if (m.id.includes(':')) continue; // skip :free/:beta/:thinking variants
    const provider = m.id.split('/')[0];
    // Every text model in the catalog is listed (open-weight and closed alike);
    // config.providers only supplies nicer display names.
    if (m.expiration_date && new Date(m.expiration_date) < new Date()) continue; // retired by its host
    const arch = m.architecture || {};
    if (!(arch.output_modalities || []).includes('text')) continue;
    // Routers (OpenRouter Auto, Fusion, Switchyard, ...) pick another model per
    // request. They are not models, and the catalog prices them at -1 ("varies").
    if (arch.tokenizer === 'Router') continue;
    const sp = m.supported_parameters || [];
    // OpenRouter republishes Artificial Analysis indices for some models. Kept as
    // a separate, separately-attributed signal — never merged into the arena
    // scores, which measure a different thing on a different scale.
    const aa = (m.benchmarks || {}).artificial_analysis || null;
    // Some models are priced by UTC day/hour. A single scalar price would be
    // wrong for part of every day, so we flag it rather than quietly average.
    const overrides = (m.pricing || {}).overrides || null;
    const weekly = schedulePrice.weeklyAverage(m.pricing);
    const model = {
      id: m.id,
      name: m.name.replace(/^[^:]+:\s*/, ''), // "Qwen: Qwen3.8 Max" -> "Qwen3.8 Max"
      provider,
      provider_name: providerName(provider, m),
      released: new Date(m.created * 1000).toISOString().slice(0, 10),
      context_length: m.context_length || null,
      input_modalities: arch.input_modalities || ['text'],
      // Time-of-day schedules (peak/off-peak): headline is the week's average, not the rate at fetch time.
      price_input_per_mtok: weekly ? +(weekly.prompt * 1e6).toFixed(4) : perMtok(m.pricing, 'prompt'),
      price_output_per_mtok: weekly ? +(weekly.completion * 1e6).toFixed(4) : perMtok(m.pricing, 'completion'),
      price_basis: weekly ? 'weekly_average_of_time_schedule' : 'list',
      // Cached-input prices, where the catalog lists them (prompt caching changes the real cost a lot).
      price_cache_read_per_mtok: perMtok(m.pricing, 'input_cache_read'),
      price_cache_write_per_mtok: perMtok(m.pricing, 'input_cache_write'),
      // Open weights: the catalog's own flag plus the Hugging Face repo it names.
      // The price below is still the hosted API price; self-hosting cost depends
      // on your hardware, so we don't invent one.
      open_weight: m.is_open_weight === true,
      weights: m.is_open_weight === true && m.hugging_face_id ? {
        hf_id: m.hugging_face_id,
        url: `https://huggingface.co/${m.hugging_face_id}`,
        licence: licences[m.hugging_face_id]?.license ?? null,
        licence_name: licenceNames.name(licences[m.hugging_face_id]?.license),
        non_commercial: licenceNames.nonCommercial(licences[m.hugging_face_id]?.license),
        gated: licences[m.hugging_face_id]?.gated ?? null,
        licence_source: licences[m.hugging_face_id] ? 'Hugging Face model card' : null,
      } : null,
      // The date the host says it stops serving this model (OpenRouter's
      // expiration_date), or null. Picks skip a model retiring within 30 days.
      retires_on: m.expiration_date ? String(m.expiration_date).slice(0, 10) : null,
      tool_calling: sp.includes('tools'),
      json_mode: sp.includes('response_format') || sp.includes('structured_outputs'),
      structured_outputs: sp.includes('structured_outputs'),
      reasoning: sp.includes('reasoning') || sp.includes('include_reasoning'),
      price_varies_by_schedule: !!(overrides && overrides.length),
      price_schedule: overrides && overrides.length ? overrides : null,
      // Range across every host that sells this open-weight model (null with one host or no data).
      price_range: m.is_open_weight === true && hostPriceData[m.id] ? hostPrices.rangeFor(hostPriceData[m.id].endpoints) : null,
      artificial_analysis: aa ? {
        intelligence_index: aa.intelligence_index ?? null,
        coding_index: aa.coding_index ?? null,
        agentic_index: aa.agentic_index ?? null,
        source: 'Artificial Analysis, via the OpenRouter model catalog',
        source_url: 'https://artificialanalysis.ai/',
      } : null,
      source: snap.source,
    };
    if (!seen.has(provider)) seen.set(provider, []);
    seen.get(provider).push(model);
  }
  let models = [];
  for (const list of seen.values()) {
    list.sort((a, b) => b.released.localeCompare(a.released));
    models.push(...(config.maxModelsPerProvider ? list.slice(0, config.maxModelsPerProvider) : list));
  }
  models.sort((a, b) => b.released.localeCompare(a.released));
  if (config.maxModelsTotal) models = models.slice(0, config.maxModelsTotal);

  const cutoff = new Date(Date.now() - config.newReleaseWindowDays * 86400e3).toISOString().slice(0, 10);
  const newReleases = models.filter(m => m.released >= cutoff);
  return { models, newReleases };
}

// ---------- normalize SWE-bench ----------
function buildSwebench(snap) {
  const boards = {};
  for (const board of snap.payload) {
    const results = (board.results || [])
      .map(r => ({
        name: r.name,
        resolved_pct: r.resolved != null ? +parseFloat(r.resolved).toFixed(2) : null,
        date: r.date || null,
        logs_public: r.logs === true || r.logs === 'true' || undefined,
        checked: r.checked === true || r.checked === 'true' || undefined,
        oss: r.oss === true || r.oss === 'true' || undefined,
      }))
      .filter(r => r.resolved_pct != null)
      .sort((a, b) => b.resolved_pct - a.resolved_pct);
    // A board's retrieval date is NOT its freshness: swebench.com is fetched daily,
    // but upstream may not have accepted a submission in months. Report when the
    // board itself last moved so a fresh fetch never implies fresh data.
    const dates = results.map(r => r.date).filter(Boolean).sort();
    boards[board.name] = {
      count: results.length,
      top: results.slice(0, config.swebenchTopN),
      newest_entry: dates.length ? dates[dates.length - 1] : null,
      oldest_entry: dates.length ? dates[0] : null,
      verification: {
        maintainer_checked: results.filter(r => r.checked).length,
        submitter_reported: results.filter(r => !r.checked).length,
        note: 'Entries marked checked were re-run by the SWE-bench maintainers; the rest are submitter-reported with logs.',
      },
    };
  }
  return boards;
}

/** Whole days between an ISO date and now — used to state staleness plainly. */
const daysSince = (iso) => iso ? Math.floor((Date.now() - Date.parse(iso)) / 86400e3) : null;

// ---------- frameworks (config + GitHub) ----------
function buildFrameworks(snap) {
  const frameworks = config.frameworks.map(fw => {
    const gh = fw.repo ? snap.payload[fw.repo] : null;
    return {
      id: fw.id,
      name: fw.name,
      category: fw.category,
      language: gh?.language || fw.language,
      homepage: fw.homepage,
      // only link/expose the repo once it's publicly fetchable
      repo: fw.repo && gh ? `https://github.com/${fw.repo}` : null,
      note: fw.note,
      spotlight: fw.spotlight || undefined,
      github: gh ? {
        stars: gh.stars, forks: gh.forks, open_issues: gh.open_issues,
        pushed_at: gh.pushed_at, license: gh.license, description: gh.description,
      } : null,
    };
  });
  frameworks.sort((a, b) => (b.github?.stars ?? -1) - (a.github?.stars ?? -1));
  return frameworks;
}

// Record in api/v1/freshness.json whether the last build passed, so the MCP
// server, the quick refresh (which retries) and the daily team check can see a
// stalled site. The quick refresh owns the other fields; keep them.
function markBuild(ok) {
  const file = path.join(ROOT, 'api', 'v1', 'freshness.json');
  let f = {};
  try { f = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (ok) { delete f.build_pending; delete f.build_failed_at; delete f.build_failed_since; }
  else { const now = new Date().toISOString(); f.build_pending = true; f.build_failed_at = now; f.build_failed_since = f.build_failed_since || now; }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(f));
  fs.renameSync(tmp, file);
}

// ---------- main ----------
const orSnap = loadSnapshot('openrouter');
const swSnap = loadSnapshot('swebench');
const ghSnap = loadSnapshot('github');
const lmSnap = loadSnapshot('lmarena', true);
// Arena sometimes lists one name twice; keep the most-voted row everywhere.
if (lmSnap) for (const [name, b] of Object.entries(lmSnap.payload)) {
  if (!b || !Array.isArray(b.models)) continue;
  const n = b.models.length;
  b.models = matcher.dedupeRows(b.models);
  if (b.models.length < n) console.log(`Arena ${name}: ${n - b.models.length} duplicate name(s), kept the most-voted row`);
}
const catSnap = loadSnapshot('or_categories', true);

const { models, newReleases } = buildModels(orSnap);
const swebench = buildSwebench(swSnap);
const frameworks = buildFrameworks(ghSnap);

const sources = {
  openrouter: { label: config.sources.openrouter.label, url: orSnap.source, retrieved_at: orSnap.retrieved_at },
  swebench: {
    label: config.sources.swebench.label, url: swSnap.source, retrieved_at: swSnap.retrieved_at,
    // Stated explicitly: we fetch daily, but the upstream board itself is months old.
    board_last_updated: swebench['Verified']?.newest_entry ?? null,
    board_stale_days: daysSince(swebench['Verified']?.newest_entry),
    freshness_note: 'We re-fetch this board daily, but SWE-bench itself has not accepted a new Verified submission since the date in board_last_updated. Retrieval date is not data freshness.',
  },
  github: { label: config.sources.github.label, url: 'https://api.github.com', retrieved_at: ghSnap.retrieved_at },
};
if (lmSnap) sources.lmarena = { label: 'Arena leaderboard dataset', url: lmSnap.source, retrieved_at: lmSnap.retrieved_at, license: lmSnap.license, attribution: lmSnap.attribution };
if (models.some(m => m.artificial_analysis)) sources.artificial_analysis = {
  label: 'Artificial Analysis indices (Intelligence / Coding / Agentic)',
  url: 'https://artificialanalysis.ai/',
  via: 'Republished inside the OpenRouter model catalog',
  retrieved_at: orSnap.retrieved_at,
  attribution: 'Artificial Analysis (artificialanalysis.ai)',
  note: 'Reported alongside, never merged into, the human-preference arena scores — they measure different things on different scales.',
};
if (catSnap) sources.or_categories = { label: 'OpenRouter category rankings', url: catSnap.source, retrieved_at: catSnap.retrieved_at };

// Per-task routing tables (capability vs cost). Requires the LMArena snapshot.
const routes = lmSnap ? router.build(lmSnap.payload, models, matcher, sources) : {};
// Every ranked position must match the source it cites. This runs before any
// file is written: on a failure the build stops and the last good site stays up.
const sourceAudit = lmSnap ? require('./source-audit').audit({
  routes, boards: lmSnap.payload, models, matcher, router,
  allow: (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'audit-allow.json'), 'utf8')).arena_names || []; } catch { return []; } })(),
}) : null;
if (sourceAudit) {
  for (const w of sourceAudit.warnings) console.warn(`source audit warning: ${w}`);
  if (sourceAudit.status === 'fail') {
    for (const f of sourceAudit.failures) console.error(`source audit FAILED: ${f}`);
    // Say so publicly: the check page is the one file a failed build writes, so
    // anyone (or any agent) reading it sees that the site shows older data and why.
    let prev = null;
    try { prev = JSON.parse(fs.readFileSync(path.join(ROOT, 'api', 'v1', 'source-audit.json'), 'utf8')); } catch {}
    const siteFrom = prev ? (prev.status === 'pass' ? prev.checked_at : prev.site_data_from || null) : null;
    write('api/v1/source-audit.json', JSON.stringify({ ...sourceAudit, site_data_from: siteFrom,
      note: 'The latest rebuild stopped because some ranks did not match their source. The site still shows the last build that passed this check.' }, null, 2));
    markBuild(false);
    console.error('FATAL: ranks do not match their source; only the check page and freshness.json were written, the last good site stays up.');
    process.exit(1);
  }
  console.log(`✓ source audit passed: ${Object.keys(sourceAudit.boards).length} boards, every row matches Arena ${lmSnap.payload.overall?.published || ''}`);
}
const usage = catSnap ? catSnap.payload : null;

// Attach each model's headline capability scores so the model table can show them.
if (lmSnap) {
  const boards = { general: 'overall', coding: 'coding', agentic: 'agent_overall' };
  const idxs = Object.fromEntries(Object.entries(boards)
    .filter(([, b]) => lmSnap.payload[b])
    .map(([k, b]) => [k, { idx: matcher.indexArenaRows(lmSnap.payload[b].models), scale: lmSnap.payload[b].scale }]));
  for (const m of models) {
    m.capability = {};
    for (const [key, { idx, scale }] of Object.entries(idxs)) {
      const hit = matcher.lookup(idx, m.id);
      m.capability[key] = hit ? { score: hit.score, scale, rank: hit.rank, measured_variant: hit.variant } : null;
    }
    m.price_blended_per_mtok = router.blended(m);
  }
}

// Whole agents (tool + model) on public agent benchmarks. Each snapshot is optional:
// before the first fetch, or if a source is gone for good, its board is left out.
const agentSnaps = { tbench: loadSnapshot('agent_terminalbench', true), tau: loadSnapshot('agent_tau', true), open: loadSnapshot('agent_open', true) };
const agentBoards = agents.buildAgents({ ...agentSnaps, swe: swSnap, models, today: new Date().toISOString().slice(0, 10) });
if (agentSnaps.tbench) sources.terminal_bench = { label: `Terminal-Bench ${agentSnaps.tbench.payload.version}`, url: agentSnaps.tbench.source, retrieved_at: agentSnaps.tbench.retrieved_at, board_last_updated: agentBoards.boards['terminal-bench'].newest_result, board_stale_days: agentBoards.boards['terminal-bench'].age_days };
if (agentSnaps.tau) sources.tau_bench = { label: 'τ-bench submissions', url: agentSnaps.tau.source, retrieved_at: agentSnaps.tau.retrieved_at, license: 'MIT', board_last_updated: agentBoards.boards['tau-bench-banking']?.newest_result ?? null, board_stale_days: agentBoards.boards['tau-bench-banking']?.age_days ?? null };
if (agentSnaps.open) sources.open_agent = { label: 'Open Agent Leaderboard results', url: agentSnaps.open.source, retrieved_at: agentSnaps.open.retrieved_at, license: 'CDLA-Permissive-2.0', board_last_updated: agentSnaps.open.payload.last_modified, board_stale_days: daysSince(agentSnaps.open.payload.last_modified) };

const data = {
  site: config.siteUrl,
  generated_at: new Date().toISOString(),
  policy: 'Every metric traces to a public source with a retrieved-at timestamp. Missing data is shown as null, never estimated.',
  source_audit: sourceAudit ? { status: sourceAudit.status, checked_at: sourceAudit.checked_at, warnings: sourceAudit.warnings.length, detail: '/api/v1/source-audit.json' } : null,
  sources,
  counts: {
    models: models.length, providers: new Set(models.map(m => m.provider)).size,
    frameworks: frameworks.length, swebench_verified_entries: swebench['Verified']?.count ?? 0,
    routing_tasks: Object.keys(routes).length,
  },
  new_releases: newReleases,
  models,
  frameworks,
  agent_boards: agentBoards,
  swebench,
  routes,
  usage_rankings: usage,
};

// Provenance, so any archived day can be traced to the code that built it.
data.build = (() => {
  let commit = null;
  try { commit = require('child_process').execSync('git rev-parse HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null; } catch { /* not a git checkout */ }
  return { commit, schema_version: require('./machine').SCHEMA_VERSION, node: process.version };
})();

write('data/leaderboard.json', JSON.stringify(data, null, 2));

// Machine endpoints (static JSON, CORS added by nginx)
write('api/v1/leaderboard.json', JSON.stringify(data));
if (sourceAudit) write('api/v1/source-audit.json', JSON.stringify({ ...sourceAudit, site_data_from: sourceAudit.checked_at }, null, 2));
write('api/v1/models.json', JSON.stringify({ generated_at: data.generated_at, source: data.sources.openrouter, models }));
write('api/v1/frameworks.json', JSON.stringify({ generated_at: data.generated_at, source: data.sources.github, frameworks }));
write('api/v1/swebench.json', JSON.stringify({ generated_at: data.generated_at, source: data.sources.swebench, boards: swebench }));

// --- Routing endpoints: one file per task, plus an index and an everything file ---
const routeList = Object.values(routes).map(r => ({
  task: r.task, label: r.label, description: r.description,
  endpoint: `/api/v1/route/${r.task}.json`,
  capability_metric: r.capability_metric.name,
  model_count: r.model_count,
  best_capability: r.picks.best_capability?.id ?? null,
  best_value: r.picks.best_value?.id ?? null,
}));
for (const r of Object.values(routes)) {
  write(`api/v1/route/${r.task}.json`, JSON.stringify({ generated_at: data.generated_at, ...r }));
}
write('api/v1/route/index.json', JSON.stringify({
  generated_at: data.generated_at,
  description: 'Per-task model routing: capability vs blended price, with an objective Pareto frontier and practical picks. One file per task; fetch all.json for everything at once.',
  how_to_choose: 'Pick the task closest to your workload, then either take picks.best_value, or filter models[] yourself by price/context/tool_calling. pareto_frontier lists ids where nothing tracked is both better and cheaper.',
  blended_price_formula: `(input x ${router.BLEND_INPUT} + output x ${router.BLEND_OUTPUT}) / ${router.BLEND_INPUT + router.BLEND_OUTPUT} USD per million tokens`,
  caveats: [
    'Capability comes from human pairwise preference votes (Arena, formerly LMArena), not a fixed correctness test set.',
    'Models with no score on a board are omitted from that task rather than assigned an estimate.',
    'measured_variant tells you exactly which published entry a score came from (e.g. a -high effort variant).',
  ],
  task_count: routeList.length,
  tasks: routeList,
}, null, 2));
write('api/v1/route/all.json', JSON.stringify({ generated_at: data.generated_at, sources: data.sources, tasks: routes }));
if (usage) write('api/v1/usage.json', JSON.stringify({
  generated_at: data.generated_at, source: data.sources.or_categories,
  note: 'Models ranked by real usage share within each category on OpenRouter — revealed preference, not capability.',
  categories: usage,
}));
// OpenAPI spec and CSV downloads (see machine.js).
const machine = require('./machine');
machine.buildMachine(data, write);
write('api/v1/index.json', JSON.stringify({
  name: 'AgentLeaderboards API',
  version: 'v1',
  schema_version: machine.SCHEMA_VERSION,
  generated_at: data.generated_at,
  openapi: '/api/v1/openapi.json',
  base: config.siteUrl + '/api/v1/',
  auth: 'none',
  ...(keysPages.LIVE ? { optional_keys: { signup: 'POST /api/v1/keys', me: 'GET /api/v1/keys/me', docs: '/api.html#keys', terms: '/api-terms.html', note: 'Data needs no key. A free key only raises limits on endpoints that run code.' } } : {}),
  cors: '*',
  update_frequency: 'daily',
  attribution: 'Free to use with a link back to https://agentleaderboards.com',
  endpoints: {
    '/api/v1/leaderboard.json': 'Everything: models, frameworks, SWE-bench boards, sources',
    '/api/v1/models.json': 'Frontier models with live pricing, context, modalities, tool-calling support',
    '/api/v1/freshness.json': 'When prices and the model list were last checked against the source (every 15 minutes) and last changed',
    '/api/v1/agent-results.json': 'AI agents (tool + model) ranked on public agent benchmarks: score, 95% interval, cost per solved task, date, source',
    '/api/v1/schema/agent-result.json': 'JSON Schema of one agent result: the open format agent-results.json uses',
    '/api/v1/frameworks.json': 'Agent framework standings with live GitHub metrics',
    '/api/v1/swebench.json': 'SWE-bench leaderboard extracts (Verified, Lite, Multilingual, bash-only)',
    '/api/v1/route/index.json': 'Per-task routing: every task board, what it measures, current picks',
    '/api/v1/route/{task}.json': 'One task board: ranked models with score, confidence interval, price, Pareto frontier, picks',
    '/api/v1/route/all.json': 'Every task board in one fetch',
    '/api/v1/usage.json': 'Usage share per category on OpenRouter (popularity, not capability)',
    '/api/v1/changes.json': 'What moved over 7 and 30 days: new leaders, climbers, new models, price changes',
    '/api/v1/events.json': 'New models, dropped models and price changes as first seen (every 15 minutes), newest first. Same entries as /feed.xml (Atom) and /feed.json (JSON Feed)',
    '/api/v1/badges.json': 'Rank badge catalog for READMEs and model cards',
    '/api/v1/openapi.json': 'OpenAPI 3.1 description of this API',
    '/api/v1/status.json': 'Freshness of every source and its evidence class (verified, third-party measured, vendor reported)',
    '/api/v1/hero.json': 'The homepage headline, its five answers and the top 10 standings it is drawn from',
    '/api/v1/route-prompt': 'POST a prompt (or its first part) and limits; get its task type, the best-value model, two alternatives and cost per call. Rules only, prompt not stored. Docs: /api.html#route-prompt',
    '/api/v1/ask-index.json': 'Everything the Ask box (/ask.html) may say: per-board rows with rank, 95% interval, tier and price, plus models and frameworks. Answer engine: /js/ask-engine.js',
  },
  downloads: {
    '/api/v1/models.csv': 'All tracked models as CSV',
    '/api/v1/agent-results.csv': 'Every agent result as CSV',
    '/api/v1/route/{task}.csv': 'One task board as CSV',
  },
  task_ids: Object.keys(routes),
  other_machine_endpoints: { '/feed.xml': 'Atom feed of new models and price changes', '/feed.json': 'JSON Feed of new models and price changes', '/llms.txt': 'LLM-oriented site summary', '/leaderboard.md': 'Full leaderboard as markdown', '/.well-known/agent.json': 'Agent manifest' },
}, null, 2));

// Text surfaces + HTML pages
write('llms.txt', templates.llmsTxt(data));
write('leaderboard.md', templates.leaderboardMd(data));
// Markdown twins for content negotiation: nginx serves these to clients that
// send `Accept: text/markdown`, and at the same path with a .md suffix, so one
// canonical URL works for both people and agents.
write('md/index.md', templates.leaderboardMd(data));
write('md/router.md', templates.routerMd(data, routes));
write('.well-known/agent.json', JSON.stringify(templates.agentManifest(data), null, 2));
// Agent Skills discovery (agentskills.io well-known index): lets Hermes Agent and
// other skill clients install the model-choice skill straight from this site, e.g.
//   hermes skills install well-known:https://agentleaderboards.com/.well-known/skills/choose-ai-model
{
  const skillMd = fs.readFileSync(path.join(ROOT, 'integrations', 'agent-skill', 'SKILL.md'), 'utf8');
  const skillDesc = (skillMd.match(/^description:\s*(.+)$/m) || [])[1] || '';
  write('.well-known/skills/index.json', JSON.stringify({ skills: [{ name: 'choose-ai-model', description: skillDesc.trim(), files: ['SKILL.md'] }] }, null, 2));
  write('.well-known/skills/choose-ai-model/SKILL.md', skillMd);
}
write('robots.txt', templates.robotsTxt());
// IndexNow ownership file, only when the key is configured (see indexnow.js).
const indexNowKey = process.env.INDEXNOW_KEY ?? config.indexNowKey ?? '';
if (/^[A-Za-z0-9-]{8,128}$/.test(indexNowKey)) write(`${indexNowKey}.txt`, indexNowKey);
// Google Search Console ownership file. Written by the build so the stale-page sweep keeps it.
if (/^google[0-9a-f]{8,32}\.html$/.test(config.googleVerificationFile || '')) write(config.googleVerificationFile, `google-site-verification: ${config.googleVerificationFile}`);
// Badges, comparison pages and the "what moved" page: built for sharing and links.
const growthPaths = Object.keys(routes).length ? growth.buildGrowth(data, write, ROOT) : [];
// Hands-on tutorials that use the free API (each ships an import file).
const tutorialPaths = tutorials.buildTutorials(data, write);
// One page per model, linked from every model name on the homepage.
const keyPaths = keysPages.build(data, write, templates);
// MCP docs page (when config.mcpServer) and the privacy page (always).
const mcpPaths = mcpPages.build(data, write, templates);
// The router library's landing page (local routing: prompts stay on the user's machine).
mcpPaths.push(...require('./local-router-page').build(data, write, templates));
// The agent leaderboard, a page per agent, and their open data.
const agentPaths = agents.build(data, write, templates);
const modelPaths = modelPages.buildModelPages(data, write, growthPaths.filter(p => p.startsWith('compare/') && p.endsWith('.html')));
// Feeds of new models and price changes (/feed.xml, /feed.json, /api/v1/events.json).
require('./events').build(SRC_DIR, orSnap.payload || [], orSnap.retrieved_at || data.generated_at,
  modelPaths.filter(p => p.startsWith('model/')).map(p => p.slice(6, -5)), write);
// The paths the sitemap will list. The sitemap itself is written at the very end
// of the build: <lastmod> comes from hashing each page as it sits on disk, and the
// core pages (index.html, models.html, frameworks.html, api.html and the rest) are
// written further down, after the hero and weave stages. Hashing here would read
// the PREVIOUS build's copy of those and date them one build late.
const sitemapExtra = [...agentPaths, ...growthPaths, ...tutorialPaths, ...modelPaths, ...keyPaths, ...mcpPaths, ...(Object.keys(routes).length ? ['ask.html'] : [])];
// The climb: homepage hero drawn from today's agent board, plus a standalone
// SVG per board. Rank arrows compare with the newest daily snapshot that is at
// least 7 days old, when the server's history archive has one.
const weekAgo = growth.loadHistory(ROOT, data.generated_at, 7);
hero.buildHeroFiles(data, write, weekAgo);
// Timeline and woven ribbons: each board's last 30 observed days, from the
// tapestry's canonical observations (data/weave/<board>-observations.json),
// as one standings snapshot per day (oldest first).
const timelineFor = (task) => {
  const r = data.routes?.[task];
  let obs = null;
  try { obs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'weave', `${task}-observations.json`), 'utf8')); } catch { return []; }
  if (!r || !obs?.days || obs.demo) return [];
  const elo = /elo/i.test(obs.metric?.scale || '');
  // Rank among the models this board lists today, so a day's rank and today's line up.
  const listed = new Set(r.models.map(m => m.id));
  const today = data.generated_at.slice(0, 10);
  return obs.days.filter(day => day.status === 'observed' && day.date < today && (day.models || []).length >= 3).slice(-30).map(day => {
    const ms = [...day.models].filter(m => m.score != null && listed.has(m.id)).sort((x, y) => y.score - x.score);
    if (ms.length < 3) return null;
    const top = ms[0].score;
    const models = ms.map(m => ({ id: m.id, name: m.name, provider: m.provider, capability: {
      score: m.score, points_behind_leader: top - m.score,
      retention_vs_leader: elo ? 1 / (1 + Math.pow(10, (top - m.score) / 400)) : (top > 0 ? m.score / top : null) } }));
    return { day: day.date, snap: { generated_at: `${day.date}T12:00:00Z`, routes: { [task]: { retention: { parity_value: elo ? 0.5 : 1 }, models } } } };
  }).filter(Boolean);
};
const heroHtml = hero.heroInline(data, 'agentic', weekAgo, timelineFor('agentic'));
// The other mountains on the homepage switcher: prebuilt fragments the page
// fetches when a tab is pressed (each tab also links to that board's page).
const heroFrags = hero.HERO_BOARDS.filter(([t]) => data.routes?.[t]).map(([t]) => {
  const html = t === 'agentic' ? heroHtml : hero.heroInline(data, t, weekAgo, timelineFor(t));
  if (html) write(`hero/frag-${t}.html`, html);
  return html || '';
}).join('');
// The panel only needs the models the page actually links with data-model.
const linked = new Set([...(templates.indexPage(data, heroHtml) + heroFrags).matchAll(/data-model="([^"]+)"/g)].map(x => x[1]));
write('index.html', templates.indexPage(data, heroHtml + modelPages.modelPanel(data, new Set(data.models.map(m => m.id).filter(id => linked.has(templates.esc(id)))))));
// Lab prototype (not linked, noindex): the living tapestry, woven from
// data/weave/<board>-observations.json (written on the server by
// pipeline/history-export.js), or from the labelled demonstration file.
require('./weave').buildWeave(write, ROOT);
const heroJson = hero.heroData(data, 'agentic', weekAgo);
if (heroJson) write('api/v1/hero.json', JSON.stringify(heroJson, null, 2));
// Ask box: one compact file the answer engine (js/ask-engine.js) reads, in the
// browser and in server/ask-server.js. Answers can only cite what is in it.
if (Object.keys(routes).length) {
  write('api/v1/ask-index.json', JSON.stringify(askIndex.buildAskIndex(data)));
  write('ask.html', askPage.askPage(data));
}
write('frameworks.html', templates.frameworksPage(data));
write('methodology.html', templates.methodologyPage(data));
write('models.html', templates.modelsPage(data));
write('404.html', templates.notFoundPage(data));
write('best-open-weight-models.html', templates.openWeightPage(data));
write('conflicts.html', templates.conflictsPage(data));
write('api.html', templates.apiPage(data));
if (Object.keys(routes).length) {
  write('router.html', templates.routerPage(data, routes));
  write('embed.html', templates.embedIndexPage(data));
  // One landing page per task: a real filtered view of the same measured data.
  // Plus embeddable widgets at a few sizes — free to use, attribution required,
  // which turns every consumer into a link back.
  for (const r of Object.values(routes)) {
    write(`best-model-for-${r.task}.html`, templates.taskPage(data, r));
    for (const n of [5, 10, 15, 20, 25]) {
      write(`embed/${r.task}-${n}.html`, templates.embedWidget(data, r, n));
    }
  }
}

// Leftover pages: files in fully generated folders that this build didn't
// write (badges are neutralised, not deleted; see below) (a model that left the catalog, a comparison no longer picked). They
// would otherwise stay online, unlinked and out of date. Only these folders,
// only .html and .svg, and never when the build wrote almost nothing there.
const NEUTRAL_BADGE = growth.badgeSvg('AgentLeaderboards', 'see current rank', '#5a6170', 'This model is not in the top 25 on any AgentLeaderboards board today');
for (const dir of ['model', 'compare', 'badge', 'embed', 'agent']) {
  const base = path.join(ROOT, dir);
  if (!fs.existsSync(base)) continue;
  const written = [...WRITTEN].filter(p => p.startsWith(dir + '/')).length;
  if (written < 10) { console.log(`  sweep ${dir}/: skipped (only ${written} written)`); continue; }
  let removed = 0, retired = 0;
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) { walk(f); continue; }
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (!/\.(html|svg)$/.test(e.name) || WRITTEN.has(rel)) continue;
    // A badge may be embedded on someone else's site: never break it. Turn a
    // badge whose model left the top 25 into a neutral "see current rank" one.
    // Already-neutral badges are left as they are, so the count only shows new ones.
    if (dir === 'badge') { if (fs.readFileSync(f, 'utf8') !== NEUTRAL_BADGE) { fs.writeFileSync(f, NEUTRAL_BADGE); removed++; } }
    // A model page someone bookmarked or linked keeps working: it becomes a
    // short "retired" page (noindex) that points to today's picks on its old board.
    else if (dir === 'model' && e.name.endsWith('.html')) {
      const info = modelPages.retiredInfo(fs.readFileSync(f, 'utf8'));
      if (info) { fs.writeFileSync(f, modelPages.retiredPage(data, info, rel)); retired++; } else { fs.unlinkSync(f); removed++; }
    }
    else { fs.unlinkSync(f); removed++; }
  } };
  walk(base);
  console.log(`  sweep ${dir}/: ${dir === 'badge' ? 'neutralised' : 'removed'} ${removed} leftover file(s)${retired ? `, ${retired} kept as retired-model pages` : ''}`);
}

// Sitemap, last: every page it lists is now final on disk, so hashing each one
// against the hash recorded when it last changed gives a <lastmod> that is the
// day that page's content really moved, in the same build that moved it.
// The sweeps above only touch files this build did NOT write, and no sitemap
// path is one of those, so they cannot invalidate a hash taken here.
const sitemapDates = require('./sitemap-dates').resolve(ROOT, SRC_DIR, templates.sitemapPaths(data, sitemapExtra), templates.day(data.generated_at));
console.log(`  sitemap dates: ${sitemapDates.changed} changed, ${sitemapDates.added} new, ${sitemapDates.unchanged} unchanged` +
  (sitemapDates.missing.length ? `, ${sitemapDates.missing.length} not on disk (${sitemapDates.missing.slice(0, 3).join(', ')})` : ''));
write('sitemap.xml', templates.sitemap(data, sitemapExtra, sitemapDates.dates));

console.log(`\nBuild complete: ${models.length} models, ${frameworks.length} frameworks, SWE-bench Verified top ${swebench['Verified']?.top.length ?? 0}.`);

// Every file above was written: clear any failed-build mark.
markBuild(true);
