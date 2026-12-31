#!/usr/bin/env node
// Fetch stage: pull raw data from live sources into data/sources/*.json.
// Each snapshot is written atomically and only replaced on a successful fetch,
// so a source outage leaves the last-good snapshot in place (build still runs).

const fs = require('fs');
const path = require('path');
const config = require('./config');

const SRC_DIR = path.join(__dirname, '..', 'data', 'sources');
fs.mkdirSync(SRC_DIR, { recursive: true });

const UA = 'AgentLeaderboardsBot/1.0 (+https://agentleaderboards.com; data refresh)';

async function get(url, accept = 'application/json') {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': accept }, signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return accept === 'application/json' ? res.json() : res.text();
}

function saveSnapshot(name, payload, sourceUrl) {
  const out = { source: sourceUrl, retrieved_at: new Date().toISOString(), payload };
  const file = path.join(SRC_DIR, `${name}.json`);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out));
  fs.renameSync(tmp, file);
  console.log(`✓ ${name} snapshot saved (${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
}

async function fetchOpenRouter() {
  const data = await get(config.sources.openrouter.url);
  if (!Array.isArray(data.data) || data.data.length < 50) throw new Error('OpenRouter payload looks wrong');
  saveSnapshot('openrouter', data.data, config.sources.openrouter.url);
}

async function fetchSwebench() {
  const html = await get(config.sources.swebench.url, 'text/html');
  const m = html.match(/<script[^>]*id="leaderboard-data"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('SWE-bench embedded leaderboard JSON not found');
  const boards = JSON.parse(m[1]);
  if (!Array.isArray(boards)) throw new Error('SWE-bench payload shape changed');
  saveSnapshot('swebench', boards, config.sources.swebench.url);
}

// OpenRouter publishes per-category model rankings (revealed preference: what
// people actually route to for each kind of work). Undocumented but public.
async function fetchOrCategories() {
  const cats = ['programming', 'roleplay', 'marketing', 'technology', 'science',
    'translation', 'legal', 'finance', 'health', 'trivia', 'academia'];
  const out = {};
  for (const c of cats) {
    try {
      const d = await get(`https://openrouter.ai/api/v1/models?category=${c}`);
      if (Array.isArray(d.data) && d.data.length) {
        out[c] = d.data.map((m, i) => ({ rank: i + 1, id: m.id, name: m.name }));
      }
    } catch (e) {
      console.error(`  category ${c} failed: ${e.message}`);
    }
    await new Promise(r => setTimeout(r, 400));
  }
  if (!Object.keys(out).length) throw new Error('all category fetches failed');
  saveSnapshot('or_categories', out, 'https://openrouter.ai/api/v1/models?category=');
}

async function fetchGithub() {
  const repos = {};
  for (const fw of config.frameworks) {
    if (!fw.repo) continue;
    try {
      const d = await get(config.sources.github.url + fw.repo);
      repos[fw.repo] = {
        stars: d.stargazers_count,
        forks: d.forks_count,
        open_issues: d.open_issues_count,
        pushed_at: d.pushed_at,
        created_at: d.created_at,
        language: d.language,
        license: d.license ? (d.license.spdx_id !== 'NOASSERTION' ? d.license.spdx_id : d.license.name) : null,
        description: d.description,
        archived: d.archived,
        url: d.html_url,
      };
      console.log(`  gh ${fw.repo}: ${d.stargazers_count} stars`);
    } catch (e) {
      console.error(`  gh ${fw.repo} FAILED: ${e.message}`);
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  if (Object.keys(repos).length === 0) throw new Error('all GitHub fetches failed');
  saveSnapshot('github', repos, 'https://api.github.com (per-repo)');
}


// Licences of open-weight models, from each model's Hugging Face card (free,
// no key). Cached: a repo is re-read only after 30 days, so the nightly run
// makes a handful of requests, not hundreds. Unreachable -> keep the cache.
async function fetchHfLicences() {
  const orFile = path.join(SRC_DIR, 'openrouter.json');
  if (!fs.existsSync(orFile)) throw new Error('no openrouter snapshot yet');
  const ids = [...new Set(JSON.parse(fs.readFileSync(orFile, 'utf8')).payload
    .filter(m => m.is_open_weight === true && m.hugging_face_id).map(m => m.hugging_face_id))];
  const file = path.join(SRC_DIR, 'hf_licences.json');
  const cache = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')).payload || {}) : {};
  const stale = Date.now() - 30 * 86400e3;
  let fetched = 0, failed = 0;
  for (const id of ids) {
    if (cache[id] && Date.parse(cache[id].retrieved_at) > stale) continue;
    try {
      const d = await get(`https://huggingface.co/api/models/${id.split('/').map(encodeURIComponent).join('/')}`);
      const tag = (d.tags || []).find(t => t.startsWith('license:'));
      const lic = (d.cardData && d.cardData.license) || (tag ? tag.slice(8) : null);
      cache[id] = { license: Array.isArray(lic) ? lic.join(', ') : (lic || null), gated: d.gated ? true : false, retrieved_at: new Date().toISOString() };
      fetched++;
    } catch (e) { failed++; if (failed <= 3) console.error(`  hf ${id}: ${e.message}`); }
    await new Promise(r => setTimeout(r, 300));
  }
  if (!fetched && failed && !Object.keys(cache).length) throw new Error(`all ${failed} Hugging Face lookups failed`);
  saveSnapshot('hf_licences', cache, 'https://huggingface.co/api/models/<repo> (cardData.license)');
  console.log(`  hf licences: ${fetched} fetched, ${failed} failed, ${Object.keys(cache).length} cached`);
}

// Every host's price for each open-weight model (OpenRouter endpoint lists).
// Re-read once a day per model, 250 ms apart; a failed model keeps its last
// list. Used for the price range shown next to the catalog price.
async function fetchHostPrices() {
  const orFile = path.join(SRC_DIR, 'openrouter.json');
  if (!fs.existsSync(orFile)) throw new Error('no openrouter snapshot yet');
  const ids = JSON.parse(fs.readFileSync(orFile, 'utf8')).payload
    .filter(m => m.is_open_weight === true && /^[\w.-]+\/[\w.:-]+$/.test(m.id) && !m.id.includes(':'))
    .map(m => m.id);
  const file = path.join(SRC_DIR, 'host_prices.json');
  const cache = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')).payload || {}) : {};
  const stale = Date.now() - 20 * 3600e3;
  let fetched = 0, failed = 0;
  for (const id of ids) {
    if (cache[id] && Date.parse(cache[id].retrieved_at) > stale) continue;
    try {
      const d = await get(`https://openrouter.ai/api/v1/models/${id.split('/').map(encodeURIComponent).join('/')}/endpoints`);
      const eps = (d.data && d.data.endpoints) || [];
      cache[id] = { endpoints: eps.map(e => ({ provider_name: e.provider_name || e.name, quantization: e.quantization || null,
        status: e.status ?? null, pricing: { prompt: e.pricing?.prompt ?? null, completion: e.pricing?.completion ?? null } })),
        retrieved_at: new Date().toISOString() };
      fetched++;
    } catch (e) { failed++; if (failed <= 3) console.error(`  hosts ${id}: ${e.message}`); }
    await new Promise(r => setTimeout(r, 250));
  }
  for (const id of Object.keys(cache)) if (!ids.includes(id)) delete cache[id]; // model left the catalog
  if (!fetched && failed && !Object.keys(cache).length) throw new Error(`all ${failed} endpoint lookups failed`);
  saveSnapshot('host_prices', cache, 'https://openrouter.ai/api/v1/models/<id>/endpoints');
  console.log(`  host prices: ${fetched} fetched, ${failed} failed, ${Object.keys(cache).length} cached`);
}

const JOBS = [
  ['openrouter', fetchOpenRouter],
  ['or_categories', fetchOrCategories],
  ['swebench', fetchSwebench],
  ['github', fetchGithub],
  ['hf_licences', fetchHfLicences],
  ['host_prices', fetchHostPrices],
  ...require('./agent-sources').jobs(get, saveSnapshot),
];

async function run(jobs) {
  let failures = 0;
  for (const [name, fn] of jobs) {
    try { await fn(); } catch (e) { failures++; console.error(`✗ ${name}: ${e.message} (keeping last-good snapshot)`); }
  }
  // Exit 0 as long as every source has SOME snapshot (fresh or last-good); build stage stamps ages.
  // lmarena.json is produced by fetch_lmarena.py, which run.sh invokes alongside this.
  const missing = ['openrouter', 'swebench', 'github'].filter(n => !fs.existsSync(path.join(SRC_DIR, `${n}.json`)));
  if (missing.length) { console.error(`FATAL: no snapshot for: ${missing.join(', ')}`); process.exit(1); }
  console.log(failures ? `done with ${failures} stale source(s)` : 'all sources fresh');
}

// `node fetch.js` reads every source; `node fetch.js agent_tau agent_open` only those.
const only = process.argv.slice(2);
run(only.length ? JOBS.filter(([name]) => only.includes(name)) : JOBS);
