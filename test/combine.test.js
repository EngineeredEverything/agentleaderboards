#!/usr/bin/env node
// Combined rankings: sources are linked onto one scale through the models they
// share, averaged with their weights, never filled in where a source lacks a
// model, and a source that disagrees or overlaps too little is left out and named.
//   node test/combine.test.js   (no network)

'use strict';
const assert = require('assert');
const { combine, theilSen, MIN_OVERLAP } = require('../pipeline/combine.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); } catch (e) { console.error(`✗ ${name}\n  ${e.stack || e.message}`); process.exit(1); }
}

const arena = {}, bench = {};
for (let i = 0; i < 12; i++) { arena['m' + i] = 1400 + 10 * i; bench['m' + i] = 20 + 2 * i; }

test('Theil-Sen ignores one wild point', () => {
  const pts = [[0, 0], [1, 1], [2, 2], [3, 3], [4, 40], [5, 5], [6, 6]];
  const f = theilSen(pts);
  assert.ok(Math.abs(f.b - 1) < 1e-9 && Math.abs(f.a) < 1e-9, JSON.stringify(f));
});

test('a second source that agrees maps onto the anchor scale exactly and keeps the order', () => {
  const r = combine([{ key: 'arena', label: 'Arena', values: arena }, { key: 'bench', label: 'Bench', values: bench }]);
  assert.deepStrictEqual(r.method.sources[1].link, { intercept: 1300, slope: 5 });
  assert.strictEqual(r.rows.m11.score, 1510);
  assert.deepStrictEqual(r.order.slice(0, 3), ['m11', 'm10', 'm9']);
});

test('a model one source rates higher moves up by the weighted average, and the row shows both', () => {
  const b = { ...bench, m3: 40 };  // the benchmark rates m3 like m10
  const r = combine([{ key: 'arena', label: 'Arena', values: arena }, { key: 'bench', label: 'Bench', values: b, weight: 1 }]);
  const row = r.rows.m3;
  assert.strictEqual(row.parts.length, 2);
  assert.strictEqual(row.score, (1430 + 1500) / 2);
  assert.strictEqual(row.spread, 70);
  const half = combine([{ key: 'arena', label: 'Arena', values: arena }, { key: 'bench', label: 'Bench', values: b, weight: 0.5 }]);
  assert.strictEqual(half.rows.m3.score, +((1430 + 0.5 * 1500) / 1.5).toFixed(1));
});

test('a source that lacks a model is left out of that model, never filled in', () => {
  const b = { ...bench }; delete b.m4;
  const r = combine([{ key: 'arena', label: 'Arena', values: arena }, { key: 'bench', label: 'Bench', values: b }]);
  assert.strictEqual(r.rows.m4.sources_used, 1);
  assert.strictEqual(r.rows.m4.sources_possible, 2);
  assert.strictEqual(r.rows.m4.score, 1440);
});

test('too little overlap, or an opposite ordering, leaves the source out and says why', () => {
  const few = Object.fromEntries(Object.entries(bench).slice(0, MIN_OVERLAP - 1));
  const r = combine([{ key: 'arena', label: 'Arena', values: arena }, { key: 'few', label: 'Few', values: few }]);
  assert.strictEqual(r.method.sources.length, 1);
  assert.match(r.method.not_used[0].why, /only 7 models in common/);
  const flipped = Object.fromEntries(Object.entries(bench).map(([k, v]) => [k, 100 - v]));
  const r2 = combine([{ key: 'arena', label: 'Arena', values: arena }, { key: 'flip', label: 'Flip', values: flipped }]);
  assert.match(r2.method.not_used[0].why, /opposite way/);
  assert.deepStrictEqual(r2.order.slice(0, 2), ['m11', 'm10']);
});

test('the router attaches a combined score and the method to a board', () => {
  const router = require('../pipeline/router.js');
  const matcher = require('../pipeline/match.js');
  const row = (n, o, s, r) => ({ model_name: n, organization: o, score: s, rank: r, votes: 1000, ci_lower: s - 10, ci_upper: s + 10 });
  const names = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa'];
  const boards = { coding: { scale: 'elo', board: 'text', category: 'coding', published: '2026-12-28', models: names.map((n, i) => row(`Model ${n}`, 'OpenAI', 1500 - 10 * i, i + 1)) } };
  const models = names.map((n, i) => ({ id: `openai/model-${n.toLowerCase()}`, name: `Model ${n}`, provider_name: 'OpenAI', price_input_per_mtok: 1, price_output_per_mtok: 4, context_length: 1e5, tool_calling: true,
    artificial_analysis: { intelligence_index: i === 9 ? 70 : 60 - 2 * i, coding_index: null, agentic_index: null } }));
  const sources = { lmarena: { url: 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset', retrieved_at: '2026-12-29T00:00:00Z' }, openrouter: { url: 'x', retrieved_at: '2026-12-29T00:00:00Z' }, artificial_analysis: { url: 'https://artificialanalysis.ai/', retrieved_at: '2026-12-29T00:00:00Z' } };
  const r = router.build(boards, models, matcher, sources).coding;
  assert.ok(r.combined_method, 'board has the method');
  assert.deepStrictEqual(r.combined_method.sources.map(s => s.key), ['arena', 'aa_intelligence_index']);
  assert.strictEqual(r.combined_method.sources[1].weight, 0.5);
  const kappa = r.models.find(m => m.id === 'openai/model-kappa');
  assert.strictEqual(kappa.combined.sources_used, 2);
  assert.ok(kappa.combined.rank < 10, 'a model the second source rates highly moves up');
  assert.strictEqual(r.models[0].id, 'openai/model-alpha', 'the board order itself is unchanged (preview only)');
});

console.log(`\n${passed} combine checks passed`);
