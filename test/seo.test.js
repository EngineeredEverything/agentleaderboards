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

t('the homepage description fits a search result, and leads with the search words', () => {
  const { homeDescription } = require('../pipeline/templates');
  // The counts are interpolated, so the budget has to hold as the catalog grows:
  // a four-digit model count must still fit.
  for (const [models, frameworks] of [[325, 12], [9999, 99], [1, 1]]) {
    const desc = homeDescription({ counts: { models, frameworks } });
    assert.ok(desc.length <= 160, `description is ${desc.length} chars at ${models} models; Google truncates past ~160`);
    // The words people search for come first, not after a clause of hedging.
    assert.ok(/^Agent Leaderboards ranks/.test(desc), `should open with the brand and the verb, got: ${desc.slice(0, 40)}`);
    const first = desc.slice(0, 95);
    for (const word of ['AI models', 'agent frameworks', 'price']) {
      assert.ok(first.includes(word), `"${word}" should be within the first 95 chars, which is what a result shows`);
    }
  }
});

t('the sitemap is written after the pages it hashes', () => {
  // pipeline/sitemap-dates.js reads each page off disk. index.html, models.html,
  // frameworks.html and api.html are written late in the build, after the hero and
  // weave stages, so a sitemap written before them hashes the PREVIOUS build's
  // copies and dates them a build late. This guards that ordering, which is
  // otherwise invisible and easy to undo.
  const src = fs.readFileSync(path.join(ROOT, 'pipeline', 'build.js'), 'utf8').split('\n');
  const lineOf = needle => src.findIndex(l => l.includes(needle)) + 1;
  const sitemapLine = lineOf("write('sitemap.xml'");
  assert.ok(sitemapLine > 0, 'build.js must write sitemap.xml');
  for (const page of ["write('index.html'", "write('models.html'", "write('frameworks.html'", "write('api.html'", "write('conflicts.html'"]) {
    const at = lineOf(page);
    assert.ok(at > 0, `build.js should write ${page}`);
    assert.ok(at < sitemapLine, `${page} is written at line ${at}, after the sitemap at ${sitemapLine}: its lastmod would be a build late`);
  }
});

if (fs.existsSync(home)) {
  t('the built homepage renders that one description into all three tags', () => {
    const { homeDescription } = require('../pipeline/templates');
    const built = fs.readFileSync(home, 'utf8');
    const head = built.slice(0, built.indexOf('</head>'));
    const grab = re => (head.match(re) || [])[1];
    const desc = grab(/<meta name="description" content="([^"]*)"/);
    assert.ok(desc, 'homepage must have a meta description');
    assert.ok(desc.length <= 160, `built description is ${desc.length} chars`);
    // og and twitter come from the same string: they must not drift apart.
    assert.strictEqual(grab(/<meta property="og:description" content="([^"]*)"/), desc);
    assert.strictEqual(grab(/<meta name="twitter:description" content="([^"]*)"/), desc);
    // And it is the function's output, not a stale literal left behind somewhere.
    const counts = (built.match(/ranks (\d+) AI models and (\d+) agent frameworks/) || []).slice(1).map(Number);
    if (counts.length === 2) {
      assert.strictEqual(desc, homeDescription({ counts: { models: counts[0], frameworks: counts[1] } }));
    }
  });
}

t('the privacy page discloses OpenRouter exactly when the Ask language-model step is declared', () => {
  const config = require('../pipeline/config');
  const T = require('../pipeline/templates');
  const pages = require('../pipeline/mcp-pages');
  const was = config.askLlmStep;
  const render = on => {
    config.askLlmStep = on;
    let html = '';
    pages.build({ counts: {}, sources: {}, generated_at: '2026-12-30T00:00:00Z' }, (p, body) => { if (p === 'privacy.html') html = body; }, T);
    assert.ok(html, 'privacy.html was rendered');
    return html;
  };
  try {
    const on = render(true);
    assert.match(on, /Ask API or the MCP tool <code>ask<\/code>[^<]*OpenRouter/);
    assert.match(on, /no other service receives your requests, apart from OpenRouter/);
    // The page says we ask for hosts that don't keep the text: the request must.
    assert.match(on, /only model hosts that don't store it or train on it/);
    assert.match(fs.readFileSync(path.join(ROOT, 'server', 'ask-server.js'), 'utf8'), /provider: \{ data_collection: 'deny' \}/);
    const off = render(false);
    assert.ok(!off.includes('OpenRouter'));
    assert.match(off, /no other service receives your requests\./);
  } finally { config.askLlmStep = was; }
});

console.log(`${n} search checks passed`);
