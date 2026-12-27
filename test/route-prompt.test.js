#!/usr/bin/env node
// Prompt router checks: labels from the rules classifier, limits applied, the
// prompt never echoed or stored, and the MCP tool answering the same way.
//   npm run test:route
// No network, no built site needed. Exits non-zero on the first failure.

'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`✓ ${name}`); } catch (e) { console.error(`✗ ${name}\n  ${e.stack || e.message}`); process.exit(1); }
}

// ---------- fixture: all.json with coding and general boards ----------
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alb-route-'));
const w = (rel, obj) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(obj)); };
const M = (id, rank, winp, inP, outP, extra = {}) => ({ id, name: id.split('/')[1], provider: id.split('/')[0],
  capability: { score: 1500 - rank * 10, rank_on_board: rank, win_prob_vs_leader: winp, ci_lower: 1, ci_upper: 2 },
  price: { input_per_mtok: inP, output_per_mtok: outP, blended_per_mtok: (inP * 3 + outP) / 4, cache_read_per_mtok: inP / 10 },
  context_length: 200000, tool_calling: true, json_mode: true, structured_outputs: true, input_modalities: ['text', 'image'], ...extra });
const board = (task, models) => ({ task, label: task, generated_at: '2026-12-25T04:00:00Z', capability_metric: { name: 'Arena ' + task, scale: 'elo' }, models });
const coding = [M('big/alpha', 1, 0.5, 8, 40), M('mid/beta', 2, 0.47, 1, 4), M('cheap/gamma', 3, 0.46, 0.2, 0.8, { json_mode: false, structured_outputs: false }),
  M('tiny/delta', 4, 0.2, 0.05, 0.2, { tool_calling: false, input_modalities: ['text'] })];
const tasks = {};
for (const t of ['coding', 'agentic', 'math', 'reasoning', 'writing', 'creative-writing', 'long-input', 'instruction-following', 'legal', 'medicine', 'general']) tasks[t] = board(t, coding.map(m => ({ ...m })));
w('api/v1/route/all.json', { generated_at: '2026-12-25T04:00:00Z', tasks });
w('api/v1/route/index.json', { tasks: Object.keys(tasks).map(t => ({ task: t, label: t })) });
w('api/v1/models.json', { models: [] });
w('api/v1/freshness.json', { prices_checked_at: '2026-12-25T04:15:00Z' });

const mcp = require('../server/mcp.js');
const RP = require('../server/route-prompt.js');
const store = mcp.makeStore(root);
const route = a => RP.route(store, a);

(async () => {
  await test('a stack trace is labelled coding by rules, with signals and no model call', async () => {
    const r = await route({ prompt: 'Fix this bug:\nTraceback (most recent call last):\n  File "app.py", line 3\nKeyError: user_id' });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.label, 'coding');
    assert.strictEqual(r.body.board, 'coding');
    assert.strictEqual(r.body.intuition.method, 'rules, no model call');
    assert.ok(r.body.intuition.signals.length > 0);
  });

  await test('the cheapest model that meets the quality floor wins, with two alternatives', async () => {
    const r = await route({ prompt: 'Write a python function to parse dates', min_quality: 0.9 });
    assert.strictEqual(r.body.pick.id, 'cheap/gamma');    // quality 2 x 0.46 = 0.92 clears 0.9
    const strict = await route({ prompt: 'Write a python function to parse dates', min_quality: 0.93 });
    assert.strictEqual(strict.body.pick.id, 'mid/beta');  // 0.94 clears 0.93, gamma no longer does
    assert.ok(r.body.alternatives.length <= 2);
    assert.ok(r.body.pick.est_cost_per_call_usd > 0);
  });

  await test('a cost cap and prefer=best pick the strongest model under the cap', async () => {
    const r = await route({ prompt: 'refactor this python class', max_cost_per_call: 0.01, prefer: 'best', min_quality: 0 });
    assert.ok(r.body.pick.est_cost_per_call_usd <= 0.01);
    assert.notStrictEqual(r.body.pick.id, 'big/alpha');
  });

  await test('needs_json and needs_vision drop models that lack them', async () => {
    const r = await route({ prompt: 'extract the fields and return only valid JSON', needs_json: true, min_quality: 0, prefer: 'cheapest' });
    assert.ok(!['cheap/gamma'].includes(r.body.pick.id));
    const v = await route({ prompt: 'what is in this picture', needs_vision: true, min_quality: 0 });
    assert.notStrictEqual(v.body.pick.id, 'tiny/delta');
  });

  await test('cached tokens lower the estimated cost', async () => {
    const a = await route({ label: 'coding', in_tokens: 50000, min_quality: 0.9 });
    const b = await route({ label: 'coding', in_tokens: 50000, cached_tokens: 45000, min_quality: 0.9 });
    assert.strictEqual(a.body.pick.id, b.body.pick.id);
    assert.ok(b.body.pick.est_cost_per_call_usd < a.body.pick.est_cost_per_call_usd);
  });

  await test('an explicit label skips the classifier; an unknown label is refused', async () => {
    const r = await route({ label: 'math' });
    assert.strictEqual(r.body.board, 'math');
    assert.strictEqual(r.body.intuition, null);
    assert.strictEqual((await route({ label: 'poetry' })).status, 400);
  });

  await test('bad input is refused with a plain message', async () => {
    assert.strictEqual((await route({})).status, 400);
    assert.strictEqual((await route({ prompt: 'hi', max_cost_per_call: -1 })).status, 400);
    assert.strictEqual((await route({ prompt: 'hi', min_quality: 7 })).status, 400);
  });

  await test('nothing fits: pick is null with the reason and what was dropped', async () => {
    const r = await route({ prompt: 'write a rust parser', max_cost_per_call: 0.0000001, min_quality: 1 });
    assert.strictEqual(r.body.pick, null);
    assert.ok(r.body.dropped && Object.keys(r.body.dropped).length);
  });

  await test('the prompt is never echoed back; long prompts are cut before classifying', async () => {
    const secret = 'ZZ-SECRET-TOKEN-123';
    const r = await route({ prompt: `debug this javascript exception ${secret}` });
    assert.ok(!JSON.stringify(r.body).includes(secret));
    const long = await route({ prompt: 'x'.repeat(100000) });
    assert.strictEqual(long.status, 200);
    assert.ok(long.body.intuition.est_prompt_tokens <= RP.MAX_PROMPT / 4);
  });

  await test('answers carry data date, price check time and the cost-per-success placeholder', async () => {
    const r = await route({ prompt: 'solve for x: 3x + 2 = 11' });
    assert.strictEqual(r.body.data_as_of, '2026-12-25T04:00:00Z');
    assert.strictEqual(r.body.prices_checked_at, '2026-12-25T04:15:00Z');
    assert.strictEqual(r.body.cost_per_success_usd, null);
    assert.ok(r.body.cost_per_success_note);
  });

  await test('the MCP tool route_prompt is listed read-only and answers the same pick', async () => {
    const def = mcp.toolDefs(store).find(t => t.name === 'route_prompt');
    assert.ok(def && def.annotations.readOnlyHint === true && def.title);
    const ctx = { store, limit: () => null };
    const reply = await mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'route_prompt', arguments: { prompt: 'Write a python function to parse dates', min_quality: 0.9 } } }, ctx);
    const direct = await route({ prompt: 'Write a python function to parse dates', min_quality: 0.9 });
    assert.strictEqual(reply.result.isError, false);
    assert.strictEqual(reply.result.structuredContent.pick.id, direct.body.pick.id);
    assert.ok(/Task type: coding/.test(reply.result.content[0].text), reply.result.content[0].text);
  });

  await test('the classifier labels the 13 sample prompts the server review used', async () => {
    const { classify } = await import(require('url').pathToFileURL(require('path').join(__dirname, '..', 'sdk', 'js', 'alb-router.mjs')).href);
    const want = {
      'run the test suite with pytest, read the failures, edit the files and re-run until green': 'agentic',
      'use the browser tool to find the price, then write it to the sheet': 'agentic',
      'pull the invoice number and total from this receipt': 'extraction',
      'summarise this 300-page report': 'long_document',
      'Fix this bug: Traceback (most recent call last): KeyError user_id': 'coding',
      'write a short poem about the sea': 'creative',
      'Write a python function to parse dates': 'coding',
      'Is this NDA clause about liability enforceable?': 'legal',
      'What are the side effects of this medication?': 'medicine',
      'solve for x: 3x + 2 = 11': 'math',
      'hi, how are you?': 'chat',
      'translate this email into Spanish': 'writing',
      'extract the names and emails, return only valid JSON': 'extraction',
    };
    for (const [p, l] of Object.entries(want)) assert.strictEqual(classify(p).label, l, p);
  });

  await test('the docs label list matches the library labels', async () => {
    const { LABELS } = await import(require('url').pathToFileURL(require('path').join(__dirname, '..', 'sdk', 'js', 'alb-router.mjs')).href);
    assert.deepStrictEqual([...require('../pipeline/keys-pages.js').LABEL_IDS].sort(), Object.keys(LABELS).sort());
  });

  await test('labels that are object built-ins get a 400, not a crash', async () => {
    for (const label of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const r = await route({ label });
      assert.strictEqual(r.status, 400, label);
    }
  });

  await test('an allow list is respected, and an empty one picks nothing', async () => {
    const any = await route({ label: 'coding' });
    assert.ok(any.body.pick);
    const only = await route({ label: 'coding', allow: [any.body.alternatives[0]?.id || any.body.pick.id] });
    assert.strictEqual(only.body.pick.id, any.body.alternatives[0]?.id || any.body.pick.id);
    assert.ok(only.body.alternatives.every(a => a.id === only.body.pick.id));
    const none = await route({ label: 'coding', allow: [] });
    assert.strictEqual(none.body.pick, null);
  });

  await test('a missing or half-written rankings file mid-rebuild keeps the last good answer', async () => {
    const f = path.join(root, 'api/v1/route/all.json');
    const good = fs.readFileSync(f, 'utf8');
    const before = await route({ label: 'coding' });
    fs.writeFileSync(f, '{"tasks":');
    const t = new Date(Date.now() + 5000); fs.utimesSync(f, t, t);
    const during = await route({ label: 'coding' });
    assert.strictEqual(during.status, 200);
    assert.strictEqual(during.body.pick.id, before.body.pick.id);
    fs.unlinkSync(f);
    assert.strictEqual((await route({ label: 'coding' })).status, 200);
    fs.writeFileSync(f, good);
  });

  console.log(`\n${passed} route-prompt checks passed.`);
})();
