// The homepage MCP strip: one-click links, and a savings line only from real board data.
const assert = require('assert');
const { saveStrip } = require('../pipeline/templates');
const pick = (id, name, price, strength, cheaper) => ({ id, name, blended_per_mtok: price, strength_vs_leader_pct: strength, cheaper_than_leader_pct: cheaper });
let n = 0; const t = (name, fn) => { fn(); n++; };

t('savings line uses the board with the biggest saving', () => {
  const d = { routes: {
    coding: { label: 'Writing & editing code', picks: { best_capability: pick('a', 'Alpha', 16, 100, 0), best_value: pick('b', 'Beta', 3, 94, 81) } },
    general: { label: 'General', picks: { best_capability: pick('a', 'Alpha', 16, 100, 0), best_value: pick('c', 'Gamma', 6, 94, 63) } } } };
  const h = saveStrip(d);
  assert.match(h, /Beta measures 94% as strong as Alpha at \$3 instead of \$16 per million tokens, 81% less\./);
  assert.match(h, /href="\/best-model-for-coding\.html"/);
});
t('no savings line when no board has a real saving', () => {
  const d = { routes: { agentic: { label: 'Agents', picks: { best_capability: pick('a', 'Alpha', 16, 100, 0), best_value: pick('a', 'Alpha', 16, 100, 0) } } } };
  const h = saveStrip(d);
  assert.doesNotMatch(h, /% less/);
  assert.match(h, /Let your agent pick the cheapest model/);
});
t('one-click links carry the real server URL', () => {
  const h = saveStrip({ routes: {} });
  const cfg = Buffer.from(h.match(/config=([A-Za-z0-9+/=]+)/)[1], 'base64').toString();
  assert.deepStrictEqual(JSON.parse(cfg), { url: 'https://agentleaderboards.com/mcp' });
  const vs = JSON.parse(decodeURIComponent(h.match(/vscode:mcp\/install\?([^"]+)"/)[1]));
  assert.deepStrictEqual(vs, { name: 'agentleaderboards', type: 'http', url: 'https://agentleaderboards.com/mcp' });
  assert.match(h, /data-copy="claude mcp add --transport http agentleaderboards https:\/\/agentleaderboards\.com\/mcp"/);
});
t('privacy line states only what the site does, and links the details', () => {
  const h = saveStrip({ routes: {} });
  assert.match(h, /our algorithms read a prompt only to pick a model, then drop it\. Prompts are never stored, logged, used for training or sold\./);
  assert.doesNotMatch(h, /we read a prompt/i);
  assert.match(h, /href="\/privacy\.html"/);
  assert.doesNotMatch(h, /guarantee|100%|fully secure/i);
});
t('one click and no catches are stated, and only what is true', () => {
  const h = saveStrip({ routes: {} });
  assert.match(h, /One click to add\./);
  assert.match(h, /Free, no sign-up, no catches\./);
  assert.match(h, /Nothing hidden:<\/b> no ad trackers or analytics/);
  assert.doesNotMatch(h, /no tracking|no logs at all|anonymous/i);
});
console.log(`${n} save-strip checks passed.`);
