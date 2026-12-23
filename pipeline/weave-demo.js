#!/usr/bin/env node
// DEMONSTRATION observations for the living tapestry, made by a seeded
// generator so the prototype can be built before real history comes back from
// the server. Not real rankings: the models are fictional ("Anthropic demo A")
// and every render of this file carries a visible "Demonstration data" label.
//
//   node pipeline/weave-demo.js            # writes data/weave/demo-agentic-observations.json
//
// Same seed, same file, byte for byte. It exercises every mark the weave
// draws: entries, a model leaving the board, crossings, a near-tie at the top,
// missing days, a methodology seam, release milestones, unchanged repeat days
// between source publications, and one versioned correction.

const fs = require('fs');
const path = require('path');
const W = require('./weave-data');

const SEED = 'agentleaderboards-weave-demo-v1';
const END = '2026-12-23';
const DAYS = 30;

// provider slug -> display name, matching config.providers
const PROVIDERS = {
  anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', 'x-ai': 'xAI', deepseek: 'DeepSeek',
  qwen: 'Qwen (Alibaba)', moonshotai: 'Moonshot AI', mistralai: 'Mistral', 'z-ai': 'Z.ai (Zhipu)', minimax: 'MiniMax',
};

// [provider, letter, starting score, drift per publication, entry day index or 0, last day index or null]
const CAST = [
  ['anthropic', 'A', 0.300, -0.004, 0], ['openai', 'A', 0.292, 0.002, 0], ['google', 'A', 0.270, 0.004, 0],
  ['anthropic', 'B', 0.240, 0.003, 0], ['openai', 'B', 0.226, -0.003, 0], ['google', 'B', 0.200, 0.000, 0],
  ['x-ai', 'A', 0.190, 0.005, 0], ['qwen', 'A', 0.150, 0.006, 0], ['deepseek', 'A', 0.140, 0.000, 0],
  ['z-ai', 'A', 0.120, 0.004, 0], ['moonshotai', 'A', 0.110, -0.002, 0], ['minimax', 'A', 0.080, 0.003, 0],
  ['mistralai', 'A', 0.060, -0.003, 0], ['openai', 'C', 0.050, 0.000, 0], ['anthropic', 'C', 0.030, -0.002, 0],
  ['qwen', 'B', 0.000, 0.002, 0], ['x-ai', 'B', -0.020, -0.004, 0], ['z-ai', 'B', -0.050, 0.001, 0],
  ['minimax', 'B', -0.080, 0.002, 0], ['mistralai', 'B', -0.110, -0.006, 0, 20], ['google', 'C', -0.140, 0.000, 0],
  // entrants: first observed inside the window, never before
  ['google', 'D', 0.262, 0.002, 8], ['anthropic', 'D', 0.318, 0.000, 18], ['openai', 'D', 0.296, 0.000, 24],
];

const MISSING = new Set(['2026-12-06', '2026-12-15', '2026-12-16']);
const METHOD_CHANGE = '2026-12-08'; // lands with a source publication
const r4 = (v) => +v.toFixed(4);

function generate() {
  const rnd = W.prng(SEED);
  const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += rnd(); return (s - 3) / 1.2; };
  const dates = W.dateRange(W.addDays(END, -(DAYS - 1)), END);
  const methA = { version: 'm-demo0001', metric: 'Demo agent score', scale: 'demo score (higher is better)', source: null, ranking: 'Demonstration: score, highest first.' };
  const methB = { version: 'm-demo0002', metric: 'Demo agent score, re-based', scale: 'demo score v2 (higher is better)', source: null, ranking: 'Demonstration: score, highest first. The score was re-based on this day, so scores either side of the seam are not comparable; ranks are.' };

  const cast = CAST.map(([p, letter, score, drift, entry, last]) => ({
    id: `demo/${p}-${letter.toLowerCase()}`, name: `${PROVIDERS[p]} demo ${letter}`, provider: p, provider_name: PROVIDERS[p],
    score, drift, entry, last: last ?? null, ci: 0.012 + rnd() * 0.03,
    released: entry ? W.addDays(dates[entry], -1 - Math.floor(rnd() * 2)) : W.addDays(dates[0], -20 - Math.floor(rnd() * 90)),
  }));

  // Source publications every 3 or 4 days; ranks only move when one lands.
  let published = W.addDays(dates[0], -2), nextPub = 0;
  const days = [];
  dates.forEach((date, i) => {
    const isPub = i >= nextPub;
    if (isPub) {
      published = date; nextPub = i + 3 + Math.floor(rnd() * 2);
      for (const c of cast) c.score += c.drift + gauss() * 0.006;
      // A close call at the top of the last publication: two models 0.3 points apart.
      if (i === DAYS - 2) { const a = cast.find(c => c.id === 'demo/openai-a'), b = cast.find(c => c.id === 'demo/openai-d'); b.score = a.score - 0.003; }
    }
    if (MISSING.has(date)) { days.push({ date, status: 'missing', reason: 'Demonstration: no snapshot on file for this day' }); return; }
    const meth = date >= METHOD_CHANGE ? methB : methA;
    const shift = date >= METHOD_CHANGE ? 0.05 : 0; // re-based scale: ranks unchanged, scores move
    const present = cast.filter(c => i >= c.entry && (c.last == null || i <= c.last));
    const ranked = present.map(c => ({ c, s: c.score + shift })).sort((a, b) => b.s - a.s);
    days.push({
      date, status: 'observed', build_commit: null, methodology_version: meth.version,
      source: { name: 'Demonstration source (not real data)', url: null, published, retrieved_at: `${date}T06:30:00Z`, license: null },
      models: ranked.map(({ c, s }, k) => ({
        id: c.id, name: c.name, provider: c.provider, provider_name: c.provider_name, rank: k + 1, arena_rank: k + 1,
        score: r4(s), ci_lower: r4(s - c.ci), ci_upper: r4(s + c.ci), released: c.released,
      })),
    });
  });

  // One versioned correction: revision 2 fixes a score on Dec 3 and keeps the old value.
  const fix = days.find(d => d.date === '2026-12-03').models.find(m => m.id === 'demo/anthropic-b');
  const correction = { revision: 2, found: '2026-12-20', date: '2026-12-03', model_id: fix.id, field: 'score', from: fix.score, to: r4(fix.score - 0.0021),
    note: 'Demonstration correction: score copied from the wrong measured variant. The rank was unaffected.' };
  fix.score = correction.to;

  const models_index = {};
  for (const c of [...cast].sort((a, b) => a.id.localeCompare(b.id))) {
    models_index[c.id] = { name: c.name, provider: c.provider, provider_name: c.provider_name,
      first_observed: c.entry ? dates[c.entry] : '2026-10-02', first_observed_basis: 'Demonstration value' };
  }

  return {
    schema: W.SCHEMA,
    schema_version: W.SCHEMA_VERSION,
    demo: true,
    demo_note: 'DEMONSTRATION DATA. Fictional models with generated trajectories, made by pipeline/weave-demo.js (seed ' + SEED + '). Not real rankings; do not cite.',
    board: 'agentic',
    board_label: 'Autonomous agent work (demonstration)',
    metric: { name: 'Demo agent score', scale: 'bt_score', higher_is_better: true },
    range: { from: dates[0], to: END, days: DAYS },
    observed_days: days.filter(d => d.status === 'observed').length,
    missing_days: days.filter(d => d.status === 'missing').map(d => d.date),
    exported_at: `${END}T07:00:00Z`,
    exporter: { script: 'pipeline/weave-demo.js', commit: null, seed: SEED },
    revision: 2,
    revisions: [{ revision: 1, note: 'Generated' }, { revision: 2, note: 'One demonstration correction' }],
    corrections: [correction],
    methodologies: { [methA.version]: methA, [methB.version]: methB },
    models_index,
    days,
  };
}

if (require.main === module) {
  const { stringify } = require('./history-export');
  const file = path.join(__dirname, '..', 'data', 'weave', 'demo-agentic-observations.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = stringify(generate());
  fs.writeFileSync(file, text);
  console.log(`✓ wrote ${path.relative(path.join(__dirname, '..'), file)} (${(text.length / 1024).toFixed(1)} KB, demonstration data)`);
}
module.exports = { generate, SEED };
