#!/usr/bin/env node
// Remote MCP server checks: the handshake, the tool list (every tool read-only
// and titled, as connector directories require), each tool's answers against a
// small fixture, limits, and the HTTP rules of a stateless Streamable HTTP server.
//   npm run test:mcp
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

// ---------- fixture: two boards, four models ----------
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alb-mcp-'));
const w = (rel, obj) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(obj)); };
const M = (id, name, ret, blended, extra = {}) => ({ id, name, provider: id.split('/')[0], capability: { retention_vs_leader: ret }, price: { input_per_mtok: blended, output_per_mtok: blended * 4, blended_per_mtok: blended }, context_length: 200000, tool_calling: true, open_weight: false, pareto: false, ...extra });
w('api/v1/route/index.json', { tasks: [
  { task: 'coding', label: 'Writing & editing code', description: 'Code.', capability_metric: 'Arena coding', model_count: 4, best_capability: 'big/alpha', best_value: 'cheap/gamma' },
  { task: 'math', label: 'Math', description: 'Math.', capability_metric: 'Arena math', model_count: 2, best_capability: 'big/beta', best_value: 'big/beta' },
] });
w('api/v1/route/coding.json', { task: 'coding', label: 'Writing & editing code', generated_at: '2026-12-25T05:00:00Z', capability_metric: { name: 'Arena coding' }, retention: { parity_value: 0.5 },
  models: [M('big/alpha', 'Alpha', 0.5, 16), M('big/beta', 'Beta', 0.48, 10), M('cheap/gamma', 'Gamma', 0.47, 3), M('open/delta', 'Delta', 0.40, 0.5, { open_weight: true, tool_calling: false })] });
w('api/v1/route/math.json', { task: 'math', label: 'Math', generated_at: '2026-12-25T05:00:00Z', capability_metric: { name: 'Arena math' }, retention: { parity_value: 0.5 },
  models: [M('big/beta', 'Beta', 0.5, 10), M('big/alpha', 'Alpha', 0.49, 16)] });
w('api/v1/models.json', { models: [
  { id: 'big/alpha', name: 'Alpha', provider_name: 'Big', price_input_per_mtok: 8, price_output_per_mtok: 40, price_blended_per_mtok: 16, context_length: 1000000, tool_calling: true },
  { id: 'big/beta', name: 'Beta', provider_name: 'Big', price_input_per_mtok: 5, price_output_per_mtok: 25, price_blended_per_mtok: 10, context_length: 200000, tool_calling: true },
  { id: 'cheap/gamma', name: 'Gamma', provider_name: 'Cheap', price_input_per_mtok: 1.5, price_output_per_mtok: 7.5, price_blended_per_mtok: 3, context_length: 128000, tool_calling: true },
  { id: 'open/delta', name: 'Delta', provider_name: 'Open', price_input_per_mtok: 0.25, price_output_per_mtok: 1.25, price_blended_per_mtok: 0.5, context_length: 32000, tool_calling: false, open_weight: true },
] });

const mcp = require('../server/mcp.js');
const store = mcp.makeStore(root);
let limited = null;
const ctx = { store, ask: async q => ({ answer_markdown: `You asked: ${q}`, intent: 'board', picks: [], sources: [], data_as_of: '2026-12-25' }), limit: () => limited };
const call = (method, params, id = 1) => mcp.handleMessage({ jsonrpc: '2.0', id, method, params }, ctx);
const tool = async (name, args) => (await call('tools/call', { name, arguments: args })).result;

(async () => {
  await test('initialize answers with tools capability, server info and a supported protocol version', async () => {
    const r = (await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result;
    assert.strictEqual(r.protocolVersion, '2025-06-18');
    assert.ok(r.capabilities.tools);
    assert.strictEqual(r.serverInfo.name, 'agentleaderboards');
    const r2 = (await call('initialize', { protocolVersion: '1999-01-01' })).result;
    assert.ok(['2025-11-25', '2025-06-18', '2025-03-26'].includes(r2.protocolVersion));
  });

  await test('notifications get no reply; ping answers empty', async () => {
    assert.strictEqual(await mcp.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null);
    assert.deepStrictEqual((await call('ping')).result, {});
  });

  await test('every tool is titled, read-only and has an object input schema', async () => {
    const tools = (await call('tools/list')).result.tools;
    assert.deepStrictEqual(tools.map(t => t.name).sort(), ['ask', 'choose_model', 'compare_models', 'get_model', 'list_tasks', 'recent_changes', 'route_prompt']);
    for (const t of tools) {
      assert.ok(t.title && t.description, t.name);
      assert.strictEqual(t.annotations.readOnlyHint, true, t.name);
      assert.strictEqual(t.annotations.destructiveHint, false, t.name);
      assert.strictEqual(t.inputSchema.type, 'object', t.name);
    }
    assert.deepStrictEqual(tools.find(t => t.name === 'choose_model').inputSchema.properties.task.enum, ['coding', 'math']);
  });

  await test('choose_model ranks by board and applies price, strength, tools and open-weight limits', async () => {
    let r = await tool('choose_model', { task: 'coding' });
    assert.strictEqual(r.isError, false);
    assert.deepStrictEqual(r.structuredContent.models.map(m => m.id), ['big/alpha', 'big/beta', 'cheap/gamma', 'open/delta']);
    assert.strictEqual(r.structuredContent.models[0].strength_vs_leader_pct, 100);
    assert.match(r.structuredContent.models[0].page, /^https:\/\/agentleaderboards\.com\/model\/big-alpha\.html$/);
    r = await tool('choose_model', { task: 'coding', max_price_per_mtok: 5, min_strength_pct: 90 });
    assert.deepStrictEqual(r.structuredContent.models.map(m => m.id), ['cheap/gamma']);
    r = await tool('choose_model', { task: 'coding', open_weight_only: true });
    assert.deepStrictEqual(r.structuredContent.models.map(m => m.id), ['open/delta']);
    r = await tool('choose_model', { task: 'coding', open_weight_only: true, needs_tools: true });
    assert.strictEqual(r.structuredContent.models.length, 0);
    assert.match(r.content[0].text, /No model/);
    r = await tool('choose_model', { task: 'coding', limit: 2 });
    assert.strictEqual(r.structuredContent.models.length, 2);
    assert.match(r.content[0].text, /agentleaderboards\.com/);
  });

  await test('choose_model refuses an unknown task with the valid list', async () => {
    const r = await tool('choose_model', { task: 'cooking' });
    assert.strictEqual(r.isError, true);
    assert.match(r.content[0].text, /coding, math/);
  });

  await test('get_model finds by id, name or partial name and lists its board ranks', async () => {
    for (const q of ['big/beta', 'Beta', 'beta']) {
      const r = await tool('get_model', { model: q });
      assert.strictEqual(r.structuredContent.id, 'big/beta', q);
    }
    const r = await tool('get_model', { model: 'big/beta' });
    assert.deepStrictEqual(r.structuredContent.ranks.map(x => [x.task, x.rank]), [['coding', 2], ['math', 1]]);
    assert.strictEqual((await tool('get_model', { model: 'nope-nothing' })).isError, true);
  });

  await test('compare_models counts boards each model leads', async () => {
    const r = await tool('compare_models', { a: 'Alpha', b: 'Beta' });
    assert.strictEqual(r.structuredContent.boards.length, 2);
    assert.match(r.content[0].text, /Alpha ranks higher on 1 and Beta on 1/);
  });

  await test('list_tasks and ask return text plus structured content', async () => {
    const t = await tool('list_tasks', {});
    assert.strictEqual(t.structuredContent.tasks.length, 2);
    const a = await tool('ask', { question: 'best model for coding under $5' });
    assert.match(a.content[0].text, /You asked: best model for coding under \$5/);
    assert.strictEqual((await tool('ask', { question: '  ' })).isError, true);
  });

  await test('unknown tool and unknown method are JSON-RPC errors; bad envelope is -32600', async () => {
    assert.strictEqual((await call('tools/call', { name: 'delete_everything' })).error.code, -32602);
    assert.strictEqual((await call('sampling/createMessage', {})).error.code, -32601);
    assert.strictEqual((await mcp.handleMessage({ id: 3, method: 'ping' }, ctx)).error.code, -32600);
  });

  await test('a rate limit comes back as a tool error, not a crash', async () => {
    limited = 'Too many questions in a minute.';
    const r = await tool('choose_model', { task: 'coding' });
    assert.strictEqual(r.isError, true);
    assert.match(r.content[0].text, /Too many/);
    limited = null;
  });

  await test('data files are re-read when the nightly build replaces them', async () => {
    const f = path.join(root, 'api/v1/route/index.json');
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    j.tasks[0].label = 'Coding (rebuilt)';
    fs.writeFileSync(f, JSON.stringify(j));
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(f, later, later);
    const t = await tool('list_tasks', {});
    assert.strictEqual(t.structuredContent.tasks[0].label, 'Coding (rebuilt)');
  });

  // ---------- over HTTP, through the API process ----------
  process.env.ALB_ROOT = root;
  const { server } = require('../server/ask-server.js');
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const post = async (body, headers = {}) => fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

  await test('HTTP: initialize, tools/list and a tool call work over POST /mcp', async () => {
    let r = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    assert.strictEqual(r.status, 200);
    assert.match(r.headers.get('content-type'), /application\/json/);
    assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
    assert.strictEqual((await r.json()).result.serverInfo.name, 'agentleaderboards');
    r = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.strictEqual(r.status, 202);
    r = await post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'choose_model', arguments: { task: 'math' } } }, { 'mcp-protocol-version': '2025-06-18' });
    assert.deepStrictEqual((await r.json()).result.structuredContent.models.map(m => m.id), ['big/beta', 'big/alpha']);
  });

  await test('HTTP: batches, parse errors, GET 405 and a bad key all answer cleanly', async () => {
    let r = await post([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }]);
    const j = await r.json();
    assert.strictEqual(j.length, 2);
    r = await post('{not json');
    assert.strictEqual(r.status, 400);
    assert.strictEqual((await r.json()).error.code, -32700);
    r = await fetch(`http://127.0.0.1:${port}/mcp`);
    assert.strictEqual(r.status, 405);
    r = await post({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'list_tasks', arguments: {} } }, { authorization: 'Bearer alb_bad' });
    const bad = await r.json();
    assert.strictEqual(bad.result.isError, true);
  });

  await test('get_model answers only for an exact or unambiguous name, never the first partial match', async () => {
    const one = await mcp.callTool(store, 'get_model', { model: 'a' });
    assert.strictEqual(one.isError, true);                       // too short to guess from
    const many = await mcp.callTool(store, 'get_model', { model: 'big' });
    assert.strictEqual(many.isError, true);
    assert.match(many.content[0].text, /several models/);
    const unique = await mcp.callTool(store, 'get_model', { model: 'gamm' });
    assert.strictEqual(unique.isError, false);
    assert.strictEqual(unique.structuredContent.id, 'cheap/gamma');
    const cmp = await mcp.callTool(store, 'compare_models', { a: 'big', b: 'Gamma' });
    assert.strictEqual(cmp.isError, true);
  });

  await test('choose_model reads limit as a whole number and ignores junk arguments', async () => {
    const r = await mcp.callTool(store, 'choose_model', { task: 'coding', limit: '2' });
    assert.strictEqual(r.structuredContent.models.length, 2);
    const junk = await mcp.callTool(store, 'choose_model', { task: 'coding', limit: 'lots' });
    assert.strictEqual(junk.structuredContent.models.length, 4);  // default 5, board has 4
    const arr = await mcp.callTool(store, 'list_tasks', ['x']);
    assert.strictEqual(arr.isError, false);
  });

  server.close();
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${passed} MCP checks passed`);
})();
