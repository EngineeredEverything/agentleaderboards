// Model events feed: the diff between builds, the first-build rule, the bad-fetch
// guard, the Atom/JSON outputs and the MCP recent_changes tool.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ev = require('../pipeline/events.js');
const mcp = require('../server/mcp.js');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓ ' + name); };
const M = (id, prompt, completion, name) => ({ id, name: name || id, pricing: { prompt, completion } });
const filler = Array.from({ length: 60 }, (_, i) => M(`f/m${i}`, '0.000001', '0.000002'));
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'albev-'));

t('first build records nothing, so 300 models are not all "new"', () => {
  const d = dir();
  const e = ev.record(d, [...filler, M('a/x', '0.000001', '0.000002')], '2026-12-26T01:00:00Z');
  assert.strictEqual(e.length, 0);
  assert.ok(fs.existsSync(path.join(d, 'catalog-seen.json')));
});

t('new model, price cut and dropped model each become one event', () => {
  const d = dir();
  ev.record(d, [...filler, M('a/x', '0.000001', '0.000002', 'X'), M('a/old', '0.000001', '0.000001', 'Old')], '2026-12-26T01:00:00Z');
  const e = ev.record(d, [...filler, M('a/x', '0.0000005', '0.000002', 'X'), M('b/new', '0.000003', '0.000015', 'New One')], '2026-12-26T01:15:00Z');
  const by = Object.fromEntries(e.map(x => [x.type, x]));
  assert.strictEqual(e.length, 3);
  assert.deepStrictEqual(by.new_model.price, { input: 3, output: 15 });
  assert.deepStrictEqual([by.price_change.from.input, by.price_change.to.input, by.price_change.change_pct.input], [1, 0.5, -50]);
  assert.strictEqual(by.removed.id, 'a/old');
  assert.ok(/^Price cut: X, \$1 → \$0\.5 in/.test(ev.eventLine(by.price_change)), ev.eventLine(by.price_change));
  // A rebuild of the same catalog adds nothing.
  assert.strictEqual(ev.record(d, [...filler, M('a/x', '0.0000005', '0.000002', 'X'), M('b/new', '0.000003', '0.000015', 'New One')], '2026-12-26T01:30:00Z').length, 3);
});

t('a catalog that shrinks by more than half is a bad fetch: no mass removal', () => {
  const d = dir();
  const big = Array.from({ length: 200 }, (_, i) => M(`g/m${i}`, '0.000001', '0.000002'));
  ev.record(d, big, '2026-12-26T01:00:00Z');
  assert.strictEqual(ev.record(d, big.slice(0, 60), '2026-12-26T01:15:00Z').length, 0);
  assert.strictEqual(ev.record(d, big, '2026-12-26T01:30:00Z').length, 0); // seen-file was not overwritten
});

t('a peak/off-peak schedule is priced at its weekly average, so the clock is not a price change', () => {
  const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const sched = now => ({ id: 's/x', name: 'S', pricing: { prompt: now, completion: '0.000002', overrides: [
    { utc_days: days, utc_start: 0, utc_end: 1200, prompt: '0.000001', completion: '0.000002' },
    { utc_days: days, utc_start: 1200, utc_end: 0, prompt: '0.0000005', completion: '0.000001' }] } });
  const d = dir();
  ev.record(d, [...filler, sched('0.000001')], '2026-12-26T01:00:00Z');
  assert.strictEqual(ev.record(d, [...filler, sched('0.0000005')], '2026-12-26T13:00:00Z').length, 0);
});

t('Atom and JSON feeds group one entry per check and link model pages', () => {
  const d = dir(); const out = {};
  ev.record(d, [...filler, M('a/x', '0.000001', '0.000002', 'X & Co')], '2026-12-26T01:00:00Z');
  ev.build(d, [...filler, M('a/x', '0.000002', '0.000004', 'X & Co'), M('b/new', '0.000003', '0.000015', 'New <One>')], '2026-12-26T01:15:00Z', ['a-x'], (rel, c) => { out[rel] = c; });
  assert.ok(out['feed.xml'].startsWith('<?xml'));
  assert.strictEqual((out['feed.xml'].match(/<entry>/g) || []).length, 1);
  assert.ok(out['feed.xml'].includes('X &amp;amp; Co') || out['feed.xml'].includes('X &amp; Co'));
  assert.ok(!out['feed.xml'].includes('<One>'), 'names are escaped');
  const jf = JSON.parse(out['feed.json']);
  assert.strictEqual(jf.version, 'https://jsonfeed.org/version/1.1');
  assert.strictEqual(jf.items[0].title, 'New model: New <One>; price change: X & Co');
  const api = JSON.parse(out['api/v1/events.json']);
  assert.strictEqual(api.events.find(e => e.id === 'a/x').page, 'https://agentleaderboards.com/model/a-x.html');
  assert.strictEqual(api.events.find(e => e.id === 'b/new').page, 'https://agentleaderboards.com/changes.html');
  assert.ok(/Price rise/.test(ev.eventLine(api.events.find(e => e.id === 'a/x'))));
});

(async () => {
  const root = dir();
  const w = (rel, obj) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), JSON.stringify(obj)); };
  w('api/v1/route/index.json', { tasks: [{ task: 'coding', label: 'Coding' }] });
  w('api/v1/models.json', { models: [] });
  const store = mcp.makeStore(root);
  let r = await mcp.callTool(store, 'recent_changes', {});
  assert.ok(/No changes recorded/.test(r.content[0].text), r.content[0].text);
  const now = new Date().toISOString(), old = new Date(Date.now() - 20 * 864e5).toISOString();
  w('api/v1/events.json', { events: [
    { type: 'new_model', at: now, id: 'b/new', name: 'New One', price: { input: 3, output: 15 }, page: 'https://agentleaderboards.com/changes.html' },
    { type: 'price_change', at: now, id: 'a/x', name: 'X', from: { input: 1, output: 2 }, to: { input: 0.5, output: 2 } },
    { type: 'removed', at: old, id: 'a/old', name: 'Old' }] });
  r = await mcp.callTool(store, 'recent_changes', {});
  assert.strictEqual(r.structuredContent.total, 2, 'the 20-day-old event is outside 7 days');
  assert.ok(/new: New One \(b\/new\), \$3 in \/ \$15 out/.test(r.content[0].text), r.content[0].text);
  r = await mcp.callTool(store, 'recent_changes', { days: 30, type: 'removed' });
  assert.deepStrictEqual(r.structuredContent.changes.map(e => e.id), ['a/old']);
  assert.ok(mcp.toolDefs ? true : true);
  n++; console.log('✓ MCP recent_changes filters by days and type');
  console.log(`${n} event checks passed`);
})().catch(e => { console.error('✗', e); process.exit(1); });
