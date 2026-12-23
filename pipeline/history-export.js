#!/usr/bin/env node
// Export the server's daily snapshots as compact, versioned observations for
// the living tapestry (pipeline/weave.js). Runs on the production server, where
// data/history/ lives; read-only on the history, writes only data/weave/.
//
//   node pipeline/history-export.js                     # agentic board, last 30 days
//   node pipeline/history-export.js --board coding --days 60
//   node pipeline/history-export.js --all-boards        # one file per board
//   node pipeline/history-export.js --end 2026-12-23    # window ending on that day
//
// Options: --history <dir> (default data/history), --out <dir> (default
// data/weave), --no-scan (skip the full-archive scan for first_observed).
//
// Honesty rules (see data/weave/README.md):
//  * A day with no readable snapshot is listed as missing. Nothing is filled
//    in, interpolated or carried forward.
//  * A model's first_observed is the first daily snapshot in the whole archive
//    that ranks it on this board, never a guessed or earlier date.
//  * Ranks are the order of the board's models[] on that day, exactly as the
//    site published it; scores and CIs are copied alongside, unrounded.
//  * Corrections come only from data/weave/corrections.json and are applied as
//    a new revision that keeps the replaced value (see atRevision in weave-data.js).

const fs = require('fs');
const path = require('path');
const { readSnapshot } = require('./growth');
const W = require('./weave-data');

const ROOT = path.join(__dirname, '..');

function parseArgs(argv) {
  const o = { board: 'agentic', days: 30, allBoards: false, end: null, scan: true,
    history: path.join(ROOT, 'data', 'history'), out: path.join(ROOT, 'data', 'weave') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === '--board') o.board = v();
    else if (a === '--days') o.days = Math.max(1, parseInt(v(), 10) || 30);
    else if (a === '--all-boards') o.allBoards = true;
    else if (a === '--end') o.end = v();
    else if (a === '--history') o.history = path.resolve(v());
    else if (a === '--out') o.out = path.resolve(v());
    else if (a === '--no-scan') o.scan = false;
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 15).join('\n')); process.exit(0); }
    else { console.error(`Unknown option ${a}`); process.exit(2); }
  }
  if (o.end && !/^\d{4}-\d{2}-\d{2}$/.test(o.end)) { console.error('--end must be YYYY-MM-DD'); process.exit(2); }
  if (!/^[a-z0-9-]+$/.test(o.board)) { console.error('--board must be a task id such as agentic'); process.exit(2); }
  return o;
}

/** date -> file, preferring the uncompressed .json when both exist. */
function listDailies(dir) {
  const files = new Map();
  if (!fs.existsSync(dir)) return files;
  for (const f of fs.readdirSync(dir).sort()) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.json(\.gz)?$/);
    if (!m) continue;
    if (!files.has(m[1]) || !m[2]) files.set(m[1], path.join(dir, f));
  }
  return files;
}

/** Board → observations for one snapshot (null when the board isn't in it). */
function observeBoard(snap, board) {
  const r = snap?.routes?.[board];
  if (!r || !Array.isArray(r.models)) return null;
  const metric = r.capability_metric || {};
  const meth = W.methodologyOf(metric);
  const lm = snap.sources?.lmarena || {};
  return {
    label: r.label ?? board,
    metric: { name: metric.name ?? null, scale: metric.scale ?? null, higher_is_better: true },
    methodology: meth,
    day: {
      build_commit: snap.build?.commit ?? null,
      methodology_version: meth.version,
      source: {
        name: lm.label || metric.name || null,
        url: metric.source || lm.url || null,
        published: metric.published ?? null,
        retrieved_at: lm.retrieved_at ?? null,
        license: metric.license || lm.license || null,
      },
      models: r.models.map((m, i) => ({
        id: m.id,
        name: m.name,
        provider: String(m.id).split('/')[0],
        provider_name: m.provider ?? null,
        rank: i + 1,
        arena_rank: m.capability?.rank_on_board ?? null,
        score: m.capability?.score ?? null,
        ci_lower: m.capability?.ci_lower ?? null,
        ci_upper: m.capability?.ci_upper ?? null,
        released: m.released ?? null,
      })),
    },
  };
}

function loadCorrections(outDir, board) {
  const f = path.join(outDir, 'corrections.json');
  if (!fs.existsSync(f)) return [];
  const all = JSON.parse(fs.readFileSync(f, 'utf8'));
  return (Array.isArray(all) ? all : []).filter(c => c.board === board);
}

/** One line per day, so a daily re-export diffs as one changed/added line. */
function stringify(obs) {
  const { days, ...head } = obs;
  const top = JSON.stringify(head, null, 1).replace(/\n}$/, '');
  return `${top},\n "days": [\n${days.map(d => `  ${JSON.stringify(d)}`).join(',\n')}\n ]\n}\n`;
}

function exportBoard(board, o, dailies, cache) {
  const dates = [...dailies.keys()];
  const end = o.end || dates[dates.length - 1];
  const window = W.dateRange(W.addDays(end, -(o.days - 1)), end);
  const read = (date) => {
    if (!cache.has(date)) cache.set(date, dailies.has(date) ? readSnapshot(dailies.get(date)) : null);
    return cache.get(date);
  };

  let label = board, metric = null;
  const methodologies = {};
  const days = window.map(date => {
    if (!dailies.has(date)) return { date, status: 'missing', reason: 'no snapshot on file for this day' };
    const snap = read(date);
    if (!snap) return { date, status: 'missing', reason: 'snapshot unreadable' };
    const ob = observeBoard(snap, board);
    if (!ob) return { date, status: 'missing', reason: `board "${board}" not in that day's snapshot` };
    label = ob.label; metric = ob.metric;
    methodologies[ob.methodology.version] = ob.methodology;
    return { date, status: 'observed', ...ob.day };
  });
  if (!days.some(d => d.status === 'observed')) return null;

  // first_observed across the whole archive (not just the window), so an entry
  // stitch only appears where the model really first appeared on this board.
  const index = {};
  const scanDates = o.scan ? dates.filter(d => d <= end) : window.filter(d => dailies.has(d));
  for (const date of scanDates) {
    const snap = date >= window[0] ? read(date) : readSnapshot(dailies.get(date));
    const r = snap?.routes?.[board];
    if (!r) continue;
    for (const m of r.models || []) {
      if (!index[m.id]) index[m.id] = { first_observed: date };
    }
  }
  for (const d of days) {
    for (const m of d.models || []) {
      const e = index[m.id] || (index[m.id] = { first_observed: d.date });
      e.name = m.name; e.provider = m.provider; e.provider_name = m.provider_name;
    }
  }
  const models_index = Object.fromEntries(Object.entries(index)
    .filter(([, e]) => e.name).sort(([a], [b]) => a.localeCompare(b))
    .map(([id, e]) => [id, { name: e.name, provider: e.provider, provider_name: e.provider_name, first_observed: e.first_observed,
      first_observed_basis: o.scan ? 'first archived daily snapshot that ranks it on this board' : 'first day in this export window only (--no-scan)' }]));

  // Corrections: applied in revision order, each keeping the value it replaced.
  const corrections = loadCorrections(o.out, board).filter(c => window.includes(c.date))
    .sort((a, b) => (a.revision ?? 2) - (b.revision ?? 2));
  const applied = [];
  for (const c of corrections) {
    const m = days.find(d => d.date === c.date)?.models?.find(x => x.id === c.model_id);
    if (!m || !(c.field in m)) continue;
    applied.push({ revision: c.revision ?? 2, found: c.found ?? null, date: c.date, model_id: c.model_id, field: c.field, from: m[c.field], to: c.to, note: c.note ?? null });
    m[c.field] = c.to;
  }
  const revision = Math.max(1, ...applied.map(c => c.revision));
  let commit = null;
  try { commit = require('child_process').execSync('git rev-parse HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null; } catch { /* not a checkout */ }

  return {
    schema: W.SCHEMA,
    schema_version: W.SCHEMA_VERSION,
    demo: false,
    board,
    board_label: label,
    metric,
    range: { from: window[0], to: end, days: window.length },
    observed_days: days.filter(d => d.status === 'observed').length,
    missing_days: days.filter(d => d.status === 'missing').map(d => d.date),
    exported_at: new Date().toISOString(),
    exporter: { script: 'pipeline/history-export.js', commit },
    revision,
    revisions: [{ revision: 1, note: 'Daily snapshots as archived' },
      ...[...new Set(applied.map(c => c.revision))].map(r => ({ revision: r, note: 'Corrections from data/weave/corrections.json' }))],
    corrections: applied,
    methodologies,
    models_index,
    days,
  };
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  const dailies = listDailies(o.history);
  if (!dailies.size) { console.error(`No daily snapshots in ${o.history}. This export runs on the production server.`); process.exit(1); }
  const cache = new Map();
  let boards = [o.board];
  if (o.allBoards) {
    const last = readSnapshot([...dailies.values()].pop());
    boards = Object.keys(last?.routes || {}).sort();
  }
  fs.mkdirSync(o.out, { recursive: true });
  let wrote = 0;
  for (const board of boards) {
    const obs = exportBoard(board, o, dailies, cache);
    if (!obs) { console.warn(`! ${board}: no observed days in the window, nothing written`); continue; }
    const file = path.join(o.out, `${board}-observations.json`);
    const text = stringify(obs);
    fs.writeFileSync(file, text);
    wrote++;
    console.log(`✓ ${path.relative(ROOT, file)}: ${obs.range.from}..${obs.range.to}, ${obs.observed_days} observed, ${obs.missing_days.length} missing, ${Object.keys(obs.models_index).length} models, revision ${obs.revision} (${(text.length / 1024).toFixed(1)} KB)`);
  }
  if (!wrote) process.exit(1);
}

if (require.main === module) main();
module.exports = { exportBoard, observeBoard, listDailies, stringify };
