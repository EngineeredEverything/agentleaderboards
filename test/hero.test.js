#!/usr/bin/env node
// Homepage hero checks: machine explorers stand on the mountain (no outline
// filter, no floating ledges), every foot anchor sits on its step, foothold
// or the summit, the standings are an HTML table whose headers carry their
// units, and no answer is cut short with "…".
//   npm run test:hero
// No dependencies, no network. Exits non-zero on the first failure.

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const hero = require('../pipeline/hero');
const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'leaderboard.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); } catch (e) { console.error(`✗ ${name}\n  ${e.stack || e.message}`); process.exit(1); }
}

// A week-ago snapshot with the top of the agent board reshuffled, so every
// pose (summit, scrambling, climbing, standing) and the trails are exercised.
function weekAgo() {
  const p = clone(d);
  const ms = p.routes.agentic.models;
  [ms[1], ms[2], ms[3], ms[4]] = [ms[4], ms[1], ms[2], ms[3]];
  ms[4].capability.points_behind_leader += 0.05; // a 5-point move: drawn with a trail
  p.generated_at = new Date(Date.parse(d.generated_at) - 7 * 86400e3).toISOString();
  return p;
}
const cases = [['no history', null], ['with a week of history', weekAgo()]];

for (const [label, prev] of cases) {
  const html = hero.heroInline(d, 'agentic', prev);

  test(`${label}: no white-edge filter and no ledge images on the homepage hero`, () => {
    assert.ok(html.length > 1000, 'hero rendered');
    assert.ok(!/-appl\b/.test(html), 'the -appl outline filter is gone');
    assert.ok(!/\/art\/scene\/ledge-/.test(html), 'no ledge pedestal images');
    assert.ok(/\/art\/machines\//.test(html), 'machine explorers are drawn');
    for (const m of html.matchAll(/<a class="ah-hit"[^>]*data-explorer="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      if (m[1] === 'cast') continue;
      assert.ok(!/filter="url\(#[^)]*-appl\)"/.test(m[2]) && !/ledge/.test(m[2]), 'machine figure carries no outline or ledge');
    }
  });

  for (const layout of ['wide', 'narrow']) {
    test(`${label}: ${layout} foot anchors sit on the slope, a foothold or the summit (within 1 unit)`, () => {
      const pl = hero.heroPlacement(d, 'agentic', prev, layout);
      assert.ok(pl && pl.items.length >= 6);
      for (const it of pl.items) {
        const who = `${it.c.name} (${it.on})`;
        if (it.on === 'summit') { assert.ok(Math.abs(it.y - pl.yTop) <= 1, who); continue; }
        if (it.on === 'step') {
          assert.ok(Math.abs(it.y - it.step.y) <= 1, `${who}: feet at the tread's height`);
          assert.ok(it.x >= it.step.x0 - 1 && it.x <= it.step.x1 + 1, `${who}: feet over the tread`);
          assert.ok(Math.abs(it.step.x0 - pl.ridgeX(it.y)) <= 1, `${who}: the tread starts at the ridge`);
          continue;
        }
        assert.ok(it.foothold, `${who}: has a foothold`);
        assert.ok(Math.abs(it.y - it.foothold.y) <= 1, `${who}: feet on the foothold line`);
        assert.ok(it.x >= it.foothold.x0 - 1 && it.x <= it.foothold.x1 + 1, `${who}: feet within the foothold`);
        if (it.on === 'snow') {
          const a = pl.snowX(it.y), b = pl.snowRightX(it.y);
          assert.ok(a != null && b != null && it.x + it.footW / 2 >= a - 1 && it.x - it.footW / 2 <= b + 1, `${who}: feet touch the summit's snow at this height`);
          continue;
        }
        assert.ok(it.x - it.footW / 2 >= pl.ridgeX(it.y) - 1, `${who}: foothold is on the mountain, not in the sky`);
        assert.ok(it.x + it.footW / 2 <= pl.rockRight(it.y) + 1, `${who}: foothold is on the rock`);
      }
    });
  }

  test(`${label}: models of one family get distinct variant bands`, () => {
    const list = hero.boardClimbers(d, 'agentic', prev).slice(0, 10);
    const seen = new Map();
    for (const [id, ex] of hero.explorerMap(list)) {
      const k = `${ex.family}|${ex.variant.color}|${ex.variant.dashes}`;
      assert.ok(!seen.has(k), `${id} and ${seen.get(k)} share a band`);
      seen.set(k, id);
    }
  });

  test(`${label}: standings table has its column headers and units`, () => {
    const head = (html.match(/<thead>([\s\S]*?)<\/thead>/) || [])[1] || '';
    const text = head.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    for (const h of ['#', 'Model', 'Behind #1', 'agent-score pts', '7-day', 'Price', '$ per 1M tokens, blended (3 input : 1 output)']) {
      assert.ok(text.includes(h), `header "${h}" in: ${text}`);
    }
    const rows = [...html.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)][0][1].match(/<tr>/g).length;
    assert.strictEqual(rows, 10);
    assert.ok(/<tr><td class="ah-rk">1<\/td>[\s\S]*?<td class="n">leads<\/td>/.test(html), 'the leader row reads "leads"');
    assert.strictEqual((html.match(/<tbody>[\s\S]*?<\/tbody>/)[0].match(/data-model="/g) || []).length, 10, 'every row opens the model panel');
    assert.ok(/class="ah-explain">Points = /.test(html), 'explainer line under the table');
  });

  test(`${label}: no answer is truncated with "…"`, () => {
    const facts = (html.match(/<dl class="ah-facts">([\s\S]*?)<\/dl>/) || [])[1];
    assert.ok(facts, 'facts are HTML');
    assert.ok(!facts.includes('…'), 'no "…" in the facts');
    for (const f of hero.heroData(d, 'agentic', prev).facts) assert.ok(!f.value.includes('…'), f.label);
  });
}

test('Elo board: the table says "Win chance vs #1"', () => {
  const html = hero.heroInline(d, 'coding');
  assert.ok(/Win chance vs #1/.test(html));
  assert.ok(/class="ah-explain">Win chance = /.test(html));
});

test('standalone /hero/*.svg stay vector: no <image>', () => {
  const files = {};
  hero.buildHeroFiles(d, (p, s) => { files[p] = s; });
  assert.ok(Object.keys(files).length >= 2);
  for (const [p, s] of Object.entries(files)) assert.ok(!/<image\b/.test(s), p);
});

test('hero.json keeps its shape', () => {
  const j = hero.heroData(d, 'agentic', null);
  assert.deepStrictEqual(Object.keys(j), ['generated_at', 'task', 'label', 'board', 'route', 'image', 'headline', 'deck', 'facts', 'score_metric', 'score_scale', 'compared_with', 'standings']);
  assert.deepStrictEqual(j.facts.map(f => f.label), ['leader', 'gap to 2nd', 'gaining', 'biggest move', 'measured']);
});

test('standings table cannot be widened by the site-wide table rule', () => {
  const css = require('../pipeline/templates.js').CSS || require('fs').readFileSync(require('path').join(__dirname, '../pipeline/templates.js'), 'utf8');
  assert.match(css, /\.ah-table\{[^}]*min-width:0/, 'the global table{min-width:640px} would push columns out of the poster');
});

test('explorers get a light pool and an ink rim, no white outline', () => {
  const html = hero.heroInline(d, 'agentic', null);
  assert.match(html, /-glow"/); assert.match(html, /-rim"/);
  assert.ok(!/flood-color="#fff/i.test(html));
});

test('ivory explorers get the firmer rim; the right flank has no long ruled edge', () => {
  const html = hero.heroInline(d, 'agentic', null);
  if (/data-explorer="epicycle"/.test(html)) assert.match(html, /-rim2\)/);
  const clip = html.match(/<clipPath id="ah-w-rock"><path d="([^"]+)"/)[1];
  const pts = [...clip.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map(m => [+m[1], +m[2]]);
  const peak = pts.reduce((a, b) => (b[1] < a[1] ? b : a));
  const right = pts.slice(pts.indexOf(peak));
  let longest = 0;
  for (let k = 1; k < right.length; k++) {
    const [x0, y0] = right[k - 1], [x1, y1] = right[k];
    if (x0 === x1) continue; // the frame's own vertical edge
    longest = Math.max(longest, Math.hypot(x1 - x0, y1 - y0));
  }
  assert.ok(longest < 12, `longest straight piece of the flank is ${longest.toFixed(1)}`);
});

test('every explorer carries its name label (data-tip and a no-JS <title>)', () => {
  const html = hero.heroInline(d, 'agentic', null);
  const hits = [...html.matchAll(/<a class="ah-hit"[^>]*data-tip="([^"]+)"[^>]*><title>([^<]+)<\/title>/g)];
  assert.ok(hits.length >= 10, `labelled explorers: ${hits.length}`);
  for (const [, tip, title] of hits) { assert.match(tip, /^#\d+ \S/); assert.strictEqual(tip, title); }
  assert.match(html, /class="ah-tip"/);
});

test('site uses the brand tokens, not the old GitHub-style palette', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../pipeline/templates.js'), 'utf8');
  assert.match(src, /--bg:#0e1729/); assert.match(src, /--bg:#f4ecdc/); assert.match(src, /--serif:/);
  for (const old of ['#0d1117', '#58a6ff', '#f0b429', '#0969da', '🏆']) assert.ok(!src.includes(old), old);
  assert.match(src, /<img src="\/icon-192.png"/);
});

test('each named explorer in the legend opens a short note (no script needed)', () => {
  const html = hero.heroInline(d, 'agentic', null);
  const notes = [...html.matchAll(/<details class="ah-ex"><summary>[\s\S]*?<\/summary><div class="ah-exnote">([\s\S]*?)<\/div><\/details>/g)];
  assert.ok(notes.length >= 1, 'legend notes');
  for (const [, t] of notes) { assert.match(t, /not company mascots/); assert.ok(t.length < 900); }
  assert.ok(!/<p class="ah-key">/.test(html), 'legend is a div, so block notes are valid HTML');
});

test('every catalog text model is listed, open-weight flagged with its weights', () => {
  const ms = d.models;
  assert.ok(ms.length > 72, `models listed: ${ms.length}`);
  const open = ms.filter(m => m.open_weight);
  assert.ok(open.length > 0 && open.every(m => m.weights && /^https:\/\/huggingface\.co\//.test(m.weights.url)));
  assert.ok(ms.filter(m => !m.open_weight).every(m => m.weights === null));
  const page = require('../pipeline/templates').modelsPage(d);
  assert.match(page, /data-f="open"/); assert.match(page, /data-open="1"/);
  assert.match(page, /we don't invent a number/);
});

test('audit round 1: no routers or aliases, no negative or rounded-away prices', () => {
  const ms = d.models;
  assert.ok(!ms.some(m => m.id.startsWith('~') || /^openrouter\//.test(m.id)), 'routers and -latest aliases are not models');
  assert.ok(ms.every(m => m.price_input_per_mtok == null || m.price_input_per_mtok >= 0), 'no negative prices');
  const T = require('../pipeline/templates');
  assert.equal(T.usd(0.02475), '$0.0248'); assert.equal(T.usd(0.1), '$0.10'); assert.equal(T.usd(16), '$16.00'); assert.equal(T.usd(0), 'free');
  const L = require('../pipeline/licences');
  assert.equal(L.name('other'), "maker's own licence"); assert.equal(L.nonCommercial('cc-by-nc-4.0'), true); assert.equal(L.nonCommercial('apache-2.0'), null);
});

test('audit round 1: best open-weight pick on every board, page and links', () => {
  const T = require('../pipeline/templates');
  for (const r of Object.values(d.routes)) {
    const p = r.picks.best_open_weight;
    if (p) { assert.equal(p.open_weight, true); assert.ok(r.models.find(x => x.id === p.id)?.open_weight); }
    for (const k of Object.keys(r.picks)) { const x = r.picks[k]; if (x && x.blended_per_mtok > 0) assert.ok(x.cheaper_than_leader_pct < 100, `${r.task} ${k} reads 100% cheaper`); }
  }
  const page = T.openWeightPage(d);
  assert.match(page, /Best open-weight AI models, by task/); assert.match(page, /class="ow-table"/);
  assert.match(T.sitemap(d), /best-open-weight-models\.html/);
  assert.match(T.llmsTxt(d), /best-open-weight-models\.html/);
});

test('audit round 1: accessibility basics in the layout', () => {
  const page = require('../pipeline/templates').modelsPage(d);
  assert.match(page, /<a class="skip" href="#main">/);
  assert.match(page, /th\.tabIndex=0/);
  assert.match(page, /overflow-wrap:break-word/);
  assert.ok(!/<pre>/.test(page.replace(/<script[\s\S]*?<\/script>/g, '')), 'pre blocks take focus');
});

test('audit round 2: 404 page, stale-data notice, stronger-and-cheaper, legacy MVP removed', () => {
  const T = require('../pipeline/templates');
  const nf = T.notFoundPage(d);
  assert.match(nf, /That page isn't here/); assert.match(nf, /<meta name="robots" content="noindex">/); assert.ok(!/rel="canonical"/.test(nf));
  const fresh = { ...d, sources: { openrouter: { retrieved_at: d.generated_at }, lmarena: { retrieved_at: d.generated_at } } };
  assert.equal(T.staleBar(fresh), '');
  const old = new Date(Date.parse(d.generated_at) - 3 * 864e5).toISOString();
  assert.match(T.staleBar({ ...d, sources: { openrouter: { retrieved_at: old } } }), /3 days ago/);
  const m = d.models.find(x => Object.values(d.routes).some(r => r.models.findIndex(y => y.id === x.id) > 3));
  assert.match(require('../pipeline/models').modelPage(d, m, []), /Stronger and cheaper/);
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
  for (const f of ['api/stripe-session.js', 'js/firebase-config.js', '.github/workflows/monitor-new-models.yml', 'data/real-agents.json']) assert.ok(!fs.existsSync(path.join(root, f)), f);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'api/v1/agents.json'), 'utf8')).deprecated, true);
  assert.ok(!JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies, 'no runtime dependencies');
});

test('hero motion: explorers move only where the standings changed, never for reduced motion', () => {
  const still = hero.heroInline(d, 'agentic', null);
  assert.ok(!/data-mv=/.test(still) && !/data-moves=/.test(still), 'no comparison, no motion');
  const prev = JSON.parse(JSON.stringify(d)), ms = prev.routes.agentic.models;
  [ms[0], ms[2]] = [ms[2], ms[0]];
  const html = hero.heroInline(d, 'agentic', prev);
  assert.match(html, /data-moves="/);
  assert.match(html, /data-mv="(climb|summit)"/); assert.match(html, /data-mv="descend"/);
  assert.match(html, /class="ah-mo"/); assert.match(html, /class="ah-bdg" data-for="/); assert.match(html, /class="ah-flag"/);
  assert.match(html, /prefers-reduced-motion: reduce/); assert.match(html, /Replay this week's climb/);
  assert.ok(html.indexOf('ah-replay') < html.indexOf('function walk('), 'motion script runs after the replay button exists');
  assert.doesNotMatch(html, /class="ah-f2"/, 'no pose swap: a walking explorer keeps one pose and glides');
  assert.ok(!/localStorage/.test(html), 'the climb plays on every load');
});

test('polish: every explorer faces the peak; the scene drops interval bars, week-ago rings and badge bands', () => {
  const html = hero.heroInline(d, 'agentic', null);
  assert.match(html, /data-face="right"/);
  const xs = [...html.matchAll(/data-face="(left|right)"[^>]*>(?:<title>[^<]*<\/title>)?<g class="ah-mo"><g transform="translate\(([\d.]+),/g)];
  assert.ok(xs.length >= 6, 'faces found');
  const maxRight = Math.max(...xs.filter(m => m[1] === 'right').map(m => +m[2]));
  const minLeft = Math.min(...xs.filter(m => m[1] === 'left').map(m => +m[2]), Infinity);
  assert.ok(minLeft === Infinity || minLeft > 0, 'left-facing explorers stand past the summit');
  assert.ok(!/class="ah-ci"/.test(html.split('<table')[0]) && !/class="ah-trail"/.test(html), 'no bars or rings in the art');
  assert.ok(!/<g class="ah-bdg"[^>]*>(?:(?!<\/g>)[\s\S])*<rect /.test(html), 'badges carry no band');
  assert.ok(maxRight > 0);
  const files = {}; hero.buildHeroFiles(d, (f, body) => { files[f] = body; });
  for (const [f, body] of Object.entries(files)) if (f.endsWith('.svg')) assert.ok(!/class="ah-(ci|trail)"/.test(body) && !/bar = 95% interval/.test(body), `${f}: same clean scene as the homepage`);
});

test('timeline: with 5+ daily snapshots each explorer carries its past spots and a slider appears', () => {
  const days = [];
  for (let k = 8; k >= 1; k--) {
    const p = JSON.parse(JSON.stringify(d)); p.generated_at = new Date(Date.parse(d.generated_at) - k * 864e5).toISOString();
    const ms = p.routes.agentic.models; [ms[1], ms[2]] = [ms[2], ms[1]];
    days.push({ day: p.generated_at.slice(0, 10), snap: p });
  }
  const html = hero.heroInline(d, 'agentic', null, days);
  assert.match(html, /class="ah-time" data-days="[^"]+" hidden/);
  assert.match(html, /max="8"/);
  const h = html.match(/data-hist="([^"]+)"/); assert.ok(h, 'explorers carry history');
  assert.equal(h[1].split(';').length, 8);
  assert.match(html, /function fmt\(/);
  assert.ok(!/class="ah-time"/.test(hero.heroInline(d, 'agentic', null, days.slice(0, 3))), 'too little history: no slider');
  assert.match(html, /<svg class="ah-weave climb-wide"/); assert.match(html, /<svg class="ah-weave climb-narrow"/);
  assert.match(html, /<g class="rb" data-m="[^"]+"><path d="M[\d.]+,[\d.]+ C/, 'threads are woven S-curves');
  assert.match(html, /<clipPath id="ah-ww-loom"><rect class="ah-loomr"/); assert.match(html, /clip-path="url\(#ah-ww-loom\)"/); assert.match(html, /class="rb ah-end" data-m="[^"]+" data-p="[^"]*;/); assert.doesNotMatch(html, /ah-needle/); assert.match(html, /WEAVE|mark\(id\)/);
});

test('round 3: a mountain per skill (tabs + fragments), and a label when rank and height disagree', () => {
  const html = hero.heroInline(d, 'coding', null);
  assert.match(html, /<div class="ah-tabs" role="navigation" aria-label="Choose a mountain">/);
  assert.doesNotMatch(html, /<nav class="ah-tabs"/, 'tabs must not be a <nav>: the site nav CSS makes it sticky');
  assert.match(html, /<a href="\/best-model-for-coding\.html" data-board="coding" aria-current="true">Coding<\/a>/);
  assert.match(html, /window\.__albSw/); assert.match(html, /hero\/frag-/);
  assert.ok(hero.HERO_BOARDS.length >= 2);
  const fs = require('fs'), path = require('path');
  for (const [t] of hero.HERO_BOARDS) if (d.routes[t]) assert.ok(fs.existsSync(path.join(__dirname, '..', 'hero', `frag-${t}.html`)), t);
  assert.match(require('../pipeline/templates').robotsTxt(d), /Disallow: \/hero\/frag-/);
  const now = d.routes.agentic.models, prev = JSON.parse(JSON.stringify(d));
  const [A, B, C] = now.map(m => JSON.parse(JSON.stringify(m)));
  // A week ago C was #2 but further behind than it is today, and B was #3: C climbed while losing a place.
  C.capability.points_behind_leader = now[2].capability.points_behind_leader + 0.2;
  B.capability.points_behind_leader = now[2].capability.points_behind_leader + 0.4;
  prev.routes.agentic.models = [A, C, B, ...now.slice(3)];
  const out = hero.heroInline(d, 'agentic', prev);
  assert.match(out, /gap to #1 narrowed, but overtaken/);
});

console.log(`\n${passed} hero checks passed.`);
