#!/usr/bin/env node
// Name matching found by the source audit on Jan 1 2027 Arena data:
//  - "GLM-4.5" must not be taken for glm-5.4 (numbers keep their order);
//  - "Qwen2.5-72B-Instruct" matches qwen/qwen-2.5-72b-instruct, and
//    "Qwen 3.8 27B" matches qwen/qwen3.8-27b (letter-digit spacing);
//  - a name Arena lists twice uses its most-voted row, in the board and the audit.
//   node test/audit-names.test.js   (no network, no built site)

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
const M = (id, pin, pout) => ({ id, name: id, provider_name: id.split('/')[0], price_input_per_mtok: pin, price_output_per_mtok: pout, context_length: 128000, tool_calling: true });
const sources = { lmarena: { url: 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset', retrieved_at: '2027-01-01T05:40:00Z' }, openrouter: { url: 'https://openrouter.ai/api/v1/models', retrieved_at: '2027-01-01T05:40:00Z' } };
const NOW = Date.parse('2027-01-01T06:00:00Z');
const BASE = [row('Claude Fable 5.2 (Max)', 'Anthropic', 1488, 47, 1720), row('Gemini 4 Carbon (High)', 'Google', 1480, 49, 2000), row('Tail', 'Anthropic', 1300, 130, 100)];
const BASE_M = [M('anthropic/claude-fable-5.2', 8, 40), M('google/gemini-4-carbon', 2, 12), M('anthropic/tail', 1, 1)];
const board = (models) => ({ coding: { scale: 'elo', board: 'text', category: 'coding', published: '2026-12-28', models } });

test('letter-digit spacing no longer hides a model', () => {
  const idx = matcher.indexArenaRows([row('Qwen2.5-72B-Instruct', 'Alibaba', 1300, 119, 9000), row('Qwen 3.8 27B', 'Alibaba', 1440, 76, 4000)]);
  assert.strictEqual(matcher.lookup(idx, 'qwen/qwen-2.5-72b-instruct').model_name, 'Qwen2.5-72B-Instruct');
  assert.strictEqual(matcher.lookup(idx, 'qwen/qwen3.8-27b').model_name, 'Qwen 3.8 27B');
});

test('spacing never merges different versions or stamps', () => {
  const idx = matcher.indexArenaRows([row('GLM-4.5', 'Zai', 1350, 84, 5000), row('Mistral Small 2506', 'Mistral', 1300, 100, 900)]);
  assert.strictEqual(matcher.lookup(idx, 'z-ai/glm-5.4'), null);
  assert.strictEqual(matcher.lookup(idx, 'z-ai/glm-4.5').model_name, 'GLM-4.5');
  assert.strictEqual(matcher.lookup(idx, 'mistralai/mistral-small-2603'), null);
});

test('audit does not call GLM-4.5 a misspelling of glm-5.4', () => {
  const boards = board([...BASE, row('GLM-5.4', 'Zai', 1460, 60, 3000), row('GLM-4.5', 'Zai', 1350, 84, 5000)]);
  const models = [...BASE_M, M('z-ai/glm-5.4', 1, 3)];
  const routes = router.build(boards, models, matcher, sources);
  assert.ok(routes.coding && routes.coding.models.length >= 3, 'board built');
  const a = audit({ routes, boards, models, matcher, router, now: NOW });
  assert.deepStrictEqual(a.failures.filter(f => /looks like/.test(f)), [], a.failures.join('\n'));
});

test('audit still fails a real misspelling with the numbers in order', () => {
  const boards = board([...BASE, row('Claude 5.6 Opus (High)', 'Anthropic', 1470, 50, 900)]);
  const models = [...BASE_M, M('anthropic/claude-opus-5.6', 5, 25)];
  const a = audit({ routes: router.build(boards, models, matcher, sources), boards, models, matcher, router, now: NOW });
  assert.ok(a.failures.some(f => /Claude 5\.6 Opus/.test(f)), 'expected the spelling failure');
});

test('a duplicated Arena name uses its most-voted row, and the audit agrees', () => {
  const dup = [...BASE, row('Qwen3.8-27B', 'Alibaba', 1444.2096, 76, 560), row('Qwen3.8-27B', 'Alibaba', 1437.8782, 92, 40913)];
  assert.strictEqual(matcher.dedupeRows(dup).length, 4);
  const boards = board(dup);
  const models = [...BASE_M, M('qwen/qwen3.8-27b', 0.2, 0.8)];
  const routes = router.build(boards, models, matcher, sources);
  const q = routes.coding.models.find(m => m.id === 'qwen/qwen3.8-27b');
  assert.strictEqual(q.capability.votes, 40913);
  assert.strictEqual(q.capability.score, 1437.8782);
  const a = audit({ routes, boards, models, matcher, router, now: NOW });
  assert.deepStrictEqual(a.failures, [], a.failures.join('\n'));
});

console.log(`\n${passed} audit name checks passed`);
