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
// Composition: the band IS the mountain's sunlit face. It is drawn in flat
// band-local units (x = days since the epoch, y = rank rows) and placed on the
// slope by one affine shear, so it rises toward today's ridge while every date
// column stays vertical with evenly spaced ranks. Fine decorative fibres follow
// the same silhouette around it and gather up into the summit; they are thinner,
// paler and carry no stitches, and the band's stitched border separates them
// from the measured record.
//
// Two coordinate systems, never mixed. The HISTORY BAND is date x rank and is
// clearly bounded and labelled. The ASCENT on the ridge is today only: height is
// points behind the leader, with its own small scale. Fibres, ranges, rocks and
// texture outside the band are decorative and carry no data.
//
// Stability: x is measured from a fixed epoch (WEAVE_EPOCH) in fixed day widths,
// and y from rank 1 in fixed row heights, so a day's section of weave depends
// only on that day and the observed day before it. Adding tomorrow appends a
// section; yesterday's paths stay byte-for-byte identical (test/weave.test.js).
// Texture variation is seeded by model ids and dates, never Math.random.

const fs = require('fs');
const path = require('path');
const W = require('./weave-data');

const ART_VERSION = 'weave-2';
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
// data), which is what keeps old sections stable as days are added. shear is
// the band's rise per unit of x (the slope of the mountain face). The ascent
// (apexY, ascentH, ascentW) and the flank are placed relative to the band's
// present edge, so a longer print simply gets wider.
const LAYOUTS = {
  wide: { kind: 'wide', dayW: 22, rowH: 11, window: 30, bandX: 96, padL: 6, strand: 2.4, stitch: 2.2, font: 10, shear: 0.26,
    apexY: 112, ascentH: 164, ascentPad: 16, ascentW: 290, flankW: 230, footH: 70, charH: 78, maxChars: 3, titleSize: 28 },
  narrow: { kind: 'narrow', dayW: 8, rowH: 8.6, window: 30, bandX: 26, padL: 4, strand: 1.7, stitch: 1.45, font: 8, shear: 0.2,
    apexY: 112, ascentH: 124, ascentPad: 12, ascentW: 108, flankW: 42, footH: 44, charH: 46, maxChars: 3, titleSize: 19 },
  print: { kind: 'print', dayW: 22, rowH: 11, window: Infinity, bandX: 96, padL: 6, strand: 2.4, stitch: 2.2, font: 10, shear: 0.26,
    apexY: 112, ascentH: 164, ascentPad: 16, ascentW: 290, flankW: 230, footH: 70, charH: 78, maxChars: 3, titleSize: 28 },
};

// ---------- stage 1: observations -> chart geometry ----------

/** Index the observations: days in date order, per-day lookups, and the visible window. */
function geometry(obsIn, L, opts = {}) {
  const obs = W.canonicalMethods(W.atRevision(obsIn, opts.revision));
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
  // Date ticks only: their labels are set upright outside the sheared band (dateLabels).
  if ([1, 8, 15, 22].includes(dom)) out.axis += `<path d="M${f(x)} 2V${f(L.rowH * 0.45)}" stroke="${PAL.navy}" stroke-width="0.8"/>`;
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

function loadJson(...rel) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, ...rel), 'utf8')); } catch { return null; }
}
const loadCharacters = () => loadJson('art', 'weave', 'characters.json');
const loadManifest = (dir) => loadJson('art', dir, 'manifest.json') || {};
const isElo = (obs) => /elo/i.test(obs.metric?.scale || '');

const VARIANT_HEX = { brass: '#c79a2e', cornflower: '#6f86b8', glacier: '#c4d3df', copper: '#a8613a', snow: '#f7f1e4' };
// Words that name a provider's family of models rather than a model line.
const FAMILY_WORDS = new Set(['claude', 'gpt', 'gemini', 'grok', 'deepseek', 'qwen', 'kimi', 'mistral', 'glm', 'minimax', 'llama', 'command', 'demo', 'o']);

/**
 * A model's explorer: {family, variant}. The family comes from its provider
 * (characters.json), the variant from its own id: the model line (e.g. "fable",
 * "astra") picks a stitched band colour and the last version number 1 to 3
 * dashes. Both are fixed by the id, never by rank, so a model keeps its
 * explorer as it moves. characters.json by_model can pin any of them.
 */
function explorerFor(chars, m) {
  if (!chars) return null;
  const pin = chars.by_model?.[m.id] || {};
  const fam = pin.family || chars.families?.[m.provider]?.family;
  if (!fam) return null;
  const tail = String(m.id).split('/').pop().toLowerCase();
  const words = tail.split(/[^a-z0-9]+/).filter(w => /^[a-z]+$/.test(w) && !FAMILY_WORDS.has(w));
  const line = pin.line || words[0] || 'base';
  const nums = tail.match(/\d+/g) || ['1'];
  const gen = pin.generation ?? +nums[nums.length - 1];
  const colors = chars.variant_colors || Object.keys(VARIANT_HEX);
  const color = pin.color || colors[W.hash32(`line:${m.provider}:${line}`) % colors.length];
  return { family: fam, name: chars.families?.[m.provider]?.name || fam, variant: { line, color, hex: VARIANT_HEX[color] || color, dashes: 1 + (gen % 3) } };
}

/**
 * Pose from the week's movement (the hero's rule, with a resting pose): the
 * leader stands at the summit, a gain of 2+ places scrambles, a gain of one
 * climbs, and a model that held or lost its place stands.
 */
function poseFor(t) {
  if (t.rank === 1) return 'summit';
  if (t.move != null && t.move >= 2) return 'scrambling';
  if (t.move != null && t.move >= 1) return 'climbing';
  return 'standing';
}

/**
 * Today's standing for the ascent: points behind #1 on the present day. This is
 * the only place distance-behind-leader is used; the history band is rank only.
 * overlap: the model's 95% interval reaches the leader's (that is not proof that
 * the two are equal, and is never called a tie). move: places gained since the
 * newest observed day at least 7 days earlier.
 */
function standingToday(g) {
  const p = g.present;
  if (!p) return [];
  const ms = [...p.models].sort((a, b) => a.rank - b.rank);
  const lead = ms[0];
  const mult = isElo(g.obs) ? 1 : 100; // agent boards: score x 100 = "pts"
  const weekAgo = [...g.observed].reverse().find(d => W.dayNum(d.date) <= W.dayNum(p.date) - 7) || null;
  const was = weekAgo ? new Map(weekAgo.models.map(m => [m.id, m.rank])) : null;
  return ms.map(m => ({
    ...m,
    pts: lead.score != null && m.score != null ? +((lead.score - m.score) * mult).toFixed(2) : null,
    overlap: m.rank > 1 && m.ci_upper != null && lead.ci_lower != null && m.ci_upper >= lead.ci_lower,
    move: was ? (was.has(m.id) ? was.get(m.id) - m.rank : null) : null,
    weekAgo: weekAgo?.date ?? null,
    lead,
  }));
}

const niceStep = (span) => { const raw = span / 3; const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw) || 10 * p; };

/** x on a polyline (points ordered by falling y) at height y, by linear interpolation. */
function xOnPolyline(pts, y) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    if ((y <= ay && y >= by) || (y >= ay && y <= by)) return ay === by ? ax : ax + (bx - ax) * (y - ay) / (by - ay);
  }
  return y > pts[0][1] ? pts[0][0] : pts[pts.length - 1][0];
}
/** y on a polyline (points ordered by rising x) at x, by linear interpolation. */
function yOnPolyline(pts, x) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    if (x >= ax && x <= bx) return bx === ax ? ay : ay + (by - ay) * (x - ax) / (bx - ax);
  }
  return x < pts[0][0] ? pts[0][1] : pts[pts.length - 1][1];
}
/** Shortest distance from a point to a polyline. */
function distToPolyline(pts, x, y) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

/**
 * Where everything sits on the page for this layout: the band's frame (in
 * band-local units), the shear that lays it on the slope, the ridge the
 * explorers stand on, and the canvas size. All of it follows from the layout
 * constants and the number of visible days and ranks, never from scores.
 */
function frameGeo(g) {
  const L = g.L, s = L.shear;
  const lx0 = (W.dayNum(g.start) - EPOCH_N) * L.dayW, lx1 = lx0 + g.bandW;
  const bandH = g.rows * L.rowH;
  const fr = { x0: lx0 - L.padL, x1: lx1 + 4, y0: -L.rowH * 1.9, y1: bandH + L.rowH * 2.2 };
  const frameRightX = L.bandX + (fr.x1 - lx0);
  const apexX = frameRightX + L.ascentW, apexY = L.apexY;
  const RT = apexY + L.ascentH + L.ascentPad; // the frame's top-right corner
  const ty = RT - fr.y0 + s * (fr.x1 - lx0);
  const toS = (x, y) => [L.bandX + (x - lx0), ty + y - s * (x - lx0)];
  const Wd = Math.round(apexX + L.flankW);
  const Hd = Math.round(toS(fr.x0, fr.y1)[1] + L.footH);
  // The ridge: the exact line the explorers' feet stand on, from the frame's
  // top-right corner up to the apex, steepening toward the top.
  const x0 = frameRightX, h = RT - apexY, dx = apexX - x0;
  // A small level plateau at the apex for the leader to stand on.
  const pw = L.kind === 'narrow' ? 12 : 18;
  const ridge = [[x0, RT], [x0 + 0.28 * dx, RT - 0.3 * h], [x0 + 0.62 * dx, RT - 0.68 * h], [apexX - pw / 2, apexY]];
  const plateau = [apexX - pw / 2, apexX + pw / 2];
  const flankEnd = [Wd + 10, RT + (L.kind === 'narrow' ? 24 : 64)];
  const corners = [toS(fr.x0, fr.y0), toS(fr.x1, fr.y0), toS(fr.x1, fr.y1), toS(fr.x0, fr.y1)];
  const leftTop = corners[0];
  const skyLeft = [-10, leftTop[1] + s * (leftTop[0] + 10)];
  return { lx0, lx1, bandH, fr, toS, s, ty, apexX, apexY, RT, Wd, Hd, ridge, plateau, flankEnd, corners, skyLeft,
    // Full precision: x is counted from the epoch, so a rounded slope would drift by whole rows.
    matrix: `matrix(1 ${-s} 0 1 ${+(L.bandX - lx0).toFixed(4)} ${+(ty + s * lx0).toFixed(4)})` };
}

/**
 * Place today's explorers on the ridge. One explorer per family, its
 * top-ranked model; other models stay strands that end in a knot at the
 * present edge. Feet sit at the exact altitude of the score gap, on the ridge
 * line. If two explorers would overlap, the lower one stands at the same exact
 * altitude on a foothold cut flush into the face, to the right of the ridge.
 * Name tags stack separately with leader lines, so close scores stay exactly
 * positioned while labels never collide.
 */
function placeAscent(g, geo) {
  const L = g.L;
  const chars = loadCharacters(), dir = chars?.sprite_dir || 'machines', man = loadManifest(dir);
  const today = standingToday(g);
  const picks = [], seen = new Set();
  for (const t of today) {
    const ex = explorerFor(chars, t);
    if (!ex || seen.has(ex.family)) continue;
    if (!man[`${ex.family}-standing`]) continue;
    seen.add(ex.family); picks.push({ t, ex });
    if (picks.length >= L.maxChars) break;
  }
  if (!picks.length) return { items: [], ticks: [], footholds: [], steps: [], span: 1, yOf: () => geo.apexY, dir };
  const maxPts = Math.max(1, ...picks.map(p => p.t.pts || 0));
  const step = niceStep(maxPts), span = Math.ceil(maxPts / step - 1e-9) * step;
  const yOf = (pts) => geo.apexY + (pts / span) * L.ascentH;
  const k = L.charH / (man._?.unit_px || 240); // units per sprite pixel, one factor for every family
  const items = [], footholds = [], steps = [];
  for (const { t, ex } of picks) {
    const pose = poseFor(t);
    const key = man[`${ex.family}-${pose}`] ? `${ex.family}-${pose}` : `${ex.family}-standing`;
    const sp = man[key];
    const w = sp.w * k, h = sp.h * k;
    const fx = sp.mirrored ? 1 - sp.foot_x : sp.foot_x;
    const footW = sp.foot_w * w;
    const y = yOf(t.pts ?? 0), rx = xOnPolyline(geo.ridge, y);
    // On the plateau (the leader, or anyone at 0 behind) or on a level step cut
    // into the ridge at exactly this altitude: tread from the ridge rightwards.
    const atTop = y <= geo.apexY + 1e-9;
    const tw = footW + (L.kind === 'narrow' ? 2 : 3);
    let x = atTop ? (geo.plateau[0] + geo.plateau[1]) / 2 : rx + tw / 2;
    // The riser leans back a little (rock, not masonry): it meets the ridge
    // 0.3 units to the right for every unit of height.
    const riserTop = (x1) => x1 + 0.3 * (y - yOnPolyline(geo.ridge, x1));
    let step = atTop ? null : { y, x0: rx, x1: rx + tw, xr: riserTop(rx + tw) };
    const box = (cx) => [cx - fx * w, cx + (1 - fx) * w];
    for (let tries = 0; tries < 8; tries++) {
      const [a0, a1] = box(x);
      const hit = items.find(o => {
        const [b0, b1] = [o.x - o.fx * o.w, o.x + (1 - o.fx) * o.w];
        const hx = Math.min(a1, b1) - Math.max(a0, b0), hy = Math.min(y, o.y) - Math.max(y - h, o.y - o.h);
        return hx > Math.min(w, o.w) * 0.18 && hy > Math.min(h, o.h) * 0.3;
      });
      const clash = step && steps.some(o => o.xr > step.x0 - 2 && o.x0 < step.xr + 2);
      if (!hit && !clash) break;
      x = (hit ? hit.x + (1 - hit.fx) * hit.w : x + footW) + fx * w + 3;
      step = null; // too close to a neighbour: a foothold cut flush into the face instead
    }
    if (step) steps.push(step);
    else if (!atTop || x !== (geo.plateau[0] + geo.plateau[1]) / 2) footholds.push({ y, x0: x - footW / 2 - 3, x1: x + footW / 2 + 3 });
    items.push({ t, ex, pose, key, sp, x, y, w, h, fx, footW, dir, mirrored: !!sp.mirrored, on: step ? 'step' : atTop ? 'plateau' : 'foothold' });
  }
  // Tags: left of each explorer, in the sky, stacked in rank order.
  const fz = L.font, tagH = Math.round(fz * 2.9);
  const gap = 3;
  let prevBottom = -Infinity;
  for (const it of items) {
    const t = it.t;
    it.line1 = `${t.rank} · ${t.name}`;
    it.line2 = t.rank === 1 ? `leads · ${it.ex.name}` : `${t.pts != null ? `${fmtPts(t.pts)} ${isElo(g.obs) ? 'Elo' : 'pts'} behind #1` : 'gap not published'}${t.overlap ? ' · intervals overlap' : ''}`;
    it.tagW = Math.round(Math.max(it.line1.length * fz * 0.6, it.line2.length * fz * 0.52) + fz * 2.4);
    it.tagY = Math.max(it.y - it.h * 0.62 - tagH / 2, prevBottom + gap, 4);
    prevBottom = it.tagY + tagH;
    // Clear of every explorer beside it, not only its own.
    const beside = items.filter(o => o === it || (o.y - o.h < it.tagY + tagH && o.y > it.tagY));
    const right = Math.min(...beside.map(o => o.x - o.fx * o.w)) - fz * 0.6;
    it.tagX = Math.max(4, right - it.tagW);
  }
  const ticks = [];
  for (let v = 0; v <= span + 1e-9; v += step) ticks.push({ v: +v.toFixed(4), y: yOf(v) });
  return { items, ticks, footholds, steps, span, yOf, tagH, dir };
}
const fmtPts = (v) => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, '') || '0';

// ---------- the SVG ----------

const FONT = (w, size, fam) => `font-family:${fam === 'serif' ? 'Georgia,DejaVu Serif,serif' : 'Inter,system-ui,sans-serif'};font-size:${f(size)}px;font-weight:${w}`;
const STYLE = (L) => `<style>
.c{fill:none;stroke:${PAL.paper};stroke-width:${f(L.strand + 2)};stroke-linecap:butt}
.y{fill:none;stroke-width:${f(L.strand)};stroke-linecap:round}
.halo{paint-order:stroke;stroke:${PAL.paper};stroke-width:3;stroke-linejoin:round}
.tw{fill:none;stroke:#fff;stroke-opacity:.28;stroke-width:${f(L.strand * 0.34)};stroke-dasharray:1.4 2.6}
.br{fill:none;stroke-width:${f(L.strand * 0.55)};stroke-dasharray:1.5 2.5;opacity:.75}
.stub{fill:none;stroke-width:${f(L.strand * 0.8)};stroke-dasharray:${f(L.strand)} ${f(L.strand * 0.8)};opacity:.6}
.tail{fill:none;stroke-width:${f(L.strand * 0.45)}}
.xm{fill:none;stroke:${PAL.navy};stroke-width:${f(L.stitch * 0.5)};stroke-linecap:round}
.xh{fill:none;stroke:${PAL.paper};stroke-width:${f(L.stitch * 1.3)};stroke-linecap:round}
.dl{${FONT(500, L.font * 0.88, 'sans')};fill:${PAL.navy}}
.rk{${FONT(400, L.font * 0.82, 'sans')};fill:${PAL.navy}}
.lbb{${FONT(600, L.font, 'sans')};fill:${PAL.navy}}
.sm{${FONT(400, L.font * 0.86, 'sans')};fill:#4d5466}
.hd{${FONT(600, L.font * 0.86, 'sans')};fill:${PAL.navy};letter-spacing:.07em}
.tt{${FONT(600, L.titleSize, 'serif')};fill:${PAL.navy}}
.st{${FONT(400, L.font * 1.15, 'serif')};fill:${PAL.ink}}
.demo{${FONT(700, L.font * 1.0, 'sans')};fill:#fff;letter-spacing:.05em}
</style>`;

/** Catmull-Rom through points, as cubic Bezier commands (smooth fibres and threads). */
function smooth(pts) {
  if (pts.length < 2) return '';
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  if (pts.length === 2) return d + `L${f(pts[1][0])} ${f(pts[1][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}
const polyD = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('');
function inPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Decorative fibres: bundles of fine threads that follow the mountain's
 * silhouette (offset below it), so they run parallel to the band's rows, bend
 * over the summit and gather into the ridge. Lit tones on the left face, shaded
 * on the right flank (light from the upper left). Seeded by the layout only.
 * They skip the band (its own ground covers that area) and carry no marks, so
 * they can't be read as measured strands.
 */
function fibres(L, sky, band, Wd, Hd, apexX, spurs = []) {
  const r = W.prng(`fibres:${L.kind}:weave-2`);
  const lit = ['#f4efe2', '#d5dee8', '#b4c3d9', '#8ea2c8', '#5f76aa', '#3b4f86'];
  const narrow = L.kind === 'narrow';
  const step = narrow ? 18 : 30;
  const groups = new Map();
  const add = (col, w, op, d) => { const k = `${col}|${w}|${op}`; groups.set(k, (groups.get(k) || '') + d); };
  const pad = narrow ? 1.5 : 2.5;
  const ex = [band[0][0] - pad, band[1][0] + pad];
  const inBand = (x, y) => x > ex[0] && x < ex[1] && inPoly(band, x, y);
  let d = narrow ? 2 : 3, bundle = 0;
  const maxD = Hd + 40 - Math.min(sky(apexX), L.apexY);
  while (d < maxD) {
    const n = 3 + Math.floor(r() * 5), sp = (narrow ? 0.95 : 1.35) + r() * (narrow ? 0.5 : 0.75);
    const amp = (narrow ? 0.8 : 1.4) + r() * (narrow ? 2 : 3.6), lam = 160 + r() * 360, ph = r() * 6.2832;
    // Tone: deeper fibres darker; the first bundles under the skyline catch the light.
    const depth = Math.min(1, d / (narrow ? 260 : 520));
    const tone = Math.max(0, Math.min(5, Math.round(depth * 3.2 + r() * 2.6 - (bundle < 2 ? 2 : 0))));
    const op = f(0.55 + r() * 0.35), wd = f((narrow ? 0.45 : 0.62) + r() * (narrow ? 0.25 : 0.4));
    for (let i = 0; i < n; i++) {
      const dd = d + i * sp + (r() - 0.5) * 0.3;
      const xa = r() < 0.3 ? -10 + r() * Wd * 0.55 : -12;
      const xb = r() < 0.3 ? Wd * 0.45 + r() * Wd * 0.6 : Wd + 12;
      let run = null, side = null;
      const flush = () => { if (run && run.length > 1) add(lit[tone], wd, op, smooth(run)); run = null; };
      for (let x = xa; x <= xb + step - 1e-9; x += step) {
        const xx = Math.min(x, xb);
        // Spurs: deeper fibres rise into nested chevrons, gathering into
        // secondary ridges (k < 1, so fibres never cross one another).
        let lift = 0;
        for (const sp of spurs) if (dd > sp.d0) lift = Math.max(lift, Math.min(sp.k * (dd - sp.d0), sp.max) * Math.max(0, 1 - Math.abs(xx - sp.x) / sp.w));
        const y = sky(xx) + dd - lift + amp * Math.sin(xx / lam * 6.2832 + ph) * Math.min(1, dd / 24);
        const hidden = y > Hd + 4 || inBand(xx, y);
        const s2 = false; // one tone per fibre; the flank's shade is a soft overlay
        if (hidden) { flush(); continue; }
        if (run && s2 !== side) { run.push([xx, y]); flush(); }
        if (!run) { run = []; side = s2; }
        run.push([xx, y]);
      }
      flush();
    }
    d += n * sp + (narrow ? 1.5 : 2.5) + r() * (narrow ? 4 : 8);
    bundle++;
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([k, dd]) => { const [col, w, op] = k.split('|'); return `<path d="${dd}" fill="none" stroke="${col}" stroke-width="${w}" stroke-opacity="${op}" stroke-linecap="round"/>`; }).join('');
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
  const geo = frameGeo(g);
  const { toS, fr, lx0, lx1, bandH, Wd, apexX, apexY, ridge, flankEnd } = geo;
  const marginH = L.kind === 'print' ? 150 : 0;
  const Hd = geo.Hd + marginH, artH = geo.Hd;
  const demo = !!obs.demo;
  const raster = !opts.noRaster;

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

  // ----- the mountain (decorative, except the ridge the explorers stand on) -----
  const asc = placeAscent(g, geo);
  const flankPts = [];
  const fx0 = geo.plateau[1];
  for (let i = 1; i <= 6; i++) {
    const t = i / 7, j = (W.unit(`flank:${layout}:${i}`) - 0.5) * (narrow ? 6 : 16);
    flankPts.push([fx0 + (flankEnd[0] - fx0) * t, apexY + (flankEnd[1] - apexY) * Math.pow(t, 0.8) + j]);
  }
  // The ridge with a level step cut into it under each explorer: the tread at
  // the explorer's exact altitude, then a short riser back up to the ridge.
  const ridgeSteps = [];
  const stepsUp = [...asc.steps].sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < ridge.length - 1; i++) {
    const [ax, ay] = ridge[i], [bx, by] = ridge[i + 1];
    if (i) ridgeSteps.push([ax, ay]);
    for (const st of stepsUp) {
      if (st.x0 < ax || st.x0 >= bx) continue;
      ridgeSteps.push([st.x0, st.y], [st.x1, st.y], [st.xr, yOnPolyline(ridge, st.xr)]);
    }
  }
  const ridgeDrawn = [ridge[0], ...ridgeSteps.filter(([x, y]) => !stepsUp.some(st => (x > st.x0 + 1e-6 && x < st.x1 - 1e-6) || (x > st.x1 + 1e-6 && x < st.xr - 1e-6))), ridge[ridge.length - 1]];
  const skyPts = [geo.skyLeft, geo.corners[0], ...ridgeDrawn, [geo.plateau[1], apexY], ...flankPts, flankEnd];
  const sky = (x) => {
    for (let i = 0; i < skyPts.length - 1; i++) {
      const [ax, ay] = skyPts[i], [bx, by] = skyPts[i + 1];
      if (x >= ax && x <= bx) return ay + (by - ay) * (x - ax) / (bx - ax || 1);
    }
    return x < skyPts[0][0] ? skyPts[0][1] : flankEnd[1];
  };
  const mountainD = polyD(skyPts) + `L${Wd + 10} ${artH + 10}L-10 ${artH + 10}Z`;
  const bandR = geo.corners[1][0];
  const spurs = narrow
    ? [{ x: apexX + 20, d0: 50, k: 0.3, max: 50, w: 40 }, { x: bandR * 0.55, d0: geo.corners[3][1] - geo.corners[0][1] + 10, k: 0.3, max: 40, w: 120 }]
    : [{ x: apexX + 120, d0: 40, k: 0.42, max: 120, w: 130 }, { x: (bandR + apexX) / 2 + 10, d0: 150, k: 0.4, max: 110, w: 120 },
      { x: L.bandX + (bandR - L.bandX) * 0.62, d0: geo.corners[3][1] - geo.corners[0][1] + 20, k: 0.35, max: 70, w: 260 }];
  const fib = fibres(L, sky, geo.corners, Wd, artH, apexX, spurs);
  const ridgeLine = polyD(skyPts);
  const litLine = polyD(skyPts.filter(([x]) => x <= apexX));

  const far = raster ? (() => {
    const w = narrow ? 700 : Wd * 1.05, h = w * 231 / 1280;
    const base = (geo.corners[0][1] + geo.corners[1][1]) / 2 + (narrow ? 20 : 40);
    return `<image href="${esc(asset('scene', 'far-ranges'))}" x="${narrow ? -200 : -40}" y="${f(base - h)}" width="${f(w)}" height="${f(h)}" opacity=".55"/>`
      + `<rect x="0" y="${f(base - h - 10)}" width="${Wd}" height="${f(h + 20)}" fill="url(#haze-${layout})"/>`;
  })() : '';
  // Foreground rocks: the cutout at its own aspect, tiled (every other tile
  // mirrored) so its ragged top edge shows; drawn behind the band.
  const fg = raster ? (() => {
    const tw = narrow ? 230 : 440, th = tw * 151 / 720, y = artH + (narrow ? 4 : 8) - th;
    let out = '';
    for (let i = 0, x = -24; x < Wd; i++, x += tw - 6) {
      out += `<image href="${esc(asset('scene', 'foreground'))}" x="${f(x)}" y="${f(y)}" width="${tw}" height="${f(th)}"${i % 2 ? ` transform="matrix(-1 0 0 1 ${f(2 * x + tw)} 0)"` : ''}/>`;
    }
    return out;
  })() : '';
  // The mountain's ground cloth: a vector twill (crisp at any print size), under the fibres.
  const texture = `<path d="${mountainD}" fill="url(#twill-${layout})"/>`;

  // ----- the band: ground, gaps, seams, present column, frame -----
  const hatches = g.visible.filter(d => d.status !== 'observed').map(d => {
    const x = X(d.date) - L.dayW / 2;
    return `<rect x="${f(x)}" y="0" width="${f(L.dayW)}" height="${f(bandH)}" fill="url(#gap-${layout})"/>`;
  }).join('');
  const seams = [], seamLabels = [];
  for (const d of g.visible) {
    const e = g.byDate.get(d.date);
    if (d.status !== 'observed' || !e.prev || e.prev.methodology_version === d.methodology_version) continue;
    const sx = X(d.date) - L.dayW / 2;
    let zz = `M${f(sx)} ${f(fr.y0 + 4)}`;
    for (let y = fr.y0 + 4, k = 0; y < bandH + 4; y += 5, k++) zz += `L${f(sx + (k % 2 ? 2 : -2))} ${f(y + 5)}`;
    seams.push(`<g class="seam" data-seam="${d.date}"><path d="${zz}" fill="none" stroke="${PAL.vermilion}" stroke-width="1.2"/></g>`);
    const [qx, qy] = toS(sx, fr.y0);
    seamLabels.push(`<text class="sm halo" x="${f(qx)}" y="${f(qy - 4)}" text-anchor="middle" style="fill:${PAL.vermilion};font-weight:600" transform="rotate(${f(-Math.atan(geo.s) * 180 / Math.PI)} ${f(qx)} ${f(qy - 4)})">${narrow ? 'method' : 'method change'}</text>`);
  }
  const presentCol = present ? `<rect x="${f(X(present.date) - L.dayW / 2)}" y="-3" width="${f(L.dayW)}" height="${f(bandH + 6)}" fill="${PAL.brass}" fill-opacity=".13"/>` : '';
  const frameRect = (inset, extra) => `<rect x="${f(fr.x0 + inset)}" y="${f(fr.y0 + inset)}" width="${f(fr.x1 - fr.x0 - 2 * inset)}" height="${f(fr.y1 - fr.y0 - 2 * inset)}" ${extra}/>`;
  const frame = frameRect(0, `fill="none" stroke="${PAL.navy}" stroke-width="${narrow ? 1.4 : 2}"`)
    + frameRect(narrow ? 2.2 : 3.2, `fill="none" stroke="${PAL.brass}" stroke-width="${narrow ? .7 : 1}" stroke-dasharray="${narrow ? '3 1.6' : '5 2.5'}"`);

  // Today's edge inside the band: a stitched end-knot for every model that has
  // no explorer on the ridge (its strand ends here; the standings name it).
  const withChar = new Set(asc.items.map(it => it.t.id));
  const today = standingToday(g);
  const ends = present ? today.filter(t => !withChar.has(t.id)).map(t => {
    const col = strandColor(t.id, t.provider), x = X(present.date) + L.dayW * 0.42, y = Y(t.rank), s = L.stitch;
    return `<g data-m="${W.strandKey(t.id)}" class="end"><path d="M${f(x)} ${f(y)}q${f(s * 1.2)} ${f(s * 0.4)} ${f(s * 1.5)} ${f(s * 1.9)}M${f(x)} ${f(y)}q${f(s * 1.5)} ${f(-s * 0.1)} ${f(s * 2.1)} ${f(s * 1.1)}" stroke="${col}" stroke-width="${f(L.strand * 0.4)}" fill="none"/>`
      + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 0.95)}" fill="${col}" stroke="${PAL.navy}" stroke-width="${f(s * 0.3)}"/><circle cx="${f(x - s * 0.25)}" cy="${f(y - s * 0.3)}" r="${f(s * 0.3)}" fill="#fff" fill-opacity=".5"/></g>`;
  }).join('') : '';

  // ----- labels outside the shear (upright or along the slope, never skewed) -----
  const ang = f(-Math.atan(geo.s) * 180 / Math.PI);
  const along = (x, y, cls, txt, anchor = 'start', extra = '') => `<text class="${cls}" x="${f(x)}" y="${f(y)}" text-anchor="${anchor}" transform="rotate(${ang} ${f(x)} ${f(y)})"${extra}>${txt}</text>`;
  const rankShow = (r) => r === 1 || r === rows || (narrow ? r % 10 === 0 : r <= 3 || r % 5 === 0);
  const rankLabels = Array.from({ length: rows }, (_, i) => i + 1).filter(rankShow).map(r => {
    const [x, y] = toS(lx0, Y(r));
    return `<text class="rk halo" x="${f(x - L.padL - 4)}" y="${f(y + L.font * 0.3)}" text-anchor="end">${r}</text>`;
  }).join('');
  const dateLabels = g.visible.filter(d => [1, 8, 15, 22].includes(+d.date.slice(8, 10))).map(d => {
    const [x, y] = toS(X(d.date), bandH + L.rowH * 1.85);
    return `<g class="sec" data-d="${d.date}">${along(x, y, 'dl', W.shortDate(d.date), 'middle')}</g>`;
  }).join('');
  const nObs = g.visible.filter(d => d.status === 'observed').length;
  const [bl0x, bl0y] = toS(fr.x0, fr.y0);
  const bandTitle = along(bl0x + 2, bl0y - (narrow ? 4 : 6), 'hd halo', `${demo ? 'DEMONSTRATION DATA · ' : ''}${narrow ? 'RANK BY DAY · 1 AT TOP' : `RANK HISTORY · ${nObs} OF ${g.visible.length} DAYS OBSERVED · RANK 1 AT TOP`}`, 'start', demo ? ` style="fill:${PAL.vermilion}"` : '');
  const relLabel = narrow ? '' : (() => { const [x, y] = toS(lx0 - 4, -L.rowH * 0.95); return `<text class="rk halo" x="${f(x - L.padL)}" y="${f(y + 3)}" text-anchor="end">releases</text>`; })();
  const pubLabel = narrow ? '' : (() => { const [x, y] = toS(lx0 - 4, bandH + L.rowH * 0.75); return `<text class="rk halo" x="${f(x - L.padL)}" y="${f(y + 3)}" text-anchor="end">published</text>`; })();

  // ----- the ascent: contours, scale, threads, footholds, explorers, tags -----
  const unit = isElo(obs) ? 'Elo' : 'pts';
  const flankX = (y) => apexX + (flankEnd[0] - apexX) * (y - apexY) / (flankEnd[1] - apexY);
  const contours = asc.ticks.map(t => {
    const x0 = xOnPolyline(ridge, t.y), x1 = flankX(t.y);
    return `<path d="M${f(x0)} ${f(t.y)}H${f(x1)}" stroke="${PAL.snow || '#f7f1e4'}" stroke-opacity=".55" stroke-width=".7" stroke-dasharray="1.5 3"/>`
      + `<text class="rk halo" x="${f(Math.min(x1 + 5 + L.font * 1.6, Wd - 3))}" y="${f(t.y + 3)}" text-anchor="end">${t.v ? `−${t.v}` : '0'}</text>`;
  }).join('');
  const scaleHead = present ? (() => {
    if (narrow) { const y0 = demo ? 88 : 62; return `<g class="ascent-head"><text class="hd halo" x="12" y="${y0}">TODAY · ${W.shortDate(present.date).toUpperCase()}</text><text class="sm halo" x="12" y="${f(y0 + L.font * 1.15)}">ridge height = ${unit} behind #1</text></g>`; }
    const x = apexX + 30, y = apexY - 50;
    return `<g class="ascent-head"><text class="hd halo" x="${f(x)}" y="${f(y)}">TODAY · ${W.shortDate(present.date).toUpperCase()}</text>`
      + `<text class="sm halo" x="${f(x)}" y="${f(y + L.font * 1.15)}">ridge height = ${unit} behind #1, its own scale</text></g>`;
  })() : '';
  // Threads: each explorer's strand leaves the band at its rank and climbs the
  // face just inside the ridge to the explorer's feet.
  const threads = present ? asc.items.map((it, i) => {
    const t = it.t, col = strandColor(t.id, t.provider), key = W.strandKey(t.id);
    const [sx, sy] = toS(X(present.date), Y(t.rank));
    const [ox, oy] = toS(fr.x1 + (narrow ? 4 : 8), Y(t.rank));
    // Follow the stepped ridge a fixed depth below its surface (under the
    // treads, never through a step's open air), then rise to the feet.
    const off = (narrow ? 7 : 11) + i * (narrow ? 3 : 5);
    const pts = [[sx, sy], [ox, oy]];
    const blend = narrow ? 30 : 60, end = it.x - it.footW * 0.25, stp = narrow ? 7 : 12;
    for (let x = ox + stp; x < end - stp * 0.5; x += stp) {
      const k = Math.max(0, 1 - (x - ox) / blend);
      pts.push([x, sky(x) + off + (oy - (sky(ox) + off)) * k * k]);
    }
    pts.push([end, it.y + off * 0.45], [it.x, it.y - 0.5]);
    const d = smooth(pts);
    return `<g data-m="${key}" class="thread"><path class="c" d="${d}"/><path class="y" d="${d}" stroke="${col}"/><path class="tw" d="${d}"/></g>`;
  }).join('') : '';
  const footholds = asc.footholds.map(fh => `<path d="M${f(fh.x0)} ${f(fh.y + 0.6)}H${f(fh.x1)}" stroke="${PAL.navy}" stroke-width="${narrow ? 1.2 : 1.6}"/><path d="M${f(fh.x0)} ${f(fh.y - 0.6)}H${f(fh.x1)}" stroke="#f7f1e4" stroke-width=".8" stroke-opacity=".8"/>`).join('');
  const charsSvg = asc.items.map(it => {
    const key = W.strandKey(it.t.id);
    const ix = it.x - it.fx * it.w, iy = it.y - it.sp.foot_y * it.h;
    const href = esc(asset(it.dir, it.key));
    const flip = it.mirrored ? ` transform="matrix(-1 0 0 1 ${f(2 * ix + it.w)} 0)"` : '';
    // Contact shadow (before the sprite): down and to the right, away from the light.
    const rx = 0.6 * it.footW, cx = it.x + 0.15 * it.footW;
    const shadow = `<ellipse cx="${f(cx)}" cy="${f(it.y + 1)}" rx="${f(rx)}" ry="${f(Math.max(0.8, 0.16 * rx))}" fill="${PAL.navy}" fill-opacity=".28" filter="url(#soft-${layout})"/>`
      + `<ellipse cx="${f(cx - 0.05 * it.footW)}" cy="${f(it.y + 0.4)}" rx="${f(rx * 0.5)}" ry="${f(Math.max(0.5, 0.1 * rx))}" fill="${PAL.navy}" fill-opacity=".4"/>`;
    return `<g data-m="${key}" class="char" data-pose="${it.pose}" data-explorer="${esc(it.ex.family)}">${shadow}<image href="${href}" x="${f(ix)}" y="${f(iy)}" width="${f(it.w)}" height="${f(it.h)}"${flip}/></g>`;
  }).join('');
  const tags = asc.items.map(it => {
    const key = W.strandKey(it.t.id), col = strandColor(it.t.id, it.t.provider), v = it.ex.variant;
    const tx = it.tagX, ty = it.tagY, th = asc.tagH, fs = L.font;
    const chestX = it.x - it.fx * it.w + it.w * 0.18, chestY = it.y - it.h * 0.6;
    const dashes = Array.from({ length: v.dashes }, (_, k) => `<path d="M${f(tx + fs * 0.55 + k * 3.4)} ${f(ty + th * 0.34)}h2" stroke="${PAL.navy}" stroke-width="1.1"/>`).join('');
    return `<g data-m="${key}" class="tag"><path d="M${f(tx + it.tagW)} ${f(ty + th / 2)}L${f(chestX)} ${f(chestY)}" stroke="${PAL.navy}" stroke-width=".6" stroke-dasharray="2 1.5" fill="none"/>`
      + `<rect x="${f(tx)}" y="${f(ty)}" width="${it.tagW}" height="${th}" rx="2.5" fill="${PAL.paper}" fill-opacity=".95" stroke="${col}" stroke-width="1.1"/>`
      + `<rect x="${f(tx + fs * 0.4)}" y="${f(ty + th * 0.34 - 2.2)}" width="${f(fs * 1.3)}" height="4.4" fill="${v.hex}" stroke="${PAL.navy}" stroke-width=".4"/>${dashes}`
      + `<text class="lbb" x="${f(tx + fs * 2)}" y="${f(ty + th * 0.4)}">${esc(it.line1)}</text>`
      + `<text class="sm" x="${f(tx + fs * 2)}" y="${f(ty + th * 0.8)}">${esc(it.line2)}</text></g>`;
  }).join('');

  // ----- headline, demo badge -----
  const rangeTxt = `${W.shortDate(g.start)} – ${W.shortDate(g.end)}, ${g.end.slice(0, 4)}`;
  const lead = today[0];
  const headline = lead ? `${lead.name} holds the summit` : 'The Living Tapestry';
  const title = narrow
    ? `<text class="tt" x="12" y="30">${esc(headline)}</text><text class="st" x="12" y="47">${esc(obs.board_label)} · ${rangeTxt}</text>`
    : `<text class="tt" x="${L.bandX - 24}" y="56">${esc(headline)}</text><text class="st" x="${L.bandX - 24}" y="80">${esc(obs.board_label)} · thirty days of rank, woven into the mountain · ${rangeTxt}</text>`;
  const demoBadge = demo ? (narrow
    ? `<g class="demo-badge"><rect x="12" y="56" width="236" height="17" rx="3" fill="${PAL.vermilion}"/><text class="demo" x="19" y="68">DEMONSTRATION DATA · not real rankings</text></g>`
    : `<g class="demo-badge"><rect x="${L.bandX - 24}" y="92" width="392" height="23" rx="3" fill="${PAL.vermilion}"/><text class="demo" x="${L.bandX - 14}" y="108">DEMONSTRATION DATA · fictional models, not real rankings</text></g>`) : '';

  // ----- print margin: date range, source, methodology, revision, art version -----
  let margin = '';
  if (L.kind === 'print') {
    const sources = [...new Set(g.visible.filter(d => d.source).map(d => d.source.name + (d.source.license ? ` (${d.source.license})` : '') + (d.source.url ? `, ${d.source.url}` : '')))];
    const meths = [];
    for (const d of g.visible.filter(x => x.status === 'observed')) {
      const last = meths[meths.length - 1];
      if (last && last.v === d.methodology_version) last.to = d.date; else meths.push({ v: d.methodology_version, from: d.date, to: d.date });
    }
    const my = artH + 30;
    const lines = [
      `${demo ? 'DEMONSTRATION DATA — fictional models, not real rankings. ' : ''}${obs.board_label}: ${W.longDate(g.start)} to ${W.longDate(g.end)} · ${nObs} of ${g.visible.length} days observed${obs.missing_days?.length ? ` · missing: ${g.visible.filter(d => d.status !== 'observed').map(d => d.date).join(', ')}` : ''}`,
      `Source: ${sources.join('; ') || 'none'} · Capability ranks as published by agentleaderboards.com; scores kept alongside in the observations file.`,
      `Methodology: ${meths.map(m => `${m.v} (${m.from} to ${m.to}) ${obs.methodologies?.[m.v]?.metric ?? ''}`).join(' | ')} · seams mark changes`,
      `Data revision ${obs.revision ?? 1}${(obs.corrections || []).length ? ` (${obs.corrections.length} correction${obs.corrections.length > 1 ? 's' : ''}, ringed in red)` : ''} · art ${ART_VERSION} · observations sha256 ${W.sha256(JSON.stringify(obsIn)).slice(0, 16)} · rendered by pipeline/weave.js`,
      'A rank crossing means the ordering changed; it does not automatically mean a statistically meaningful capability improvement. Height on the ridge is today only.',
    ];
    margin = `<g class="margin"><rect x="0" y="${f(artH)}" width="${Wd}" height="${f(Hd - artH)}" fill="${PAL.paper}"/>`
      + `<path d="M24 ${f(artH + 10)}H${Wd - 24}" stroke="${PAL.navy}" stroke-width="1"/>`
      + lines.map((t, i) => `<text class="${i ? 'sm' : 'lbb'}" x="24" y="${f(my + i * 15)}">${esc(t)}</text>`).join('')
      + legendSvg(g, 24, my + lines.length * 15 + 8, Wd - 40)
      + '</g>';
  }

  const dataAttrs = `data-layout="${layout}" data-epoch="${WEAVE_EPOCH}" data-dayw="${L.dayW}" data-rowh="${L.rowH}" data-start="${g.start}" data-end="${g.end}" data-rows="${rows}"`;
  const titleId = `wt-${layout}`;
  const pw = opts.printWidth || 4800;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="weave weave-${layout}" viewBox="0 0 ${Wd} ${Hd}"${L.kind === 'print' ? ` width="${pw}" height="${Math.round(pw * Hd / Wd)}"` : ''} role="img" aria-labelledby="${titleId}" ${dataAttrs}>
<title id="${titleId}">${demo ? 'Demonstration data. ' : ''}${esc(headline)}. Living tapestry of the ${esc(obs.board_label)} board, ${rangeTxt}: the mountain's face is woven from one strand per model, its height in the band its rank on each day; explorers on the ridge stand at today's points behind #1. The full standings follow as text.</title>
${STYLE(L)}
<defs>
<pattern id="warp-${layout}" patternUnits="userSpaceOnUse" width="${L.dayW}" height="${L.rowH}"><rect width="${L.dayW}" height="${L.rowH}" fill="${PAL.paper}"/><path d="M0 0V${L.rowH}" stroke="#e6dac2" stroke-width=".7"/><path d="M0 ${L.rowH}H${L.dayW}" stroke="#efe5d0" stroke-width=".5"/></pattern>
<pattern id="gap-${layout}" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect width="6" height="6" fill="#ece1c9"/><path d="M0 0V6" stroke="#b9a988" stroke-width="1.4"/></pattern>
<clipPath id="mclip-${layout}"><path d="${mountainD}"/></clipPath>
${raster ? `<pattern id="linen-${layout}" patternUnits="userSpaceOnUse" width="512" height="512"><image href="${esc(asset('scene', 'linen'))}" width="512" height="512"/></pattern>` : ''}
<linearGradient id="haze-${layout}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${PAL.ivory}" stop-opacity=".1"/><stop offset="1" stop-color="${PAL.ivory}" stop-opacity=".55"/></linearGradient>
<linearGradient id="flank-${layout}" gradientUnits="userSpaceOnUse" x1="${f(apexX - 30)}" y1="0" x2="${f(Wd)}" y2="0"><stop offset="0" stop-color="${PAL.navy}" stop-opacity="0"/><stop offset=".25" stop-color="${PAL.navy}" stop-opacity=".22"/><stop offset="1" stop-color="${PAL.navy}" stop-opacity=".34"/></linearGradient>
<linearGradient id="light-${layout}" gradientUnits="userSpaceOnUse" x1="${f(lx0)}" y1="${f(fr.y0)}" x2="${f(lx1)}" y2="${f(fr.y1)}"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="${PAL.navy}" stop-opacity=".06"/></linearGradient>
<pattern id="twill-${layout}" patternUnits="userSpaceOnUse" width="${narrow ? 4 : 5}" height="${narrow ? 4 : 5}" patternTransform="rotate(-24)"><path d="M0 ${narrow ? 1 : 1.2}h${narrow ? 2.4 : 3}M${narrow ? 2 : 2.5} ${narrow ? 3 : 3.7}h${narrow ? 2.4 : 3}" stroke="${PAL.navy}" stroke-opacity=".16" stroke-width="${narrow ? .6 : .8}"/><path d="M${narrow ? 0.6 : 0.8} ${narrow ? 0.3 : 0.4}h${narrow ? 1.6 : 2}M${narrow ? 2.6 : 3.3} ${narrow ? 2.3 : 2.9}h${narrow ? 1.6 : 2}" stroke="#f7f1e4" stroke-opacity=".14" stroke-width="${narrow ? .4 : .5}"/></pattern>
<linearGradient id="sun-${layout}" gradientUnits="userSpaceOnUse" x1="${f(Wd * 0.25)}" y1="${f(apexY)}" x2="${f(Wd * 0.75)}" y2="${f(artH)}"><stop offset="0" stop-color="#fff" stop-opacity=".24"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="${PAL.navy}" stop-opacity=".22"/></linearGradient>
<filter id="soft-${layout}" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="1.2"/></filter>
</defs>
<rect width="${Wd}" height="${Hd}" fill="${raster ? `url(#linen-${layout})` : PAL.ivory}"/>
<g class="deco" aria-hidden="true">
${far}
<path d="${mountainD}" fill="#8a9cc4"/>${texture}
<g clip-path="url(#mclip-${layout})">${fib}</g>
<path d="${mountainD}" fill="url(#sun-${layout})"/><path d="${mountainD}" fill="url(#flank-${layout})"/>
<path d="${ridgeLine}" fill="none" stroke="${PAL.navy}" stroke-width="${narrow ? 1.2 : 1.7}" stroke-linejoin="round"/>
<path d="${litLine}" fill="none" stroke="#f7f1e4" stroke-width="${narrow ? .7 : 1}" stroke-opacity=".9" transform="translate(0 ${narrow ? -1 : -1.4})"/>
${fg}
</g>
<g class="band" transform="${geo.matrix}">
${frameRect(0, `fill="url(#warp-${layout})"`)}${frameRect(0, `fill="url(#light-${layout})"`)}
${hatches}${presentCol}
<g class="rails">${layers.rails.join('')}</g>
<g clip-path="url(#band-${layout})">
<g class="strands">${layers.strands.join('\n')}</g>
<g class="crossings">${layers.crossings.join('')}</g>
<g class="stitches">${layers.stitches.join('\n')}</g>
</g>
<g class="ends">${ends}</g>
${seams.join('')}
<g class="axis" transform="translate(0 ${f(bandH + L.rowH * 0.9)})">${layers.axis.join('')}</g>
<g class="border" aria-hidden="true">${frame}</g>
<rect class="cursor" x="0" y="0" width="${L.dayW}" height="${L.rowH}" fill="none" stroke="${PAL.vermilion}" stroke-width="1.5" rx="2" visibility="hidden"/>
<clipPath id="band-${layout}"><rect x="${f(lx0)}" y="${f(-L.rowH * 0.5)}" width="${f(g.bandW)}" height="${f(bandH + L.rowH)}"/></clipPath>
</g>
<g class="labels">${rankLabels}${relLabel}${pubLabel}${dateLabels}${seamLabels.join('')}${bandTitle}</g>
<g class="present"><g aria-hidden="true">${contours}</g>${threads}${footholds}${charsSvg}${tags}${scaleHead}</g>
${title}${demoBadge}
${margin}
</svg>`;
  return { svg, meta: { sections, layout, start: g.start, end: g.end, rows, present: present?.date ?? null, ascent: asc, ridge, ridgeDrawn: [...ridgeDrawn, [geo.plateau[1], apexY]], footholds: asc.footholds, geo, standing: today, width: Wd, height: Hd } };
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
  const marks = ['entry stitch: first observation', 'dashed ring: back on the board', 'knot with tails: left the board', 'end knot: today, explorer still to come', '× crossing: order changed', 'hatched: no snapshot', 'red zigzag: method change', 'flower: release date', '▲ new source publication', 'red ring: corrected value', 'fibres, ranges, rocks: decorative'];
  for (const t of marks) {
    const w = t.length * 5.2 + 18;
    if (x + w > maxW) { x = x0; y += 15; }
    out += `<text class="sm" x="${f(x)}" y="${f(y)}">${esc(t)}</text>`;
    x += w;
  }
  return out;
}

// ---------- stage 4: accessible labels and exports ----------

const money = (v) => v == null ? "—" : v >= 1 ? `$${v.toFixed(2)}` : `$${(t => (t.split(".")[1] || "").length < 2 ? (+t).toFixed(2) : t)(String(+v.toPrecision(3)))}`;

/** HTML standings: the complete text equivalent of the picture, plus price and the week's move. */
function standingsHtml(g, opts = {}) {
  const today = standingToday(g);
  const unit = isElo(g.obs) ? 'Elo' : 'pts';
  const mult = isElo(g.obs) ? 1 : 100;
  const chars = loadCharacters(), man = loadManifest(chars?.sprite_dir || 'machines');
  const lead = today[0];
  const placed = new Set(), explorers = new Map();
  for (const t of today) {
    const ex = explorerFor(chars, t);
    if (ex && man[`${ex.family}-standing`] && !placed.has(ex.family) && placed.size < 3) { placed.add(ex.family); explorers.set(t.id, ex); }
  }
  // Interval bars on one shared scale: points behind the leader's score.
  const lo = Math.min(0, ...today.filter(t => t.ci_lower != null).map(t => (t.ci_lower - lead.score) * mult));
  const hi = Math.max(0, ...today.filter(t => t.ci_upper != null).map(t => (t.ci_upper - lead.score) * mult));
  const BW = 92, sx = (v) => 3 + (v - lo) / ((hi - lo) || 1) * (BW - 6);
  const leadBand = lead?.ci_lower != null ? `<rect x="${f(sx((lead.ci_lower - lead.score) * mult))}" y="0" width="${f(sx((lead.ci_upper - lead.score) * mult) - sx((lead.ci_lower - lead.score) * mult))}" height="12" fill="#c79a2e" fill-opacity=".18"/>` : '';
  const bar = (t) => {
    if (t.ci_lower == null || t.ci_upper == null) return '—';
    const a = sx((t.ci_lower - lead.score) * mult), b = sx((t.ci_upper - lead.score) * mult), c = sx((t.score - lead.score) * mult);
    return `<svg class="ci-bar" viewBox="0 0 ${BW} 12" width="${BW}" height="12" aria-hidden="true">${leadBand}<path d="M${f(a)} 6H${f(b)}M${f(a)} 3V9M${f(b)} 3V9" stroke="#1c2940" stroke-width="1.2" fill="none"/><circle cx="${f(c)}" cy="6" r="2" fill="${strandColor(t.id, t.provider)}" stroke="#1c2940" stroke-width=".6"/></svg>`;
  };
  const sw = (m) => { const st = providerStyle(m.provider), c = strandColor(m.id, m.provider); return `<svg class="sw" viewBox="0 0 22 10" width="22" height="10" aria-hidden="true"><path d="M0 5h22" stroke="${c}" stroke-width="3"/>${glyph(st.motif, 11, 5, 2.6, PAL.paper, c, 1.3)}</svg>`; };
  const ci = (v) => v == null ? '—' : ((v - lead.score) * mult).toFixed(1).replace('-', '−');
  const move = (t) => t.move == null ? (t.weekAgo ? '<span class="new">new</span>' : '—') : t.move > 0 ? `<span class="up">▲${t.move}</span>` : t.move < 0 ? `<span class="down">▼${-t.move}</span>` : '<span class="same">–</span>';
  const prices = opts.prices || {};
  const rows = today.map(t => {
    const ex = explorers.get(t.id);
    return `<tr data-m="${W.strandKey(t.id)}"><td class="n">${t.rank}</td><td><button type="button" class="trace" data-m="${W.strandKey(t.id)}" aria-label="Trace ${esc(t.name)} in the weave">${sw(t)}${esc(t.name)}</button><span class="prov">${esc(t.provider_name || t.provider)}${ex ? ` · ${esc(ex.name)}` : ''}</span></td>`
      + `<td class="n">${t.rank === 1 ? 'leads' : t.pts != null ? `−${fmtPts(t.pts)}` : '—'}${t.overlap ? '<span class="ov">intervals overlap</span>' : ''}</td>`
      + `<td class="ci">${bar(t)}<span class="cit">${ci(t.ci_lower)} to ${ci(t.ci_upper)}</span></td>`
      + `<td class="n">${money(prices[t.id])}</td><td class="n">${move(t)}</td></tr>`;
  }).join('');
  const visObs = g.visible.filter(d => d.status === 'observed');
  const presentIds = new Set(today.map(t => t.id));
  const gone = new Map();
  for (const d of visObs) for (const m of d.models) if (!presentIds.has(m.id)) gone.set(m.id, { m, date: d.date });
  const goneHtml = gone.size ? `<h3>Left the board in this window</h3><ul class="gone">${[...gone.values()].map(({ m, date }) =>
    `<li><button type="button" class="trace" data-m="${W.strandKey(m.id)}">${sw(m)}${esc(m.name)}</button> last observed ${date} at rank ${m.rank}</li>`).join('')}</ul>` : '';
  const wk = today[0]?.weekAgo;
  return `<table class="standings"><caption>Standings on ${g.present ? W.longDate(g.present.date) : '—'}${g.obs.demo ? ' (demonstration data)' : ''}. Behind #1 is in ${unit} (${isElo(g.obs) ? 'Elo points' : "Arena agent score × 100"}) and describes today only. The bar is each model's 95% interval on the same scale; the shaded column is the leader's. Overlapping intervals mean this data can't separate the two, not that they are equal.</caption>
<thead><tr><th>#</th><th>Model</th><th class="n">Behind #1</th><th>95% interval</th><th class="n" title="Blended price per million tokens (3 input : 1 output), from today's catalog">$/M</th><th class="n" title="Places gained since ${esc(wk || 'a week ago')}">Week</th></tr></thead><tbody>${rows}</tbody></table>
<p class="note">Three families have their explorers on the ridge so far: ${[...explorers.values()].map(e => esc(e.name)).join(', ') || 'none yet'}. Every other model is a strand that ends in a stitched knot at today's edge; their explorers are coming.${wk ? ` Week = places gained since ${esc(wk)}.` : ''}</p>${goneHtml}`;
}

function legendHtml(g) {
  const provs = [...new Set(g.observed.flatMap(d => d.models.map(m => m.provider)))].sort();
  const names = Object.fromEntries(g.observed.flatMap(d => d.models.map(m => [m.provider, m.provider_name || m.provider])));
  const items = provs.map(p => { const st = providerStyle(p); return `<li><svg viewBox="0 0 26 12" width="26" height="12" aria-hidden="true"><path d="M0 6h26" stroke="${st.color}" stroke-width="3"/>${glyph(st.motif, 13, 6, 3, PAL.paper, st.color, 1.4)}</svg>${esc(names[p])}</li>`; }).join('');
  return `<ul class="legend">${items}</ul>
<ul class="marks">
<li><b>The band</b> (stitched border) is the measured record: across is the date, down is the rank that day, 1 at the top. It is laid on the slope; every date column stays upright and its ranks evenly spaced</li>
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
<li><b>Thread up the ridge</b> a strand continuing from today's edge to its explorer, who stands at today's points behind #1 on the ridge's own scale</li>
<li><b>End knot</b> today's edge of a strand whose explorer is still to come</li>
<li>The fibres around the band, the far ranges, the rocks and the mountain's shape are decorative and carry no data.</li>
</ul>`;
}

const PAGE_CSS = `
:root{--ivory:#f2e8d5;--paper:#f7f0e1;--navy:#1c2940;--indigo:#3b4f86;--brass:#c79a2e;--verm:#d4442b;--ink:#2a2f3a;--muted:#6f6857}
*{box-sizing:border-box}body{margin:0;background:var(--ivory);color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,sans-serif}
a{color:var(--indigo)}header,main{max-width:1640px;margin:0 auto;padding:12px 20px}
h1{font:600 22px/1.2 Georgia,serif;color:var(--navy);margin:4px 0}h2{font:600 19px Georgia,serif;color:var(--navy);margin:26px 0 8px}h3{font:600 15px Georgia,serif;color:var(--navy);margin:14px 0 4px}
.lab{display:inline-block;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.demo-banner{background:var(--verm);color:#fff;font-weight:700;padding:10px 14px;border-radius:4px;margin:10px 0}
.grid{display:grid;gap:18px;grid-template-areas:"art" "side" "ctl"}
@media(min-width:1180px){.grid{grid-template-columns:minmax(0,1fr) 440px;grid-template-areas:"art side" "ctl side";align-items:start}}
.art{grid-area:art}.side{grid-area:side;overflow-x:auto}.ctl{grid-area:ctl}
figure{margin:0;position:relative}.weave{width:100%;height:auto;display:block;border-radius:4px;touch-action:manipulation}
.weave-narrow{display:none}@media(max-width:700px){.weave-wide{display:none}.weave-narrow{display:block}header,main{padding:8px 10px}}
.weave:focus{outline:3px solid var(--brass);outline-offset:2px}
.weave .sec,.weave [data-m]{transition:opacity .25s}
.weave.sel [data-m]{opacity:.13}.weave.sel .thread,.weave.sel .tag,.weave.sel .char,.weave.sel .end{opacity:.25}
.weave .later{opacity:0}.weave.replaying .present,.weave.replaying .ends{opacity:0}
.controls{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:4px 0}
button,.btn{font:inherit;background:var(--paper);border:1px solid var(--navy);color:var(--navy);border-radius:4px;padding:6px 12px;cursor:pointer;text-decoration:none}
button:focus-visible,.btn:focus-visible{outline:3px solid var(--brass);outline-offset:1px}
input[type=range]{width:220px}
#pop{position:absolute;z-index:5;max-width:340px;background:var(--paper);border:1.5px solid var(--navy);border-radius:6px;padding:10px 12px;box-shadow:0 6px 18px rgba(28,41,64,.25);font-size:13.5px}
#pop[hidden]{display:none}#pop h3{margin:0 0 4px;font:600 15px Georgia,serif;color:var(--navy)}#pop .x{position:absolute;right:6px;top:4px;border:0;background:none;font-size:18px;padding:0 4px}
#pop dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:6px 0}#pop dt{color:var(--muted)}#pop dd{margin:0}
#pop .note{color:var(--muted);font-size:12.5px;margin:6px 0 0}#pop .demo{color:var(--verm);font-weight:700}
table.standings{border-collapse:collapse;width:100%;font-size:13px;background:var(--paper)}
.standings caption{text-align:left;color:var(--muted);padding:4px 0 6px;font-size:12.5px;caption-side:top}
.standings th,.standings td{padding:3px 5px;border-bottom:1px solid #e3d6bb;text-align:left;vertical-align:middle}
.standings th{font-size:12px;color:var(--muted);font-weight:600}
.standings .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.standings td.ci{white-space:nowrap}.ci-bar{vertical-align:middle;margin-right:4px}.cit{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.standings tr.on{background:#f0dfb4}.trace{border:0;background:none;padding:0;color:var(--navy);font-weight:600;text-align:left}
.trace .sw{margin-right:6px;vertical-align:middle}.prov{display:block;color:var(--muted);font-size:11.5px}
.ov{display:block;color:var(--indigo);font-size:11px}.up{color:#2f7d4a}.down{color:var(--verm)}.same,.new{color:var(--muted)}
.note{font-size:12.5px;color:var(--muted)}
@media(max-width:700px){.cit{display:none}.standings{font-size:12.5px}}
ul.legend{display:flex;flex-wrap:wrap;gap:6px 16px;list-style:none;padding:0}ul.legend li{display:flex;gap:6px;align-items:center}
ul.marks{columns:2 340px;padding-left:18px}ul.gone{padding-left:18px}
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
// The band is laid on the slope by a shear; its own CTM maps a pointer back to band-local units.
function local(svg,ev){var b=svg.querySelector('g.band'),pt=svg.createSVGPoint();pt.x=ev.clientX;pt.y=ev.clientY;var p=pt.matrixTransform(b.getScreenCTM().inverse());return{x:p.x,y:p.y};}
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
  +'<dt>Score</dt><dd>'+fmt(m.score)+(c?' <b>(corrected, was '+fmt(c.from)+')</b>':'')+'</dd><dt>95% interval</dt><dd>'+fmt(m.ci_lower)+' to '+fmt(m.ci_upper)+'</dd>'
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

/** The lab page: pre-rendered default views (wide + narrow), standings beside (desktop) or right below (phone), legend, controls. */
function page(obs, opts = {}) {
  const wide = render(obs, 'wide', opts), narrow = render(obs, 'narrow', opts);
  const g = geometry(obs, LAYOUTS.wide, opts);
  const demo = !!obs.demo;
  const title = `Living tapestry, ${obs.board_label} (lab prototype)`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — Agent Leaderboards</title>
<meta name="robots" content="noindex,nofollow">
<meta name="description" content="Prototype: rank history woven into the mountain. Not linked from the site.">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${PAGE_CSS}</style><style id="wsel"></style>
</head><body>
<header><span class="lab">AgentLeaderboards lab · prototype · ${ART_VERSION} · data revision ${obs.revision ?? 1}</span>
<h1>The Living Tapestry · ${esc(obs.board_label)}</h1>
${demo ? `<div class="demo-banner" role="note">Demonstration data. These models and trajectories are fictional, generated by a seeded script so the design can be built before real history is exported from the server. Do not cite.</div>` : ''}
</header>
<main>
<div class="grid">
<figure class="art">
${wide.svg}
${narrow.svg}
<div id="pop" role="dialog" aria-label="Observation" hidden></div>
<figcaption class="sr">The mountain's face is the history band: each strand is one model and its height in the band is its rank on that day. Explorers on the ridge stand at today's points behind #1. Keyboard: focus the tapestry, then use the arrow keys to move between days and ranks, Escape to close.</figcaption>
</figure>
<div class="side">${standingsHtml(g, opts)}</div>
<div class="ctl">
<div class="controls" role="group" aria-label="Weave controls">
<button type="button" id="replay">Replay</button>
<label for="upto">Weave through</label><input type="range" id="upto" min="0" step="1" aria-describedby="upto-out"><output id="upto-out"></output>
<button type="button" id="clear">Clear selection</button>
<a class="btn" href="tapestry-print${opts.suffix || ''}.svg" download>Print SVG (4800 px)</a>
</div>
<p class="note">Select a stitch to see the exact observation and its source; select a name or an explorer to trace its strand from the past to today.</p>
</div>
</div>
<div id="live" class="sr" aria-live="polite"></div>
<h2>How to read it</h2>
${legendHtml(g)}
<h2>What it does and does not say</h2>
<p>The band uses rank, the order the site published on each day; the exact scores and 95% intervals are kept alongside and shown when you select a stitch. A rank crossing means the ordering changed; it does not automatically mean a statistically meaningful capability improvement. Distance behind the leader is used only for today's ridge, which has its own scale: the leader always reads 0, so it can't show progress over time. Days without a snapshot are left as gaps. New models start at their first observation; no earlier path is invented. Corrections arrive as new data revisions that keep the replaced value, so a printed revision can always be rebuilt.</p>
<p class="lab">Observations: ${esc(obs.range?.from)} to ${esc(obs.range?.to)} · ${obs.observed_days} observed days · exported ${esc(obs.exported_at)} by ${esc(obs.exporter?.script)}${demo ? ' · DEMONSTRATION DATA' : ''}</p>
</main>
<script>${PAGE_JS(opts.dataUrl || 'weave-agentic-observations.json')}</script>
</body></html>
`;
}

/** Print export: every day in the file, vector threads, sprites embedded (2x where drawn) so the file stands alone. */
function printSvg(obs, opts = {}) {
  const embed = (dir, key) => {
    for (const name of [`${key}@2x.webp`, `${key}.webp`]) {
      const file = path.join(ROOT, 'art', dir, name);
      if (fs.existsSync(file)) return `data:image/webp;base64,${fs.readFileSync(file).toString('base64')}`;
    }
    return `/art/${dir}/${key}.webp`;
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

/** Today's blended price per million tokens by model id, from the built board (data/leaderboard.json). */
function pricesFor(root, board) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(root, 'data', 'leaderboard.json'), 'utf8'));
    return Object.fromEntries((d.routes?.[board]?.models || []).filter(m => m.price?.blended_per_mtok != null).map(m => [m.id, m.price.blended_per_mtok]));
  } catch { return {}; }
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
    write(`lab/${dataName}`, JSON.stringify(W.canonicalMethods(obs)));
    write(`lab/tapestry${suffix}.html`, page(obs, { asset: artUrl, dataUrl: dataName, suffix, prices: pricesFor(root, board) }));
    write(`lab/tapestry-print${suffix}.svg`, printSvg(obs));
    built.push({ board, demo: !!obs.demo, file });
  }
  return built;
}

module.exports = { render, page, printSvg, buildWeave, geometry, daySection, standingToday, placeAscent, frameGeo, explorerFor, poseFor, VARIANT_HEX, distToPolyline, xOnPolyline, LAYOUTS, ART_VERSION, WEAVE_EPOCH, providerStyle, strandColor };
