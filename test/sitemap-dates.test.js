// Sitemap <lastmod>: the date a page's content last changed, not the build date.
//
// The bug these guard against: every URL carried the build date, so all ~470 of
// them claimed to change daily. Google only uses lastmod when it is consistently
// accurate, so a sitemap that cries wolf is worse than one with no dates at all.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sd = require('../pipeline/sitemap-dates');
const templates = require('../pipeline/templates');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓ ' + name); };

/** A throwaway site root + data/sources pair. */
function tmpSite() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alb-sitemap-'));
  const src = path.join(root, 'data', 'sources');
  fs.mkdirSync(src, { recursive: true });
  return { root, src, put: (rel, body) => {
    const f = path.join(root, rel === '' ? 'index.html' : rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, body);
  } };
}

t('first run: every page is new and dated today, and the state file is written', () => {
  const s = tmpSite();
  s.put('', '<p>home</p>');
  s.put('models.html', '<p>models</p>');
  const r = sd.resolve(s.root, s.src, ['', 'models.html'], '2026-12-01');
  assert.deepStrictEqual(r.dates, { '': '2026-12-01', 'models.html': '2026-12-01' });
  assert.strictEqual(r.added, 2);
  assert.strictEqual(r.changed, 0);
  const state = JSON.parse(fs.readFileSync(path.join(s.src, sd.STATE), 'utf8'));
  assert.strictEqual(state.version, sd.VERSION);
  assert.deepStrictEqual(Object.keys(state.pages).sort(), ['', 'models.html']);
});

t('a page that has not changed keeps its earlier date, however many builds run', () => {
  const s = tmpSite();
  s.put('', '<p>home</p>');
  sd.resolve(s.root, s.src, [''], '2026-12-01');
  const second = sd.resolve(s.root, s.src, [''], '2026-12-20');
  assert.strictEqual(second.dates[''], '2026-12-01', 'date must not drift to the build date');
  assert.strictEqual(second.unchanged, 1);
  const third = sd.resolve(s.root, s.src, [''], '2026-12-28');
  assert.strictEqual(third.dates[''], '2026-12-01');
});

t('a page whose content changed is dated today', () => {
  const s = tmpSite();
  s.put('model/x.html', '<p>$1.00 per million</p>');
  sd.resolve(s.root, s.src, ['model/x.html'], '2026-12-01');
  s.put('model/x.html', '<p>$2.00 per million</p>');
  const r = sd.resolve(s.root, s.src, ['model/x.html'], '2026-12-28');
  assert.strictEqual(r.dates['model/x.html'], '2026-12-28');
  assert.strictEqual(r.changed, 1);
});

t('only the pages that changed move: one price change does not re-date the site', () => {
  const s = tmpSite();
  const paths = ['', 'models.html', 'model/a.html', 'model/b.html'];
  for (const p of paths) s.put(p, `<p>${p}</p>`);
  sd.resolve(s.root, s.src, paths, '2026-12-01');
  s.put('model/b.html', '<p>model/b.html cheaper</p>');
  const r = sd.resolve(s.root, s.src, paths, '2026-12-28');
  assert.strictEqual(r.changed, 1);
  assert.strictEqual(r.unchanged, 3);
  assert.deepStrictEqual(r.dates, {
    '': '2026-12-01', 'models.html': '2026-12-01', 'model/a.html': '2026-12-01', 'model/b.html': '2026-12-28',
  });
});

t('a new wall-clock stamp is not a change: that is what made every page look daily', () => {
  const s = tmpSite();
  const page = ts => `<p class="stamp">last update <b>${ts}</b></p><p>same words</p>`;
  s.put('', page('2026-12-01 01:26 UTC'));
  sd.resolve(s.root, s.src, [''], '2026-12-01');
  s.put('', page('2026-12-28 01:27 UTC'));
  const r = sd.resolve(s.root, s.src, [''], '2026-12-28');
  assert.strictEqual(r.dates[''], '2026-12-01', 'a re-stamped clock must not re-date the page');
  assert.strictEqual(r.unchanged, 1);
});

t('an ISO timestamp moving on its own is not a change either (a re-fetch with identical values)', () => {
  const s = tmpSite();
  const page = ts => `<script type="application/ld+json">{"dateModified":"${ts}","stars":412}</script>`;
  s.put('frameworks.html', page('2026-12-01T05:50:00.123Z'));
  sd.resolve(s.root, s.src, ['frameworks.html'], '2026-12-01');
  s.put('frameworks.html', page('2026-12-28T05:50:00.456Z'));
  assert.strictEqual(sd.resolve(s.root, s.src, ['frameworks.html'], '2026-12-28').unchanged, 1);
});

t('a plain data date IS a change: those are measurements, not the clock', () => {
  const s = tmpSite();
  s.put('model/x.html', '<p>released 2026-11-02</p>');
  sd.resolve(s.root, s.src, ['model/x.html'], '2026-12-01');
  s.put('model/x.html', '<p>released 2026-11-09</p>');
  assert.strictEqual(sd.resolve(s.root, s.src, ['model/x.html'], '2026-12-28').changed, 1);
});

t("a directory URL is hashed from its index.html, so /compare/ is not 'missing'", () => {
  const s = tmpSite();
  s.put('compare/index.html', '<p>compare</p>');
  s.put('', '<p>home</p>');
  const r = sd.resolve(s.root, s.src, ['', 'compare/'], '2026-12-01');
  assert.deepStrictEqual(r.missing, []);
  assert.strictEqual(r.added, 2);
});

t('a page the build did not write keeps its stored date and is reported, not silently re-dated', () => {
  const s = tmpSite();
  s.put('gone.html', '<p>here</p>');
  sd.resolve(s.root, s.src, ['gone.html'], '2026-12-01');
  fs.unlinkSync(path.join(s.root, 'gone.html'));
  const r = sd.resolve(s.root, s.src, ['gone.html'], '2026-12-28');
  assert.deepStrictEqual(r.missing, ['gone.html']);
  assert.strictEqual(r.dates['gone.html'], '2026-12-01');
});

t('retired pages drop out of the state file instead of accumulating for ever', () => {
  const s = tmpSite();
  s.put('model/old.html', '<p>old</p>');
  s.put('model/new.html', '<p>new</p>');
  sd.resolve(s.root, s.src, ['model/old.html', 'model/new.html'], '2026-12-01');
  sd.resolve(s.root, s.src, ['model/new.html'], '2026-12-28');
  const state = JSON.parse(fs.readFileSync(path.join(s.src, sd.STATE), 'utf8'));
  assert.deepStrictEqual(Object.keys(state.pages), ['model/new.html']);
});

t('a corrupt or half-written state file is survivable: dates restart, the build does not fail', () => {
  const s = tmpSite();
  s.put('', '<p>home</p>');
  fs.writeFileSync(path.join(s.src, sd.STATE), '{"version":1,"pages":{"":{"hash":');
  const r = sd.resolve(s.root, s.src, [''], '2026-12-28');
  assert.strictEqual(r.dates[''], '2026-12-28');
  assert.strictEqual(r.added, 1);
});

t('a state file from a future version is ignored rather than misread', () => {
  const s = tmpSite();
  s.put('', '<p>home</p>');
  fs.writeFileSync(path.join(s.src, sd.STATE), JSON.stringify({ version: sd.VERSION + 1, pages: { '': { hash: 'x', lastmod: '2020-01-01' } } }));
  assert.strictEqual(sd.resolve(s.root, s.src, [''], '2026-12-28').dates[''], '2026-12-28');
});

const d = { generated_at: '2026-12-28T01:00:00Z', routes: { coding: { task: 'coding' } } };

t('the sitemap uses the supplied dates and falls back to the build date', () => {
  const xml = templates.sitemap(d, ['model/a.html'], { '': '2026-10-01', 'model/a.html': '2026-11-15' });
  assert.ok(xml.includes('<loc>https://agentleaderboards.com/</loc><lastmod>2026-10-01</lastmod>'));
  assert.ok(xml.includes('<loc>https://agentleaderboards.com/model/a.html</loc><lastmod>2026-11-15</lastmod>'));
  // models.html was not in the map, so it falls back rather than vanishing.
  assert.ok(xml.includes('<loc>https://agentleaderboards.com/models.html</loc><lastmod>2026-12-28</lastmod>'));
});

t('the sitemap no longer claims every URL changes daily', () => {
  const xml = templates.sitemap(d, [], {});
  assert.ok(!xml.includes('<changefreq>'), 'changefreq said "daily" even for /privacy.html');
  assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
});

t('sitemapPaths lists the homepage as "" and includes the task boards', () => {
  const paths = templates.sitemapPaths(d, ['extra.html']);
  assert.strictEqual(paths[0], '');
  assert.ok(paths.includes('best-model-for-coding.html'));
  assert.ok(paths.includes('extra.html'));
  assert.ok(paths.includes('llms.txt'));
});

console.log(`${n} sitemap date checks passed`);
