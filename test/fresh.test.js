// Quick price refresh: the diff that decides whether to rebuild, and the
// "prices checked" time the MCP server adds to its answers.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { diff, retiredNow, rebuild } = require('../pipeline/quick-refresh.js');
const mcp = require('../server/mcp.js');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓ ' + name); };
const M = (id, prompt, completion) => ({ id, pricing: { prompt, completion } });

t('no change means no rebuild', () => {
  const d = diff([M('a/x', '0.000001', '0.000002')], [M('a/x', '0.000001', '0.000002')]);
  assert.deepStrictEqual([d.added.length, d.removed.length, d.priced.length], [0, 0, 0]);
});
t('a new model, a removed model and a price cut are each seen', () => {
  const d = diff([M('a/x', '0.000001', '0.000002'), M('a/old', '1', '1')],
                 [M('a/x', '0.0000005', '0.000002'), M('b/new', '0.000003', '0.000015')]);
  assert.deepStrictEqual(d.added, ['b/new']);
  assert.deepStrictEqual(d.removed, ['a/old']);
  assert.deepStrictEqual(d.priced, ['a/x']);
});
t('a field we do not show (description) changing is not a price change', () => {
  const d = diff([{ ...M('a/x', '1', '2'), description: 'old' }], [{ ...M('a/x', '1', '2'), description: 'new' }]);
  assert.strictEqual(d.priced.length, 0);
});

// MCP answers carry the last check time when freshness.json exists.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'albfresh-'));
const w = (rel, obj) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), JSON.stringify(obj)); };
const model = { id: 'p/m1', name: 'M1', provider: 'P', price: { blended_per_mtok: 1, input_per_mtok: 0.5, output_per_mtok: 2 }, capability: { retention_vs_leader: 1 } };
w('api/v1/route/index.json', { tasks: [{ task: 'coding', label: 'Coding' }] });
w('api/v1/route/coding.json', { task: 'coding', label: 'Coding', generated_at: '2026-12-25T00:00:00Z', retention: { parity_value: 1 }, capability_metric: { name: 'X' }, models: [model] });
w('api/v1/models.json', { models: [{ id: 'p/m1', name: 'M1', provider: 'P', price_input_per_mtok: 0.5, price_output_per_mtok: 2, price_blended_per_mtok: 1 }] });

(async () => {
  const store = mcp.makeStore(root);
  let r = await mcp.callTool(store, 'choose_model', { task: 'coding' });
  assert.ok(!/Prices checked/.test(r.content[0].text), 'no note without freshness.json');
  w('api/v1/freshness.json', { prices_checked_at: '2026-12-25T04:15:09.000Z' });
  r = await mcp.callTool(store, 'choose_model', { task: 'coding' });
  assert.ok(/Prices checked 2026-12-25 04:15 UTC\./.test(r.content[0].text), r.content[0].text);
  assert.strictEqual(r.structuredContent.prices_checked_at, '2026-12-25T04:15:09.000Z');
  n++; console.log('✓ choose_model says when prices were last checked');
  r = await mcp.callTool(store, 'get_model', { model: 'p/m1' });
  assert.ok(/Prices checked 2026-12-25 04:15 UTC\./.test(r.content[0].text));
  n++; console.log('✓ get_model says when prices were last checked');
  {
    const t = Date.parse('2026-12-28T12:00:00Z');
    const list = [{ id: 'g/preview-a', expiration_date: '2026-12-28' }, { id: 'g/preview-b', expiration_date: '2027-01-15' }, { id: 'x/plain' }];
    assert.deepStrictEqual(retiredNow(list, t), ['g/preview-a']);
    assert.deepStrictEqual(retiredNow(list, Date.parse('2026-12-27T23:00:00Z')), []);
    n++; console.log('✓ the 15-minute check notices a listed model whose retirement date has passed');
  }
  {
    const fresh = { prices_checked_at: '2026-12-25T04:15:09.000Z' };
    assert.strictEqual(rebuild(fresh, '2027-01-02T00:00:00Z', () => { throw new Error('exit 1\nsource audit FAILED'); }), false);
    assert.strictEqual(fresh.build_pending, true);
    assert.strictEqual(fresh.prices_checked_at, '2026-12-25T04:15:09.000Z', 'a failed build does not claim fresh prices');
    assert.strictEqual(rebuild(fresh, '2027-01-02T00:15:00Z', () => { throw new Error('again'); }), false);
    assert.strictEqual(fresh.build_failed_since, '2027-01-02T00:00:00Z', 'keeps the first failure time');
    assert.strictEqual(fresh.build_failed_at, '2027-01-02T00:15:00Z');
    w('api/v1/freshness.json', fresh);
    r = await mcp.callTool(store, 'choose_model', { task: 'coding' });
    assert.ok(/Updates paused since 2027-01-02 00:00 UTC/.test(r.content[0].text), r.content[0].text);
    assert.strictEqual(rebuild(fresh, '2027-01-02T00:30:00Z', () => {}), true);
    assert.ok(!fresh.build_pending && !fresh.build_failed_since);
    w('api/v1/freshness.json', fresh);
    r = await mcp.callTool(store, 'choose_model', { task: 'coding' });
    assert.ok(!/paused/.test(r.content[0].text));
    n++; console.log('✓ a failed rebuild is retried, keeps the old price time, and MCP answers say updates are paused');
  }
  console.log(`${n} freshness checks passed`);
})().catch(e => { console.error('✗', e); process.exit(1); });
