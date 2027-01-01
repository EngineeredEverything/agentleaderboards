#!/usr/bin/env node
// Quick refresh: every few minutes, check OpenRouter's model catalog for new
// models, removed models and price changes. When anything changed, save the
// new snapshot and rebuild (about one second), so the site, the JSON API, the
// Ask box and the MCP server all answer with the new prices within minutes
// instead of waiting for the nightly full refresh (run.sh).
//
// Writes api/v1/freshness.json on every run, changed or not:
//   { prices_checked_at, prices_changed_at, last_change: {new, removed, price_changes, examples} }
// and appends one line per change to data/refresh-log.jsonl.
//
// Usage: node quick-refresh.js [--dry-run]   (exit 0 = ok, 1 = fetch failed; last-good data stays)

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const config = require('./config');

const ROOT = path.join(__dirname, '..');
const SNAP = path.join(ROOT, 'data', 'sources', 'openrouter.json');
const FRESH = path.join(ROOT, 'api', 'v1', 'freshness.json');
const LOG = path.join(ROOT, 'data', 'refresh-log.jsonl');
const UA = 'AgentLeaderboardsBot/1.0 (+https://agentleaderboards.com; price check)';
const SOURCE_URL = process.env.ALB_OPENROUTER_URL || config.sources.openrouter.url; // override for tests
const DRY = process.argv.includes('--dry-run');

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', text);
  fs.renameSync(file + '.tmp', file);
}

// Price fields that change what we rank or show. Strings, as OpenRouter sends them.
const schedulePrice = require('./schedule-price');

function priceKey(m) {
  const p = m.pricing || {};
  // Time-of-day schedules: the top-level price is just the rate right now, so
  // key on the published schedule; otherwise every peak boundary looks like a change.
  if (schedulePrice.isTimeSchedule(p.overrides)) return 'schedule:' + schedulePrice.scheduleKey(p);
  return [p.prompt, p.completion, p.request, p.input_cache_read].map(v => v == null ? '' : String(v)).join('|');
}

function diff(oldList, newList) {
  const before = new Map(oldList.map(m => [m.id, m]));
  const after = new Map(newList.map(m => [m.id, m]));
  const added = [...after.keys()].filter(id => !before.has(id));
  const removed = [...before.keys()].filter(id => !after.has(id));
  const priced = [...after.keys()].filter(id => before.has(id) && priceKey(before.get(id)) !== priceKey(after.get(id)));
  return { added, removed, priced };
}

/** Ids the catalog still lists but whose expiration_date is past (build.js skips these). */
function retiredNow(list, t) {
  return list.filter(m => m.expiration_date && Date.parse(m.expiration_date) < t).map(m => m.id).sort();
}

/**
 * Run the build. On failure (say, the rank check stopped it) the site keeps its
 * last good build, so prices were NOT updated: prices_checked_at is left alone,
 * the failure is recorded on `fresh`, and the next run retries (build_pending).
 * Returns true when the build succeeded.
 */
function rebuild(fresh, now, run) {
  try { run(); } catch (e) {
    console.error(`rebuild failed, the site keeps its last good build: ${String(e.message).split('\n')[0]}`);
    fresh.build_pending = true;
    fresh.build_failed_at = now;
    fresh.build_failed_since = fresh.build_failed_since || now;
    return false;
  }
  delete fresh.build_pending; delete fresh.build_failed_at; delete fresh.build_failed_since;
  return true;
}

async function main() {
  const now = new Date().toISOString();
  let fresh = {};
  try { fresh = JSON.parse(fs.readFileSync(FRESH, 'utf8')); } catch {}

  let list;
  try {
    const res = await fetch(SOURCE_URL, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const body = await res.json();
    list = body.data;
    if (!Array.isArray(list) || list.length < 50) throw new Error('catalog looks wrong (fewer than 50 models)');
  } catch (e) {
    console.error(`price check failed, keeping last-good data: ${e.message}`);
    process.exit(1);
  }

  let old = [];
  try { old = JSON.parse(fs.readFileSync(SNAP, 'utf8')).payload || []; } catch {}
  const d = diff(old, list);
  // A model whose retirement date has passed while the catalog still lists it
  // changes nothing above, but build.js drops it: rebuild so nobody is routed
  // to a retired model until the nightly run (several Google previews retire Dec 28).
  d.retired = retiredNow(list, Date.now()).filter(id => !(fresh.retired_ids || []).includes(id));
  // A rebuild that failed (say, the rank check stopped it) leaves the snapshot
  // newer than the site, and the next diff would find nothing to do. Retry it.
  const changed = d.added.length + d.removed.length + d.priced.length + d.retired.length > 0 || !!fresh.build_pending;
  console.log(`checked ${list.length} models: ${d.added.length} new, ${d.removed.length} removed, ${d.priced.length} price changes`);

  if (changed && !DRY) {
    writeAtomic(SNAP, JSON.stringify({ source: config.sources.openrouter.url, retrieved_at: now, payload: list }));
    const t0 = Date.now();
    if (!rebuild(fresh, now, () => execFileSync(process.execPath, [path.join(__dirname, 'build.js')], { cwd: __dirname, stdio: ['ignore', 'ignore', 'inherit'] }))) {
      fs.appendFileSync(LOG, JSON.stringify({ at: now, build_failed: true }) + '\n');
      writeAtomic(FRESH, JSON.stringify(fresh));
      process.exitCode = 1;
      return;
    }
    const entry = { at: now, new: d.added.length, removed: d.removed.length, price_changes: d.priced.length, retired: d.retired.length,
      examples: { new: d.added.slice(0, 5), removed: d.removed.slice(0, 5), price: d.priced.slice(0, 5) }, build_ms: Date.now() - t0 };
    fs.appendFileSync(LOG, JSON.stringify(entry) + '\n');
    fresh.prices_changed_at = now;
    fresh.last_change = entry;
  }
  if (!DRY) {
    fresh.retired_ids = retiredNow(list, Date.now());
    fresh.prices_checked_at = now;
    fresh.source = 'OpenRouter model catalog';
    fresh.check_every_minutes = 15;
    writeAtomic(FRESH, JSON.stringify(fresh));
  }
}

if (require.main === module) main();
module.exports = { diff, priceKey, retiredNow, rebuild };
