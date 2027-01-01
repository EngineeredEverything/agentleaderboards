#!/usr/bin/env node
// Rank provenance and the source audit: every row names the Arena entry it came
// from, uses the model's best effort variant, Arena entries left off a board are
// listed with a reason, and the audit fails on a wrong score or a model whose
// name is spelled differently in the two sources.
//   node test/provenance.test.js   (no network, no built site)

'use strict';
const assert = require('assert');
const router = require('../pipeline/router.js');
const matcher = require('../pipeline/match.js');
const { audit } = require('../pipeline/source-audit.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); } catch (e) { console.error(`✗ ${name}\n  ${e.stack || e.message}`); process.exit(1); }
}

const row = (model_name, organization, score, rank, votes) => ({ model_name, organization, score, rank, votes, ci_lower: score - 10, ci_upper: score + 10 });
const coding = () => ({ scale: 'elo', board: 'text', category: 'coding', published: '2026-12-28', models: [
  row('GPT-6.3 Astra (Max)', 'OpenAI', 1569.66, 1, 574),
  row('Secret Model X', 'OpenAI', 1560, 2, 900),                 // rated, but no API host sells it
  row('Gemini 4 Carbon (High)', 'Google', 1551.07, 3, 2000),
  row('Claude Fable 5.2 (Max)', 'Anthropic', 1488.68, 47, 1720),
  row('Claude Fable 5.2 (Low)', 'Anthropic', 1470, 60, 800),      // weaker variant of the same model
  row('Claude Opus 5.5 (High)', 'Anthropic', 1536.24, 6, 3000),
  row('Claude Opus 5.5 (Medium)', 'Anthropic', 1530, 9, 1000),
  row('Unpriced Model (High)', 'Google', 1520, 12, 700),
  row('Tiny Model', 'Google', 1400, 90, 300),                     // below the board's floor
] });
const M = (id, name, pin, pout) => ({ id, name, provider_name: id.split('/')[0], price_input_per_mtok: pin, price_output_per_mtok: pout, context_length: 200000, tool_calling: true });
const catalog = () => [
  M('openai/gpt-6.3-astra', 'GPT-6.3 Astra', 8, 40),
  M('google/gemini-4-carbon', 'Gemini 4 Carbon', 2, 12),
  M('anthropic/claude-fable-5.2', 'Claude Fable 5.2', 8, 40),
  M('anthropic/claude-opus-5.5', 'Claude Opus 5.5', 5, 25),
  M('google/unpriced-model', 'Unpriced Model', null, null),
];
const sources = { lmarena: { url: 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset', retrieved_at: '2026-12-29T05:40:00Z' }, openrouter: { url: 'https://openrouter.ai/api/v1/models', retrieved_at: '2026-12-29T05:40:00Z' } };
const NOW = Date.parse('2026-12-29T06:00:00Z');
const build = (boards, models) => router.build(boards, models, matcher, sources);

test('each row names its Arena entry, score, votes and Arena rank, using the best effort variant', () => {
  const r = build({ coding: coding() }, catalog()).coding;
  const fable = r.models.find(m => m.id === 'anthropic/claude-fable-5.2');
  assert.strictEqual(fable.capability.measured_variant, 'Claude Fable 5.2 (Max)');
  assert.strictEqual(fable.capability.score, 1488.68);
  assert.strictEqual(fable.capability.votes, 1720);
  assert.strictEqual(fable.capability.rank_on_board, 47);
  assert.strictEqual(r.models.find(m => m.id === 'anthropic/claude-opus-5.5').capability.measured_variant, 'Claude Opus 5.5 (High)');
  assert.deepStrictEqual(r.models.map(m => m.id), ['openai/gpt-6.3-astra', 'google/gemini-4-carbon', 'anthropic/claude-opus-5.5', 'anthropic/claude-fable-5.2']);
});

test('the board says where its ranks come from and lists Arena entries it left off, with why', () => {
  const p = build({ coding: coding() }, catalog()).coding.provenance;
  assert.strictEqual(p.arena_board, 'text'); assert.strictEqual(p.arena_category, 'coding'); assert.strictEqual(p.published, '2026-12-28');
  assert.strictEqual(p.read_at, '2026-12-29T05:40:00Z');
  const names = p.not_on_board.map(x => [x.arena_name, x.reason]);
  assert.deepStrictEqual(names, [['Secret Model X', 'not_in_price_catalog'], ['Unpriced Model (High)', 'listed_without_price']]);
  assert.ok(!names.some(([n]) => /Fable 5.2 \(Low\)|Opus 5.5 \(Medium\)|Tiny/.test(n)), 'variants and rows below the floor are not listed');
});

test('the audit passes a board that matches its source', () => {
  const boards = { coding: coding() };
  const a = audit({ routes: build(boards, catalog()), boards, models: catalog(), matcher, router, now: NOW });
  assert.strictEqual(a.status, 'pass', a.failures.join('\n'));
  assert.strictEqual(a.boards.coding.rows, 4);
  assert.strictEqual(a.boards.coding.not_on_board, 2);
});

test('the audit fails when a row no longer matches the source (wrong score, missing entry)', () => {
  const boards = { coding: coding() };
  const routes = build(boards, catalog());
  const changed = coding(); changed.models[3].score = 1500; // source moved after the board was built
  const a = audit({ routes, boards: { coding: changed }, models: catalog(), matcher, router, now: NOW });
  assert.strictEqual(a.status, 'fail');
  assert.ok(a.failures.some(f => /claude-fable-5\.2: score 1488\.68 but the source has 1500/.test(f)), a.failures.join('\n'));
  const gone = coding(); gone.models.splice(3, 1);
  const b = audit({ routes, boards: { coding: gone }, models: catalog(), matcher, router, now: NOW });
  assert.ok(b.failures.some(f => /"Claude Fable 5\.2 \(Max\)" is not in the source/.test(f)));
});

test('the audit fails when a priced model is missing because its name is spelled differently', () => {
  const boards = { coding: coding() };
  boards.coding.models.push(row('Claude 5.6 Opus (High)', 'Anthropic', 1540, 5, 2500)); // same words, other order
  const models = [...catalog(), M('anthropic/claude-opus-5.6', 'Claude Opus 5.6', 5, 25)];
  const a = audit({ routes: build(boards, models), boards, models, matcher, router, now: NOW });
  assert.strictEqual(a.status, 'fail');
  assert.ok(a.failures.some(f => /"Claude 5\.6 Opus \(High\)" looks like anthropic\/claude-opus-5\.6/.test(f)), a.failures.join('\n'));
  const ok = audit({ routes: build(boards, models), boards, models, matcher, router, now: NOW, allow: ['Claude 5.6 Opus (High)'] });
  assert.strictEqual(ok.status, 'pass', 'a verified exception in data/audit-allow.json passes');
});

test('different version numbers are never called a spelling difference', () => {
  const boards = { coding: coding() };
  boards.coding.models.push(row('Claude Opus 5.7 (High)', 'Anthropic', 1545, 4, 1500)); // a newer model no host sells yet
  const models = [...catalog(), M('anthropic/claude-opus-5.6', 'Claude Opus 5.6', 5, 25)];
  const a = audit({ routes: build(boards, models), boards, models, matcher, router, now: NOW });
  assert.strictEqual(a.status, 'pass', a.failures.join('\n'));
});

test('stale source data is a warning, not a failure', () => {
  const boards = { coding: coding() };
  const a = audit({ routes: build(boards, catalog()), boards, models: catalog(), matcher, router, now: Date.parse('2027-02-01T00:00:00Z') });
  assert.strictEqual(a.status, 'pass');
  assert.ok(a.warnings.some(w => /published 2026-12-28, \d+ days ago/.test(w)));
});

console.log(`\n${passed} provenance checks passed`);
