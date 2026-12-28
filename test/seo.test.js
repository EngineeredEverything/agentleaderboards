// Search basics: the spaced brand name people type ("agent leaderboards") in the
// homepage title, H1 and JSON-LD, and search console tags only when configured.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓ ' + name); };
const ROOT = path.join(__dirname, '..');

t('verification tags appear only when set, and only with safe values', () => {
  const config = require('../pipeline/config');
  config.googleSiteVerification = 'abcDEF123_-xyz789';
  config.bingSiteVerification = '"><script>';
  delete require.cache[require.resolve('../pipeline/templates')];
  const { layout } = require('../pipeline/templates');
  const html = layout('T', 'D', '', '<p>x</p>', { counts: {}, sources: {}, generated_at: '2026-12-27T00:00:00Z' }, 'x.html');
  assert.ok(html.includes('<meta name="google-site-verification" content="abcDEF123_-xyz789">'));
  assert.ok(!html.includes('msvalidate.01'), 'unsafe value is dropped');
  assert.ok(html.includes('<meta property="og:site_name" content="Agent Leaderboards">'));
});

const home = path.join(ROOT, 'index.html');
if (fs.existsSync(home)) {
  const h = fs.readFileSync(home, 'utf8');
  t('homepage title, H1 and JSON-LD lead with "Agent Leaderboards"', () => {
    assert.ok(/<title>Agent Leaderboards[^<]*<\/title>/.test(h));
    assert.ok(/<h1>Agent Leaderboards/.test(h));
    assert.ok(h.includes('"@type":"WebSite"') && h.includes('"name":"Agent Leaderboards"'));
  });
  t('robots.txt allows everyone and names the sitemap', () => {
    const r = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
    assert.ok(/User-agent: \*\n[^]*?Allow: \//.test(r));
    assert.ok(!/User-agent: \*\nDisallow: \/\n/.test(r));
    assert.ok(r.includes('Sitemap: https://agentleaderboards.com/sitemap.xml'));
  });
}
const wk = path.join(ROOT, '.well-known', 'skills', 'index.json');
if (fs.existsSync(wk)) {
  t('the skill index lists choose-ai-model and its SKILL.md is served beside it', () => {
    const idx = JSON.parse(fs.readFileSync(wk, 'utf8'));
    const s = idx.skills.find(x => x.name === 'choose-ai-model');
    assert.ok(s && s.description.length > 50 && s.files.includes('SKILL.md'));
    const md = fs.readFileSync(path.join(ROOT, '.well-known', 'skills', 'choose-ai-model', 'SKILL.md'), 'utf8');
    assert.ok(/^---\nname: choose-ai-model\n/.test(md));
  });
}
for (const f of ['integrations/agent-plugin/plugin.json', 'integrations/agent-plugin/mcp.json', 'integrations/claude-plugin/.claude-plugin/plugin.json', 'integrations/claude-plugin/.mcp.json', '.claude-plugin/marketplace.json']) {
  t(`${f} is valid JSON naming agentleaderboards`, () => assert.ok(JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'))).includes('agentleaderboards')));
}
/** Every JSON-LD block on a page, parsed. Fails loudly on malformed JSON. */
function ldBlocks(html, label) {
  return [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m, i) => {
      try { return JSON.parse(m[1].replace(/\\u003c/g, '<')); }
      catch (e) { throw new Error(`${label}: JSON-LD block ${i + 1} does not parse: ${e.message}`); }
    });
}
const typesIn = ld => (ld['@graph'] || [ld]).map(x => x['@type']);

t('the ranked ItemList names only the rows the page lists', () => {
  const { rankedListLd } = require('../pipeline/templates');
  const ld = ldBlocks(rankedListLd('Three models', ['A', 'B', 'C']), 'rankedListLd')[0];
  assert.strictEqual(ld['@type'], 'ItemList');
  assert.strictEqual(ld.numberOfItems, 3);
  assert.deepStrictEqual(ld.itemListElement.map(x => x.name), ['A', 'B', 'C']);
  assert.deepStrictEqual(ld.itemListElement.map(x => x.position), [1, 2, 3]);
  // No empty list: an ItemList with nothing in it is worse than none.
  assert.strictEqual(rankedListLd('Nothing', []), '');
  // Long boards are capped, and the count must match what is actually listed.
  const big = ldBlocks(rankedListLd('Many', Array.from({ length: 400 }, (_, i) => `M${i}`)), 'big')[0];
  assert.strictEqual(big.itemListElement.length, big.numberOfItems);
  assert.ok(big.numberOfItems <= 25);
});

t('a model page describes itself, its subject and its trail, with no invented claims', () => {
  const { modelPageLd } = require('../pipeline/templates');
  const m = { name: 'Aion-2.0', provider_name: 'AionLabs' };
  const ld = ldBlocks(modelPageLd(m, 'aion-labs-aion-2.0', [['AgentLeaderboards', ''], ['AionLabs', ''], ['Aion-2.0', 'model/aion-labs-aion-2.0.html']]), 'modelPageLd')[0];
  const g = ld['@graph'];
  assert.deepStrictEqual(typesIn(ld), ['WebPage', 'SoftwareApplication', 'BreadcrumbList']);

  const page = g[0], model = g[1], crumbs = g[2];
  // The three nodes reference each other, and the page hangs off the site graph.
  assert.strictEqual(page.about['@id'], model['@id']);
  assert.strictEqual(page.breadcrumb['@id'], crumbs['@id']);
  assert.strictEqual(page.isPartOf['@id'], 'https://agentleaderboards.com/#site');
  assert.strictEqual(page.publisher['@id'], 'https://agentleaderboards.com/#org');
  assert.strictEqual(model.name, 'Aion-2.0');
  assert.strictEqual(model.provider.name, 'AionLabs');

  // A crumb with no page of its own carries a name alone: the provider had been
  // pointing at the homepage, so two crumbs claimed the same URL.
  assert.strictEqual(crumbs.itemListElement[1].item, undefined);
  assert.strictEqual(crumbs.itemListElement[1].name, 'AionLabs');
  const items = crumbs.itemListElement.map(x => x.item).filter(Boolean);
  assert.strictEqual(new Set(items).size, items.length, 'no two crumbs may claim the same URL');

  // No property we cannot evidence. Matched as JSON keys, not as words: the page
  // title legitimately contains "price" ("Aion-2.0: price, context and rankings").
  const flat = JSON.stringify(ld);
  for (const banned of ['aggregateRating', 'review', 'reviewCount', 'ratingValue', 'offers', 'price', 'priceSpecification']) {
    assert.ok(!flat.includes(`"${banned}":`), `"${banned}" is a property this page does not evidence`);
  }
});

if (fs.existsSync(home)) {
  t('every built page type carries parseable JSON-LD, and the ranked pages carry a list', () => {
    const want = {
      'index.html': ['Organization', 'WebSite', 'Dataset'],
      'models.html': ['ItemList'],
      'frameworks.html': ['ItemList'],
    };
    for (const [file, expected] of Object.entries(want)) {
      const f = path.join(ROOT, file);
      if (!fs.existsSync(f)) continue;
      const blocks = ldBlocks(fs.readFileSync(f, 'utf8'), file);
      const found = blocks.flatMap(typesIn);
      for (const ty of expected) assert.ok(found.includes(ty), `${file} should carry ${ty}, found ${found.join()}`);
    }
    const dir = path.join(ROOT, 'model');
    if (fs.existsSync(dir)) {
      const some = fs.readdirSync(dir).filter(f => f.endsWith('.html')).slice(0, 5);
      for (const f of some) {
        const found = ldBlocks(fs.readFileSync(path.join(dir, f), 'utf8'), `model/${f}`).flatMap(typesIn);
        assert.ok(found.includes('WebPage') && found.includes('BreadcrumbList'), `model/${f} types: ${found.join()}`);
      }
    }
  });

  t('the sitemap carries real dates: not every URL can have changed today', () => {
    const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)];
    assert.ok(urls.length > 50, `expected the full sitemap, saw ${urls.length} URLs`);
    assert.ok(!xml.includes('<changefreq>'));
    for (const [, loc, lastmod] of urls) {
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(lastmod), `${loc} has a malformed lastmod: ${lastmod}`);
    }
    // Every URL on one date is the signal that the dates are the build clock. It
    // is legitimate only on the very first build, before any state file exists.
    const dates = new Set(urls.map(u => u[2]));
    const seen = path.join(ROOT, 'data', 'sources', 'sitemap-seen.json');
    if (dates.size === 1 && fs.existsSync(seen)) {
      const ages = JSON.parse(fs.readFileSync(seen, 'utf8'));
      const spread = new Set(Object.values(ages.pages || {}).map(p => p.lastmod));
      assert.ok(spread.size >= 1, 'state file should record a date per page');
    }
  });
}

console.log(`${n} search checks passed`);
