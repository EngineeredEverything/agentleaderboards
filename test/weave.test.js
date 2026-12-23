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

/** The demo with two explorers' models 0.3 points apart (OpenAI demo A and Google demo A). */
function closeScores(o) {
  const c = clone(o);
  const last = c.days[c.days.length - 1];
  const a = last.models.find(m => m.id === 'demo/openai-a'), b = last.models.find(m => m.id === 'demo/google-a');
  b.score = +(a.score - 0.003).toFixed(4);
  return c;
}
const REAL_FILE = path.join(ROOT, 'data', 'weave', 'agentic-observations.json');
const real = fs.existsSync(REAL_FILE) ? JSON.parse(fs.readFileSync(REAL_FILE, 'utf8')) : null;

test('close scores stay exactly positioned while labels never collide', () => {
  for (const data of [obs, closeScores(obs)]) {
    for (const layout of ['wide', 'narrow', 'print']) {
      const { meta } = weave.render(data, layout);
      const { items, yOf, tagH } = meta.ascent;
      assert(items.length === 3, `${layout}: three explorers`);
      for (const it of items) assert.strictEqual(it.y, yOf(it.t.pts ?? 0), `${layout}: feet at the exact score gap`);
      for (let i = 1; i < items.length; i++) {
        assert(items[i].t.rank > items[i - 1].t.rank && items[i].y >= items[i - 1].y, `${layout}: altitude follows rank`);
        assert(items[i].tagY >= items[i - 1].tagY + tagH, `${layout}: tag ${i} overlaps tag ${i - 1}`);
      }
      // Sprites never overlap each other's bodies much, however close the scores.
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const A = items[i], B = items[j];
        const hx = Math.min(A.x + (1 - A.fx) * A.w, B.x + (1 - B.fx) * B.w) - Math.max(A.x - A.fx * A.w, B.x - B.fx * B.w);
        const hy = Math.min(A.y, B.y) - Math.max(A.y - A.h, B.y - B.h);
        assert(!(hx > Math.min(A.w, B.w) * 0.18 && hy > Math.min(A.h, B.h) * 0.3), `${layout}: explorers ${i} and ${j} collide`);
      }
    }
  }
  const { meta } = weave.render(closeScores(obs), 'wide');
  const two = meta.ascent.items.find(i => i.t.id === 'demo/openai-a'), four = meta.ascent.items.find(i => i.t.id === 'demo/google-a');
  assert(Math.abs(Math.abs(two.t.pts - four.t.pts) - 0.3) < 1e-6 && two.y !== four.y, '0.3-point gap keeps distinct exact heights');
});

test("every explorer's feet land within 1 unit of the ridge or a foothold", () => {
  const sets = [['demo', obs], ['close', closeScores(obs)], ...(real ? [['real', real]] : [])];
  let checked = 0;
  for (const [label, data] of sets) {
    for (const layout of ['wide', 'narrow', 'print']) {
      const { meta } = weave.render(data, layout);
      for (const it of meta.ascent.items) {
        const onRidge = weave.distToPolyline(meta.ridgeDrawn, it.x, it.y);
        const onHold = Math.min(Infinity, ...meta.footholds.map(h => weave.distToPolyline([[h.x0, h.y], [h.x1, h.y]], it.x, it.y)));
        assert(Math.min(onRidge, onHold) <= 1, `${label} ${layout}: ${it.t.id} feet ${Math.min(onRidge, onHold).toFixed(2)} units off`);
        // Both feet on level ground: the tread or foothold spans the foot width.
        if (it.on === 'step') assert(meta.ascent.steps.some(s => Math.abs(s.y - it.y) < 1e-9 && s.x0 <= it.x - it.footW / 2 + 1e-6 && s.x1 >= it.x + it.footW / 2 - 1e-6), `${label} ${layout}: tread under both feet`);
        checked++;
      }
    }
  }
  assert(checked >= 27, `checked ${checked} placements`);
});

test('each explorer is joined to its strand: the thread runs from its last stitch to its feet', () => {
  for (const data of [obs, ...(real ? [real] : [])]) {
    for (const layout of ['wide', 'narrow']) {
      const { svg, meta } = weave.render(data, layout);
      const X = (date) => (W.dayNum(date) - W.dayNum(weave.WEAVE_EPOCH) + 0.5) * weave.LAYOUTS[layout].dayW;
      for (const it of meta.ascent.items) {
        const key = W.strandKey(it.t.id);
        const m = svg.match(new RegExp(`<g data-m="${key}" class="thread"><path class="c" d="M([\\d.-]+) ([\\d.-]+)[^"]*?([\\d.-]+) ([\\d.-]+)"`));
        assert(m, `${layout}: thread for ${key}`);
        const [sx, sy] = meta.geo.toS(X(meta.present), (it.t.rank - 0.5) * weave.LAYOUTS[layout].rowH);
        assert(Math.hypot(+m[1] - sx, +m[2] - sy) < 0.2, `${layout}: ${key} thread starts at its present stitch`);
        assert(Math.hypot(+m[3] - it.x, +m[4] - it.y) <= it.footW * 0.35 + 1, `${layout}: ${key} thread ends at its feet`);
      }
      // Every other model on today's board ends in a knot at the present edge.
      const ends = (svg.match(/class="end"/g) || []).length;
      assert.strictEqual(ends, meta.standing.length - meta.ascent.items.length, `${layout}: one end knot per strand without an explorer`);
    }
  }
});

test('real agentic data: three machine explorers, no demo label, leader at the summit, no sticker filter', () => {
  if (!real) { console.log('  (no real agentic file; skipped)'); return; }
  assert.strictEqual(real.demo, false);
  const r = weave.render(real, 'wide');
  assert(!/DEMONSTRATION/.test(r.svg), 'real data carries no demo label');
  const fams = r.meta.ascent.items.map(i => i.ex.family);
  assert.deepStrictEqual([...fams].sort(), ['alidade', 'epicycle', 'refractor']);
  const top = r.meta.ascent.items[0];
  assert(top.t.rank === 1 && top.pose === 'summit' && top.on === 'plateau', 'the #1 stands in its summit pose on the plateau');
  assert(!/feMorphology|-appl/.test(r.svg), 'no dilate (appliqué) filter: no white sticker edge');
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'art', 'machines', 'manifest.json'), 'utf8'));
  for (const it of r.meta.ascent.items) {
    assert(fs.existsSync(path.join(ROOT, 'art', 'machines', `${it.key}.webp`)) && fs.existsSync(path.join(ROOT, 'art', 'machines', `${it.key}@2x.webp`)), `${it.key} sprites`);
    const m = man[it.key];
    assert(m.foot_y > 0.95 && m.foot_y <= 1 && m.foot_x > 0 && m.foot_x < 1 && m.foot_w > 0, `${it.key}: measured foot anchor`);
  }
  // Stable explorer per model: the variant comes from the id, not the rank.
  const chars = JSON.parse(fs.readFileSync(path.join(ROOT, 'art', 'weave', 'characters.json'), 'utf8'));
  const m = real.days[real.days.length - 1].models[0];
  assert.deepStrictEqual(weave.explorerFor(chars, m), weave.explorerFor(chars, { ...m, rank: 9 }));
});

test('phone: at most three explorers, strands at least 4 px apart at 390 px wide, standings right below', () => {
  for (const data of [obs, ...(real ? [real] : [])]) {
    const { meta } = weave.render(data, 'narrow');
    assert(meta.ascent.items.length <= 3);
    const px = weave.LAYOUTS.narrow.rowH * 390 / meta.width;
    assert(px >= 4, `strand spacing ${px.toFixed(2)} px`);
  }
  const html = weave.page(real || obs);
  const fig = html.indexOf('<figure class="art">'), side = html.indexOf('<div class="side">'), ctl = html.indexOf('<div class="ctl">');
  assert(fig < side && side < ctl, 'standings follow the figure directly in the page order');
  for (const h of ['Behind #1', '95% interval', '$/M', 'Week']) assert(html.includes(h), `standings column ${h}`);
  assert(!/statistical tie|too close to call/i.test(html), 'no tie wording');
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


test('a reworded scale is not a method change: Dec 22 "Bradley-Terry" -> "Arena agent score" leaves no seam', () => {
  const W = require('../pipeline/weave-data');
  assert.strictEqual(W.scaleKind('Bradley-Terry score (higher is better)'), W.scaleKind("Arena agent score (higher is better; 0 = the average model's effect)"));
  assert.notStrictEqual(W.scaleKind('Elo rating (higher is better)'), W.scaleKind('Bradley-Terry score (higher is better)'));
  const f = path.join(__dirname, '..', 'data', 'weave', 'agentic-observations.json');
  if (fs.existsSync(f)) {
    const obs = W.canonicalMethods(JSON.parse(fs.readFileSync(f, 'utf8')));
    const versions = new Set(obs.days.filter(d => d.methodology_version).map(d => d.methodology_version));
    assert.strictEqual(versions.size, 1, 'real agentic data has one methodology after canonicalising');
  }
});

console.log(`\n${passed} weave checks passed.`);
