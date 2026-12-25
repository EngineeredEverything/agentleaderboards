// Price range across hosts for open-weight models.
const assert = require('assert');
const { rangeFor } = require('../pipeline/host-prices.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓ ' + name); };
const E = (p, i, o, q) => ({ provider_name: p, quantization: q, pricing: { prompt: String(i / 1e6), completion: String(o / 1e6) } });

t('one host gives no range (the catalog price already is the market)', () => {
  assert.strictEqual(rangeFor([E('A', 1, 2)]), null);
});
t('min, median and max are blended (3 in : 1 out) and the cheapest host is named', () => {
  const r = rangeFor([E('Groq', 0.59, 0.79), E('DeepInfra', 0.1, 0.1, 'fp8'), E('Together', 0.88, 0.88)]);
  assert.strictEqual(r.hosts, 3);
  assert.strictEqual(r.min_blended_per_mtok, 0.1);
  assert.strictEqual(r.median_blended_per_mtok, 0.64);
  assert.strictEqual(r.max_blended_per_mtok, 0.88);
  assert.deepStrictEqual(r.cheapest, { provider: 'DeepInfra', quantization: 'fp8', input_per_mtok: 0.1, output_per_mtok: 0.1 });
});
t('hosts without a usable price, and down hosts, are left out', () => {
  const r = rangeFor([E('A', 1, 1), { provider_name: 'B', pricing: { prompt: '0', completion: '0' } }, { ...E('C', 0.01, 0.01), status: -1 }, E('D', 2, 2)]);
  assert.strictEqual(r.hosts, 2);
  assert.strictEqual(r.min_blended_per_mtok, 1);
});
console.log(`${n} host price checks passed`);
