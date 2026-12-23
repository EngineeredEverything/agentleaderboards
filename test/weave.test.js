#!/usr/bin/env node
// Living tapestry checks: determinism, stability when a day is added, honest
// encoding, exact placement of close scores, and the server export.
//   npm run test:weave
// No dependencies, no network. Exits non-zero on the first failure.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const weave = require('../pipeline/weave');
const W = require('../pipeline/weave-data');
const demo = require('../pipeline/weave-demo');
const exporter = require('../pipeline/history-export');

const DEMO_FILE = path.join(ROOT, 'data', 'weave', 'demo-agentic-observations.json');
const obs = JSON.parse(fs.readFileSync(DEMO_FILE, 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`✓ ${name}`); } catch (e) { console.error(`✗ ${name}\n  ${e.stack || e.message}`); process.exit(1); }
}

/** Observations cut to the first n days (as the export would have written them then). */
function firstDays(o, n) {
  const c = clone(o);
  c.days = c.days.slice(0, n);
  c.range = { ...c.range, to: c.days[c.days.length - 1].date, days: n };
  c.corrections = c.corrections.filter(x => c.days.some(d => d.date === x.date));
  return c;
}
/** Observations plus one new day: two strands swap, one model enters, one leaves. */
function plusTomorrow(o) {
  const c = clone(o);
  const last = c.days[c.days.length - 1];
  const date = W.addDays(last.date, 1);
  const models = last.models.map(m => ({ ...m })).filter(m => m.rank !== last.models.length);
  const a = models.find(m => m.rank === 2), b = models.find(m => m.rank === 3);
  a.rank = 3; b.rank = 2;
  models.push({ id: 'demo/qwen-c', name: 'Qwen (Alibaba) demo C', provider: 'qwen', provider_name: 'Qwen (Alibaba)', rank: models.length + 1, arena_rank: null, score: -0.3, ci_lower: -0.33, ci_upper: -0.27, released: date });
  c.models_index['demo/qwen-c'] = { name: 'Qwen (Alibaba) demo C', provider: 'qwen', provider_name: 'Qwen (Alibaba)', first_observed: date };
  c.days.push({ ...last, date, source: { ...last.source, published: date }, models });
  c.range = { ...c.range, to: date, days: c.days.length };
  return c;
}

test('demo generator is deterministic and matches the committed file byte for byte', () => {
  const again = exporter.stringify(demo.generate());
  assert.strictEqual(again, fs.readFileSync(DEMO_FILE, 'utf8'));
  assert.strictEqual(obs.demo, true);
});

test('two renders of the same data and art version are identical (every layout, page, print)', () => {
  for (const layout of ['wide', 'narrow', 'print']) assert.strictEqual(weave.render(obs, layout).svg, weave.render(clone(obs), layout).svg, layout);
  assert.strictEqual(weave.page(obs), weave.page(clone(obs)));
  assert.strictEqual(weave.printSvg(obs), weave.printSvg(clone(obs)));
  const src = fs.readFileSync(path.join(ROOT, 'pipeline', 'weave.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'pipeline', 'weave-data.js'), 'utf8');
  assert(!/Math\.random|Date\.now|new Date\(\)/.test(src.replace(/\/\/.*$/gm, '')), 'renderer must not use Math.random or the clock');
});

function assertStable(older, newer, label) {
  for (const layout of ['wide', 'narrow', 'print']) {
    const a = weave.render(older, layout).meta.sections, b = weave.render(newer, layout).meta.sections;
    let compared = 0;
    for (const layer of Object.keys(a)) {
      for (const [date, text] of Object.entries(a[layer])) {
        if (!(date in b[layer]) && date < weave.render(newer, layout).meta.start) continue; // scrolled out of a windowed view
        assert.strictEqual(b[layer][date], text, `${label}: ${layout} ${layer} section ${date} changed`);
        compared++;
      }
    }
    assert(compared > 20, `${label}: ${layout} compared only ${compared} sections`);
  }
}

test('adding tomorrow does not scramble yesterday: old sections byte-identical (N -> N+1 within the file)', () => {
  const n = obs.days.length;
  assertStable(firstDays(obs, n - 1), obs, `${n - 1}->${n}`);
  assertStable(firstDays(obs, 12), firstDays(obs, 13), '12->13');
});

test('adding a new day with a swap, an entrant and a departure keeps every older section identical', () => {
  const next = plusTomorrow(obs);
  assertStable(obs, next, 'tomorrow');
  const sec = weave.render(next, 'wide').meta.sections;
  const d = next.days[next.days.length - 1].date;
  assert(sec.crossings[d] && sec.crossings[d].includes('class="cross"'), 'the swap draws a crossing on the new day');
  assert(sec.stitches[d].includes(`data-m="demo-qwen-c"`), 'the entrant has a stitch on its first day');
  assert(sec.strands[d].includes('class="tie"'), 'the departure draws a tie-off knot');
});

test('missing days are gaps: no stitches, bridged strands, hatched columns', () => {
  const r = weave.render(obs, 'wide');
  for (const date of obs.missing_days) {
    assert(!r.meta.sections.stitches[date], `${date} has no stitches`);
    assert(!r.meta.sections.strands[date], `${date} has no strands`);
  }
  assert(r.meta.sections.strands['2026-12-07'].includes('class="br"'), 'strands across Dec 6 are dotted bridges');
  assert((r.svg.match(/url\(#gap-wide\)/g) || []).length === obs.missing_days.length, 'one hatched column per missing day');
});

test('new models start at their first observation; no earlier path is invented', () => {
  const r = weave.render(obs, 'print');
  const first = obs.models_index['demo/anthropic-d'].first_observed;
  for (const layer of ['strands', 'stitches']) {
    for (const [date, text] of Object.entries(r.meta.sections[layer])) {
      if (date < first) assert(!text.includes('data-m="demo-anthropic-d"'), `anthropic-d drawn on ${date} before ${first}`);
    }
  }
  assert(/stroke="#c79a2e" stroke-width="[\d.]+"\/><path d="M[\d. ]+l/.test(r.meta.sections.stitches[first]), 'entry stitch on the first observed day');
  // Models already on the board before the record starts get a stub, not a path.
  assert(r.meta.sections.strands[obs.days[0].date].includes('class="stub"'));
});

test('methodology change is a visible seam; corrections are versioned and reproducible', () => {
  const r = weave.render(obs, 'wide');
  assert(r.svg.includes('data-seam="2026-12-08"'), 'seam on the day the method changed');
  const r1 = weave.render(obs, 'wide', { revision: 1 });
  const c = obs.corrections[0];
  assert(r.meta.sections.stitches[c.date].includes(weave.LAYOUTS.wide && '#d4442b'), 'corrected stitch is ringed in red');
  assert(!r1.meta.sections.stitches[c.date].includes('#d4442b'), 'revision 1 has no correction ring');
  for (const layer of Object.keys(r.meta.sections)) {
    for (const [date, text] of Object.entries(r.meta.sections[layer])) {
      if (!(layer === 'stitches' && date === c.date)) assert.strictEqual(r1.meta.sections[layer][date], text, `revision only touches the corrected stitch (${layer} ${date})`);
    }
  }
  const at1 = W.atRevision(obs, 1);
  assert.strictEqual(at1.days.find(d => d.date === c.date).models.find(m => m.id === c.model_id).score, c.from);
});

test('close scores stay exactly positioned while labels never collide', () => {
  for (const layout of ['wide', 'narrow']) {
    const { meta } = weave.render(obs, layout);
    const { items, yOf } = meta.ascent;
    assert(items.length >= 3);
    for (const it of items) assert.strictEqual(it.y, yOf(it.t.pts ?? 0), `${layout}: feet at the exact score gap`);
    for (let i = 1; i < items.length; i++) {
      assert(items[i].y >= items[i - 1].y, `${layout}: altitude follows rank`);
      assert(items[i].tagY >= items[i - 1].tagY + meta.box.tagH, `${layout}: tag ${i} overlaps tag ${i - 1}`);
    }
    const two = items.find(i => i.t.rank === 2), three = items.find(i => i.t.rank === 3);
    assert(Math.abs(two.t.pts - three.t.pts) <= 0.31 && two.y !== three.y, `${layout}: 0.3-point gap keeps distinct exact heights`);
  }
});

test('every demonstration render carries a visible label', () => {
  for (const layout of ['wide', 'narrow', 'print']) assert(/DEMONSTRATION DATA/.test(weave.render(obs, layout).svg), layout);
  const html = weave.page(obs);
  assert(html.includes('class="demo-banner"') && html.includes('noindex'));
  const real = clone(obs); real.demo = false;
  assert(!/DEMONSTRATION DATA/.test(weave.render(real, 'wide').svg), 'real data carries no demo label');
});

test('history-export reads dailies (json and gz), lists missing days, keeps ids, and renders', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-export-'));
  const hist = path.join(tmp, 'history'), out = path.join(tmp, 'weave');
  fs.mkdirSync(hist);
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'leaderboard.json'), 'utf8'));
  assert(base.routes?.agentic?.models?.length > 5, 'built data has an agentic board');
  const day = (date, mutate) => { const d = clone(base); d.build = { commit: `c0ffee${date.slice(8)}`, schema_version: '1' }; if (mutate) mutate(d.routes.agentic); return d; };
  fs.writeFileSync(path.join(hist, '2026-12-01.json.gz'), zlib.gzipSync(JSON.stringify(day('2026-12-01', r => { r.models = r.models.slice(1); }))));
  fs.writeFileSync(path.join(hist, '2026-12-02.json'), JSON.stringify(day('2026-12-02')));
  // 2026-12-03 missing on purpose
  fs.writeFileSync(path.join(hist, '2026-12-04.json'), JSON.stringify(day('2026-12-04', r => { [r.models[1], r.models[2]] = [r.models[2], r.models[1]]; })));
  fs.writeFileSync(path.join(hist, '2026-12-05.json'), '{not json');
  const o = { board: 'agentic', days: 5, end: '2026-12-05', scan: true, history: hist, out };
  const res = exporter.exportBoard('agentic', o, exporter.listDailies(hist), new Map());
  assert.deepStrictEqual(res.missing_days, ['2026-12-03', '2026-12-05']);
  assert.strictEqual(res.days.length, 5);
  assert.strictEqual(res.days[2].models, undefined, 'missing day carries no models');
  const top = base.routes.agentic.models[0];
  assert.strictEqual(res.models_index[top.id].first_observed, '2026-12-02', 'first_observed is the first snapshot that ranks it');
  const d4 = res.days[3].models;
  assert.strictEqual(d4[1].id, base.routes.agentic.models[2].id);
  assert.strictEqual(d4[1].rank, 2);
  assert.strictEqual(d4[0].score, top.capability.score);
  assert.strictEqual(res.days[3].build_commit, 'c0ffee04');
  assert(res.days[1].methodology_version.startsWith('m-'));
  assert.strictEqual(res.demo, false);
  const text = exporter.stringify(res);
  assert.deepStrictEqual(JSON.parse(text), res);
  const r = weave.render(res, 'wide');
  assert(r.meta.sections.crossings['2026-12-04'], 'real-shaped data renders its swap as a crossing');
  assert(!/DEMONSTRATION/.test(r.svg));
  fs.rmSync(tmp, { recursive: true, force: true });
});

console.log(`\n${passed} weave checks passed.`);
