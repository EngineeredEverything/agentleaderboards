// Ranking-driven hero: "The Ascent".
//
// An editorial expedition poster that is also an exact chart. Each model on a
// task board is a climber on one mountain face; its altitude is its gap to the
// leader: on Elo boards its head-to-head win chance against the leader
// (contours every 5%), on agent boards its Arena agent score points behind the
// leader (contours every 10 points; see standing.js). A
// headline written from the data answers the five questions a visitor brings:
// who leads, who is gaining, how far behind second place is, who made the
// biggest move, and when it was measured.
//
// Characters: each company's climbers share a jacket colour and a helmet
// silhouette, chosen to evoke the company. They are original drawings: no
// logos, wordmarks, symbols or copies of anyone's mascot; names appear only as
// plain text, exactly as in the tables.
//
// Every climber and every standings row links to the model's own page; on the
// homepage a click opens a details panel instead (see models.js).
//
// Pure generation from the canonical data object, rebuilt by the daily build,
// so the picture can never disagree with the numbers.
//
//   heroInline(d, task)      SVG scenes + text equivalent for the homepage
//   heroData(d, task)        the same headline, answers and standings as JSON
//   buildHeroFiles(d, write) standalone /hero/<task>.svg for every board

const { esc, modelSlug } = require('./templates');
const standing = require('./standing');

// ---------- company characters (original; no marks) ----------

const CHARACTERS = {
  Anthropic: { jacket: '#b5532f', pack: '#7a3b24', helmet: 'dome', cast: 'cartographer' },
  OpenAI: { jacket: '#6c7682', pack: '#22303f', helmet: 'visor', cast: 'guide' },
  Google: { jacket: '#2f5fa8', pack: '#1d3d73', helmet: 'round', cast: 'surveyor' },
  xAI: { jacket: '#3a3d44', pack: '#1c2940', helmet: 'peak', cast: 'stargazer' },
  DeepSeek: { jacket: '#1f6f73', pack: '#124447', helmet: 'crest', cast: 'prospector' },
  'Qwen (Alibaba)': { jacket: '#6e4a9e', pack: '#3f2c66', helmet: 'crest', cast: 'outfitter' },
  'Moonshot AI': { jacket: '#23305e', pack: '#d8cdb8', helmet: 'flat', cast: 'night-climber' },
  Meta: { jacket: '#2a6fd6', pack: '#0b3f86', helmet: 'flat' },
  Mistral: { jacket: '#6fa3c7', pack: '#3d6a8a', helmet: 'flat', cast: 'wind-runner' },
  'Z.ai (Zhipu)': { jacket: '#2f8f6a', pack: '#1b5a42', helmet: 'visor', cast: 'engineer' },
  MiniMax: { jacket: '#c98a1c', pack: '#7a520c', helmet: 'peak', cast: 'fast-packer' },
  Cohere: { jacket: '#5d7a3a', pack: '#36481f', helmet: 'dome', cast: 'belayer' },
  'Nous Research': { jacket: '#8a5cc2', pack: '#4a2a73', helmet: 'round' },
};
const DEFAULT_CHAR = { jacket: '#9c9282', pack: '#3d434b', helmet: 'dome', cast: 'scout' };
const charFor = p => CHARACTERS[p] || DEFAULT_CHAR;

// Woven Atlas cutouts (art/climbers/<cast>-<pose>.png), from the character bible.
// The manifest gives each sprite's pixel size and where its feet are; without it
// the hero falls back to the drawn climbers below.
const SPRITES = (() => {
  try { return JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'art', 'climbers', 'manifest.json'), 'utf8')); } catch { return null; }
})();
const SPRITE_H = 74; // scene units for a 240 px sprite (a standing figure), before the layout scale

/** Pose from the week's movement: new leader celebrates, a 2+ place gain scrambles. */
function poseFor(c, i) {
  if (i === 0 && c.oldRank != null && c.oldRank !== 1) return 'celebrating';
  if (c.move >= 2) return 'scrambling';
  return 'climbing';
}

function spriteFor(c, i) {
  if (!SPRITES) return null;
  const cast = charFor(c.provider).cast || DEFAULT_CHAR.cast;
  for (const pose of [poseFor(c, i), 'climbing']) {
    const key = `${cast}-${pose}`;
    if (SPRITES[key]) return { key, ...SPRITES[key] };
  }
  return null;
}

/** Last week's pose for the ghost: always climbing. */
function ghostSprite(c) {
  const key = `${charFor(c.provider).cast || DEFAULT_CHAR.cast}-climbing`;
  return SPRITES && SPRITES[key] ? { key, ...SPRITES[key] } : null;
}

// Content hash of each art file, appended as ?v= so /art/ can be cached as
// immutable: a redrawn sprite or layer gets a new URL the day it ships. Missing
// files get no version (the URL still works, it just isn't cache-busted).
const ART_V = {};
function artVersion(dir, key) {
  const k = `${dir}/${key}`;
  if (!(k in ART_V)) {
    try {
      const buf = require('fs').readFileSync(require('path').join(__dirname, '..', 'art', dir, `${key}.webp`));
      ART_V[k] = require('crypto').createHash('sha256').update(buf).digest('hex').slice(0, 10);
    } catch { ART_V[k] = null; }
  }
  return ART_V[k];
}
const artHref = (dir, key) => { const v = artVersion(dir, key); return `/art/${dir}/${key}.webp${v ? `?v=${v}` : ''}`; };

function spriteImage(sp, extra = '') {
  const h = SPRITE_H * sp.h / 240, w = h * sp.w / sp.h;
  return `<image href="${artHref('climbers', sp.key)}" x="${f1(-sp.foot_x * w)}" y="${f1(-h)}" width="${f1(w)}" height="${f1(h)}" preserveAspectRatio="xMidYMax meet" decoding="async"${extra}/>`;
}

// Woven Atlas scene layers (art/scene/<layer>.webp, made by art/build_scene.py):
// painted backgrounds and textures that the SVG clips and places, while
// everything that carries data (contours, climbers, interval bars, badges, text) stays
// live SVG. Both inline layouts use the same URLs, so the hidden one costs no
// extra download. Without a complete manifest the hero draws its vector scene.
const SCENE = (() => {
  try {
    const m = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'art', 'scene', 'manifest.json'), 'utf8'));
    const need = ['linen', 'far-ranges', 'mountain', 'summit', 'flag', 'foreground', 'ledge-1'];
    if (!need.every(k => m[k])) return null;
    m.ledges = Object.keys(m).filter(k => /^ledge-\d+$/.test(k)).sort();
    return m;
  } catch { return null; }
})();

/** One scene layer as an <image>; (x, y) is where its anchor goes, w its width in scene units. */
function layer(key, x, y, w, extra = '') {
  const m = SCENE[key], h = w * m.h / m.w;
  return `<image href="${artHref('scene', key)}" x="${f1(x - (m.ax || 0) * w)}" y="${f1(y - (m.ay || 0) * h)}" width="${f1(w)}" height="${f1(h)}" decoding="async"${extra}/>`;
}

/** Height of the summit art's top surface at a given x, as a fraction of its height. */
function summitSurface(fx) {
  const s = SCENE.summit.surface;
  if (!s || !s.length) return 0;
  const t = Math.max(0, Math.min(1, fx)) * (s.length - 1), i = Math.floor(t), k = t - i;
  return s[i] + ((s[Math.min(i + 1, s.length - 1)] ?? s[i]) - s[i]) * k;
}

// ---------- poster palette (fixed: it reads as a printed poster in both themes) ----------

// Text colours meet WCAG AA (4.5:1) on paper: muted 6.0:1 (4.8:1 on the far
// range behind the altitude ticks), up 5.3:1, vermilionInk 5.0:1 (also paper
// numerals on the leader's badge). Bright vermilion stays for the flag, trails
// and the focus ring (3.7:1 on paper, 3.2:1 on navy: enough for non-text).
const P = {
  paper: '#f2e8d5', navy: '#1c2940', navy2: '#2a3a58', glacier2: '#c4d3df',
  snow: '#f7f1e4', vermilion: '#d4442b', vermilionInk: '#b3371f', ochre: '#c18b25', brass: '#c79a2e', twist: '#8a5a14', ink: '#1c2940', muted: '#4f5666', rule: '#cdbf9f', up: '#276b3f',
};
const SERIF = `'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif`;
const SANS = `system-ui,-apple-system,'Segoe UI',Roboto,sans-serif`;
const MONO = `ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`;

const STYLE = `
.ah-serif{font-family:${SERIF};fill:${P.ink}}
.ah-sans{font-family:${SANS};fill:${P.ink}}
.ah-mono{font-family:${MONO};fill:${P.ink};font-variant-numeric:tabular-nums}
.ah-muted{fill:${P.muted}}
.ah-kick{font-family:${SANS};fill:${P.vermilionInk};font-weight:700;letter-spacing:.16em}
.ah-rule{stroke:${P.rule};stroke-width:1}
.ah-contour{stroke:${P.snow};stroke-opacity:.22;stroke-width:1;fill:none}
.ah-contour-st{stroke:${P.navy};stroke-opacity:.5;stroke-width:1.2;stroke-dasharray:6 2.5;fill:none}
.ah-guide{stroke:${P.navy};stroke-opacity:.35;stroke-width:1;stroke-dasharray:1 4;fill:none}
.ah-ridge{stroke:${P.navy};stroke-width:2;fill:none;stroke-linecap:round}
.ah-ridge-hi{stroke:${P.snow};stroke-width:1;fill:none;stroke-linecap:round}
.ah-ink{stroke:${P.ink};stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;fill:none}
.ah-halo{stroke:${P.paper};stroke-width:5;stroke-linecap:round;stroke-linejoin:round;fill:none}
.ah-ci-h{fill:none;stroke:${P.paper};stroke-width:3.4;stroke-linecap:round;opacity:.45}
.ah-ci{fill:none;stroke:${P.brass};stroke-width:1.5;stroke-linecap:round;opacity:.9}
.ah-ci-st{stroke-dasharray:3 2}
.ah-trail{fill:none;stroke:${P.vermilion};stroke-width:1.6;stroke-dasharray:4 3;stroke-linecap:round;opacity:.9}
.ah-cross{fill:none;stroke:${P.vermilion};stroke-width:1.4;stroke-linecap:round}
.ah-ghost{fill:none;stroke:${P.snow};stroke-width:1.3;stroke-dasharray:2 2;opacity:.75}
a.ah-hit{cursor:pointer}a.ah-hit:focus{outline:none}a.ah-hit:hover .ah-focus{stroke:${P.vermilion};stroke-width:2.5}a.ah-hit:focus-visible .ah-focus{stroke:${P.vermilion};stroke-width:2.5}
.ah-focus{fill:none;stroke:transparent;pointer-events:all}`;

// ---------- helpers ----------

const f1 = n => (Math.round(n * 10) / 10).toString();
const clip = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
const usdShort = n => n == null ? '—' : n >= 10 ? `$${Math.round(n)}` : n >= 1 ? `$${n.toFixed(1).replace(/\.0$/, '')}` : `$${n.toFixed(2)}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = iso => { const t = String(iso || '').slice(0, 10).split('-'); return t.length === 3 ? `${MONTHS[+t[1] - 1]} ${+t[2]}` : String(iso || '—'); };
const href = (c, abs) => `${abs ? 'https://agentleaderboards.com' : ''}/model/${modelSlug(c.id)}.html`;

/** Wraps to at most `max` characters a line, balancing lines so none is a lone word. */
function balanced(text, max) {
  let best = wrapWords(text, max);
  for (let m = max - 1; m >= Math.floor(max * 0.6); m--) {
    const t = wrapWords(text, m);
    if (t.length > best.length) break;
    const spread = a => Math.max(...a.map(l => l.length)) - Math.min(...a.map(l => l.length));
    if (spread(t) < spread(best)) best = t;
  }
  return best;
}

function wrapWords(text, max) {
  const lines = []; let cur = '';
  for (const w of text.split(' ')) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

function helmet(kind, jacket) {
  switch (kind) {
    case 'visor': return `<path d="M-6.5,-37 A6.5,6.5 0 0 1 6.5,-37 L6.5,-35 L-6.5,-35 Z" fill="${jacket}"/><rect x="-1" y="-36" width="7.5" height="3.2" rx="1.4" fill="${P.navy}"/>`;
    case 'flat': return `<rect x="-6.8" y="-42" width="13.6" height="6" rx="1.5" fill="${jacket}"/><rect x="-1" y="-37" width="9" height="2" rx="1" fill="${jacket}"/>`;
    case 'crest': return `<path d="M-6.5,-36 A6.5,6.5 0 0 1 6.5,-36 Z" fill="${jacket}"/><path d="M-2,-42.5 L3,-45 L2,-40.5 Z" fill="${jacket}"/>`;
    case 'peak': return `<path d="M-6.5,-35.5 L0,-45 L6.5,-35.5 Z" fill="${jacket}"/>`;
    case 'round': return `<circle cx="0" cy="-36" r="7.4" fill="none" stroke="${jacket}" stroke-width="2.6"/>`;
    default: return `<path d="M-6.5,-36 A6.5,6.5 0 0 1 6.5,-36 Z" fill="${jacket}"/><rect x="2" y="-37" width="6" height="1.8" rx=".9" fill="${jacket}"/>`;
  }
}

/** One original climber leaning into the slope, facing up-right. Feet at (0,0). */
function climber(ch) {
  const legs = 'M-2,-12 L-6,-1 L-3,0 M2,-12 L5,-5 L9,-4 M3,-24 L10,-17 M10,-25 L12,0';
  return `<path class="ah-halo" d="${legs}"/><path class="ah-ink" d="${legs}"/>
<rect x="-10.5" y="-29" width="7" height="13" rx="2.5" fill="${ch.pack}" stroke="${P.paper}" stroke-width="1.2" transform="rotate(-10 -7 -22)"/>
<rect x="-5.5" y="-30" width="11" height="19" rx="5" fill="${ch.jacket}" stroke="${P.paper}" stroke-width="1.2" transform="rotate(-10 0 -20)"/>
<circle cx="1" cy="-35" r="5.2" fill="#f1d3b3" stroke="${P.paper}" stroke-width="1"/>
<g transform="translate(1,0)">${helmet(ch.helmet, ch.jacket)}</g>`;
}

function ghostFigure() {
  return `<g class="ah-ghost"><rect x="-5.5" y="-30" width="11" height="19" rx="5" transform="rotate(-10 0 -20)"/><circle cx="1" cy="-35" r="5.2"/><path d="M-2,-12 L-6,-1 M2,-12 L5,-5"/></g>`;
}

/** Rank badge: an embroidered roundel (navy, or vermilion with a brass rim for #1). */
function badge(x, y, n, r) {
  const fill = n === 1 ? P.vermilionInk : P.navy, rim = n === 1 ? P.brass : P.paper;
  return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${fill}" stroke="${rim}" stroke-width="1.5"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r - 2.6)}" fill="none" stroke="${P.paper}" stroke-width=".8" stroke-dasharray="1.5 1.5"/><text x="${f1(x)}" y="${f1(y + r * 0.38)}" font-size="${f1(r * 1.05)}" font-weight="700" text-anchor="middle" fill="${P.paper}" font-family="${MONO}">${n}</text>`;
}

// ---------- the five answers, worked out from the data ----------

/**
 * Deterministic headline and facts. Only verified changes are reported: with
 * no snapshot a week old, nothing is said about movement.
 */
// Score points in the board's own units. Elo boards: Elo points. Agent boards
// publish Arena's agent score (an effect vs the average model, 0 = average, can
// be negative), so a share of the leader's score is not a strength; we report
// differences only, x100 (one decimal) so they read as points.
const isEloBoard = (r) => standing.isElo(r);
const pts = (r, diff) => isEloBoard(r) ? Math.round(diff) : Math.round(diff * 1000) / 10;
const winVsLeader = (s, lead) => 1 / (1 + Math.pow(10, (lead - s) / 400));

function story(list, r, prev, d) {
  const lead = list[0], second = list[1];
  const gap = second ? pts(r, lead.score - second.score) : null;
  // A gap that rounds to 0 is stated as under the display precision, never as 0.
  const gapWords = gap === 0 ? `less than ${isEloBoard(r) ? '1 point' : '0.1 points'}` : `${gap} points`;
  const behind = (c) => isEloBoard(r)
    ? `would win about ${Math.round(winVsLeader(c.score, lead.score) * 100)}% of head-to-head votes against ${lead.name}`
    : `is ${pts(r, lead.score - c.score)} points behind ${lead.name} on Arena's agent score`;
  // Overlapping 95% intervals: the gap is within the measurement uncertainty.
  // That is not proof the two are equal, so it is never called a tie.
  const overlap = !!(second && second.ciUpper != null && lead.ciLower != null && second.ciUpper >= lead.ciLower);
  const hasHist = !!prev;
  const oldLeader = prev?.models?.[0] || null;
  const mover = list.filter(c => c.move > 0).sort((a, b) => b.move - a.move || a.rank - b.rank)[0] || null;
  const gainer = hasHist ? list.filter(c => c.oldScore != null && pts(r, c.score - c.oldScore) >= 1).sort((a, b) => (b.score - b.oldScore) - (a.score - a.oldScore))[0] || null : null;
  const newcomer = list.slice(0, 5).find(c => c.isNew);
  const label = r.label.toLowerCase();
  let headline, deck;
  if (hasHist && oldLeader && oldLeader.id !== lead.id) {
    headline = `A new leader: ${lead.name} takes the summit.`;
    deck = `${lead.name} now leads ${label}, displacing ${oldLeader.name} since last week.`;
  } else if (mover && mover.move >= 2) {
    headline = `${mover.name} climbs ${mover.move} places.`;
    deck = `Now #${mover.rank} for ${label}. It ${behind(mover)}.`;
  } else if (newcomer && newcomer !== lead) {
    headline = `${newcomer.name} arrives near the top.`;
    deck = `Released in the last three weeks, it already ranks #${newcomer.rank} for ${label}.`;
  } else if (overlap) {
    headline = `${lead.name} leads, but ${second.name}'s interval overlaps.`;
    deck = `${second.name} is ${gapWords} behind${isEloBoard(r) ? ' in Elo' : ''} for ${label}. Their 95% intervals overlap, so this data can't separate them.`;
  } else {
    headline = `${lead.name} holds the summit.`;
    deck = second ? `It leads ${label}; ${second.name} is ${gapWords} behind${isEloBoard(r) ? ' in Elo' : ''}.` : `It leads ${label}.`;
  }
  return {
    headline, deck,
    facts: [
      ['LEADER', lead.name],
      ['GAP TO 2ND', second ? (overlap ? `${gap === 0 ? (isEloBoard(r) ? '<1' : '<0.1') : gap} pts, intervals overlap` : `${gap} pts to ${second.name}`) : '—'],
      ['GAINING', gainer ? `${gainer.name} +${pts(r, gainer.score - gainer.oldScore)} pts this week` : (hasHist ? 'No gains this week' : 'Tracking starts soon')],
      ['BIGGEST MOVE', mover ? `${mover.name} ▲${mover.move}` : (hasHist ? 'No rank changes' : 'Tracking starts soon')],
      ['MEASURED', `Arena data ${shortDate(r.capability_metric.published)}, built ${shortDate(d.generated_at)}`],
    ],
  };
}

// ---------- the scene ----------

const WIDE = { w: 1200, h: 660, n: 10, yTop: 196, yBot: 520, xBase: 120, xSummit: 590, scale: 1.05, listX: 820, listW: 356, rowH: 36, listTop: 150 };
const NARROW = { w: 600, n: 6, yTop: 250, yBot: 500, xBase: 92, xSummit: 430, scale: 1.25 };

function axisFloor(list) {
  const min = Math.min(...list.map(c => c.strength));
  return Math.max(0, Math.min(90, Math.floor((min - 3) / 10) * 10));
}

// Contour labels. Altitude 100 is the leader. Elo: altitude = 2 x win chance,
// so label the win chance. Agent: altitude = 100 - points behind the leader.
const tickLabel = (r, p) => standing.isElo(r) ? `${p / 2}%` : (p >= 100 ? 'lead' : `−${100 - p}`);

function scene(list, L, uid, H, opts) {
  const floor = axisFloor(list);
  const wide = L.w === 1200;
  const yOf = st => L.yBot - (Math.max(floor, Math.min(100, st)) - floor) / (100 - floor) * (L.yBot - L.yTop);
  const xOf = y => L.xBase + (L.yBot - y) / (L.yBot - L.yTop) * (L.xSummit - L.xBase);
  const slope = (L.xSummit - L.xBase) / (L.yBot - L.yTop);

  const useSprites = !opts.standalone && !!SPRITES;
  // The painted Woven Atlas layers, inline only: the standalone /hero/*.svg
  // files stay self-contained vector drawings.
  const art = !opts.standalone && !!SCENE;
  // Climbers at nearly the same altitude step sideways: right across the face
  // first, then (once the next step would leave the scene) left of the slope.
  const spots = [];
  const xMax = wide ? L.listX - 54 : L.w - 34;
  list.forEach((c, i) => {
    const y = i === 0 ? L.yTop : yOf(c.strength);
    const x0 = i === 0 ? L.xSummit : xOf(y) + 5 * L.scale;
    const gap = (useSprites ? 40 : 24) * L.scale, tall = (useSprites ? 66 : 44) * L.scale;
    const free = x => !spots.some(p => Math.abs(p.y - y) < tall && Math.abs(p.x - x) < gap);
    let x = x0;
    for (let k = 1; !free(x) && x0 + k * gap <= xMax; k++) x = x0 + k * gap;
    for (let k = 1; !free(x) && k < 12; k++) x = x0 - k * gap;
    spots.push({ x, y });
  });

  const peakX = L.xSummit + 4, peakY = L.yTop - 2;
  const sceneBottom = wide ? H - 110 : L.yBot + 60;
  const ext = 90, baseX = L.xBase - ext * slope, baseY = L.yBot + ext;
  const edgeR = wide ? L.listX - 30 : L.w;
  const rightFlank = `L${peakX + 46},${peakY + 40} L${peakX + 70},${peakY + 34} L${peakX + 120},${peakY + 110} L${Math.min(edgeR, peakX + 190)},${peakY + 150} L${edgeR},${peakY + 210} L${edgeR},${sceneBottom}`;
  const mountain = `M0,${sceneBottom} L0,${f1(Math.min(baseY + 10, sceneBottom))} L${f1(baseX)},${f1(baseY)} L${peakX},${peakY} ${rightFlank} Z`;

  // Contours: straight, level couched thread on the painted face (its own
  // stitch lines curve), snow-coloured lines on the vector face.
  const contours = [], ticks = [];
  for (let p = floor; p <= 100; p += 10) {
    const y = yOf(p);
    contours.push(`<line class="${art ? 'ah-contour-st' : 'ah-contour'}" x1="0" x2="${L.w}" y1="${f1(y)}" y2="${f1(y)}"/>`);
    ticks.push(`<text class="ah-mono" x="24" y="${f1(y + 4)}" font-size="${wide ? 11 : 13}">${tickLabel(opts.route, p)}</text><line class="ah-guide" x1="${wide ? 66 : 68}" x2="${f1(xOf(y) - 4)}" y1="${f1(y)}" y2="${f1(y)}"/>`);
  }
  // Altitude gauge: a linen-shade ribbon with running-stitch edges behind the labels.
  const gTop = yOf(100) - 14, gBot = yOf(floor) + 12;
  const gauge = `<rect x="14" y="${f1(gTop)}" width="48" height="${f1(gBot - gTop)}" fill="${P.rule}" fill-opacity=".85"/><path d="M14,${f1(gTop)} V${f1(gBot)} M62,${f1(gTop)} V${f1(gBot)}" stroke="${P.navy}" stroke-width="1" stroke-dasharray="3 2" fill="none"/>`;

  // Uncertainty, shown directly: a stitched bar beside each climber spans its
  // 95% interval on the same altitude scale as the climber (yOf without the
  // clamp), with short caps at the ends. Where it would run off the scene it
  // stops at the edge with no cap. No interval published: no bar.
  const yRaw = st => L.yBot - (st - floor) / (100 - floor) * (L.yBot - L.yTop);
  const yMin = L.yTop - (wide ? 60 : 70), yMax = L.yBot + (wide ? 40 : 30);
  const whiskers = list.map((c, i) => {
    if (c.strengthLo == null || c.strengthHi == null) return '';
    const s = spots[i], x = s.x - 15 * L.scale, cap = 3 * L.scale;
    const hiRaw = yRaw(c.strengthHi), loRaw = yRaw(c.strengthLo);
    const y1 = Math.max(yMin, hiRaw), y2 = Math.min(yMax, loRaw);
    if (!(y2 > y1)) return '';
    const caps = (hiRaw >= yMin ? ` M${f1(x - cap)},${f1(y1)} H${f1(x + cap)}` : '') + (loRaw <= yMax ? ` M${f1(x - cap)},${f1(y2)} H${f1(x + cap)}` : '');
    const mid = ` M${f1(x - cap * 0.6)},${f1(s.y)} H${f1(x + cap * 0.6)}`;
    const bar = `M${f1(x)},${f1(y1)} V${f1(y2)}`;
    return `<path class="ah-ci-h" d="${bar}${caps}"/><path class="ah-ci ah-ci-st" d="${bar}"/><path class="ah-ci" d="${caps}${mid}"/>`;
  });

  // Ghost at last week's altitude, with a stitched trail to today's position:
  // the climber's own sprite faded to sepia when there is one, else an outline.
  const ghosts = list.map((c, i) => {
    if (c.oldStrength == null || Math.abs(c.oldStrength - c.strength) < 3) return '';
    const y = yOf(c.oldStrength), x = xOf(y) - 20 * L.scale;
    const sp = useSprites ? ghostSprite(c) : null;
    const k = 3 * L.scale;
    const cross = `<path class="ah-cross" d="M${f1(x - k)},${f1(y - k + 2)} L${f1(x + k)},${f1(y + k + 2)} M${f1(x + k)},${f1(y - k + 2)} L${f1(x - k)},${f1(y + k + 2)}"/>`;
    const fig = sp ? `<g opacity=".3" filter="url(#${uid}-sepia)">${spriteImage(sp)}</g>` : ghostFigure();
    return `<path class="ah-trail" d="M${f1(x)},${f1(y - 4)} L${f1(spots[i].x - 6)},${f1(spots[i].y - 4)}"/>${cross}<g transform="translate(${f1(x)},${f1(y)}) scale(${L.scale})">${fig}</g>`;
  }).join('');

  // Rank badges go in one layer above every climber, so a neighbour never hides one.
  const badges = [];
  const figures = list.map((c, i) => {
    const s = spots[i];
    const sp = useSprites ? spriteFor(c, i) : null;
    const sh = sp ? SPRITE_H * sp.h / 240 : 0;
    // Wide: a tall leader pose (arms raised) is scaled down just enough to stay
    // under the deck line (y 112).
    const sc = wide && i === 0 && sp ? Math.min(1, (L.yTop - 120) / (sh * L.scale)) * L.scale : L.scale;
    const body = sp ? `${spriteImage(sp, art ? ` filter="url(#${uid}-appl)"` : '')}<rect class="ah-focus" x="-22" y="${f1(-sh - 4)}" width="44" height="${f1(sh + 8)}" rx="6"/>`
      : `${climber(charFor(c.provider))}<rect class="ah-focus" x="-14" y="-66" width="30" height="70" rx="6"/>`;
    const top = sp ? sh + 8 : 56;
    // Inline, every climber repeats a standings row that is already a link, so
    // climbers stay clickable but leave the tab order and the accessibility tree:
    // keyboard and screen-reader users get each model once, in rank order.
    const a11y = opts.standalone ? `aria-label="${esc(`${c.name}, rank ${i + 1}: open details`)}"` : 'tabindex="-1" aria-hidden="true"';
    badges.push(sp && i === 0 ? { lead: true, sh: sh * sc / L.scale, s } : { x: s.x + 1, y: s.y - top * sc, n: i + 1 });
    return `<a class="ah-hit" href="${href(c, opts.standalone)}" data-model="${esc(c.id)}" ${a11y}><g transform="translate(${f1(s.x)},${f1(s.y)}) scale(${Math.round(sc * 1000) / 1000})">${body}</g></a>`;
  }).reverse().join('\n');

  // Flag beside the leader. Wide: at most 72 units tall, so its top stays
  // clear of the deck line (y 112).
  // Sprites: clear of the leader's own drawing (a wide pose reaches past 22 units).
  const lead = useSprites ? spriteFor(list[0], 0) : null;
  const reach = lead ? (1 - lead.foot_x) * (SPRITE_H * lead.h / 240) * lead.w / lead.h + 4 : 0;
  const fx = spots[0].x + (useSprites ? Math.max(22, reach) : 14) * L.scale;
  let fy = spots[0].y, summit = '';
  if (art) {
    // The summit's platform carries the leader; the flag stands in the snow
    // of its right shoulder, at the art's own surface height.
    const sw = wide ? 150 : 130, sh = sw * SCENE.summit.h / SCENE.summit.w;
    const ax = spots[0].x + 2, ay = spots[0].y - 1;
    const sx0 = ax - SCENE.summit.ax * sw, sy0 = ay - SCENE.summit.ay * sh;
    summit = layer('summit', ax, ay, sw);
    fy = sy0 + summitSurface((fx - sx0) / sw) * sh + 3;
  }
  const flagH = art ? (wide ? 70 : 84) : Math.min(64 * (useSprites ? 1.3 : 1) * L.scale, wide ? 72 : Infinity);
  const flag = art ? layer('flag', fx, fy, flagH * SCENE.flag.w / SCENE.flag.h)
    : `<line x1="${f1(fx)}" y1="${f1(fy)}" x2="${f1(fx)}" y2="${f1(fy - flagH)}" stroke="${P.navy}" stroke-width="2.2"/><path d="M${f1(fx + 1)},${f1(fy - flagH)} L${f1(fx + 38 * L.scale)},${f1(fy - flagH * 56 / 64)} L${f1(fx + 1)},${f1(fy - flagH * 46 / 64)} Z" fill="${P.vermilion}"/>`;

  const clipDefs = `<clipPath id="${uid}-rock"><path d="${mountain}"/></clipPath>
<clipPath id="${uid}-scene"><rect width="${L.w}" height="${sceneBottom}"/></clipPath>`;

  let back;
  if (art) {
    // Far ranges (mirrored, so their high peak shows left of the face), fading
    // into the linen before the standings on the wide layout.
    const fr = wide ? { x: 0, w: 820, base: 505 } : { x: -60, w: 720, base: 520 };
    const farImg = `<g transform="translate(${2 * fr.x + fr.w},0) scale(-1,1)">${layer('far-ranges', fr.x + fr.w / 2, fr.base, fr.w)}</g>`;
    // Wide: the far ranges, the rock and the foreground fade into the linen
    // before the standings instead of ending in a cut edge.
    const fade = inner => wide ? `<g mask="url(#${uid}-fade)">${inner}</g>` : inner;
    // Mountain texture over the mountain's bounding box, clipped to its outline.
    const mx = Math.min(0, baseX);
    const rock = `<image href="${artHref('scene', 'mountain')}" x="${f1(mx)}" y="${peakY}" width="${f1(edgeR - mx)}" height="${f1(sceneBottom - peakY)}" preserveAspectRatio="xMidYMid slice" decoding="async"/>`;
    const shade = `<path d="M${peakX},${peakY} ${rightFlank} L${f1(peakX + (sceneBottom - peakY) * 0.25)},${sceneBottom} Z" fill="${P.navy}" fill-opacity=".25" style="mix-blend-mode:multiply"/>`;
    // Foreground band of rocks and grass along the bottom, tiled (mirrored on
    // alternate tiles) at its own proportions; its lower edge sits below the clip.
    const fgH = wide ? 64 : 56, fgW = fgH * SCENE.foreground.w / SCENE.foreground.h, step = fgW * 0.9, fgY = sceneBottom + 10 - fgH;
    const fg = [];
    for (let x = -fgW * 0.15, k = 0; x < edgeR; x += step, k++) {
      const img = `<image href="${artHref('scene', 'foreground')}" x="0" y="${f1(fgY)}" width="${f1(fgW)}" height="${f1(fgH)}" decoding="async"/>`;
      fg.push(k % 2 ? `<g transform="translate(${f1(x + fgW)},0) scale(-1,1)">${img}</g>` : `<g transform="translate(${f1(x)},0)">${img}</g>`);
    }
    // Ledges under every climber below the summit, variant by rank, mirrored on odd ranks.
    const ledges = list.map((c, i) => {
      if (!i) return '';
      const s = spots[i], key = SCENE.ledges[i % SCENE.ledges.length], w = 46 * L.scale;
      const img = layer(key, 0, 0, w);
      return (i + 1) % 2 ? `<g transform="translate(${f1(s.x)},${f1(s.y + 1)}) scale(-1,1)">${img}</g>` : `<g transform="translate(${f1(s.x)},${f1(s.y + 1)})">${img}</g>`;
    }).join('');
    // A running-stitch hem finishes the scene's straight lower edge.
    const hem = `<path d="M12,${sceneBottom - 1} H${wide ? edgeR + 20 : L.w - 12}" stroke="${P.navy}" stroke-width="1.2" stroke-dasharray="5 3" fill="none"/>`;
    back = `${fade(`${farImg}
<g clip-path="url(#${uid}-rock)">${rock}${shade}${contours.join('')}</g>`)}
<path d="M${f1(baseX)},${f1(baseY)} L${peakX},${peakY}" class="ah-ridge"/><path d="M${f1(baseX)},${f1(baseY - 1.5)} L${peakX},${f1(peakY - 1.5)}" class="ah-ridge-hi"/>
${fade(fg.join('') + hem)}
${summit}
${gauge}${ticks.join('')}
${ghosts}
${ledges}
${whiskers.join('')}
${flag}`;
  } else {
    // Vector scene: the fallback without art/scene, and the standalone files.
    const facets = [];
    for (let k = 1; k <= 6; k++) {
      const t = k / 7, x = baseX + t * (peakX - baseX), y = baseY + t * (peakY - baseY);
      facets.push(`M${f1(x + 6)},${f1(y + 4)} L${f1(x + 60 + k * 6)},${f1(y + 40)} L${f1(x + 26)},${f1(y + 70)} Z`);
    }
    const snow = `M${peakX - 22},${peakY + 34} L${peakX},${peakY} L${peakX + 46},${peakY + 40} L${peakX + 30},${peakY + 38} L${peakX + 18},${peakY + 26} L${peakX + 8},${peakY + 40} L${peakX - 6},${peakY + 30} Z`;
    const far = wide
      ? `M0,${sceneBottom} L0,330 L90,280 L170,300 L260,232 L330,262 L420,200 L500,250 L560,226 L640,180 L720,240 L790,222 L790,${sceneBottom} Z`
      : `M0,${sceneBottom} L0,330 L90,280 L170,300 L260,240 L350,268 L470,210 L600,260 L600,${sceneBottom} Z`;
    const farSnow = wide
      ? `M235,250 L260,232 L285,248 L270,246 L260,256 Z M398,214 L420,200 L446,218 L430,216 L418,226 Z M618,194 L640,180 L668,200 L650,198 L640,208 Z`
      : `M240,254 L260,240 L282,256 L262,252 Z M450,222 L470,210 L492,226 L472,222 Z`;
    const clouds = wide
      ? `<ellipse cx="150" cy="300" rx="90" ry="10" fill="${P.snow}" opacity=".7"/><ellipse cx="520" cy="262" rx="110" ry="9" fill="${P.snow}" opacity=".6"/>`
      : `<ellipse cx="120" cy="300" rx="80" ry="9" fill="${P.snow}" opacity=".7"/>`;
    back = `<path d="${far}" fill="${P.glacier2}"/><path d="${farSnow}" fill="${P.snow}"/>${clouds}
<path d="${mountain}" fill="${P.navy}"/>
<g clip-path="url(#${uid}-rock)"><path d="${facets.join(' ')}" fill="${P.navy2}" opacity=".55"/><rect width="${L.w}" height="${H}" fill="url(#${uid}-hatch)"/>${contours.join('')}</g>
<path d="M${f1(baseX)},${f1(baseY)} L${peakX},${peakY}" stroke="${P.snow}" stroke-opacity=".35" stroke-width="1.5"/>
<path d="${snow}" fill="${P.snow}"/>
${gauge}${ticks.join('')}
${ghosts}
${whiskers.join('')}
${flag}`;
  }

  // Last week's ghost: the climber's own sprite in faded sepia-grey.
  const sepia = `<filter id="${uid}-sepia" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".33 .4 .1 0 .08  .3 .37 .09 0 .06  .24 .3 .07 0 .04  0 0 0 1 0"/></filter>`;
  const defs = art ? `<defs>
${clipDefs}
<linearGradient id="${uid}-fadeg" gradientUnits="userSpaceOnUse" x1="725" x2="812" y1="0" y2="0"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
<mask id="${uid}-fade" maskUnits="userSpaceOnUse" x="0" y="0" width="${L.w}" height="${H}"><rect width="${L.w}" height="${H}" fill="url(#${uid}-fadeg)"/></mask>
<filter id="${uid}-appl" x="-15%" y="-10%" width="130%" height="120%" color-interpolation-filters="sRGB"><feMorphology in="SourceAlpha" operator="dilate" radius="1.5" result="d"/><feFlood flood-color="${P.paper}"/><feComposite in2="d" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
${sepia}
</defs>` : `<defs>
${clipDefs}
<pattern id="${uid}-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><line x1="0" y1="0" x2="0" y2="7" stroke="${P.snow}" stroke-opacity=".07" stroke-width="2.2"/></pattern>
${useSprites ? sepia : ''}
</defs>`;

  // The leader's badge sits left of the figure (the flag is on its right), at
  // the first height where it clears every other badge and climber.
  const br = 8 * L.scale;
  const badgeLayer = badges.map(b => {
    if (!b.lead) return badge(b.x, b.y, b.n, br);
    const { s, sh } = b;
    const tries = [[-30, 0.55], [-30, 0.9], [-30, 0.25], [-44, 0.55]].map(([dx, k]) => ({ x: s.x + dx * L.scale, y: s.y - sh * k * L.scale }));
    const clear = q => badges.every(o => o.lead || Math.hypot(o.x - q.x, o.y - q.y) > br * 2.4)
      && spots.slice(1).every(p => Math.abs(p.x - q.x) > 22 * L.scale || q.y < p.y - 72 * L.scale - br || q.y > p.y + br);
    const q = tries.find(clear) || tries[0];
    return badge(q.x, q.y, 1, br);
  }).join('');

  // Everything decorative is clipped at the scene's foot, so nothing (the
  // mountain's lower-left corner included) reaches the legend or the facts.
  const svg = `${defs}
<g aria-hidden="true" clip-path="url(#${uid}-scene)">
${back}
</g>
${figures}
<g aria-hidden="true" pointer-events="none">${badgeLayer}</g>`;
  return { svg, spots, art };
}

/** The ground cloth: plain paper, with the linen tile over it when the scene art is in. */
function backdrop(uid, w, h, opts) {
  const paper = `<rect width="${w}" height="${h}" fill="${P.paper}"/>`;
  if (opts.standalone || !SCENE) return paper;
  return `<defs><pattern id="${uid}-linen" width="256" height="256" patternUnits="userSpaceOnUse"><image href="${artHref('scene', 'linen')}" width="256" height="256" decoding="async"/></pattern></defs>${paper}<rect width="${w}" height="${h}" fill="url(#${uid}-linen)"/>`;
}

/** The stitched double rule around the poster. */
const frame = (w, h) => `<g aria-hidden="true" fill="none" stroke="${P.navy}" pointer-events="none"><rect x="6" y="6" width="${w - 12}" height="${h - 12}" rx="3" stroke-width="1.6"/><rect x="11" y="11" width="${w - 22}" height="${h - 22}" rx="2" stroke-width=".8" stroke-dasharray="5 2.5"/></g>`;

// ---------- page furniture ----------

// Rough advance widths (em) for the poster fonts, to keep one-line text inside
// the frame: no layout engine at build time, so these err on the wide side.
const EM = { serif: 0.52, sans: 0.5 };
const fitSize = (text, fs, maxW, em) => Math.min(fs, Math.floor(maxW / (text.length * em) * 10) / 10);

function header(r, st, wide) {
  if (wide) {
    const kick = `<text class="ah-kick" x="24" y="40" font-size="12">THE ASCENT · ${esc(r.label.toUpperCase())}</text>`;
    // One line each; a long headline (two long model names) shrinks to fit the width.
    return { bottom: 118, svg: `${kick}
<text class="ah-serif" x="24" y="84" font-size="${fitSize(st.headline, 34, WIDE.w - 48, EM.serif)}" font-weight="600">${esc(st.headline)}</text>
<text class="ah-sans ah-muted" x="24" y="112" font-size="${fitSize(st.deck, 15, WIDE.w - 48, EM.sans)}">${esc(st.deck)}</text>` };
  }
  // Narrow: sized for a 360-412 px phone, where one scene unit is ~0.53-0.62 px.
  const kick = `<text class="ah-kick" x="24" y="40" font-size="${f1(fitSize(`THE ASCENT · ${r.label}`, 17, NARROW.w - 48, 0.72))}">THE ASCENT · ${esc(r.label.toUpperCase())}</text>`;
  const lines = balanced(st.headline, 28);
  const deck = balanced(st.deck, 46);
  const deckTop = 88 + (lines.length - 1) * 40 + 36;
  return {
    bottom: deckTop + (deck.length - 1) * 26 + 6,
    svg: `${kick}
${lines.map((l, i) => `<text class="ah-serif" x="24" y="${88 + i * 40}" font-size="34" font-weight="600">${esc(l)}</text>`).join('')}
${deck.map((l, i) => `<text class="ah-sans ah-muted" x="24" y="${deckTop + i * 26}" font-size="20">${esc(l)}</text>`).join('')}`,
  };
}

function factsStrip(facts, x, y, w, cols, fs) {
  const cw = w / cols, out = [];
  facts.forEach(([k, v], i) => {
    const cx = x + (i % cols) * cw, cy = y + Math.floor(i / cols) * (fs * 3.6);
    const maxChars = Math.floor((cw - 12) / (fs * 0.62));
    out.push(`<line class="ah-rule" x1="${f1(cx)}" x2="${f1(cx + cw - 12)}" y1="${f1(cy)}" y2="${f1(cy)}"/>
<text class="ah-kick" x="${f1(cx)}" y="${f1(cy + fs + 4)}" font-size="${f1(fs * 0.78)}" style="fill:${P.muted}">${k}</text>
<text class="ah-mono" x="${f1(cx)}" y="${f1(cy + fs * 2.35 + 4)}" font-size="${fs}">${esc(clip(v, maxChars))}</text>`);
  });
  return out.join('\n');
}

const moveText = move => !move ? '' : move > 0 ? ` ▲${move}` : ` ▼${-move}`;

function standingsRow(c, i, x, y, w, rowH, fs, nameMax, opts) {
  const right = `${c.vs}  ${usdShort(c.price)}`;
  const tag = c.isValue ? ' · VALUE' : c.isNew ? ' · NEW' : '';
  // The row's slot runs from y-24-pad to y+12+pad, so the text stays centred
  // when a layout asks for taller (easier to tap) rows; rowH 36 is the original.
  const pad = (rowH - 36) / 2, top = y - 24 - pad, bot = y + 12 + pad;
  return `<a class="ah-hit" href="${href(c, opts.standalone)}" data-model="${esc(c.id)}" aria-label="${esc(`${c.name}, rank ${i + 1}: open details`)}">
<rect x="${x - 6}" y="${f1(top)}" width="${w + 12}" height="${f1(bot - top - 4)}" rx="4" fill="${P.paper}" fill-opacity="0"/><rect class="ah-focus" x="${x - 6}" y="${f1(top)}" width="${w + 12}" height="${f1(bot - top - 4)}" rx="4"/>
<text class="ah-mono ah-muted" x="${x}" y="${f1(y)}" font-size="${fs - 2}">${String(i + 1).padStart(2, '0')}</text>
<rect x="${x + fs * 1.8}" y="${f1(y - fs * 0.8)}" width="3" height="${f1(fs)}" rx="1.5" fill="${charFor(c.provider).jacket}"/>
<text class="ah-sans" x="${f1(x + fs * 2.4)}" y="${f1(y)}" font-size="${fs}" font-weight="600">${esc(clip(c.name, nameMax))}<tspan font-size="${fs - 4}" font-weight="800" fill="${c.isValue ? P.up : P.vermilionInk}" letter-spacing="1">${tag}</tspan></text>
<text class="ah-mono" x="${x + w}" y="${f1(y)}" font-size="${fs - 1.5}" text-anchor="end">${esc(right)}<tspan fill="${c.move > 0 ? P.up : P.muted}">${moveText(c.move)}</tspan></text>
<line class="ah-rule" x1="${x}" x2="${x + w}" y1="${f1(bot)}" y2="${f1(bot)}"/></a>`;
}

/** Wide: scene left, standings right, the five answers along the bottom. */
function renderWide(list, opts) {
  const L = WIDE, H = L.h, uid = opts.id, st = opts.story;
  const { svg } = scene(list, L, uid, H, opts);
  const x = L.listX, w = L.listW;
  const rows = list.map((c, i) => standingsRow(c, i, x, L.listTop + 26 + i * L.rowH, w, L.rowH, 14, 20, opts)).join('\n');
  const listHead = `<text class="ah-kick" x="${x}" y="${L.listTop}" font-size="11" style="fill:${P.muted}">STANDINGS · ${standing.isElo(opts.route) ? 'WIN CHANCE VS #1' : 'PTS BEHIND #1'} · $ PER 1M</text>`;
  const providers = [...new Set(list.map(c => c.provider))];
  let kx = x, ky = L.listTop + 26 + list.length * L.rowH + 6;
  const key = providers.map(p => {
    const lab = p.replace(/ \(.*\)$/, ''), wdt = lab.length * 7 + 26;
    if (kx + wdt > x + w + 10) { kx = x; ky += 18; }
    const out = `<circle cx="${f1(kx + 5)}" cy="${ky - 4}" r="4.5" fill="${charFor(p).jacket}"/><text class="ah-sans ah-muted" x="${f1(kx + 13)}" y="${ky}" font-size="11.5">${esc(lab)}</text>`;
    kx += wdt; return out;
  }).join('');
  const legend = `<text class="ah-sans ah-muted" x="24" y="${H - 92}" font-size="11">${standing.isElo(opts.route) ? 'Altitude = win chance vs the leader (50% = even odds)' : 'Altitude = agent score points behind the leader'} · bar = 95% interval · stitched trail = move since last week · click any climber or row for details</text>`;
  return wrap(L.w, H, uid, opts, `${backdrop(uid, L.w, H, opts)}
${svg}
${header(opts.route, st, true).svg}
${listHead}
${rows}
${key}
${legend}
${factsStrip(st.facts, 24, H - 74, L.w - 36, 5, 13)}
${frame(L.w, H)}`);
}

/** Narrow: headline, scene, the answers as a list, then the standings. */
function renderNarrow(list, opts) {
  const L = NARROW, uid = opts.id, st = opts.story;
  const head = header(opts.route, st, false);
  // Push the scene down when the headline block reaches the summit band
  // (flag and leader's head start ~114 units above L.yTop).
  const dy = Math.max(0, Math.ceil(head.bottom + 14 - (L.yTop - 114)));
  const fs = 18, factsTop = dy + L.yBot + 84, factsBottom = factsTop + 3 * fs * 3.6 + fs * 2.35 + 4;
  const measuredY = factsBottom + 40, rowH = 88, pad = (rowH - 36) / 2;
  const rowsTop = measuredY + 14 + 24 + pad;
  const H = Math.ceil(rowsTop + (list.length - 1) * rowH + 12 + pad + 24);
  const { svg } = scene(list, L, uid, H, opts);
  // Rows 88 units tall: 44-52 CSS px at 360-412 px wide, the size of a thumb.
  const rows = list.map((c, i) => standingsRow(c, i, 24, rowsTop + i * rowH, L.w - 48, rowH, 22, 17, opts)).join('\n');
  return wrap(L.w, H, uid, opts, `${backdrop(uid, L.w, H, opts)}
<g transform="translate(0,${dy})">${svg}</g>
${head.svg}
${factsStrip(st.facts.slice(0, 4), 24, factsTop, L.w - 36, 1, fs)}
<text class="ah-sans ah-muted" x="24" y="${f1(measuredY)}" font-size="17">${esc(st.facts[4][1])} · tap a row for details</text>
${rows}
${frame(L.w, H)}`);
}

function wrap(w, h, uid, opts, inner) {
  // Inline, the scene holds links, so it is a group rather than role="img"
  // (which would hide the links). Its title, description and the list under
  // the figure carry the text equivalent.
  // Grain only on the vector scene: the linen art brings its own texture, and a
  // full-height turbulence filter is costly to repaint on phones.
  const grain = !opts.standalone && SCENE ? '' : `<defs><filter id="${uid}-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.28  0 0 0 0 0.18  0 0 0 .07 0"/></filter></defs><rect width="${w}" height="${h}" fill="#000" fill-opacity="0" filter="url(#${uid}-grain)" pointer-events="none"/>`;
  const role = opts.standalone ? `role="img" aria-labelledby="${uid}-t ${uid}-d"` : `role="group" aria-labelledby="${uid}-t" aria-describedby="${uid}-d"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" id="${uid}" class="${opts.className || ''}" viewBox="0 0 ${w} ${h}" ${role} preserveAspectRatio="xMidYMid meet">
<title id="${uid}-t">${esc(opts.title)}</title><desc id="${uid}-d">${esc(opts.desc)}</desc>
<style>${STYLE}</style>
${inner}
${grain}
</svg>`;
}

function renderClimb(climbers, opts) {
  const n = opts.layout === 'narrow' ? NARROW.n : WIDE.n;
  const list = climbers.slice(0, n);
  return opts.layout === 'narrow' ? renderNarrow(list, opts) : renderWide(list, opts);
}

// ---------- data ----------

function boardClimbers(d, task, previous) {
  const r = d.routes?.[task];
  if (!r) return null;
  const parity = r.retention?.parity_value || 1;
  const old = previous?.routes?.[task] || null;
  const oldParity = old?.retention?.parity_value || parity;
  const valueId = r.picks?.best_value?.id;
  const elo = standing.isElo(r);
  const scored = r.models.filter(m => m.capability && m.capability.score != null);
  // A score (or a CI bound) on the same altitude scale as the climbers: Elo,
  // the win chance of that rating against the leader's, over parity; agent,
  // 100 - points behind the leader's score.
  const top = scored[0]?.capability.score;
  const altitude = (v) => v == null || top == null ? null
    : elo ? winVsLeader(v, top) / parity * 100 : 100 - (top - v) * 100;
  return scored
    .map((m, i) => {
      const j = old ? old.models.findIndex(x => x.id === m.id) : -1;
      const om = j >= 0 ? old.models[j] : null;
      const isNew = m.released && (Date.parse(d.generated_at) - Date.parse(m.released)) / 86400e3 <= 21;
      return {
        id: m.id, name: m.name, provider: m.provider, rank: i + 1,
        score: m.capability.score, ciLower: m.capability.ci_lower ?? null, ciUpper: m.capability.ci_upper ?? null,
        // Altitude (0-100, leader = 100), kept under its old name. Elo: 2 x win
        // chance. Agent: 100 - score points behind the leader of that day.
        strength: elo ? (m.capability.retention_vs_leader / parity) * 100 : 100 - m.capability.points_behind_leader * 100,
        strengthLo: altitude(m.capability.ci_lower ?? null), strengthHi: altitude(m.capability.ci_upper ?? null),
        oldScore: om?.capability?.score ?? null,
        oldStrength: elo
          ? (om?.capability?.retention_vs_leader != null ? (om.capability.retention_vs_leader / oldParity) * 100 : null)
          : (om?.capability?.points_behind_leader != null ? 100 - om.capability.points_behind_leader * 100 : null),
        vs: standing.short(m, r, i === 0), vsText: standing.phrase(m, r, i === 0),
        price: m.price?.blended_per_mtok ?? null,
        move: j >= 0 ? j - i : 0, oldRank: j >= 0 ? j + 1 : null, isNew: !!isNew, isValue: m.id === valueId && i > 0,
      };
    });
}

const standingText = (c, i) => `${c.name} (${c.provider}), ${i ? c.vsText.replace(/^it (is )?/, '') : 'the leader'}, ${usdShort(c.price)} per million tokens${c.move ? (c.move > 0 ? `, up ${c.move} this week` : `, down ${-c.move} this week`) : ''}${c.isNew ? ', new this month' : ''}${c.isValue ? ', best value' : ''}`;

const altitudeMeaning = (r) => standing.isElo(r)
  ? "each model's chance of beating the leader in a head-to-head vote, with contour lines every 5% (50% = even odds)"
  : "how many points of Arena's agent score each model is behind the leader, with contour lines every 10 points";

function sceneOpts(d, r, climbers, previous, extra) {
  const date = String(d.generated_at).slice(0, 10);
  const n = extra.layout === 'narrow' ? NARROW.n : WIDE.n;
  const st = story(climbers.slice(0, NARROW.n), r, previous?.routes?.[r.task] || null, d);
  return {
    route: r, date, story: st,
    title: `The Ascent, ${r.label}, ${date}: ${st.headline}`,
    desc: `${st.deck} Illustrated chart of the ${r.capability_metric.name} board: altitude is ${altitudeMeaning(r)}. A stitched bar beside each climber spans its 95% interval on the same scale; where bars overlap, this data can't separate those models. Altitude shows today's standings, not progress over time. Standings: ${climbers.slice(0, n).map((c, i) => `${i + 1}. ${standingText(c, i)}`).join('; ')}.`,
    ...extra,
  };
}

function heroInline(d, task = 'agentic', previous = null) {
  const r = d.routes?.[task];
  const climbers = boardClimbers(d, task, previous);
  if (!r || !climbers || climbers.length < 3) return '';
  const wide = renderClimb(climbers, sceneOpts(d, r, climbers, previous, { layout: 'wide', id: 'ah-w', className: 'climb climb-wide' }));
  const narrow = renderClimb(climbers, sceneOpts(d, r, climbers, previous, { layout: 'narrow', id: 'ah-n', className: 'climb climb-narrow' }));
  const items = climbers.slice(0, 10).map((c, i) => `<li><a href="/model/${modelSlug(c.id)}.html" data-model="${esc(c.id)}" tabindex="-1">${esc(c.name)}</a>: ${esc(standingText(c, i).slice(c.name.length + 1))}</li>`).join('');
  return `<figure class="climb-fig">
${wide}
${narrow}
<figcaption class="src">Drawn from today's <a href="/best-model-for-${esc(task)}.html">${esc(r.label)}</a> board. Altitude is ${standing.isElo(r) ? "each model's chance of beating the leader head-to-head" : "each model's gap to the leader in Arena agent score points"}. The stitched bar beside each climber is its 95% interval; where two bars overlap, the gap is within the measurement uncertainty, which is not proof the models are equal. Altitude shows today's standings only: the leader is always at the summit, so it can't show progress over time. Each company's climbers share a jacket colour and helmet shape, and the names are the only identifiers. Click or tap any climber or row for details. Redrawn daily. <a href="/hero/${esc(task)}.svg">Image file</a>.</figcaption>
<ol class="sr-only" aria-label="${esc(r.label)} standings">${items}</ol>
</figure>`;
}

/**
 * The homepage hero as data, for /api/v1/hero.json: the same headline, deck and
 * answers people see, plus the standings in the board's own units, so an agent
 * never has to read them out of the picture.
 */
function heroData(d, task = 'agentic', previous = null) {
  const r = d.routes?.[task];
  const climbers = boardClimbers(d, task, previous);
  if (!r || !climbers || climbers.length < 3) return null;
  const st = story(climbers.slice(0, NARROW.n), r, previous?.routes?.[task] || null, d);
  return {
    generated_at: d.generated_at, task, label: r.label,
    board: `/best-model-for-${task}.html`, route: `/api/v1/route/${task}.json`,
    image: { wide: `/hero/${task}.svg`, narrow: `/hero/${task}-mobile.svg` },
    headline: st.headline, deck: st.deck,
    facts: st.facts.map(([k, v]) => ({ label: k.toLowerCase(), value: v })),
    score_metric: r.capability_metric.name, score_scale: r.capability_metric.scale ?? null,
    compared_with: previous ? 'newest daily snapshot at least 7 days old' : null,
    standings: climbers.slice(0, WIDE.n).map(c => ({
      rank: c.rank, id: c.id, name: c.name, provider: c.provider, score: c.score,
      ci_lower: c.ciLower, ci_upper: c.ciUpper, price_blended_per_mtok: c.price,
      rank_change_7d: previous ? c.move : null, new: c.isNew, best_value: c.isValue,
      page: href(c, false),
    })),
  };
}

function buildHeroFiles(d, write, previous = null) {
  const paths = [];
  for (const r of Object.values(d.routes || {})) {
    const climbers = boardClimbers(d, r.task, previous);
    if (!climbers || climbers.length < 3) continue;
    write(`hero/${r.task}.svg`, renderClimb(climbers, sceneOpts(d, r, climbers, previous, { layout: 'wide', id: 'ah', standalone: true })));
    write(`hero/${r.task}-mobile.svg`, renderClimb(climbers, sceneOpts(d, r, climbers, previous, { layout: 'narrow', id: 'ah', standalone: true })));
    paths.push(`hero/${r.task}.svg`);
  }
  return paths;
}

module.exports = { heroInline, heroData, buildHeroFiles, renderClimb, boardClimbers, story, CHARACTERS, poseFor };
