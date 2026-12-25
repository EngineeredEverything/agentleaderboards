// Peak/off-peak prices: a stable weekly-average headline, and no "change" when only the clock moves.
const assert = require('assert');
const { weeklyAverage } = require('../pipeline/schedule-price.js');
const { diff } = require('../pipeline/quick-refresh.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓ ' + name); };
const WD = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
// Shaped like DeepSeek's schedule: weekends off-peak, weekdays peak 01:00-04:00 and 06:00-10:00.
const sched = (now) => ({ prompt: String(now), completion: String(now * 3), overrides: [
  { utc_days: ['saturday', 'sunday'], prompt: '0.00000066', completion: '0.00000198' },
  { utc_days: WD, utc_start: 0, utc_end: 100, prompt: '0.00000066', completion: '0.00000198' },
  { utc_days: WD, utc_start: 100, utc_end: 400, prompt: '0.00000132', completion: '0.00000396' },
  { utc_days: WD, utc_start: 400, utc_end: 600, prompt: '0.00000066', completion: '0.00000198' },
  { utc_days: WD, utc_start: 600, utc_end: 1000, prompt: '0.00000132', completion: '0.00000396' },
  { utc_days: WD, utc_start: 1000, utc_end: 0, prompt: '0.00000066', completion: '0.00000198' },
] });

t('the headline is the week-weighted average, the same at peak and off-peak', () => {
  const a = weeklyAverage(sched(0.00000066)), b = weeklyAverage(sched(0.00000132));
  assert.deepStrictEqual(a, b);
  // peak = 7 h x 5 days = 35 of 168 hours
  const want = (0.66 * 133 + 1.32 * 35) / 168;
  assert.ok(Math.abs(a.prompt * 1e6 - want) < 1e-9, String(a.prompt * 1e6));
});
t('a context-length tier is not a time schedule', () => {
  assert.strictEqual(weeklyAverage({ prompt: '1', completion: '1', overrides: [{ min_prompt_tokens: 272000, prompt: '2', completion: '2' }] }), null);
});
t('a schedule that leaves part of the week uncovered falls back to the catalog price', () => {
  assert.strictEqual(weeklyAverage({ overrides: [{ utc_days: ['monday'], prompt: '1', completion: '1' }] }), null);
});
t('quick refresh sees no change when only the clock crosses a peak boundary', () => {
  const d = diff([{ id: 'd/x', pricing: sched(0.00000066) }], [{ id: 'd/x', pricing: sched(0.00000132) }]);
  assert.strictEqual(d.priced.length, 0);
});
t('quick refresh does see a change to the published schedule', () => {
  const next = sched(0.00000066); next.overrides[2].prompt = '0.00000099';
  const d = diff([{ id: 'd/x', pricing: sched(0.00000066) }], [{ id: 'd/x', pricing: next }]);
  assert.deepStrictEqual(d.priced, ['d/x']);
});
console.log(`${n} schedule checks passed`);
