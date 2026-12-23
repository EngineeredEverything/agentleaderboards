// The living tapestry: rank history woven into the mountain.
//
// Pipeline, one stage per function, every stage deterministic:
//   versioned observations (data/weave/*-observations.json, see README there)
//     -> chart geometry   (geometry: x = date, y = rank, in fixed weave units)
//     -> woven rendering  (svg: strands, stitches, crossings, gaps, seams)
//     -> character placement (ascent: today's standing, its own coordinates)
//     -> accessible labels and exports (page, standings, print SVG)
//
// Encoding (the owner's brief):
//   position along the weave = date        thread colour + stitch motif = provider
//   one strand = one model                 strand position in the band = rank that day
//   crossing strands = recorded change in ordering
//   entry stitch = first observed ranking  embroidered flower = documented release
//   character at the present edge = current standing (points behind #1, today only)
//
// Two coordinate systems, never mixed. The HISTORY BAND is date x rank and is
// clearly bounded and labelled. The ASCENT beside it is today only: height is
// points behind the leader, with its own axis. Fringe, ridge and texture outside
// the band are decorative and carry no data.
//
// Stability: x is measured from a fixed epoch (WEAVE_EPOCH) in fixed day widths,
// and y from rank 1 in fixed row heights, so a day's section of weave depends
// only on that day and the observed day before it. Adding tomorrow appends a
// section; yesterday's paths stay byte-for-byte identical (test/weave.test.js).
// Texture variation is seeded by model ids and dates, never Math.random.

const fs = require('fs');
const path = require('path');
const W = require('./weave-data');

const ART_VERSION = 'weave-1';
const WEAVE_EPOCH = '2026-01-01';
const EPOCH_N = W.dayNum(WEAVE_EPOCH);
const ROOT = path.join(__dirname, '..');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** One decimal, no "-0", no trailing ".0": stable text for paths. */
const f = (v) => { const r = Math.round(v * 10) / 10; return Object.is(r, -0) ? '0' : String(r); };

const PAL = { ivory: '#f2e8d5', paper: '#f7f0e1', navy: '#1c2940', indigo: '#3b4f86', cornflower: '#6f86b8', copper: '#b5532f', brass: '#c79a2e', vermilion: '#d4442b', ink: '#2a2f3a', muted: '#7d7563' };

// Provider identity: a thread colour and a stitch motif. The motif is what lets
// two providers with similar colours (or a colour-blind reader) tell them apart.
const PROVIDER_STYLE = {
  anthropic: { color: '#b5532f', motif: 'diamond' },
  openai: { color: '#1c2940', motif: 'circle' },
  google: { color: '#5a73ad', motif: 'square' },
  'x-ai': { color: '#4b4f57', motif: 'triangle' },
  deepseek: { color: '#1f6f73', motif: 'trianglev' },
  qwen: { color: '#6e4a9e', motif: 'plus' },
  moonshotai: { color: '#34477c', motif: 'ring' },
  mistralai: { color: '#4f8db8', motif: 'bar' },
  'z-ai': { color: '#2f8f6a', motif: 'hex' },
  minimax: { color: '#c79a2e', motif: 'star' },
  'meta-llama': { color: '#2a6fd6', motif: 'cross' },
  cohere: { color: '#5d7a3a', motif: 'hourglass' },
  nousresearch: { color: '#8a5cc2', motif: 'chevron' },
};
const FALLBACK_COLORS = ['#8a6d3b', '#4d6b5c', '#7a4a5a', '#56607a'];
function providerStyle(p) {
  return PROVIDER_STYLE[p] || { color: FALLBACK_COLORS[W.hash32(`provider:${p}`) % FALLBACK_COLORS.length], motif: 'dot' };
}

/** Mix a #rrggbb colour toward white (t > 0) or black (t < 0). */
function shade(hex, t) {
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
  const out = c.map(v => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t)));
  return '#' + out.map(v => v.toString(16).padStart(2, '0')).join('');
}
/** Each model's own thread: its provider's colour, shifted a little by a hash of its id. */
const strandColor = (id, provider) => shade(providerStyle(provider).color, (W.unit(`shade:${id}`) - 0.5) * 0.36);

/** A stitch in a provider's motif, centred on (x, y), size s. */
function glyph(motif, x, y, s, fill, stroke, sw) {
  const a = `fill="${fill}" stroke="${stroke}" stroke-width="${f(sw)}"`;
  const P = (pts) => `<path d="M${pts.map(([px, py]) => `${f(x + px * s)} ${f(y + py * s)}`).join('L')}Z" ${a}/>`;
  switch (motif) {
    case 'diamond': return P([[0, -1.25], [1.1, 0], [0, 1.25], [-1.1, 0]]);
    case 'square': return `<rect x="${f(x - s * 0.85)}" y="${f(y - s * 0.85)}" width="${f(s * 1.7)}" height="${f(s * 1.7)}" ${a}/>`;
    case 'triangle': return P([[0, -1.2], [1.15, 0.85], [-1.15, 0.85]]);
    case 'trianglev': return P([[0, 1.2], [1.15, -0.85], [-1.15, -0.85]]);
    case 'plus': return P([[-0.35, -1.1], [0.35, -1.1], [0.35, -0.35], [1.1, -0.35], [1.1, 0.35], [0.35, 0.35], [0.35, 1.1], [-0.35, 1.1], [-0.35, 0.35], [-1.1, 0.35], [-1.1, -0.35], [-0.35, -0.35]]);
    case 'ring': return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 0.95)}" fill="none" stroke="${stroke}" stroke-width="${f(Math.max(sw, s * 0.55))}"/>`;
    case 'bar': return `<rect x="${f(x - s * 1.25)}" y="${f(y - s * 0.55)}" width="${f(s * 2.5)}" height="${f(s * 1.1)}" ${a}/>`;
    case 'hex': return P([[-1, 0], [-0.5, -0.95], [0.5, -0.95], [1, 0], [0.5, 0.95], [-0.5, 0.95]]);
    case 'star': return P([[0, -1.35], [0.32, -0.32], [1.35, 0], [0.32, 0.32], [0, 1.35], [-0.32, 0.32], [-1.35, 0], [-0.32, -0.32]]);
    case 'cross': return P([[-1, -0.6], [-0.6, -1], [0, -0.4], [0.6, -1], [1, -0.6], [0.4, 0], [1, 0.6], [0.6, 1], [0, 0.4], [-0.6, 1], [-1, 0.6], [-0.4, 0]]);
    case 'hourglass': return P([[-1, -1], [1, -1], [0, 0], [1, 1], [-1, 1], [0, 0]]);
    case 'chevron': return P([[-1.1, -0.7], [0, 0.2], [1.1, -0.7], [1.1, 0.3], [0, 1.1], [-1.1, 0.3]]);
    default: return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s)}" ${a}/>`;
  }
}

// ---------- layouts ----------
// Geometry constants per layout. dayW and rowH are fixed (never fitted to the
// data), which is what keeps old sections stable as days are added.
const LAYOUTS = {
  wide: { kind: 'wide', dayW: 24, rowH: 14, window: 30, bandX: 104, bandY: 276, strand: 3, stitch: 2.7, font: 10, characters: 6, charH: 52 },
  narrow: { kind: 'narrow', dayW: 12, rowH: 11.5, window: 30, bandX: 34, bandY: 352, strand: 2, stitch: 1.9, font: 8, characters: 3, charH: 40 },
  print: { kind: 'print', dayW: 24, rowH: 14, window: Infinity, bandX: 104, bandY: 276, strand: 3, stitch: 2.7, font: 10, characters: 6, charH: 52 },
};

// ---------- stage 1: observations -> chart geometry ----------

/** Index the observations: days in date order, per-day lookups, and the visible window. */
function geometry(obsIn, L, opts = {}) {
  const obs = W.atRevision(obsIn, opts.revision);
  const days = [...obs.days].sort((a, b) => a.date.localeCompare(b.date));
  const visible = L.window === Infinity ? days : days.slice(-L.window);
  const vis = new Set(visible.map(d => d.date));
  const observed = days.filter(d => d.status === 'observed');
  const byDate = new Map();
  let prev = null;
  for (const d of days) {
    const e = { day: d, prev, byId: new Map((d.models || []).map(m => [m.id, m])) };
    byDate.set(d.date, e);
    if (d.status === 'observed') prev = d;
  }
  const visObserved = visible.filter(d => d.status === 'observed');
  const rows = Math.max(5, ...visObserved.flatMap(d => d.models.map(m => m.rank)));
  const present = visObserved[visObserved.length - 1] || null;
  const start = visible[0].date, end = visible[visible.length - 1].date;
  const X = (date) => (W.dayNum(date) - EPOCH_N + 0.5) * L.dayW; // band-local
  const Y = (rank) => (rank - 0.5) * L.rowH;
  const index = obs.models_index || {};
  const released = new Map();
  for (const d of observed) for (const m of d.models) if (m.released) released.set(m.id, m.released);
  const corrected = new Set((obs.corrections || []).map(c => `${c.date}|${c.model_id}`));
  return { obs, L, days, visible, vis, observed, byDate, rows, present, start, end, X, Y, index, released, corrected,
    bandW: visible.length * L.dayW, tx: L.bandX - (W.dayNum(start) - EPOCH_N) * L.dayW };
}

/** Cubic S-curve between two stitches; both strands of a crossing share its x(t). */
function sCurve(x0, y0, x1, y1) {
  const xm = (x0 + x1) / 2;
  return `M${f(x0)} ${f(y0)}C${f(xm)} ${f(y0)} ${f(xm)} ${f(y1)} ${f(x1)} ${f(y1)}`;
}
/** Where two S-curves over the same x-interval cross. */
function crossingPoint(x0, x1, a0, a1, b0, b1) {
  const e = (b0 - a0) / ((a1 - a0) - (b1 - b0)); // eased fraction where they meet
  if (!(e > 0 && e < 1)) return null;
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2; (3 * t * t - 2 * t * t * t < e ? (lo = t) : (hi = t)); }
  const t = (lo + hi) / 2;
  return { x: x0 + (x1 - x0) * (1.5 * t * (1 - t) + t * t * t), y: a0 + (a1 - a0) * e };
}

// ---------- stage 2: woven rendering (one section per day) ----------

/**
 * Everything the weave draws for one day, in band-local units. Depends only on
 * that day, the observed day before it, and per-model facts (first_observed,
 * release date): never on the visible window or tomorrow.
 */
function daySection(g, date) {
  const { L, X, Y, index, corrected } = g;
  const e = g.byDate.get(date);
  const out = { strands: '', crossings: '', stitches: '', rails: '', axis: '' };
  const day = e.day;
  const s = L.stitch, w = L.strand;
  const x = X(date);

  // Rails: releases inside the window (embroidered flowers) and date ticks.
  const rel = [...g.released].filter(([, r]) => r === date).map(([id]) => id).sort();
  rel.forEach((id, i) => {
    const p = index[id]?.provider || id.split('/')[0];
    const cx = x + (i - (rel.length - 1) / 2) * s * 2.6, cy = -L.rowH * 0.95;
    const c = strandColor(id, p);
    out.rails += `<g data-m="${W.strandKey(id)}" data-rel="${esc(id)}" class="rel">`
      + [0, 1, 2, 3].map(k => { const ang = k * Math.PI / 2; return `<ellipse cx="${f(cx + Math.cos(ang) * s * 0.9)}" cy="${f(cy + Math.sin(ang) * s * 0.9)}" rx="${f(s * 0.75)}" ry="${f(s * 0.75)}" fill="${c}"/>`; }).join('')
      + `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(s * 0.55)}" fill="${PAL.brass}"/></g>`;
  });
  const dom = +date.slice(8, 10);
  if ([1, 8, 15, 22].includes(dom)) {
    out.axis += `<path d="M${f(x)} 2V${f(L.rowH * 0.45)}" stroke="${PAL.navy}" stroke-width="0.8"/>`
      + `<text x="${f(x)}" y="${f(L.rowH * 0.45 + L.font + 1)}" class="dl" text-anchor="middle">${W.shortDate(date)}</text>`;
  }
  if (day.status !== 'observed') return out;

  // Source publications: a brass tick where the source published a new board.
  const prev = e.prev;
  if (!prev || prev.source?.published !== day.source?.published) {
    out.axis += `<path d="M${f(x - s)} ${f(-L.rowH * 0.15)}L${f(x + s)} ${f(-L.rowH * 0.15)}L${f(x)} ${f(-L.rowH * 0.15 - s * 1.5)}Z" fill="${PAL.brass}" class="pub"/>`;
  }

  const pe = prev ? g.byDate.get(prev.date) : null;
  const x0 = prev ? X(prev.date) : null;
  const bridge = prev && W.dayNum(date) - W.dayNum(prev.date) > 1;
  const cur = day.models;
  // Draw falling strands first, rising ones last: the strand that climbed passes over.
  const order = [...cur].sort((a, b) => {
    const da = pe?.byId.get(a.id) ? pe.byId.get(a.id).rank - a.rank : 0, db = pe?.byId.get(b.id) ? pe.byId.get(b.id).rank - b.rank : 0;
    return (da > 0) - (db > 0) || a.id.localeCompare(b.id);
  });
  const segs = [];
  for (const m of order) {
    const key = W.strandKey(m.id), col = strandColor(m.id, m.provider), y = Y(m.rank);
    const was = pe?.byId.get(m.id);
    if (was) {
      const d = sCurve(x0, Y(was.rank), x, y);
      segs.push({ m, was });
      out.strands += bridge
        ? `<g data-m="${key}"><path class="br" d="${d}" stroke="${col}"/></g>`
        : `<g data-m="${key}"><path class="c" d="${d}"/><path class="y" d="${d}" stroke="${col}"/>`
          + `<path class="tw" d="${d}" stroke-dashoffset="${f(W.unit(`twist:${m.id}:${date}`) * 4)}"/></g>`;
    } else if (!prev && (index[m.id]?.first_observed || date) < date) {
      // Observed before this record starts: a frayed stub, not an invented path.
      out.strands += `<g data-m="${key}"><path class="stub" d="M${f(x - L.dayW * 0.9)} ${f(y)}H${f(x)}" stroke="${col}"/></g>`;
    }
  }
  // Models that were on the board the observed day before and are not today: tie-off knot.
  if (pe) {
    for (const was of [...pe.day.models].sort((a, b) => a.id.localeCompare(b.id))) {
      if (e.byId.has(was.id)) continue;
      const y = Y(was.rank), col = strandColor(was.id, was.provider);
      out.strands += `<g data-m="${W.strandKey(was.id)}" class="tie"><path d="M${f(x0)} ${f(y)}c${f(L.dayW * 0.25)} 0 ${f(L.dayW * 0.3)} ${f(L.rowH * 0.3)} ${f(L.dayW * 0.22)} ${f(L.rowH * 0.62)}M${f(x0)} ${f(y)}c${f(L.dayW * 0.3)} 0 ${f(L.dayW * 0.42)} ${f(L.rowH * 0.12)} ${f(L.dayW * 0.4)} ${f(L.rowH * 0.42)}" stroke="${col}" class="tail"/>`
        + `<circle cx="${f(x0)}" cy="${f(y)}" r="${f(s * 1.15)}" fill="${col}" stroke="${PAL.brass}" stroke-width="${f(s * 0.4)}"/></g>`;
    }
  }
  // Crossings: each pair whose order flipped between the two observed days.
  segs.sort((a, b) => a.m.id.localeCompare(b.m.id));
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const A = segs[i], B = segs[j];
      if ((A.was.rank - B.was.rank) * (A.m.rank - B.m.rank) >= 0) continue;
      const p = crossingPoint(x0, x, Y(A.was.rank), Y(A.m.rank), Y(B.was.rank), Y(B.m.rank));
      if (!p) continue;
      const k = s * 0.9, d = `M${f(p.x - k)} ${f(p.y - k)}L${f(p.x + k)} ${f(p.y + k)}M${f(p.x + k)} ${f(p.y - k)}L${f(p.x - k)} ${f(p.y + k)}`;
      out.crossings += `<g class="cross" data-a="${esc(A.m.id)}" data-b="${esc(B.m.id)}"><path class="xh" d="${d}"/><path class="xm" d="${d}"/></g>`;
    }
  }
  // Stitches: one per observation, in the provider's motif.
  for (const m of [...cur].sort((a, b) => a.rank - b.rank)) {
    const key = W.strandKey(m.id), col = strandColor(m.id, m.provider), y = Y(m.rank);
    const was = pe?.byId.get(m.id);
    const first = index[m.id]?.first_observed;
    let mark = '';
    if (!was && first === date) {
      mark = `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 2)}" fill="${PAL.paper}" stroke="${PAL.brass}" stroke-width="${f(s * 0.55)}"/>`
        + `<path d="M${f(x - s * 2)} ${f(y)}l${f(-s * 1.6)} ${f(-s * 0.9)}M${f(x - s * 2)} ${f(y)}l${f(-s * 1.6)} ${f(s * 0.9)}" stroke="${PAL.brass}" stroke-width="${f(s * 0.4)}"/>`;
    } else if (!was && prev) {
      mark = `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 1.9)}" fill="${PAL.paper}" stroke="${PAL.brass}" stroke-width="${f(s * 0.45)}" stroke-dasharray="${f(s * 0.8)} ${f(s * 0.6)}"/>`;
    }
    if (corrected.has(`${date}|${m.id}`)) mark += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 2.1)}" fill="none" stroke="${PAL.vermilion}" stroke-width="${f(s * 0.45)}"/>`;
    out.stitches += `<g data-m="${key}">${mark}${glyph(providerStyle(m.provider).motif, x, y, s, PAL.paper, col, s * 0.55)}</g>`;
  }
  return out;
}

// ---------- stage 3: character placement (today only, its own coordinates) ----------

function loadCharacters() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'art', 'weave', 'characters.json'), 'utf8')); } catch { return null; }
}
function loadManifest(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'art', dir, 'manifest.json'), 'utf8')); } catch { return {}; }
}

/**
 * Today's standing for the ascent: points behind #1 on the present day. This is
 * the only place distance-behind-leader is used; the history band is rank only.
 */
function standingToday(g) {
  const p = g.present;
  if (!p) return [];
  const ms = [...p.models].sort((a, b) => a.rank - b.rank);
  const lead = ms[0];
  const mult = /elo/i.test(g.obs.metric?.scale || '') ? 1 : 100; // agent boards: score x 100 = "pts"
  return ms.map(m => ({
    ...m,
    pts: lead.score != null && m.score != null ? +((lead.score - m.score) * mult).toFixed(2) : null,
    tied: m.rank > 1 && m.ci_upper != null && lead.ci_lower != null && m.ci_upper >= lead.ci_lower,
  }));
}

const niceStep = (span) => { const raw = span / 4; const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw) || 10 * p; };

/**
 * Place the top characters on the summit. Feet sit at the exact altitude of the
 * score gap; only the side-to-side position moves to keep figures apart, and the
 * label tags are stacked separately with leader lines, so close scores stay
 * exactly positioned while labels never collide.
 */
function placeAscent(g, box, opts) {
  const top = standingToday(g).slice(0, g.L.characters);
  if (!top.length) return { items: [], ticks: [] };
  const chars = loadCharacters(), man = loadManifest(chars?.sprite_dir || 'climbers');
  const maxPts = Math.max(1, ...top.map(t => t.pts || 0));
  const step = niceStep(maxPts), span = Math.ceil(maxPts / step) * step;
  const yOf = (pts) => box.top + (pts / span) * (box.bottom - box.top);
  const items = [];
  for (const t of top) {
    const spriteKey = chars ? (chars.by_model?.[t.id] || (t.rank === 1 && chars.leader?.[t.provider]) || chars.by_provider?.[t.provider] || chars.default) : null;
    const sp = spriteKey && man[spriteKey] ? man[spriteKey] : null;
    const h = g.L.charH * (sp ? sp.h / 240 : 1), wd = sp ? h * sp.w / sp.h : h * 0.45;
    const y = yOf(t.pts ?? 0);
    let x = box.apexX - (y - box.top) * box.slope;
    // Nudge sideways (never up or down) until it doesn't overlap a placed figure.
    for (let tries = 0; tries < 12; tries++) {
      const hit = items.find(o => Math.abs(o.y - y) < Math.max(o.h, h) * 0.8 && Math.abs(o.x - x) < (o.w + wd) * 0.55);
      if (!hit) break;
      x = hit.x - (hit.w + wd) * 0.6;
    }
    x = Math.max(box.minX + wd * 0.5, x);
    items.push({ t, x, y, h, w: wd, sp, spriteKey, dir: chars?.sprite_dir || 'climbers' });
  }
  // Tags: desired at each character's chest, stacked with a minimum gap.
  const tagH = box.tagH, gap = 3;
  const want = items.map(i => i.y - i.h * 0.55 - tagH / 2);
  const ys = [];
  want.forEach((wy, i) => { ys[i] = Math.max(wy, box.tagTop, i ? ys[i - 1] + tagH + gap : -Infinity); });
  const over = ys[ys.length - 1] + tagH - box.tagBottom;
  if (over > 0) for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i] - (i === ys.length - 1 ? over : 0), i < ys.length - 1 ? ys[i + 1] - tagH - gap : Infinity);
  items.forEach((it, i) => { it.tagY = ys[i]; });
  const ticks = [];
  for (let v = 0; v <= span + 1e-9; v += step) ticks.push({ v: +v.toFixed(4), y: yOf(v) });
  return { items, ticks, span, yOf };
}

// ---------- the SVG ----------

const FONT = (w, size, fam) => `font-family:${fam === 'serif' ? 'Georgia,DejaVu Serif,serif' : 'Inter,system-ui,sans-serif'};font-size:${f(size)}px;font-weight:${w}`;
const STYLE = (L) => `<style>
.c{fill:none;stroke:${PAL.paper};stroke-width:${f(L.strand + 2.2)};stroke-linecap:butt}
.y{fill:none;stroke-width:${f(L.strand)};stroke-linecap:round}
.halo{paint-order:stroke;stroke:${PAL.paper};stroke-width:3;stroke-linejoin:round;fill:${PAL.navy}}
.tw{fill:none;stroke:#fff;stroke-opacity:.28;stroke-width:${f(L.strand * 0.34)};stroke-dasharray:1.4 2.6}
.br{fill:none;stroke-width:${f(L.strand * 0.55)};stroke-dasharray:1.5 2.5;opacity:.75}
.stub{fill:none;stroke-width:${f(L.strand * 0.8)};stroke-dasharray:${f(L.strand)} ${f(L.strand * 0.8)};opacity:.6}
.tail{fill:none;stroke-width:${f(L.strand * 0.45)}}
.xm{fill:none;stroke:${PAL.navy};stroke-width:${f(L.stitch * 0.5)};stroke-linecap:round}
.xh{fill:none;stroke:${PAL.paper};stroke-width:${f(L.stitch * 1.3)};stroke-linecap:round}
.dl{${FONT(400, L.font * 0.9, 'sans')};fill:${PAL.ink}}
.rk{${FONT(400, L.font * 0.85, 'sans')};fill:${PAL.muted}}
.lb{${FONT(400, L.font * 1, 'sans')};fill:${PAL.ink}}
.lbb{${FONT(600, L.font * 1, 'sans')};fill:${PAL.navy}}
.sm{${FONT(400, L.font * 0.85, 'sans')};fill:${PAL.muted}}
.hd{${FONT(600, L.font * 0.92, 'sans')};fill:${PAL.navy};letter-spacing:.06em}
.tt{${FONT(600, L.font * 2.7, 'serif')};fill:${PAL.navy}}
.st{${FONT(400, L.font * 1.25, 'serif')};fill:${PAL.ink}}
.demo{${FONT(700, L.font * 1.05, 'sans')};fill:#fff;letter-spacing:.05em}
</style>`;

/** Jagged but seeded ridge from left to right through the apex. */
function ridge(points, seed, jitter) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1];
    const n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / 38));
    for (let k = 0; k < n; k++) {
      const t = k / n, j = (W.unit(`${seed}:${i}:${k}`) - 0.5) * jitter * (k ? 1 : 0);
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t + j]);
    }
  }
  out.push(points[points.length - 1]);
  return out.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('');
}

/**
 * Render one layout. opts.asset(dir, key) -> href for a painted layer or sprite
 * (the page uses /art URLs; the print export embeds them). Returns
 * { svg, meta } where meta has what the page script and tests need.
 */
function render(obsIn, layout = 'wide', opts = {}) {
  const L = LAYOUTS[layout];
  const g = geometry(obsIn, L, opts);
  const { obs, X, Y, rows, present } = g;
  const asset = opts.asset || ((dir, key) => `/art/${dir}/${key}.webp`);
  const narrow = L.kind === 'narrow';
  const bandH = rows * L.rowH;
  const bandRight = L.bandX + g.bandW;
  const Wd = narrow ? 420 : bandRight + 416;
  const marginH = L.kind === 'print' ? 150 : 0;
  const bandBottom = L.bandY + bandH;
  const Hd = Math.round(bandBottom + 66 + marginH);
  const frame = { x: L.bandX - (narrow ? 26 : 52), y: L.bandY - L.rowH * 2.6 - (narrow ? 18 : 24), r: bandRight + 8, b: bandBottom + 50 };
  const demo = !!obs.demo;

  // Sections, one per visible day, in layers so stitches sit on top of strands.
  const layers = { strands: [], crossings: [], stitches: [], rails: [], axis: [] };
  const sections = { strands: {}, crossings: {}, stitches: {}, rails: {}, axis: {} };
  for (const d of g.visible) {
    const sec = daySection(g, d.date);
    for (const k of Object.keys(layers)) {
      if (!sec[k]) continue;
      sections[k][d.date] = `<g class="sec" data-d="${d.date}">${sec[k]}</g>`;
      layers[k].push(sections[k][d.date]);
    }
  }

  // Band background, frame and labels (recomputed each render; not data sections).
  const lx0 = (W.dayNum(g.start) - EPOCH_N) * L.dayW, lx1 = lx0 + g.bandW;
  const hatches = g.visible.filter(d => d.status !== 'observed').map(d => {
    const x = X(d.date) - L.dayW / 2;
    return `<rect x="${f(x)}" y="0" width="${f(L.dayW)}" height="${f(bandH)}" fill="url(#gap-${layout})"/>`
      + (L.dayW >= 14 ? `<text class="sm" transform="translate(${f(x + L.dayW / 2 + 3)} ${f(bandH / 2)}) rotate(-90)" text-anchor="middle">no snapshot</text>` : '');
  }).join('');
  const seams = [];
  for (const d of g.visible) {
    const e = g.byDate.get(d.date);
    if (d.status !== 'observed' || !e.prev || e.prev.methodology_version === d.methodology_version) continue;
    const sx = X(d.date) - L.dayW / 2;
    let zz = `M${f(sx)} -6`;
    for (let y = -6, k = 0; y < bandH + 6; y += 5, k++) zz += `L${f(sx + (k % 2 ? 2.2 : -2.2))} ${f(y + 5)}`;
    seams.push(`<g class="seam" data-seam="${d.date}"><path d="${zz}" fill="none" stroke="${PAL.vermilion}" stroke-width="1.3"/>`
      + `<rect x="${f(sx - (narrow ? 22 : 34))}" y="${f(-L.rowH * 2.3 - 2)}" width="${narrow ? 50 : 68}" height="${f(L.font + 4)}" rx="2" fill="${PAL.vermilion}"/>`
      + `<text class="demo" style="font-size:${f(L.font * 0.8)}px" x="${f(sx)}" y="${f(-L.rowH * 2.3 + L.font * 0.8)}" text-anchor="middle">${narrow ? 'new method' : 'method change'}</text></g>`);
  }
  const presentCol = present ? `<rect x="${f(X(present.date) - L.dayW / 2)}" y="-3" width="${f(L.dayW)}" height="${f(bandH + 6)}" fill="${PAL.brass}" fill-opacity=".13"/>` : '';
  const rankLabels = Array.from({ length: rows }, (_, i) => i + 1)
    .filter(r => !narrow || r <= 3 || r % 5 === 0)
    .map(r => `<text class="rk" x="${f(L.bandX - 5)}" y="${f(L.bandY + Y(r) + L.font * 0.32)}" text-anchor="end">${r}</text>`).join('');

  // Present edge: labels for the strands not carried by a character.
  const today = standingToday(g);
  const charN = Math.min(L.characters, today.length);
  const maxChars = narrow ? 17 : 22;
  const clip = (s) => s.length > maxChars ? s.slice(0, maxChars - 1) + '…' : s;
  const presentX = present ? L.bandX + (X(present.date) - lx0) - L.dayW / 2 : bandRight;
  // Phones get no name labels here: the complete standings follow as text right below.
  const rest = narrow ? [] : today.filter(t => t.rank > charN);
  const rightLabels = rest.length ? `<rect x="${f(bandRight + 14)}" y="${f(L.bandY + (rest[0].rank - 1) * L.rowH - 3)}" width="164" height="${f((rest[rest.length - 1].rank - rest[0].rank + 1) * L.rowH + 6)}" rx="3" fill="${PAL.paper}" fill-opacity=".94" stroke="${PAL.brass}" stroke-width=".8"/>`
    + rest.map(t => `<text class="lb" data-m="${W.strandKey(t.id)}" x="${f(bandRight + 20)}" y="${f(L.bandY + Y(t.rank) + L.font * 0.34)}"><tspan class="rk">${t.rank}</tspan> ${esc(clip(t.name))}</text>`).join('') : '';

  // Ascent box (today only).
  const box = narrow
    ? { top: 146, bottom: 290, apexX: 352, slope: 0.55, minX: 214, tagX: 14, tagW: 132, tagH: 27, tagTop: 124, tagBottom: frame.y - 6, axisX0: 150, axisX1: 412, apexY: 116, headX: 14, headY: 92, headW: 300 }
    : { top: 118, bottom: L.bandY - 26, apexX: bandRight + 226, slope: 0.68, minX: bandRight + 60, tagX: bandRight + 254, tagW: 154, tagH: 30, tagTop: 96, tagBottom: L.bandY + 6 * L.rowH, axisX0: bandRight + 14, axisX1: bandRight + 250, apexY: 80, headX: bandRight + 14, headY: 20, headW: 240 };
  const asc = placeAscent(g, box, opts);
  const unit = /elo/i.test(obs.metric?.scale || '') ? 'Elo' : 'pts';
  const contours = asc.ticks.map(t => `<path d="M${f(box.axisX0 + 34)} ${f(t.y)}H${f(box.axisX1)}" stroke="${PAL.paper}" stroke-opacity=".85" stroke-width=".8" stroke-dasharray="3 3"/>`
    + `<text class="sm halo" x="${f(box.axisX0 + 30)}" y="${f(t.y + 3)}" text-anchor="end">${t.v ? `−${t.v}` : '0'}</text>`).join('');
  const charsSvg = asc.items.map(it => {
    const key = W.strandKey(it.t.id), col = strandColor(it.t.id, it.t.provider);
    const img = it.sp ? `<image href="${esc(asset(it.dir, it.spriteKey))}" x="${f(it.x - it.sp.foot_x * it.w)}" y="${f(it.y - it.h)}" width="${f(it.w)}" height="${f(it.h)}" preserveAspectRatio="xMidYMax meet"/>`
      : `<path d="M${f(it.x)} ${f(it.y)}v${f(-it.h)}" stroke="${col}" stroke-width="4"/>`;
    return `<g data-m="${key}" class="char">${img}<path d="M${f(it.x - 7)} ${f(it.y)}H${f(it.x + 7)}" stroke="${PAL.brass}" stroke-width="1.6"/></g>`;
  }).join('');
  const tags = asc.items.map(it => {
    const t = it.t, key = W.strandKey(t.id), col = strandColor(t.id, t.provider);
    const ty = it.tagY, tx = box.tagX;
    const gapTxt = t.rank === 1 ? 'leads' : `−${t.pts} ${unit}${t.tied ? ' · tied' : ''}`;
    const left = tx < it.x;
    return `<g data-m="${key}" class="tag"><path d="M${f(it.x + (left ? -0.45 : 0.45) * it.w)} ${f(it.y - it.h * 0.55)}L${f(left ? tx + box.tagW : tx)} ${f(ty + box.tagH / 2)}" stroke="${PAL.navy}" stroke-width=".7" fill="none"/>`
      + `<rect x="${f(tx)}" y="${f(ty)}" width="${box.tagW}" height="${box.tagH}" rx="3" fill="${PAL.paper}" stroke="${col}" stroke-width="1.2"/>`
      + glyph(providerStyle(t.provider).motif, tx + 8, ty + box.tagH * 0.33, L.stitch, PAL.paper, col, L.stitch * 0.55)
      + `<text class="lbb" x="${f(tx + 15)}" y="${f(ty + box.tagH * 0.33 + L.font * 0.35)}">${t.rank} · ${esc(clip(t.name))}</text>`
      + `<text class="sm" x="${f(tx + 15)}" y="${f(ty + box.tagH * 0.78 + 1)}">${esc(gapTxt)}</text></g>`;
  }).join('');
  // Threads from each character's last stitch up to its feet: the strand ends where the character stands.
  const threads = present ? asc.items.map(it => {
    const t = it.t, col = strandColor(t.id, t.provider);
    const x0 = L.bandX + (X(present.date) - lx0), y0 = L.bandY + Y(t.rank);
    const x1 = it.x, y1 = it.y;
    const exitX = narrow ? x0 : bandRight + 6;
    const d = narrow ? `M${f(x0)} ${f(y0)}C${f(x0)} ${f(y0 - (y0 - y1) * 0.6)} ${f(x1)} ${f(y1 + (y0 - y1) * 0.3)} ${f(x1)} ${f(y1)}`
      : `M${f(x0)} ${f(y0)}H${f(exitX)}C${f(exitX + (x1 - exitX) * 0.55)} ${f(y0)} ${f(x1)} ${f(y0 - (y0 - y1) * 0.35)} ${f(x1)} ${f(y1)}`;
    return `<g data-m="${W.strandKey(t.id)}" class="thread"><path d="${d}" fill="none" stroke="${col}" stroke-width="${f(L.strand * 0.7)}" stroke-dasharray="${f(L.strand * 1.3)} ${f(L.strand)}" opacity=".9"/></g>`;
  }).join('') : '';

  // Mountain (decorative) and sky.
  const ridgePts = narrow
    ? [[-10, 300], [90, 262], [180, 214], [270, 158], [box.apexX, box.apexY], [395, 138], [430, 160]]
    : [[-10, L.bandY - 34], [L.bandX + g.bandW * 0.35, L.bandY - 70], [L.bandX + g.bandW * 0.8, L.bandY - 120], [bandRight + 60, 190], [box.apexX - 60, box.apexY + 40], [box.apexX, box.apexY], [box.apexX + 70, box.apexY + 44], [Wd + 10, 150]];
  const mountainD = ridge(ridgePts, `ridge:${layout}`, narrow ? 8 : 14) + `L${Wd + 10} ${Hd + 10}L-10 ${Hd + 10}Z`;
  const fringe = Array.from({ length: Math.floor((frame.r - frame.x) / 7) }, (_, i) => {
    const fx = frame.x + 3.5 + i * 7, len = 7 + W.unit(`fringe:${i}`) * 7;
    return `M${f(fx)} ${f(frame.b + 1)}q${f((W.unit(`fringe-c:${i}`) - 0.5) * 4)} ${f(len / 2)} 0 ${f(len)}`;
  }).join('');

  const rangeTxt = `${W.shortDate(g.start)} – ${W.shortDate(g.end)}, ${g.end.slice(0, 4)}`;
  const nObs = g.visible.filter(d => d.status === 'observed').length;
  const headTxt = `${demo ? 'DEMONSTRATION DATA · ' : ''}HISTORY BAND · RANK ON EACH DAY (1 AT TOP) · MEASURED ONLY`;
  const title = narrow
    ? `<text class="tt" x="14" y="34" style="font-size:${f(L.font * 2.6)}px">The Living Tapestry</text><text class="st" x="14" y="52">${esc(obs.board_label)} · ${rangeTxt}</text>`
    : `<text class="tt" x="${L.bandX}" y="60">The Living Tapestry</text><text class="st" x="${L.bandX}" y="84">${esc(obs.board_label)} · each strand is one model, woven day by day · ${rangeTxt}</text>`;
  const demoBadge = demo ? (narrow
    ? `<g class="demo-badge"><rect x="14" y="62" width="250" height="18" rx="3" fill="${PAL.vermilion}"/><text class="demo" x="22" y="75">DEMONSTRATION DATA · not real rankings</text></g>`
    : `<g class="demo-badge"><rect x="${L.bandX}" y="98" width="392" height="24" rx="3" fill="${PAL.vermilion}"/><text class="demo" x="${L.bandX + 10}" y="114">DEMONSTRATION DATA · fictional models, not real rankings</text></g>`) : '';
  const ascentHead = present ? `<g class="ascent-head"><rect x="${f(box.headX)}" y="${f(box.headY)}" width="${f(box.headW)}" height="${narrow ? 24 : 30}" rx="3" fill="${PAL.paper}" fill-opacity=".94" stroke="${PAL.navy}" stroke-width=".8"/>`
    + `<text class="hd" x="${f(box.headX + 6)}" y="${f(box.headY + (narrow ? 10 : 12))}">TODAY, ${W.shortDate(present.date).toUpperCase()} · ITS OWN SCALE</text>`
    + `<text class="sm" x="${f(box.headX + 6)}" y="${f(box.headY + (narrow ? 20 : 25))}">height = ${unit} behind #1${demo ? ' · demo' : ''} · placeholder characters</text></g>` : '';

  // Print margin: date range, source, methodology, revision, art version.
  let margin = '';
  if (L.kind === 'print') {
    const sources = [...new Set(g.visible.filter(d => d.source).map(d => d.source.name + (d.source.license ? ` (${d.source.license})` : '') + (d.source.url ? `, ${d.source.url}` : '')))];
    const meths = [];
    for (const d of g.visible.filter(x => x.status === 'observed')) {
      const last = meths[meths.length - 1];
      if (last && last.v === d.methodology_version) last.to = d.date; else meths.push({ v: d.methodology_version, from: d.date, to: d.date });
    }
    const my = bandBottom + 88;
    const lines = [
      `${demo ? 'DEMONSTRATION DATA — fictional models, not real rankings. ' : ''}${obs.board_label}: ${W.longDate(g.start)} to ${W.longDate(g.end)} · ${nObs} of ${g.visible.length} days observed${obs.missing_days?.length ? ` · missing: ${g.visible.filter(d => d.status !== 'observed').map(d => d.date).join(', ')}` : ''}`,
      `Source: ${sources.join('; ') || 'none'} · Capability ranks as published by agentleaderboards.com; scores kept alongside in the observations file.`,
      `Methodology: ${meths.map(m => `${m.v} (${m.from} to ${m.to}) ${obs.methodologies?.[m.v]?.metric ?? ''}`).join(' | ')} · seams mark changes`,
      `Data revision ${obs.revision ?? 1}${(obs.corrections || []).length ? ` (${obs.corrections.length} correction${obs.corrections.length > 1 ? 's' : ''}, ringed in red)` : ''} · art ${ART_VERSION} · observations sha256 ${W.sha256(JSON.stringify(obsIn)).slice(0, 16)} · rendered by pipeline/weave.js`,
      'A rank crossing means the ordering changed; it does not automatically mean a statistically meaningful capability improvement. Height on the summit is today only.',
    ];
    margin = `<g class="margin"><rect x="0" y="${f(my - 18)}" width="${Wd}" height="${f(Hd - my + 18)}" fill="${PAL.paper}"/>`
      + `<path d="M${L.bandX - 8} ${f(my - 18)}H${Wd - 24}" stroke="${PAL.navy}" stroke-width="1"/>`
      + lines.map((t, i) => `<text class="${i ? 'sm' : 'lbb'}" x="${L.bandX - 8}" y="${f(my + i * 15)}">${esc(t)}</text>`).join('')
      + legendSvg(g, L.bandX - 8, my + lines.length * 15 + 8, Wd - 40)
      + '</g>';
  }

  const dataAttrs = `data-layout="${layout}" data-epoch="${WEAVE_EPOCH}" data-dayw="${L.dayW}" data-rowh="${L.rowH}" data-tx="${f(g.tx)}" data-ty="${L.bandY}" data-start="${g.start}" data-end="${g.end}" data-rows="${rows}"`;
  const titleId = `wt-${layout}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="weave weave-${layout}" viewBox="0 0 ${Wd} ${Hd}"${L.kind === 'print' ? ` width="${opts.printWidth || 4800}" height="${Math.round((opts.printWidth || 4800) * Hd / Wd)}"` : ''} role="img" aria-labelledby="${titleId}" ${dataAttrs}>
<title id="${titleId}">${demo ? 'Demonstration data. ' : ''}Living tapestry of the ${esc(obs.board_label)} board, ${rangeTxt}: one strand per model, its height in the band is its rank on each day. The full standings follow as text.</title>
${STYLE(L)}
<defs>
<pattern id="warp-${layout}" patternUnits="userSpaceOnUse" width="${L.dayW}" height="${L.rowH}"><rect width="${L.dayW}" height="${L.rowH}" fill="${PAL.paper}"/><path d="M0 0V${L.rowH}" stroke="#e3d6bb" stroke-width=".8"/><path d="M0 ${L.rowH}H${L.dayW}" stroke="#efe5d0" stroke-width=".6"/></pattern>
<pattern id="gap-${layout}" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect width="6" height="6" fill="#ece1c9"/><path d="M0 0V6" stroke="#b9a988" stroke-width="1.4"/></pattern>
<clipPath id="mclip-${layout}"><path d="${mountainD}"/></clipPath>
${opts.noRaster ? '' : `<pattern id="linen-${layout}" patternUnits="userSpaceOnUse" width="512" height="512"><image href="${esc(asset('scene', 'linen'))}" width="512" height="512"/></pattern>`}
<linearGradient id="shade-${layout}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${PAL.navy}" stop-opacity=".05"/><stop offset="1" stop-color="${PAL.navy}" stop-opacity=".45"/></linearGradient>
<clipPath id="band-${layout}"><rect x="${f(lx0)}" y="${f(-L.rowH * 0.5)}" width="${f(g.bandW)}" height="${f(bandH + L.rowH)}"/></clipPath>
</defs>
<rect width="${Wd}" height="${Hd}" fill="${opts.noRaster ? PAL.ivory : `url(#linen-${layout})`}"/>
<g class="deco" aria-hidden="true">${opts.noRaster ? `<path d="${mountainD}" fill="${PAL.cornflower}"/>` : `<image href="${esc(asset('scene', 'mountain'))}" x="0" y="0" width="${Wd}" height="${Hd}" preserveAspectRatio="xMidYMid slice" clip-path="url(#mclip-${layout})"/>`}<path d="${mountainD}" fill="${PAL.ivory}" fill-opacity=".28"/><path d="${mountainD}" fill="url(#shade-${layout})"/><path d="${mountainD.split('L' + (Wd + 10))[0]}" fill="none" stroke="${PAL.navy}" stroke-width="1.5" stroke-opacity=".6"/></g>
${title}${demoBadge}
<g class="frame" aria-hidden="true">
<rect x="${f(frame.x)}" y="${f(frame.y)}" width="${f(frame.r - frame.x)}" height="${f(frame.b - frame.y)}" fill="${PAL.paper}" stroke="${PAL.navy}" stroke-width="2"/>
<rect x="${f(frame.x + 3)}" y="${f(frame.y + 3)}" width="${f(frame.r - frame.x - 6)}" height="${f(frame.b - frame.y - 6)}" fill="none" stroke="${PAL.brass}" stroke-width=".8"/>
<path d="${fringe}" stroke="${PAL.brass}" stroke-opacity=".55" stroke-width="1" fill="none"/>
<text class="hd" x="${f(frame.x + 9)}" y="${f(frame.y + (narrow ? 12 : 16))}"${demo ? ` style="fill:${PAL.vermilion}"` : ''}>${narrow ? `${demo ? 'DEMO · ' : ''}HISTORY BAND · RANK BY DAY` : headTxt}</text>
${narrow ? '' : `<text class="sm" x="${f(frame.r - 9)}" y="${f(frame.y + 16)}" text-anchor="end">${nObs} of ${g.visible.length} days observed</text>`}
</g>
${rankLabels}
<g class="band" transform="translate(${f(g.tx)} ${L.bandY})">
<rect x="${f(lx0)}" y="0" width="${f(g.bandW)}" height="${f(bandH)}" fill="url(#warp-${layout})"/>
${hatches}${presentCol}
<g class="rails">${layers.rails.join('')}</g>
<text class="rk" x="${f(lx0 - 5)}" y="${f(-L.rowH * 0.95 + 3)}" text-anchor="end">${narrow ? '' : 'releases'}</text>
<g clip-path="url(#band-${layout})">
<g class="strands">${layers.strands.join('\n')}</g>
<g class="crossings">${layers.crossings.join('')}</g>
<g class="stitches">${layers.stitches.join('\n')}</g>
</g>
${seams.join('')}
<g class="axis" transform="translate(0 ${f(bandH + L.rowH * 0.9)})">${layers.axis.join('')}<text class="rk" x="${f(lx0 - 5)}" y="${f(-L.rowH * 0.15)}" text-anchor="end">${narrow ? '' : 'published'}</text></g>
<rect class="cursor" x="0" y="0" width="${L.dayW}" height="${L.rowH}" fill="none" stroke="${PAL.vermilion}" stroke-width="1.5" rx="2" visibility="hidden"/>
</g>
<g class="present">${threads}${rightLabels}${ascentHead}<g aria-hidden="true">${contours}</g>${charsSvg}${tags}</g>
${margin}
</svg>`;
  return { svg, meta: { sections, layout, start: g.start, end: g.end, rows, present: present?.date ?? null, ascent: asc, box, standing: today, bandRight, presentX } };
}

/** Print legend: provider threads and the marks. */
function legendSvg(g, x0, y0, maxW) {
  const provs = [...new Set(g.observed.flatMap(d => d.models.map(m => m.provider)))].sort();
  const names = Object.fromEntries(g.observed.flatMap(d => d.models.map(m => [m.provider, m.provider_name || m.provider])));
  let x = x0, y = y0, out = '';
  for (const p of provs) {
    const st = providerStyle(p), label = names[p], w = 26 + label.length * 5.6;
    if (x + w > maxW) { x = x0; y += 16; }
    out += `<path d="M${f(x)} ${f(y)}h16" stroke="${st.color}" stroke-width="3"/>` + glyph(st.motif, x + 8, y, 2.7, PAL.paper, st.color, 1.4) + `<text class="sm" x="${f(x + 20)}" y="${f(y + 3)}">${esc(label)}</text>`;
    x += w;
  }
  y += 18; x = x0;
  const marks = [['entry stitch: first observation', 'entry'], ['dashed ring: back on the board', 're'], ['knot: left the board', 'tie'], ['× crossing: order changed', 'x'], ['hatched: no snapshot', 'gap'], ['red zigzag: method change', 'seam'], ['flower: release date', 'rel'], ['▲ new source publication', 'pub'], ['red ring: corrected value', 'cor'], ['fringe and mountain: decorative', 'deco']];
  for (const [t] of marks) {
    const w = t.length * 5.2 + 18;
    if (x + w > maxW) { x = x0; y += 15; }
    out += `<text class="sm" x="${f(x)}" y="${f(y)}">${esc(t)}</text>`;
    x += w;
  }
  return out;
}

// ---------- stage 4: accessible labels and exports ----------

/** HTML standings: the complete text equivalent of the picture. */
function standingsHtml(g) {
  const today = standingToday(g);
  const unit = /elo/i.test(g.obs.metric?.scale || '') ? 'Elo' : 'pts';
  const visObs = g.visible.filter(d => d.status === 'observed');
  const path = (id) => visObs.map(d => d.models.find(m => m.id === id)?.rank).filter(r => r != null);
  const sw = (m) => { const st = providerStyle(m.provider), c = strandColor(m.id, m.provider); return `<svg class="sw" viewBox="0 0 22 10" width="22" height="10" aria-hidden="true"><path d="M0 5h22" stroke="${c}" stroke-width="3"/>${glyph(st.motif, 11, 5, 2.6, PAL.paper, c, 1.3)}</svg>`; };
  const rows = today.map(t => {
    const p = path(t.id);
    return `<tr data-m="${W.strandKey(t.id)}"><td class="n">${t.rank}</td><td><button type="button" class="trace" data-m="${W.strandKey(t.id)}" aria-label="Trace ${esc(t.name)} in the weave">${sw(t)}${esc(t.name)}</button><span class="prov">${esc(t.provider_name || t.provider)}</span></td>`
      + `<td class="n">${t.score ?? '—'}</td><td class="n ci">${t.ci_lower != null ? `${t.ci_lower} to ${t.ci_upper}` : '—'}</td><td class="n">${t.rank === 1 ? 'leads' : t.pts != null ? `−${t.pts} ${unit}` : '—'}${t.tied ? ' <span class="tie">tied</span>' : ''}</td>`
      + `<td class="n">${p.length ? `${Math.min(...p)}–${Math.max(...p)}` : '—'}</td><td class="n">${esc(g.index[t.id]?.first_observed ?? '—')}</td></tr>`;
  }).join('');
  const presentIds = new Set(today.map(t => t.id));
  const gone = new Map();
  for (const d of visObs) for (const m of d.models) if (!presentIds.has(m.id)) gone.set(m.id, { m, date: d.date });
  const goneHtml = gone.size ? `<h3>Left the board in this window</h3><ul class="gone">${[...gone.values()].map(({ m, date }) =>
    `<li><button type="button" class="trace" data-m="${W.strandKey(m.id)}">${sw(m)}${esc(m.name)}</button> last observed ${date} at rank ${m.rank}</li>`).join('')}</ul>` : '';
  return `<table class="standings"><caption>Standings on ${g.present ? W.longDate(g.present.date) : '—'}${g.obs.demo ? ' (demonstration data)' : ''}. Score and 95% CI as observed; gap is today only.</caption>
<thead><tr><th>#</th><th>Model</th><th>Score</th><th>95% CI</th><th>Gap to #1</th><th>Rank range, window</th><th>First observed</th></tr></thead><tbody>${rows}</tbody></table>${goneHtml}`;
}

function legendHtml(g) {
  const provs = [...new Set(g.observed.flatMap(d => d.models.map(m => m.provider)))].sort();
  const names = Object.fromEntries(g.observed.flatMap(d => d.models.map(m => [m.provider, m.provider_name || m.provider])));
  const items = provs.map(p => { const st = providerStyle(p); return `<li><svg viewBox="0 0 26 12" width="26" height="12" aria-hidden="true"><path d="M0 6h26" stroke="${st.color}" stroke-width="3"/>${glyph(st.motif, 13, 6, 3, PAL.paper, st.color, 1.4)}</svg>${esc(names[p])}</li>`; }).join('');
  return `<ul class="legend">${items}</ul>
<ul class="marks">
<li><b>Stitch</b> one observation; its shape is the provider's motif</li>
<li><b>Entry stitch</b> (brass ring with tails) the model's first observed ranking on this board</li>
<li><b>Dashed ring</b> back on the board after a day off it</li>
<li><b>Knot with tails</b> left the board after that day</li>
<li><b>Frayed stub</b> on the board before this record starts; no earlier path is drawn</li>
<li><b>Small ×</b> two strands crossed: the ordering changed</li>
<li><b>Dotted strand over a hatched day</b> no snapshot that day; nothing was filled in</li>
<li><b>Red zigzag seam</b> the methodology changed; ranks continue, scores either side are not comparable</li>
<li><b>Flower on the top rail</b> the model's documented release date</li>
<li><b>▲ on the bottom rail</b> the source published a new board; days between repeat the same published board</li>
<li><b>Red ring</b> a value corrected in a later data revision (the stitch popover shows both values)</li>
<li>The mountain, sky and fringe are decorative and carry no data.</li>
</ul>`;
}

const PAGE_CSS = `
:root{--ivory:#f2e8d5;--paper:#f7f0e1;--navy:#1c2940;--indigo:#3b4f86;--brass:#c79a2e;--verm:#d4442b;--ink:#2a2f3a;--muted:#6f6857}
*{box-sizing:border-box}body{margin:0;background:var(--ivory);color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,sans-serif}
a{color:var(--indigo)}header,main{max-width:1500px;margin:0 auto;padding:16px 20px}
h1{font:600 30px/1.2 Georgia,serif;color:var(--navy);margin:8px 0 4px}h2{font:600 19px Georgia,serif;color:var(--navy);margin:26px 0 8px}
.lab{display:inline-block;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.demo-banner{background:var(--verm);color:#fff;font-weight:700;padding:10px 14px;border-radius:4px;margin:10px 0}
.grid{display:grid;gap:18px}@media(min-width:1400px){.grid{grid-template-columns:minmax(0,1fr) 400px}}
figure{margin:0;position:relative}.weave{width:100%;height:auto;display:block;border-radius:4px;touch-action:manipulation}
.weave-narrow{display:none}@media(max-width:700px){.weave-wide{display:none}.weave-narrow{display:block}}
.weave:focus{outline:3px solid var(--brass);outline-offset:2px}
.weave .sec,.weave [data-m]{transition:opacity .25s}
.weave.sel [data-m]{opacity:.13}.weave.sel .thread,.weave.sel .tag,.weave.sel .char{opacity:.25}
.weave .later{opacity:0}.weave.replaying .present{opacity:0}
.controls{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:10px 0}
button,.btn{font:inherit;background:var(--paper);border:1px solid var(--navy);color:var(--navy);border-radius:4px;padding:6px 12px;cursor:pointer;text-decoration:none}
button:focus-visible,.btn:focus-visible{outline:3px solid var(--brass);outline-offset:1px}
input[type=range]{width:220px}
#pop{position:absolute;z-index:5;max-width:340px;background:var(--paper);border:1.5px solid var(--navy);border-radius:6px;padding:10px 12px;box-shadow:0 6px 18px rgba(28,41,64,.25);font-size:13.5px}
#pop[hidden]{display:none}#pop h3{margin:0 0 4px;font:600 15px Georgia,serif;color:var(--navy)}#pop .x{position:absolute;right:6px;top:4px;border:0;background:none;font-size:18px;padding:0 4px}
#pop dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:6px 0}#pop dt{color:var(--muted)}#pop dd{margin:0}
#pop .note{color:var(--muted);font-size:12.5px;margin:6px 0 0}#pop .demo{color:var(--verm);font-weight:700}
table.standings{border-collapse:collapse;width:100%;font-size:13.5px;background:var(--paper)}
.standings caption{text-align:left;color:var(--muted);padding:4px 0;font-size:13px}
.standings th,.standings td{padding:4px 6px;border-bottom:1px solid #e3d6bb;text-align:left;vertical-align:top}
.standings td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.standings .ci{color:var(--muted)}
.standings tr.on{background:#f0dfb4}.trace{border:0;background:none;padding:0;color:var(--navy);font-weight:600;text-align:left}
.trace .sw{margin-right:6px;vertical-align:middle}.prov{display:block;color:var(--muted);font-size:12px}.tie{color:var(--indigo);font-size:12px}
.side{overflow-x:auto}@media(max-width:700px){.standings .ci,.standings th:nth-child(4),.standings th:nth-child(7),.standings td:nth-child(7){display:none}}
ul.legend{display:flex;flex-wrap:wrap;gap:6px 16px;list-style:none;padding:0}ul.legend li{display:flex;gap:6px;align-items:center}
ul.marks{columns:2 320px;padding-left:18px}ul.gone{padding-left:18px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@media (prefers-reduced-motion: reduce){.weave .sec,.weave [data-m]{transition:none}}`;

/** Client script: selection, stitch popover, keyboard cursor, replay. Observations load on first use. */
const PAGE_JS = (dataUrl) => `(function(){
var svgs=[].slice.call(document.querySelectorAll('svg.weave')),pop=document.getElementById('pop'),live=document.getElementById('live');
var O=null,loading=null,sel=null,cur=null,reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
function load(){if(O)return Promise.resolve(O);if(!loading)loading=fetch(${JSON.stringify(dataUrl)}).then(function(r){return r.json();}).then(function(o){O=index(o);return O;});return loading;}
function index(o){var prev=null,by={};o.days.forEach(function(d){var e={d:d,prev:prev,id:{},rk:{}};(d.models||[]).forEach(function(m){e.id[key(m.id)]=m;e.rk[m.rank]=m;});by[d.date]=e;if(d.status==='observed')prev=d;});o.by=by;o.cor={};(o.corrections||[]).forEach(function(c){o.cor[c.date+'|'+c.model_id]=c;});return o;}
function key(id){return String(id).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function dn(iso){return Math.round(Date.parse(iso+'T00:00:00Z')/864e5);}
function iso(n){return new Date(n*864e5).toISOString().slice(0,10);}
function visible(){return svgs.filter(function(s){return s.getBoundingClientRect().width>0;})[0]||svgs[0];}
function select(k){sel=k;var st=document.getElementById('wsel');st.textContent=k?'.weave.sel [data-m="'+k+'"]{opacity:1}':'';
 svgs.forEach(function(s){s.classList.toggle('sel',!!k);});
 [].forEach.call(document.querySelectorAll('.standings tr'),function(tr){tr.classList.toggle('on',tr.getAttribute('data-m')===k);});}
function local(svg,ev){var pt=svg.createSVGPoint();pt.x=ev.clientX;pt.y=ev.clientY;var p=pt.matrixTransform(svg.getScreenCTM().inverse());return{x:p.x-+svg.dataset.tx,y:p.y-+svg.dataset.ty};}
function cellAt(svg,p){var dw=+svg.dataset.dayw,rh=+svg.dataset.rowh;var n=Math.floor(p.x/dw)+dn(svg.dataset.epoch);return{date:iso(n),rank:Math.floor(p.y/rh)+1};}
function place(svg,date,rank){var dw=+svg.dataset.dayw,rh=+svg.dataset.rowh,x=(dn(date)-dn(svg.dataset.epoch))*dw,y=(rank-1)*rh;
 var c=svg.querySelector('.cursor');c.setAttribute('x',x);c.setAttribute('y',y);c.setAttribute('visibility','visible');
 var b=c.getBoundingClientRect(),f=svg.parentNode.getBoundingClientRect();pop.style.left=Math.max(4,Math.min(b.right-f.left+8,f.width-350))+'px';pop.style.top=Math.max(4,b.top-f.top-10)+'px';}
function fmt(v){return v==null?'—':String(v);}
function show(svg,date,rank){if(svg.dataset.start>date||svg.dataset.end<date)return;cur={svg:svg,date:date,rank:rank};load().then(function(o){var e=o.by[date],h='';
 place(svg,date,rank);
 if(!e||e.d.status!=='observed'){h='<h3>'+esc(date)+'</h3><p>No snapshot on file for this day'+(e&&e.d.reason?' ('+esc(e.d.reason)+')':'')+'. Nothing is filled in.</p>';}
 else{var m=e.rk[rank];if(!m){h='<h3>'+esc(date)+'</h3><p>No model at rank '+rank+' on this day.</p>';}
 else{var was=e.prev&&o.by[e.prev.date].id[key(m.id)],src=e.d.source||{},meth=(o.methodologies||{})[e.d.methodology_version]||{},c=o.cor[date+'|'+m.id];
  var passed=[];if(was&&e.prev){e.prev.models.forEach(function(x){var now=e.id[key(x.id)];if(!now||x.id===m.id)return;if((was.rank-x.rank)*(m.rank-now.rank)<0)passed.push((m.rank<now.rank?'passed ':'passed by ')+esc(x.name));});}
  var first=(o.models_index[m.id]||{}).first_observed;
  h='<h3>'+esc(m.name)+'</h3><div>'+esc(m.provider_name||m.provider)+'</div><dl>'
  +'<dt>Date</dt><dd>'+esc(date)+'</dd><dt>Rank</dt><dd>#'+m.rank+' of '+e.d.models.length+(was?' (was #'+was.rank+' on '+esc(e.prev.date)+')':first===date?' · first observed ranking':' · back on the board')+'</dd>'
  +'<dt>Score</dt><dd>'+fmt(m.score)+(c?' <b>(corrected, was '+fmt(c.from)+')</b>':'')+'</dd><dt>95% CI</dt><dd>'+fmt(m.ci_lower)+' to '+fmt(m.ci_upper)+'</dd>'
  +'<dt>Source</dt><dd>'+(src.url?'<a href="'+esc(src.url)+'" rel="noopener">'+esc(src.name)+'</a>':esc(src.name||'—'))+(src.published?', published '+esc(src.published):'')+(e.prev&&e.prev.source&&e.prev.source.published===src.published?' (same board as the day before)':'')+'</dd>'
  +'<dt>Method</dt><dd>'+esc(e.d.methodology_version)+(e.prev&&e.prev.methodology_version!==e.d.methodology_version?' <b>(changed this day)</b>':'')+'</dd>'
  +'<dt>Build</dt><dd>'+esc(e.d.build_commit?e.d.build_commit.slice(0,10):'not recorded')+'</dd></dl>'
  +(passed.length?'<p class="note">Order changed since the previous observed day: '+passed.join('; ')+'. A rank crossing means the ordering changed; it does not automatically mean a statistically meaningful capability improvement.</p>':'')
  +(c?'<p class="note">Correction in data revision '+c.revision+': '+esc(c.note||'')+'</p>':'')
  +(meth.scale?'<p class="note">Scale: '+esc(meth.scale)+'</p>':'');
  select(key(m.id));}}
 if(o.demo)h+='<p class="demo">Demonstration data: fictional models, not real rankings.</p>';
 pop.innerHTML='<button type="button" class="x" aria-label="Close">×</button>'+h;pop.hidden=false;live.textContent=pop.textContent.replace('×','');
 pop.querySelector('.x').onclick=close;});}
function close(){pop.hidden=true;cur=null;svgs.forEach(function(s){s.querySelector('.cursor').setAttribute('visibility','hidden');});select(null);}
svgs.forEach(function(svg){svg.setAttribute('tabindex','0');
 svg.addEventListener('click',function(ev){var t=ev.target.closest('[data-m]');var p=local(svg,ev),c=cellAt(svg,p);
  var inBand=p.y>=0&&c.rank>=1&&c.rank<=+svg.dataset.rows&&c.date>=svg.dataset.start&&c.date<=svg.dataset.end;
  if(inBand){show(svg,c.date,c.rank);return;}
  if(t&&!t.closest('.band')){var k=t.getAttribute('data-m');select(sel===k?null:k);pop.hidden=true;}});
 svg.addEventListener('keydown',function(ev){var k=ev.key;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter','Escape','Home','End'].indexOf(k)<0)return;ev.preventDefault();
  if(k==='Escape'){close();return;}
  var c=cur&&cur.svg===svg?cur:{date:svg.dataset.end,rank:1};var d=c.date,r=c.rank;
  if(k==='ArrowLeft'&&d>svg.dataset.start)d=iso(dn(d)-1);if(k==='ArrowRight'&&d<svg.dataset.end)d=iso(dn(d)+1);
  if(k==='ArrowUp'&&r>1)r--;if(k==='ArrowDown'&&r<+svg.dataset.rows)r++;if(k==='Home')d=svg.dataset.start;if(k==='End')d=svg.dataset.end;
  if(sel&&(k==='ArrowLeft'||k==='ArrowRight'||k==='Home'||k==='End')){cur={svg:svg,date:d,rank:r};load().then(function(o){var e=o.by[d];var m=e&&e.id[sel];show(svg,d,m?m.rank:r);});return;}
  show(svg,d,r);});});
[].forEach.call(document.querySelectorAll('.trace'),function(b){b.addEventListener('click',function(){var k=b.getAttribute('data-m');pop.hidden=true;select(sel===k?null:k);var s=visible();s.scrollIntoView({block:'nearest',behavior:reduce?'auto':'smooth'});});});
// Replay: reveal the weave one day at a time. Reduced motion: no animation; each press steps one day.
var slider=document.getElementById('upto'),out=document.getElementById('upto-out'),dates=[].map.call(svgs[0].querySelectorAll('.strands .sec, .axis .sec'),function(g){return g.dataset.d;}).filter(function(v,i,a){return a.indexOf(v)===i;}).sort();
var all=[];svgs.forEach(function(s){[].push.apply(all,s.querySelectorAll('.sec'));});
slider.max=dates.length-1;slider.value=dates.length-1;
function upto(i){var d=dates[i];all.forEach(function(g){g.classList.toggle('later',g.dataset.d>d);});out.textContent=d;svgs.forEach(function(s){s.classList.toggle('replaying',i<dates.length-1);});}
slider.addEventListener('input',function(){upto(+slider.value);});out.textContent=dates[dates.length-1];
var timer=null,rb=document.getElementById('replay');if(reduce)rb.textContent='Step one day';
rb.addEventListener('click',function(){if(reduce){var i=+slider.value>=dates.length-1?0:+slider.value+1;slider.value=i;upto(i);return;}
 if(timer){clearInterval(timer);timer=null;rb.textContent='Replay';upto(dates.length-1);slider.value=dates.length-1;return;}
 var i=0;slider.value=0;upto(0);rb.textContent='Stop';timer=setInterval(function(){i++;slider.value=i;upto(i);if(i>=dates.length-1){clearInterval(timer);timer=null;rb.textContent='Replay';}},220);});
document.getElementById('clear').addEventListener('click',close);
document.addEventListener('keydown',function(ev){if(ev.key==='Escape'&&!pop.hidden)close();});
})();`;

/** The lab page: pre-rendered default views (wide + narrow), standings, legend, controls. */
function page(obs, opts = {}) {
  const wide = render(obs, 'wide', opts), narrow = render(obs, 'narrow', opts);
  const g = geometry(obs, LAYOUTS.wide, opts);
  const demo = !!obs.demo;
  const title = `Living tapestry, ${obs.board_label} (lab prototype)`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — AgentLeaderboards</title>
<meta name="robots" content="noindex,nofollow">
<meta name="description" content="Prototype: rank history woven into the mountain. Not linked from the site.">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<style>${PAGE_CSS}</style><style id="wsel"></style>
</head><body>
<header><span class="lab">AgentLeaderboards lab · prototype · ${ART_VERSION} · data revision ${obs.revision ?? 1}</span>
<h1>The Living Tapestry</h1>
<p>${esc(obs.board_label)}: each strand is one model, its height in the band is its rank on that day, and today's standing is the climber at the strand's end. Select a stitch to see the exact observation and its source; select a name to trace its route.</p>
${demo ? `<div class="demo-banner" role="note">Demonstration data. These models and trajectories are fictional, generated by a seeded script so the design can be built before real history is exported from the server. Do not cite.</div>` : ''}
</header>
<main>
<div class="controls" role="group" aria-label="Weave controls">
<button type="button" id="replay">Replay</button>
<label for="upto">Weave through</label><input type="range" id="upto" min="0" step="1" aria-describedby="upto-out"><output id="upto-out"></output>
<button type="button" id="clear">Clear selection</button>
<a class="btn" href="tapestry-print${opts.suffix || ''}.svg" download>Print SVG (4800 px)</a>
</div>
<div class="grid">
<figure>
${wide.svg}
${narrow.svg}
<div id="pop" role="dialog" aria-label="Observation" hidden></div>
<figcaption class="sr">Keyboard: focus the tapestry, then use the arrow keys to move between days and ranks, Escape to close.</figcaption>
</figure>
<div class="side">${standingsHtml(g)}</div>
</div>
<div id="live" class="sr" aria-live="polite"></div>
<h2>How to read it</h2>
${legendHtml(g)}
<h2>What it does and does not say</h2>
<p>The band uses rank, the order the site published on each day; the exact scores and confidence intervals are kept alongside and shown when you select a stitch. A rank crossing means the ordering changed; it does not automatically mean a statistically meaningful capability improvement. Distance behind the leader is used only for today's ascent, which has its own scale. Days without a snapshot are left as gaps. New models start at their first observation; no earlier path is invented. Corrections arrive as new data revisions that keep the replaced value, so a printed revision can always be rebuilt.</p>
<p class="lab">Observations: ${esc(obs.range?.from)} to ${esc(obs.range?.to)} · ${obs.observed_days} observed days · exported ${esc(obs.exported_at)} by ${esc(obs.exporter?.script)}${demo ? ' · DEMONSTRATION DATA' : ''}</p>
</main>
<script>${PAGE_JS(opts.dataUrl || 'weave-agentic-observations.json')}</script>
</body></html>
`;
}

/** Print export: every day in the file, vector threads, sprites embedded so the file stands alone. */
function printSvg(obs, opts = {}) {
  const embed = (dir, key) => {
    const file = path.join(ROOT, 'art', dir, `${key}.webp`);
    try { return `data:image/webp;base64,${fs.readFileSync(file).toString('base64')}`; } catch { return `/art/${dir}/${key}.webp`; }
  };
  return render(obs, 'print', { asset: opts.asset || embed, printWidth: 4800, ...opts }).svg;
}

// ---------- build wiring ----------

/** Content-hashed /art URL so a redrawn sprite gets a new URL (same idea as hero.js). */
function artUrl(dir, key) {
  try {
    const v = W.sha256(fs.readFileSync(path.join(ROOT, 'art', dir, `${key}.webp`)).toString('base64')).slice(0, 10);
    return `/art/${dir}/${key}.webp?v=${v}`;
  } catch { return `/art/${dir}/${key}.webp`; }
}

/**
 * Lab pages from data/weave/: the real <board>-observations.json when the
 * server export has written one, otherwise the demonstration file for agentic.
 * Nothing here is linked from the homepage; the pages are noindex.
 */
function buildWeave(write, root = ROOT) {
  const dir = path.join(root, 'data', 'weave');
  if (!fs.existsSync(dir)) return [];
  const real = fs.readdirSync(dir).filter(f => /^[a-z0-9-]+-observations\.json$/.test(f) && !f.startsWith('demo-')).sort();
  const jobs = real.map(f => ({ board: f.replace(/-observations\.json$/, ''), file: f }));
  if (!jobs.some(j => j.board === 'agentic') && fs.existsSync(path.join(dir, 'demo-agentic-observations.json'))) jobs.unshift({ board: 'agentic', file: 'demo-agentic-observations.json' });
  const built = [];
  for (const { board, file } of jobs) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    const obs = JSON.parse(text);
    const suffix = board === 'agentic' ? '' : `-${board}`;
    const dataName = `weave-${board}-observations.json`;
    write(`lab/${dataName}`, text);
    write(`lab/tapestry${suffix}.html`, page(obs, { asset: artUrl, dataUrl: dataName, suffix }));
    write(`lab/tapestry-print${suffix}.svg`, printSvg(obs));
    built.push({ board, demo: !!obs.demo, file });
  }
  return built;
}

module.exports = { render, page, printSvg, buildWeave, geometry, daySection, standingToday, placeAscent, LAYOUTS, ART_VERSION, WEAVE_EPOCH, providerStyle, strandColor };
