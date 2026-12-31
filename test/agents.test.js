#!/usr/bin/env node
// Agent board checks: the source parsers refuse a changed page, the numbers we
// derive are right, boards are never blended, and what we publish matches its
// own schema.   npm run test:agents
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const S = require('../pipeline/agent-sources');
const A = require('../pipeline/agents');
const mcp = require('../server/mcp');
const ROOT = path.join(__dirname, '..');
let n = 0;
const t = (name, fn) => { try { fn(); n++; console.log(`✓ ${name}`); } catch (e) { console.error(`✗ ${name}\n  ${e.stack}`); process.exit(1); } };

const tbRow = (i, o = {}) => ({ id: `r${i}`, leaderboard_id: 'b', status: 'display', created_at: '2026-12-20T10:00:00Z', metadata: { date: '2026-02-01', agent_org: { label: 'Org' }, model_org: { label: 'Anthropic' }, agent_display: { label: o.agent || 'Codex', url: 'https://x.test' }, model_display: { label: o.model || `Model ${i} "]}` }, reasoning_effort: 'max' },
  metrics: { accuracy: o.acc ?? 60 - i, n_trials: 100, successes: o.solved ?? 60 - i, accuracy_ci95_half_width: 3, total_cost_usd: o.cost ?? 100 } });
const page = (rows, version = '4.1') => { const s = `x["Resolution rate of ","Terminal-Bench ${version}"," tasks"]\n{"rows":${JSON.stringify(rows)}}`;
  const cut = Math.floor(s.length / 2); return [s.slice(0, cut), s.slice(cut)].map(p => `<script>self.__next_f.push([1,${JSON.stringify(p)}])</script>`).join(''); };
const rows12 = Array.from({ length: 12 }, (_, i) => tbRow(i));

t('Terminal-Bench: rows are read across stream chunks, brackets and quotes in names included', () => {
  const r = S.parseTerminalBench(page(rows12));
  assert.strictEqual(r.version, '4.1'); assert.strictEqual(r.entries.length, 12);
  assert.strictEqual(r.entries[0].model, 'Model 0 "]}'); assert.strictEqual(r.entries[0].cost_usd, 100);
  assert.strictEqual(r.entries[0].date, '2026-12-20', 'the posting day, not the model release date');
});
t('Terminal-Bench: a changed page throws instead of giving wrong rows', () => {
  assert.throws(() => S.parseTerminalBench('<html></html>'), /version not found/);
  assert.throws(() => S.parseTerminalBench(page(rows12.slice(0, 3))), /only 3 rows/);
  assert.throws(() => S.parseTerminalBench(page([...rows12, tbRow(12, { acc: 90, solved: 10 })])), /disagree/);
  assert.throws(() => S.parseTerminalBench(page([...rows12, tbRow(12, { acc: 140 })])), /shape changed/);
});
t('tau-bench: contact names and e-mails are dropped', () => {
  const r = S.parseTauSubmission('x', { model_name: 'M', submission_type: 'custom', contact_info: { email: 'someone@example.com', name: 'Some One' }, results: { banking_knowledge: { pass_1: 40, retrieval_config: 'alltools' }, retail: null } });
  assert.ok(!/someone|Some One/.test(JSON.stringify(r))); assert.deepStrictEqual(Object.keys(r.domains), ['banking_knowledge']);
});

const e = (agent, model, score, cost, o = {}) => ({ agent, model, model_org: 'Anthropic', effort: 'max', score, ci95: 2, solved: score, trials: 100, cost_usd: cost, date: '2026-12-20', ...o });
const snap = entries => ({ retrieved_at: '2026-12-31T00:00:00Z', payload: { version: '4.1', entries } });
const models = [{ id: 'anthropic/claude-opus-9', name: 'Claude Opus 9' }];
const make = (entries, extra = {}) => A.buildAgents({ tbench: snap(entries), models, today: '2026-12-31', ...extra });

t('cost per solve is the whole bill over tasks solved; frontier and picks follow from it', () => {
  const b = make([e('Codex', 'A', 70, 700), e('Claude Code CLI', 'Opus 9', 68, 136), e('mini-swe-agent', 'C', 55, 11), e('mini-SWE-agent', 'D', 50, 100), e('Codex', 'E', 20, 1)]).boards['terminal-bench'];
  assert.deepStrictEqual(b.results.map(r => r.cost_per_solve_usd), [10, 2, 0.2, 2, 0.05]);
  assert.deepStrictEqual(b.results.map(r => r.frontier), [true, true, true, false, true]);
  const by = k => b.results.find(r => r.id === b.picks[k]).model;
  assert.deepStrictEqual([by('top_score'), by('cheapest_near_top'), by('best_value')], ['A', 'Opus 9', 'C']);
  assert.strictEqual(b.results[1].agent, 'Claude Code'); assert.strictEqual(b.results[1].model_id, 'anthropic/claude-opus-9');
  assert.strictEqual(b.results[2].agent_id, b.results[3].agent_id, 'one tool, one id');
});
t('equal scores share a rank; a zero or missing cost is null, never $0', () => {
  const r = make([e('A', 'x', 50, 0), e('B', 'y', 50, null), e('C', 'z', 40, 5)]).boards['terminal-bench'].results;
  assert.deepStrictEqual(r.map(x => x.rank), [1, 1, 3]); assert.deepStrictEqual(r.map(x => x.cost_per_solve_usd), [null, null, 0.125]);
  assert.ok(r.every(x => x.frontier === null), 'no frontier where costs are mostly missing');
});
t('a model name links only on an exact match', () => {
  const link = A.modelLinker(models);
  assert.strictEqual(link('Opus 9', 'Anthropic'), 'anthropic/claude-opus-9'); assert.strictEqual(link('Opus 9', 'Other'), null); assert.strictEqual(link('Opus 9.1', 'Anthropic'), null);
});
t('a grid pair that skipped a task set gets no overall score', () => {
  const sets = ['appworld_test_normal', 'browsecompplus', 'swebench', 'tau2_airline', 'tau2_retail', 'tau2_telecom'];
  const grid = (agent, list) => list.map(benchmark => ({ agent, benchmark, model: 'openai/aws/claude-opus-4-5', score: 0.5, sessions: 100, solved: 50, cost_usd: 10 }));
  const b = make([e('A', 'x', 50, 1)], { open: { retrieved_at: 'x', payload: { last_modified: '2026-05-18', rows: [...grid('Full', sets), ...grid('Part', sets.slice(1))] } } }).boards['open-agent'];
  assert.deepStrictEqual(b.results.map(r => [r.agent, r.score_pct, r.cost_per_solve_usd]), [['Full', 50, 0.2]]); assert.strictEqual(b.status, 'stale');
});
t('status is the age of the newest result', () => { assert.deepStrictEqual([0, 60, 61, 180, 181, null].map(A.statusOf), ['active', 'active', 'slow', 'slow', 'stale', 'unknown']); });

const file = path.join(ROOT, 'api/v1/agent-results.json');
if (fs.existsSync(file)) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8')), sc = A.schema();
  t('every published result fits the published schema', () => {
    const is = { string: v => typeof v === 'string', number: v => typeof v === 'number', integer: Number.isInteger, boolean: v => typeof v === 'boolean', null: v => v === null };
    const ids = new Set();
    for (const b of Object.values(d.boards)) for (const r of b.results) {
      assert.ok(!ids.has(r.id), `duplicate id ${r.id}`); ids.add(r.id);
      assert.deepStrictEqual(Object.keys(r).sort(), Object.keys(sc.properties).sort());
      for (const [k, p] of Object.entries(sc.properties)) assert.ok([p.type].flat().some(x => is[x](r[k])), `${r.id}: ${k} = ${JSON.stringify(r[k])}`);
    }
    assert.ok(ids.size > 50);
  });
  t('nothing blends boards, and no contact address leaks from a source', () => {
    const raw = fs.readFileSync(file, 'utf8');
    assert.ok(!/overall_score|composite|average_rank/.test(raw)); assert.ok(!/[\w.]+@[\w.]+\.\w+/.test(raw));
  });
  t('every agent link on the leaderboard has a page, listed in the sitemap', () => {
    const html = fs.readFileSync(path.join(ROOT, 'agents.html'), 'utf8'), map = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
    const links = new Set([...html.matchAll(/href="\/(agent\/[^"]+|model\/[^"]+)"/g)].map(m => m[1]));
    assert.ok(links.size > 10);
    for (const l of links) { assert.ok(fs.existsSync(path.join(ROOT, l)), `missing ${l}`); assert.ok(map.includes(`/${l}<`), `not in sitemap: ${l}`); }
  });
}

(async () => {
  const boards = make([e('Codex', 'A', 70, 700), e('Claude Code', 'Opus 9', 68, 136)]).boards;
  const store = { tasks: () => [], agents: () => ({ boards }) };
  const cheap = await mcp.callTool(store, 'agent_results', { max_cost_per_solve: 5 });
  assert.ok(!cheap.isError); assert.deepStrictEqual(cheap.structuredContent.results.map(r => r.model), ['Opus 9']); assert.match(cheap.content[0].text, /\$2\.00 per solve/);
  assert.ok((await mcp.callTool(store, 'agent_results', { benchmark: 'constructor' })).isError);
  assert.ok(!mcp.toolDefs({ tasks: () => [], agents: () => null }).some(x => x.name === 'agent_results'), 'no tool without data');
  n++; console.log('✓ MCP agent_results filters by cost and refuses an unknown board');
  console.log(`${n} agent board checks passed`);
})().catch(err => { console.error(err); process.exit(1); });
