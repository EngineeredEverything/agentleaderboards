// Retiring models: picks skip them, pages warn, and a model that left the
// catalog keeps a short "no longer available" page instead of a 404.
const assert = require('assert');
const M = require('../pipeline/models');
const { retireTag } = require('../pipeline/templates');
let n = 0;
const ok = (c, msg) => { assert.ok(c, msg); n++; };

const soon = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
const far = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
ok(/retires [A-Z][a-z]{2} \d+/.test(retireTag(soon)), 'tag for a model retiring within 30 days');
ok(retireTag(far) === '', 'no tag 90 days out');
ok(retireTag(null) === '', 'no tag without a date');
ok(M.longDay('2026-12-28') === 'December 28, 2026', 'long date');

const old = `<p class="sub"><a href="/">Models</a> › Mistral &amp; Co</p>\n<h1>Codestral 2508 <span class="tag new">new</span></h1>\n<p class="stamp">Model id <b>mistralai/codestral-2508</b> · released 2025-07-30</p><tr><td><a href="/best-model-for-coding.html">Coding</a></td>`;
const info = M.retiredInfo(old);
ok(info && info.id === 'mistralai/codestral-2508' && info.name === 'Codestral 2508' && info.task === 'coding' && info.provider === 'Mistral & Co', 'reads an old model page');
ok(M.retiredInfo('<h1>Not a model page</h1>') === null, 'ignores a page with no model id');

const pick = (id, name) => ({ id, name, provider: 'x', blended_per_mtok: 1.5 });
const d = { models: [{}, {}], routes: { coding: { task: 'coding', label: 'Coding', picks: { best_value: pick('a/cheap', 'Cheap'), best_capability: pick('a/top', 'Top') } } },
  sources: { openrouter: { retrieved_at: '2026-12-26' } }, generated_at: '2026-12-26', build: {} };
const page = M.retiredPage(d, info, 'model/mistralai-codestral-2508.html');
{
  ok(page.includes('noindex') && !/<link rel="canonical"/.test(page), 'retired page is noindex');
  ok(page.includes('is no longer available') && page.includes('a/cheap') && page.includes('a/top'), 'retired page names today\'s picks');
  const again = M.retiredInfo(page);
  ok(again && again.id === info.id && again.task === 'coding' && again.provider === 'Mistral & Co', 'retired page can be read back on the next build');
}

// Router: a model retiring soon stays ranked but is never a pick.
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'api', 'v1', 'route');
if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json') && !['index.json', 'all.json'].includes(f))) {
  const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  if (!r.picks) continue;
  const soonIds = new Set(r.models.filter(m => m.retiring_soon).map(m => m.id));
  for (const [k, p] of Object.entries(r.picks)) if (k !== 'best_capability') ok(!p || !soonIds.has(p.id), `${f} ${k} is not a retiring model`);
}
console.log(`${n} retire checks passed.`);
