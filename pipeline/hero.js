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

const fs = require('fs');
const path = require('path');
const { esc, modelSlug } = require('./templates');
const standing = require('./standing');
const weave = require('./weave');
const PROVIDERS = require('./config').providers || {};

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

// ---------- machine explorers ----------
//
// The homepage hero's characters are the machine explorers of the living
// tapestry (art/machines, cut by art/build_machines.py): one original machine
// per company, chosen in art/weave/characters.json (Anthropic: the Alidade,
// OpenAI: the Epicycle, Google: the Refractor). Models of one family share the
// machine and are told apart by a stitched variant band on their rank badge
// and table row (colour = model line, dashes = version), fixed by the model id
// in weave.explorerFor, never by rank. Providers without a machine yet keep
// their Woven Atlas cast sprite as a fallback until a later art run draws
// their explorer.
const readArt = (...rel) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'art', ...rel), 'utf8')); } catch { return null; } };
// Walk cycles (art/walk, cut by art/build_walk.py): six frames per character,
// loaded by the page only while an explorer walks.
const WALK = readArt('walk', 'manifest.json');
/**
 * A figure's walk frames as one attribute, in its own units (feet at 0,0):
 * "mirrored|url|w,h,x,y;..." for six frames, placed by torso (body_x) and feet (foot_y),
 * at the same scale as its standing sprite. Null when the art is missing.
 */
function walkFrames(fg) {
  if (!WALK) return null;
  const id = fg.kind === 'machine' ? fg.ex?.family : fg.key.replace(/-[a-z]+$/, '');
  const per = fg.kind === 'machine' ? MACHINE_H / (MACHINES?._?.unit_px || 240) : SPRITE_H / 240;
  const out = [];
  for (let k = 1; k <= (WALK._?.frames || 6); k++) {
    const m = WALK[`${id}-walk-${k}`];
    if (!m) return null;
    const w = m.w * per, h = m.h * per, bx = fg.mirrored ? 1 - m.body_x : m.body_x;
    out.push(`${f1(w)},${f1(h)},${f1(-bx * w)},${f1(-(m.foot_y ?? 1) * h)}`);
  }
  return `${fg.mirrored ? 1 : 0}|${artHref('walk', `${id}-walk-%`)}|${out.join(';')}`;
}
const MACHINES = readArt('machines', 'manifest.json');
const EXPLORERS = readArt('weave', 'characters.json');
const PROVIDER_SLUG = Object.fromEntries(Object.entries(PROVIDERS).map(([slug, name]) => [name, slug]));
const MACHINE_H = 72; // scene units per unit_px of machine sprite, before the layout scale

/**
 * Explorer (family, name, variant) for every listed model that has a machine.
 * If two shown models of one family would get the same band (a hash clash of
 * their model lines), the one later by id takes the next free colour, so
 * versions in one family always stay distinguishable on the page.
 */
function explorerMap(list) {
  const out = new Map();
  if (!MACHINES || !EXPLORERS) return out;
  const fams = {};
  for (const c of list) {
    const ex = weave.explorerFor(EXPLORERS, { id: c.id, provider: PROVIDER_SLUG[c.provider] || String(c.id).split('/')[0] });
    if (!ex || !MACHINES[`${ex.family}-standing`]) continue;
    out.set(c.id, ex);
    (fams[ex.family] ||= []).push(c.id);
  }
  const colors = EXPLORERS.variant_colors || Object.keys(weave.VARIANT_HEX);
  for (const ids of Object.values(fams)) {
    const used = new Set();
    for (const id of [...ids].sort()) {
      const ex = out.get(id), v = ex.variant;
      let k = Math.max(0, colors.indexOf(v.color));
      for (let n = 0; n < colors.length && used.has(`${colors[k]}|${v.dashes}`); n++) k = (k + 1) % colors.length;
      if (colors[k] !== v.color) out.set(id, { ...ex, variant: { ...v, color: colors[k], hex: weave.VARIANT_HEX[colors[k]] || colors[k] } });
      used.add(`${colors[k]}|${v.dashes}`);
    }
  }
  return out;
}

/**
 * The figure drawn for a model, in scene units at scale 1, feet at (0, 0):
 * its machine in the pose its week earned (leader summit, up 2+ places
 * scrambling, up 1 climbing, else standing), or the cast sprite fallback.
 */
function figureFor(c, i, ex) {
  if (ex) {
    const pose = weave.poseFor({ rank: i + 1, move: c.oldRank == null ? null : c.move });
    const key = MACHINES[`${ex.family}-${pose}`] ? `${ex.family}-${pose}` : `${ex.family}-standing`;
    const sp = MACHINES[key], k = MACHINE_H / (MACHINES._?.unit_px || 240), w = sp.w * k, h = sp.h * k;
    // Every pose is drawn facing right (up the slope); one drawn facing left is mirrored.
    const mirrored = !!sp.mirrored || sp.facing === 'left';
    return { kind: 'machine', dir: 'machines', key, pose, ex, w, h, fx: mirrored ? 1 - sp.foot_x : sp.foot_x, fy: sp.foot_y ?? 1, footW: (sp.foot_w ?? 0.6) * w, mirrored };
  }
  // Fallback: no machine explorer for this provider yet (more are a later art run).
  const sp = spriteFor(c, i);
  if (!sp) return null;
  const h = SPRITE_H * sp.h / 240, w = h * sp.w / sp.h;
  return { kind: 'cast', dir: 'climbers', key: sp.key, pose: poseFor(c, i), w, h, fx: sp.foot_x, fy: 1, footW: w * 0.4, mirrored: false };
}

/** A figure's sprite with its feet at (0, 0). */
function figureImage(fg, extra = '') {
  const ix = -fg.fx * fg.w, iy = -fg.fy * fg.h;
  const flip = fg.mirrored ? ` transform="matrix(-1 0 0 1 ${f1(2 * ix + fg.w)} 0)"` : '';
  return `<image href="${artHref(fg.dir, fg.key)}" x="${f1(ix)}" y="${f1(iy)}" width="${f1(fg.w)}" height="${f1(fg.h)}" preserveAspectRatio="none" decoding="async"${flip}${extra}/>`;
}

/**
 * Turn a figure round (every pose is drawn facing right, up the slope): an
 * explorer standing right of the summit faces left, so every one looks to the peak.
 */
const turned = (fg) => ({ ...fg, mirrored: !fg.mirrored, fx: 1 - fg.fx });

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
.ah-ci-h{fill:none;stroke:${P.paper};stroke-width:2.8;stroke-linecap:round;opacity:.5}
.ah-ci{fill:none;stroke:${P.navy};stroke-width:1;stroke-linecap:round;opacity:.55}
.ah-trail{fill:none;stroke:${P.vermilionInk};stroke-width:2.2;stroke-dasharray:.1 5;stroke-linecap:round;opacity:.85}
.ah-cross{fill:none;stroke:${P.vermilion};stroke-width:1.4;stroke-linecap:round}
.ah-ghost{fill:none;stroke:${P.snow};stroke-width:1.3;stroke-dasharray:2 2;opacity:.75}
a.ah-hit{cursor:pointer}a.ah-hit:focus{outline:none}a.ah-hit:hover .ah-focus{stroke:${P.vermilion};stroke-width:2.5}a.ah-hit:focus-visible .ah-focus,a.ah-hit.ah-on .ah-focus{stroke:${P.vermilion};stroke-width:2.5}
.ah-focus{fill:none;stroke:transparent;pointer-events:all}
.ah-flag{transform-box:fill-box;transform-origin:50% 100%}`;

// ---------- helpers ----------

const f1 = n => (Math.round(n * 10) / 10).toString();
const clip = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
const usdShort = n => n == null ? '—' : n >= 10 ? `$${Math.round(n)}` : n >= 1 ? `$${n.toFixed(1).replace(/\.0$/, '')}` : n >= 0.1 ? `$${n.toFixed(2)}` : `$${+n.toPrecision(2)}`;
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
      ['MEASURED', `Arena data ${shortDate(r.capability_metric.published)} · built ${shortDate(d.generated_at)}`],
    ],
  };
}

// ---------- the scene ----------

// Standalone /hero/*.svg posters (vector, self-contained, list and answers inside).
const WIDE = { kind: 'wide', w: 1200, h: 660, n: 10, yTop: 196, yBot: 520, xBase: 120, xSummit: 590, scale: 1.05, listX: 820, listW: 356, rowH: 36, listTop: 150 };
const NARROW = { kind: 'narrow', w: 600, n: 6, yTop: 250, yBot: 500, xBase: 92, xSummit: 430, scale: 1.25 };
// Homepage art: the illustration alone; the standings table and the answers
// are HTML beside it (desktop) or below it (phone).
const ART_WIDE = { kind: 'wide', w: 720, h: 620, n: 10, yTop: 236, yBot: 560, xBase: 104, xSummit: 478, scale: 1.25, headroom: 132, sceneBottom: 620, tickFs: 14, xMax: 690, edgeR: 720 };
const ART_NARROW = { kind: 'narrow', w: 600, n: 6, yTop: 262, yBot: 520, xBase: 80, xSummit: 400, scale: 1.55, sceneBottom: 560, tickFs: 16, xMax: 566, edgeR: 600 };

function axisFloor(list) {
  const min = Math.min(...list.map(c => c.strength));
  return Math.max(0, Math.min(90, Math.floor((min - 3) / 10) * 10));
}

// Contour labels. Altitude 100 is the leader. Elo: altitude = 2 x win chance,
// so label the win chance. Agent: altitude = 100 - points behind the leader.
// The scale's unit is written once above it ("pts behind #1" / "win % vs #1"),
// so the ticks are plain numbers: 0 at the leader, then 10, 20, ... behind.
const tickLabel = (r, p) => standing.isElo(r) ? `${p / 2}%` : `${100 - p}`;

// The vector scene: the standalone /hero/*.svg files (self-contained, no
// <image>) and the fallback when the painted layers are missing.
function vectorScene(list, L, uid, H) {
  const floor = axisFloor(list);
  const wide = L.kind === 'wide';
  const yOf = st => L.yBot - (Math.max(floor, Math.min(100, st)) - floor) / (100 - floor) * (L.yBot - L.yTop);
  const xOf = y => L.xBase + (L.yBot - y) / (L.yBot - L.yTop) * (L.xSummit - L.xBase);
  const slope = (L.xSummit - L.xBase) / (L.yBot - L.yTop);
  const route = L.route;

  // Climbers at nearly the same altitude step sideways: right across the face
  // first, then (once the next step would leave the scene) left of the slope.
  const spots = [];
  const xMax = L.xMax ?? (wide ? L.listX - 54 : L.w - 34);
  list.forEach((c, i) => {
    const y = i === 0 ? L.yTop : yOf(c.strength);
    const x0 = i === 0 ? L.xSummit : xOf(y) + 5 * L.scale;
    const gap = 24 * L.scale, tall = 44 * L.scale;
    const free = x => !spots.some(p => Math.abs(p.y - y) < tall && Math.abs(p.x - x) < gap);
    let x = x0;
    for (let k = 1; !free(x) && x0 + k * gap <= xMax; k++) x = x0 + k * gap;
    for (let k = 1; !free(x) && k < 12; k++) x = x0 - k * gap;
    spots.push({ x, y });
  });

  const peakX = L.xSummit + 4, peakY = L.yTop - 2;
  const sceneBottom = L.sceneBottom ?? (wide ? H - 110 : L.yBot + 60);
  const ext = 90, baseX = L.xBase - ext * slope, baseY = L.yBot + ext;
  const edgeR = L.edgeR ?? (wide ? L.listX - 30 : L.w);
  const rightFlank = `L${peakX + 46},${peakY + 40} L${peakX + 70},${peakY + 34} L${peakX + 120},${peakY + 110} L${Math.min(edgeR, peakX + 190)},${peakY + 150} L${edgeR},${peakY + 210} L${edgeR},${sceneBottom}`;
  const mountain = `M0,${sceneBottom} L0,${f1(Math.min(baseY + 10, sceneBottom))} L${f1(baseX)},${f1(baseY)} L${peakX},${peakY} ${rightFlank} Z`;

  const contours = [], ticks = [];
  for (let p = floor; p <= 100; p += 10) {
    const y = yOf(p);
    contours.push(`<line class="ah-contour" x1="0" x2="${L.w}" y1="${f1(y)}" y2="${f1(y)}"/>`);
    ticks.push(`<text class="ah-mono" x="24" y="${f1(y + 4)}" font-size="${wide ? 11 : 13}">${tickLabel(route, p)}</text><line class="ah-guide" x1="${wide ? 66 : 68}" x2="${f1(xOf(y) - 4)}" y1="${f1(y)}" y2="${f1(y)}"/>`);
  }
  const gTop = yOf(100) - 14, gBot = yOf(floor) + 12;
  // The scale is a plain ruled axis in the margin: no panel laid over the rock.
  const gauge = `<path d="M14,${f1(gTop)} V${f1(gBot)}" stroke="${P.navy}" stroke-width="1.2" stroke-opacity=".7" fill="none"/>`
    + `<text class="ah-sans ah-muted" x="14" y="${f1(gTop - 7)}" font-size="${wide ? 11 : 13}">${esc(standing.tableText(route).axis)}</text>`;

  // Uncertainty: a bar beside each climber spans its 95% interval on the same
  // altitude scale, with short caps at the ends; it stops at the scene's edge.
  const yMin = L.yTop - (wide ? 60 : 70), yMax = L.yBot + (wide ? 40 : 30);
  const badges = [];
  const figures = list.map((c, i) => {
    const s = spots[i];
    const body = `${climber(charFor(c.provider))}<rect class="ah-focus" x="-14" y="-66" width="30" height="70" rx="6"/>`;
    badges.push({ x: s.x + 1, y: s.y - 56 * L.scale, n: i + 1 });
    return `<a class="ah-hit" href="${href(c, true)}" data-model="${esc(c.id)}" aria-label="${esc(`${c.name}, rank ${i + 1}: open details`)}"><g transform="translate(${f1(s.x)},${f1(s.y)}) scale(${L.scale})">${body}</g></a>`;
  }).reverse().join('\n');

  const fx = spots[0].x + 14 * L.scale, fy = spots[0].y;
  const flagH = Math.min(64 * L.scale, wide ? 72 : Infinity);
  const flag = `<line x1="${f1(fx)}" y1="${f1(fy)}" x2="${f1(fx)}" y2="${f1(fy - flagH)}" stroke="${P.navy}" stroke-width="2.2"/><path d="M${f1(fx + 1)},${f1(fy - flagH)} L${f1(fx + 38 * L.scale)},${f1(fy - flagH * 56 / 64)} L${f1(fx + 1)},${f1(fy - flagH * 46 / 64)} Z" fill="${P.vermilion}"/>`;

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
  const defs = `<defs>
<clipPath id="${uid}-rock"><path d="${mountain}"/></clipPath>
<clipPath id="${uid}-scene"><rect width="${L.w}" height="${sceneBottom}"/></clipPath>
<pattern id="${uid}-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><line x1="0" y1="0" x2="0" y2="7" stroke="${P.snow}" stroke-opacity=".07" stroke-width="2.2"/></pattern>
</defs>`;
  const back = `<path d="${far}" fill="${P.glacier2}"/><path d="${farSnow}" fill="${P.snow}"/>${clouds}
<path d="${mountain}" fill="${P.navy}"/>
<g clip-path="url(#${uid}-rock)"><path d="${facets.join(' ')}" fill="${P.navy2}" opacity=".55"/><rect width="${L.w}" height="${H}" fill="url(#${uid}-hatch)"/>${contours.join('')}</g>
<path d="M${f1(baseX)},${f1(baseY)} L${peakX},${peakY}" stroke="${P.snow}" stroke-opacity=".35" stroke-width="1.5"/>
<path d="${snow}" fill="${P.snow}"/>
${gauge}${ticks.join('')}
${flag}`;
  const br = 8 * L.scale;
  return `${defs}
<g aria-hidden="true" clip-path="url(#${uid}-scene)">
${back}
</g>
${figures}
<g aria-hidden="true" pointer-events="none">${badges.map(b => badge(b.x, b.y, b.n, br)).join('')}</g>`;
}

/** x where a polyline [[x, y], ...] crosses height y (first crossing), or null. */
function xAtY(pts, y) {
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
    if ((y - y0) * (y - y1) <= 0 && y0 !== y1) return x0 + (y - y0) / (y1 - y0) * (x1 - x0);
  }
  return null;
}

/**
 * The painted scene (homepage): Woven Atlas layers, the machine explorers
 * standing at their exact altitude on the mountain, interval bars, rank badges.
 * Feet are anchored by the sprite manifest's foot point. An explorer stands on
 * a level step cut into the ridge at exactly its altitude; if that would
 * crowd a neighbour, it stands further across the face, at the same altitude,
 * on a foothold cut flush into the slope. No floating ledges, no outlines:
 * a soft contact shadow below and to the right (light from the upper left).
 * Returns the SVG and the placement (for the tests).
 */
function artScene(list, L, uid) {
  const floor = axisFloor(list);
  const wide = L.kind === 'wide', S = L.scale;
  const yOf = st => L.yBot - (Math.max(floor, Math.min(100, st)) - floor) / (100 - floor) * (L.yBot - L.yTop);
  const yRaw = st => L.yBot - (st - floor) / (100 - floor) * (L.yBot - L.yTop);
  const slope = (L.xSummit - L.xBase) / (L.yBot - L.yTop);
  const peakX = L.xSummit + 4, peakY = L.yTop - 2;
  const sceneBottom = L.sceneBottom, edgeR = L.w;
  const ext = 90, baseX = L.xBase - ext * slope, baseY = L.yBot + ext;
  const ridgeX = y => baseX + (baseY - y) / (baseY - peakY) * (peakX - baseX);
  const ridgeY = x => baseY - (x - baseX) / (peakX - baseX) * (baseY - peakY);
  const flankPts = [[peakX, peakY], [peakX + 46, peakY + 40], [peakX + 70, peakY + 34], [peakX + 120, peakY + 110], [Math.min(edgeR, peakX + 190), peakY + 150], [edgeR, peakY + 210], [edgeR, sceneBottom]];
  // Right edge of the rock at a height (generous hull of the flank).
  const hull = [[peakX, peakY], [peakX + 120, peakY + 110], [Math.min(edgeR, peakX + 190), peakY + 150], [edgeR, peakY + 210], [edgeR, sceneBottom + 50]];
  const rockRight = y => y >= peakY + 210 ? edgeR : (xAtY(hull, y) ?? edgeR);

  // The summit's snowcap is drawn over the rock; near the top its left slope is
  // the ground, so an explorer up there stands on the snow at its altitude.
  const sw = wide ? 170 : 130, shh = sw * SCENE.summit.h / SCENE.summit.w;
  const ax = L.xSummit + 2, ay = L.yTop - 1;
  const sx0 = ax - SCENE.summit.ax * sw, sy0 = ay - SCENE.summit.ay * shh;
  const snowX = (y) => {
    if (y > sy0 + shh * 0.97) return null;
    for (let f = SCENE.summit.ax; f >= 0; f -= 0.005) if (sy0 + summitSurface(f) * shh >= y) return sx0 + f * sw;
    return null;
  };
  const snowRightX = (y) => {
    if (y > sy0 + shh * 0.97) return null;
    for (let f = SCENE.summit.ax; f <= 1; f += 0.005) if (sy0 + summitSurface(f) * shh >= y) return sx0 + f * sw;
    return sx0 + sw; // the snowcap's right side runs on into the rock
  };

  // ----- placement -----
  const exMap = explorerMap(list);
  const ciPad = 6 * S;
  const items = [], steps = [];
  list.forEach((c, i) => {
    const fg = figureFor(c, i, exMap.get(c.id));
    if (!fg) return;
    // Wide: the leader is scaled down just enough to stay under the deck line.
    const sc = i === 0 && wide ? Math.min(1, (L.yTop - L.headroom) / (fg.h * S)) * S : S;
    const w = fg.w * sc, h = fg.h * sc, footW = fg.footW * sc, fx = fg.fx;
    const it = { c, i, fg, sc, w, h, footW, fx };
    if (i === 0) {
      Object.assign(it, { x: L.xSummit, y: L.yTop, on: 'summit' });
    } else {
      const y = yOf(c.strength), tw = footW + 5 * S;
      const sx = snowX(y), onSnow = sx != null && sx < ridgeX(y) + tw;
      const rx = onSnow ? sx : ridgeX(y);
      // A step's riser leans back a little (rock, not masonry). On the snowcap
      // there is no step to cut: the feet take a foothold on the snow's slope.
      const mkStep = () => { if (onSnow) return null; const x1 = rx + tw, xr = x1 + 0.3 * (y - ridgeY(x1)); return { y, x0: rx, x1, xr, yr: ridgeY(xr) }; };
      let x = rx + tw / 2 + 0.5 * S, step = mkStep(), pushed = false;
      for (let tries = 0; tries < 10; tries++) {
        const a0 = x - fx * w - ciPad, a1 = x + (1 - fx) * w;
        const hit = items.find(o => {
          const hx = Math.min(a1, o.x + (1 - o.fx) * o.w) - Math.max(a0, o.x - o.fx * o.w - ciPad);
          const hy = Math.min(y, o.y) - Math.max(y - h, o.y - o.h);
          return hx > 1 && hy > 2;
        });
        const clash = step && steps.some(o => o.xr > step.x0 - 3 && o.x0 < step.xr + 3);
        if (!hit && !clash) break;
        x = (hit ? hit.x + (1 - hit.fx) * hit.w : x + footW) + fx * w + ciPad + 2 * S;
        step = null; pushed = true; // too close to a neighbour: a foothold cut flush into the face instead
      }
      let farSide = false;
      if (x + footW / 2 > rockRight(y) - 6) {
        // No room across the face at this height (a near-tie at the top): the
        // summit's far snow slope at the same altitude, else share the ridge.
        const sr = snowRightX(y), x2 = sr == null ? null : sr - footW * 0.1;
        const free = x2 != null && !items.some(o => Math.min(x2 + (1 - fx) * w, o.x + (1 - o.fx) * o.w) - Math.max(x2 - fx * w - ciPad, o.x - o.fx * o.w - ciPad) > 1 && Math.min(y, o.y) - Math.max(y - h, o.y - o.h) > 2);
        // The first spot still wins when it only grazes a neighbour (bodies overlap < 20%).
        const x1 = rx + tw / 2 + 0.5 * S;
        const graze = items.reduce((m, o) => Math.max(m, Math.min(x1 + (1 - fx) * w, o.x + (1 - o.fx) * o.w) - Math.max(x1 - fx * w, o.x - o.fx * o.w)) * (Math.min(y, o.y) - Math.max(y - h, o.y - o.h) > 2 ? 1 : 0), 0);
        if (free && graze > 0.2 * w) { x = x2; step = null; pushed = false; farSide = true; }
        else {
          // A near-tie with nowhere free: share the ledge, but fan out so each
          // figure stays readable. Try spots half a body apart on this face and
          // on the far snow slope, and take the one that covers its neighbours least.
          const cover = (cx) => items.reduce((m, o) => {
            const hx = Math.min(cx + (1 - fx) * w, o.x + (1 - o.fx) * o.w) - Math.max(cx - fx * w, o.x - o.fx * o.w);
            const hy = Math.min(y, o.y) - Math.max(y - h, o.y - o.h);
            // Hiding the leader costs double: it is the figure the poster is about.
            return hx > 0 && hy > 0 ? Math.max(m, (o.i === 0 ? 2 : 1) * (hx * hy) / Math.min(w * h, o.w * o.h)) : m;
          }, 0);
          const spots = [{ x: x1, far: false }];
          for (let k = 1; k <= 4; k++) { const cx = x1 + k * 0.5 * w; if (cx + footW / 2 <= rockRight(y) - 2) spots.push({ x: cx, far: false }); }
          // Far spots must keep the feet on the snow: past its edge is open sky.
          if (x2 != null) for (let k = 0; k <= 3; k++) { const cx = x2 + k * 0.5 * w; if (cx - footW / 2 <= sr) spots.push({ x: cx, far: true }); }
          const best = spots.map(sp => ({ ...sp, c: cover(sp.x) })).reduce((a, b2) => (b2.c < a.c - 0.05 ? b2 : a));
          x = best.x; pushed = false;
          if (best.far) { step = null; farSide = true; } else if (best.x === x1) step = mkStep(); else { step = null; pushed = true; }
        }
      }
      if (step && !steps.some(o => o.xr > step.x0 - 3 && o.x0 < step.xr + 3)) steps.push(step); else step = null;
      // On the snowcap (still beside the ridge line) the foothold is cut into the snow.
      const snow = !step && ((onSnow && !pushed) || farSide);
      Object.assign(it, { x, y, on: step ? 'step' : snow ? 'snow' : 'foothold', step });
      if (!step) it.foothold = { y, x0: x - footW / 2 - 3 * S, x1: x + footW / 2 + 3 * S, snow };
    }
    items.push(it);
  });
  // Everyone faces the peak: past the summit, an explorer turns to look back up to it.
  for (const it of items) if (it.i && it.x > peakX + 2) { it.fg = turned(it.fg); it.fx = 1 - it.fx; it.facing = 'left'; }
  const boxOf = o => ({ x0: o.x - o.fx * o.w, x1: o.x + (1 - o.fx) * o.w, y0: o.y - o.h, y1: o.y });

  // ----- the rock, with the steps cut into its ridge -----
  const ridgePts = [[baseX, baseY]];
  for (const st of [...steps].sort((a, b) => b.y - a.y)) ridgePts.push([st.x0, st.y], [st.x1, st.y], [st.xr, st.yr]);
  ridgePts.push([peakX, peakY]);
  const ridgeD = ridgePts.map(([x, y], k) => `${k ? 'L' : 'M'}${f1(x)},${f1(y)}`).join(' ');
  // The right flank's silhouette: the hull's corners, subdivided and nudged
  // across the line by a fixed, smooth wobble, so the rock ends in a broken
  // ridge rather than in ruled straight edges. Deterministic: same page, same edge.
  const wobble = (t) => 3.2 * Math.sin(t * 0.21) + 2.1 * Math.sin(t * 0.53 + 1.3) + 1.2 * Math.sin(t * 1.37 + 0.4);
  const flankRough = [];
  let walked = 0;
  for (let k = 1; k < flankPts.length; k++) {
    const [x0, y0] = flankPts[k - 1], [x1, y1] = flankPts[k];
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len / 7));
    const nx = -(y1 - y0) / (len || 1), ny = (x1 - x0) / (len || 1);
    const vertical = x0 === x1 && x0 >= edgeR; // the frame's own edge stays straight
    for (let j = 1; j <= n; j++) {
      const t = j / n, d = (j === n || vertical || k === flankPts.length - 1) ? 0 : wobble(walked + t * len);
      flankRough.push([x0 + (x1 - x0) * t + nx * d, Math.min(sceneBottom, y0 + (y1 - y0) * t + ny * d)]);
    }
    walked += len;
  }
  const rightFlank = flankRough.map(([x, y]) => `L${f1(Math.min(edgeR, x))},${f1(y)}`).join(' ');
  const mountain = `M0,${sceneBottom} L0,${f1(Math.min(baseY + 10, sceneBottom))} L${ridgeD.slice(1)} ${rightFlank} Z`;

  const contours = [], ticks = [];
  for (let p = floor; p <= 100; p += 10) {
    const y = yOf(p);
    contours.push(`<line class="ah-contour-st" x1="0" x2="${L.w}" y1="${f1(y)}" y2="${f1(y)}"/>`);
    ticks.push(`<text class="ah-mono" x="22" y="${f1(y + 4)}" font-size="${L.tickFs}" stroke="${P.paper}" stroke-width="3" paint-order="stroke">${tickLabel(L.route, p)}</text><line class="ah-guide" x1="${f1(14 + 48)}" x2="${f1(ridgeX(y) - 6)}" y1="${f1(y)}" y2="${f1(y)}"/>`);
  }
  const gTop = yOf(100) - 14, gBot = yOf(floor) + 12;
  // The scale is a plain ruled axis in the margin: no panel laid over the rock.
  const gauge = `<path d="M14,${f1(gTop)} V${f1(gBot)}" stroke="${P.navy}" stroke-width="1.2" stroke-opacity=".7" fill="none"/>`
    + `<text class="ah-sans ah-muted" x="14" y="${f1(gTop - 8)}" font-size="${L.tickFs}" font-weight="600">${esc(standing.tableText(L.route).axis)}</text>`;

  // Footholds cut flush into the face: a shadowed lower lip and a lit upper edge.
  const cut = (fh) =>
    `<path d="M${f1(fh.x0)},${f1(fh.y + 0.9)} H${f1(fh.x1)}" stroke="${P.navy}" stroke-width="${f1(1.8 * S)}" stroke-linecap="round" stroke-opacity=".85"/><path d="M${f1(fh.x0 + 1)},${f1(fh.y - 0.4)} H${f1(fh.x1 - 1)}" stroke="${P.snow}" stroke-width=".9" stroke-opacity=".75"/>`;
  const footholds = items.filter(it => it.foothold && !it.foothold.snow).map(it => cut(it.foothold)).join('');
  const snowHolds = items.filter(it => it.foothold?.snow).map(it => cut(it.foothold)).join('');
  // Step treads catch the light; their risers sit in shade.
  const treads = steps.map(st => `<path d="M${f1(st.x0)},${f1(st.y + 1.2)} H${f1(st.x1)}" stroke="${P.snow}" stroke-width=".9" stroke-opacity=".6"/><path d="M${f1(st.x1)},${f1(st.y)} L${f1(st.xr)},${f1(st.yr)} L${f1(st.xr + 4 * S)},${f1(st.yr + 4 * S)} L${f1(st.x1 + 3 * S)},${f1(st.y + 2)} Z" fill="${P.navy}" fill-opacity=".35"/>`).join('');

  // ----- motion: how each explorer got here since the comparison snapshot -----
  // Only what the data says moved: a climb, a step down, a new #1 (summit) or
  // a model new this month with no earlier place (arrive). The page animates
  // from the old spot to today's, once; otherwise the explorers stand still.
  // How far an explorer stood from today's spot when its altitude was s.
  const offsetFor = (it, s) => {
    const oy = yOf(s), dy = oy - it.y, dx = (ridgeX(oy) - ridgeX(it.y)) * (it.facing === 'left' ? -1 : 1);
    return { dx: Math.round(dx * 10) / 10, dy: Math.round(dy * 10) / 10 };
  };
  const motionOf = (it) => {
    const c = it.c;
    if (!c.compared) return null;
    if (c.oldRank == null) return c.isNew ? { kind: 'arrive', dx: 0, dy: 0 } : null;
    if (c.oldStrength == null) return null;
    const oy = yOf(c.oldStrength);
    // Past the summit the slope runs the other way, so the old spot lies to the right.
    const dy = oy - it.y, dx = (ridgeX(oy) - ridgeX(it.y)) * (it.facing === 'left' ? -1 : 1);
    if (Math.abs(dy) < 2.5 && c.oldRank === c.rank) return null;
    const kind = it.i === 0 && c.oldRank !== 1 ? 'summit' : dy > 0 ? 'climb' : 'descend';
    return { kind, dx: Math.round(dx * 10) / 10, dy: Math.round(dy * 10) / 10 };
  };

  // Timeline: each earlier day's spot for every explorer, kept clear of the
  // others on that day (the lower-ranked one steps down the slope), so a
  // scrubbed day never piles two explorers on one spot.
  const nDays = Math.max(0, ...items.map(it => it.c.hist?.length || 0));
  for (const it of items) if (it.c.hist) it.histOff = [];
  for (let k = 0; k < nDays; k++) {
    const placedDay = [];
    const here = items.filter(it => it.c.hist?.[k]).sort((a, b) => a.c.hist[k].r - b.c.hist[k].r);
    for (const it of here) {
      const h = it.c.hist[k];
      let s0 = h.s, o = offsetFor(it, s0), tries = 0;
      const boxAt = (q) => { const x = it.x + q.dx, y = it.y + q.dy; return { x0: x - it.fx * it.w - 6, x1: x + (1 - it.fx) * it.w + 6, y0: y - it.h * 1.3, y1: y }; };
      const clash = (q) => { const b = boxAt(q); return placedDay.some(p => Math.min(b.x1, p.x1) - Math.max(b.x0, p.x0) > 0.12 * it.w && Math.min(b.y1, p.y1) - Math.max(b.y0, p.y0) > 0.2 * it.h); };
      while (clash(o) && tries++ < 12) { s0 -= 1.5; o = offsetFor(it, s0); }
      const bx = boxAt(o);
      if (it.i === 0) bx.x0 -= 1.2 * it.w; // the leader's badge stands to its left
      placedDay.push(bx);
      it.histOff[k] = { ...o, r: h.r };
    }
    for (const it of items) if (it.histOff && !it.c.hist[k]) it.histOff[k] = null;
  }

  // ----- figures, shadows, badges -----
  const figures = items.map(it => {
    const { c, i, fg, sc } = it;
    const fw = fg.footW;
    const shadow = `<ellipse cx="${f1(0.18 * fw)}" cy="${f1(1.2)}" rx="${f1(0.62 * fw)}" ry="${f1(Math.max(1.1, 0.17 * fw))}" fill="${P.navy}" fill-opacity=".3" filter="url(#${uid}-soft)"/><ellipse cx="${f1(0.08 * fw)}" cy=".5" rx="${f1(0.36 * fw)}" ry="${f1(Math.max(0.6, 0.08 * fw))}" fill="${P.navy}" fill-opacity=".38"/>`;
    const focus = `<rect class="ah-focus" x="${f1(-fg.fx * fg.w - 3)}" y="${f1(-fg.h - 3)}" width="${f1(fg.w + 6)}" height="${f1(fg.h + 6)}" rx="6"/>`;
    // Inline, every explorer repeats a table row that is already a link, so it
    // stays clickable but leaves the tab order and the accessibility tree.
    // Light falling on the rock behind the figure (a soft pool of paper
    // colour, no edge), so dark machines read against dark hatching; and an ink
    // rim on the figure itself, so pale machines read against pale rock.
    const lx = (0.5 - fg.fx) * fg.w, ly = -fg.h * 0.5;
    // A pale machine (the ivory Epicycle) gets the opposite: a faint pool of
    // shade behind it and a firmer ink rim, so it reads against snow and linen.
    const pale = fg.ex?.family === 'epicycle';
    const glow = pale
      ? `<ellipse cx="${f1(lx)}" cy="${f1(ly)}" rx="${f1(fg.w * 0.55)}" ry="${f1(fg.h * 0.56)}" fill="${P.navy}" fill-opacity=".2" filter="url(#${uid}-glow)"/>`
      : `<ellipse cx="${f1(lx)}" cy="${f1(ly)}" rx="${f1(fg.w * 0.62)}" ry="${f1(fg.h * 0.6)}" fill="${P.paper}" fill-opacity=".74" filter="url(#${uid}-glow)"/>`;
    const mv = motionOf(it);
    // Height is the gap to #1, rank is the order: they can move apart. Say so
    // when they do, so a climb after losing a place isn't read as a mistake.
    const odd = mv && c.oldRank != null && ((mv.kind === 'climb' && c.rank > c.oldRank) ? ' · gap to #1 narrowed, but overtaken'
      : (mv.kind === 'descend' && c.rank < c.oldRank) ? ' · gap to #1 widened, but moved up' : '');
    const tip = (`#${i + 1} ${c.name} · ${c.behind ?? ''}`.replace(/ · $/, '')) + (odd || '');
    const mvAttr = mv ? ` data-mv="${mv.kind}" data-dx="${mv.dx}" data-dy="${mv.dy}"` : '';
    // Timeline: offset from today's spot for each earlier day ("x" = not on the board).
    const wf = mv && walkFrames(fg);
    const wfAttr = wf ? ` data-wf="${esc(wf)}"` : '';
    const histAttr = it.histOff ? ` data-hist="${it.histOff.map(o => o ? `${o.dx},${o.dy},${o.r}` : 'x').join(';')}"` : '';
    return `<a class="ah-hit" href="${href(c, false)}" data-model="${esc(c.id)}" data-tip="${esc(tip)}" data-explorer="${esc(fg.ex ? fg.ex.family : 'cast')}" data-pose="${fg.pose}" data-on="${it.on}" data-face="${it.facing || 'right'}"${mvAttr}${wfAttr}${histAttr} tabindex="-1" aria-hidden="true"><title>${esc(tip)}</title><g class="ah-mo"><g transform="translate(${f1(it.x)},${f1(it.y)}) scale(${Math.round(sc * 1000) / 1000})">${glow}${shadow}<g filter="url(#${uid}-${pale ? 'rim2' : 'rim'})"><g class="ah-st">${figureImage(fg)}</g></g>${focus}</g></g></a>`;
  }).reverse().join('\n');

  // Flag on the summit, clear of the leader's own drawing.
  const lead = items.find(it => it.i === 0);
  const flagH = wide ? 66 : 84, flagW = flagH * SCENE.flag.w / SCENE.flag.h;
  // Right of the leader, or left of it when an explorer stands there.
  const flagAt = (side) => lead ? lead.x + side * Math.max(20 * S, (side > 0 ? 1 - lead.fx : lead.fx) * lead.w + 6 * S) - (side > 0 ? 0 : flagW * 0.15) : L.xSummit + 20 * S;
  const flagHits = (x) => items.some(o => o !== lead && Math.min(x + flagW, o.x + (1 - o.fx) * o.w) - Math.max(x - 4, o.x - o.fx * o.w) > 0 && o.y - o.h < L.yTop + 8);
  const fxF = flagHits(flagAt(1)) && !flagHits(flagAt(-1) - flagW) ? flagAt(-1) - flagW * 0.85 : flagAt(1);
  const summit = layer('summit', ax, ay, sw);
  const fyF = sy0 + summitSurface((fxF - sx0) / sw) * shh + 3;
  const flag = layer('flag', fxF, fyF, flagW);

  // Rank badges, one layer above every figure, placed at the first spot clear
  // of every figure and badge, with a little air between neighbouring badges.
  const br = 7.5 * S, gap = 3 * S;
  const placed = [];
  const obstacles = items.map(boxOf).concat([{ x0: fxF - 4, x1: fxF + flagH * SCENE.flag.w / SCENE.flag.h, y0: fyF - flagH, y1: fyF }]);
  const badgeSvg = items.map(it => {
    const b = boxOf(it), tall = br * 2;
    const cx = (b.x0 + b.x1) / 2;
    const tries = it.i === 0
      ? [[b.x0 - br - 9 * S, it.y - it.h * 0.7], [b.x0 - br - 9 * S, it.y - it.h * 0.95], [b.x0 - br - 18 * S, it.y - it.h * 0.55]]
      : [[cx, b.y0 - tall + br - 3 * S], [b.x0 - br - 2 * S, b.y0 + br], [b.x1 + br + 2 * S, b.y0 + br], [cx, b.y0 - tall + br - 16 * S]];
    const clear = ([x, y]) => {
      const q = { x0: x - br - 1, x1: x + br + 1, y0: y - br - 1, y1: y - br + tall + 1 };
      const hit = (o) => Math.min(q.x1, o.x1) - Math.max(q.x0, o.x0) > 0 && Math.min(q.y1, o.y1) - Math.max(q.y0, o.y0) > 0;
      const near = (o) => Math.min(q.x1 + gap, o.x1) - Math.max(q.x0 - gap, o.x0) > 0 && Math.min(q.y1 + gap, o.y1) - Math.max(q.y0 - gap, o.y0) > 0;
      return !placed.some(near) && !obstacles.some((o, k) => k !== items.indexOf(it) && hit(o)) && q.y0 > 4;
    };
    // Crowded summit: no spot clears every figure. Then at least keep badges
    // apart (a badge over a body still reads; two stacked badges don't).
    const offBadges = ([x, y]) => !placed.some(o => Math.min(x + br + 1, o.x1) - Math.max(x - br - 1, o.x0) > 0 && Math.min(y + br + 1, o.y1) - Math.max(y - br - 1, o.y0) > 0) && y - br > 4;
    const more = it.i === 0 ? [] : [[cx - tall - gap, b.y0 - tall + br - 3 * S], [cx + tall + gap, b.y0 - tall + br - 3 * S], [cx, b.y0 - 2 * tall + br - 6 * S]];
    const [x, y] = tries.find(clear) || [...tries, ...more].find(offBadges) || tries[0];
    placed.push({ x0: x - br - 1, x1: x + br + 1, y0: y - br - 1, y1: y - br + tall + 1 });
    it.badge = { x, y };
    return `<g class="ah-bdg" data-for="${esc(it.c.id)}">${badge(x, y, it.i + 1, br)}</g>`;
  }).join('');

  // ----- layers -----
  const fr = wide ? { x: -20, w: L.w + 40, base: L.yBot - 15 } : { x: -60, w: 720, base: 520 };
  const farImg = `<g transform="translate(${f1(2 * fr.x + fr.w)},0) scale(-1,1)">${layer('far-ranges', fr.x + fr.w / 2, fr.base, fr.w)}</g>`;
  const fade = inner => wide ? `<g mask="url(#${uid}-fade)">${inner}</g>` : inner;
  const mx = Math.min(0, baseX);
  const rock = `<image href="${artHref('scene', 'mountain')}" x="${f1(mx)}" y="${peakY}" width="${f1(edgeR - mx)}" height="${f1(sceneBottom - peakY)}" preserveAspectRatio="xMidYMid slice" decoding="async"/>`;
  const shade = `<path d="M${peakX},${peakY} ${rightFlank} L${f1(peakX + (sceneBottom - peakY) * 0.25)},${sceneBottom} Z" fill="${P.navy}" fill-opacity=".25" style="mix-blend-mode:multiply"/>`;
  const fgH = wide ? 60 : 56, fgW = fgH * SCENE.foreground.w / SCENE.foreground.h, stepX = fgW * 0.9, fgY = sceneBottom + 10 - fgH;
  const fgTiles = [];
  for (let x = -fgW * 0.15, k = 0; x < edgeR; x += stepX, k++) {
    const img = `<image href="${artHref('scene', 'foreground')}" x="0" y="${f1(fgY)}" width="${f1(fgW)}" height="${f1(fgH)}" decoding="async"/>`;
    fgTiles.push(k % 2 ? `<g transform="translate(${f1(x + fgW)},0) scale(-1,1)">${img}</g>` : `<g transform="translate(${f1(x)},0)">${img}</g>`);
  }
  const hem = `<path d="M12,${sceneBottom - 1} H${L.w - 12}" stroke="${P.navy}" stroke-width="1.2" stroke-dasharray="5 3" fill="none"/>`;
  const defs = `<defs>
<clipPath id="${uid}-rock"><path d="${mountain}"/></clipPath>
<clipPath id="${uid}-scene"><rect width="${L.w}" height="${sceneBottom}"/></clipPath>
${wide ? `<linearGradient id="${uid}-fadeg" gradientUnits="userSpaceOnUse" x1="${L.w - 90}" x2="${L.w - 6}" y1="0" y2="0"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
<mask id="${uid}-fade" maskUnits="userSpaceOnUse" x="0" y="0" width="${L.w}" height="${L.h}"><rect width="${L.w}" height="${L.h}" fill="url(#${uid}-fadeg)"/></mask>` : ''}
<filter id="${uid}-soft" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="1.3"/></filter><filter id="${uid}-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="7"/></filter><filter id="${uid}-rim" x="-10%" y="-10%" width="120%" height="120%"><feMorphology in="SourceAlpha" operator="dilate" radius="1.1" result="d"/><feGaussianBlur in="d" stdDeviation=".6" result="b"/><feFlood flood-color="#1c2940" flood-opacity=".7"/><feComposite in2="b" operator="in" result="rim"/><feMerge><feMergeNode in="rim"/><feMergeNode in="SourceGraphic"/></feMerge></filter><filter id="${uid}-rim2" x="-12%" y="-12%" width="124%" height="124%"><feMorphology in="SourceAlpha" operator="dilate" radius="1.5" result="d"/><feGaussianBlur in="d" stdDeviation=".5" result="b"/><feFlood flood-color="#1c2940" flood-opacity=".9"/><feComposite in2="b" operator="in" result="rim"/><feMerge><feMergeNode in="rim"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>`;
  const svg = `${defs}
<g aria-hidden="true" clip-path="url(#${uid}-scene)">
${fade(`${farImg}
<g clip-path="url(#${uid}-rock)">${rock}${shade}${contours.join('')}${footholds}</g>`)}
<path d="${ridgeD}" class="ah-ridge"/>${treads}
${fade(fgTiles.join('') + hem)}
${summit}${snowHolds}
${gauge}${ticks.join('')}
<g class="ah-flag">${flag}</g>
</g>
${figures}
<g aria-hidden="true" pointer-events="none">${badgeSvg}</g>`;
  return { svg, items, steps, ridgePts, sceneBottom, ridgeX, snowX, snowRightX, rockRight, yTop: L.yTop };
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

function header(r, st, wide, w = wide ? WIDE.w : NARROW.w) {
  if (wide) {
    const kick = `<text class="ah-kick" x="24" y="40" font-size="12">THE ASCENT · ${esc(r.label.toUpperCase())}</text>`;
    // One line each; a long headline (two long model names) shrinks to fit the width.
    return { bottom: 118, svg: `${kick}
<text class="ah-serif" x="24" y="84" font-size="${fitSize(st.headline, 34, w - 48, EM.serif)}" font-weight="600">${esc(st.headline)}</text>
<text class="ah-sans ah-muted" x="24" y="112" font-size="${fitSize(st.deck, w < WIDE.w ? 16 : 15, w - 48, EM.sans)}">${esc(st.deck)}</text>` };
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
    // A value too long for its column wraps to a second line (never cut short).
    const maxChars = Math.floor((cw - 12) / (fs * 0.62));
    const lines = v.length > maxChars ? balanced(v, maxChars).slice(0, 2) : [v];
    const fsv = lines.length > 1 ? fs * 0.92 : fs;
    out.push(`<line class="ah-rule" x1="${f1(cx)}" x2="${f1(cx + cw - 12)}" y1="${f1(cy)}" y2="${f1(cy)}"/>
<text class="ah-kick" x="${f1(cx)}" y="${f1(cy + fs + 4)}" font-size="${f1(fs * 0.78)}" style="fill:${P.muted}">${k}</text>
${lines.map((l, j) => `<text class="ah-mono" x="${f1(cx)}" y="${f1(cy + fs * 2.35 + 4 + j * fsv * 1.2)}" font-size="${f1(fsv)}">${esc(l)}</text>`).join('')}`);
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
  const L = { ...WIDE, route: opts.route }, H = L.h, uid = opts.id, st = opts.story;
  const svg = vectorScene(list, L, uid, H);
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
  const legend = `<text class="ah-sans ah-muted" x="24" y="${H - 92}" font-size="11">${standing.isElo(opts.route) ? 'Altitude = win chance vs the leader (50% = even odds)' : 'Altitude = agent score points behind the leader'} · $ = blended price per 1M tokens (3 input : 1 output) · click any climber or row for details</text>`;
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
  const L = { ...NARROW, route: opts.route }, uid = opts.id, st = opts.story;
  const head = header(opts.route, st, false);
  // Push the scene down when the headline block reaches the summit band
  // (flag and leader's head start ~114 units above L.yTop).
  const dy = Math.max(0, Math.ceil(head.bottom + 14 - (L.yTop - 114)));
  const fs = 18, factsTop = dy + L.yBot + 84, factsBottom = factsTop + 3 * fs * 3.6 + fs * 2.35 + 4;
  const measuredY = factsBottom + 40, rowH = 88, pad = (rowH - 36) / 2;
  const rowsTop = measuredY + 14 + 24 + pad;
  const H = Math.ceil(rowsTop + (list.length - 1) * rowH + 12 + pad + 24);
  const svg = vectorScene(list, L, uid, H);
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

/**
 * Homepage art: kicker, headline and deck over the painted scene, nothing else
 * (the standings and the answers are HTML). Wide sits beside the table; narrow
 * sits above it. Transparent: the poster's linen shows through.
 */
function renderArt(list, opts) {
  const wide = opts.layout !== 'narrow';
  const base = wide ? ART_WIDE : ART_NARROW, uid = opts.id, st = opts.story;
  const head = header(opts.route, st, wide, base.w);
  // Narrow: push the scene down when the headline block reaches the summit band.
  const dy = wide ? 0 : Math.max(0, Math.ceil(head.bottom + 14 - (base.yTop - 114)));
  const H = wide ? base.h : dy + base.sceneBottom;
  const L = { ...base, route: opts.route, h: base.sceneBottom };
  const sc = SCENE ? artScene(list.slice(0, base.n), L, uid) : { svg: vectorScene(list.slice(0, base.n), L, uid, base.sceneBottom) };
  return { placement: sc, svg: wrap(base.w, H, uid, opts, `${dy ? `<g transform="translate(0,${dy})">${sc.svg}</g>` : sc.svg}
${head.svg}`) };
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
        vs: standing.short(m, r, i === 0), vsText: standing.phrase(m, r, i === 0), behind: standing.tableCell(m, r, i === 0),
        price: m.price?.blended_per_mtok ?? null,
        move: j >= 0 ? j - i : 0, oldRank: j >= 0 ? j + 1 : null, isNew: !!isNew, isValue: m.id === valueId && i > 0,
        compared: !!old,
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
    desc: `${st.deck} Illustrated chart of the ${r.capability_metric.name} board: altitude is ${altitudeMeaning(r)}. A bar beside each figure spans its 95% interval on the same scale; where bars overlap, this data can't separate those models. Altitude shows today's standings, not progress over time. Standings: ${climbers.slice(0, n).map((c, i) => `${i + 1}. ${standingText(c, i)}`).join('; ')}.`,
    ...extra,
  };
}

/** The stitched variant band (colour = model line, dashes = version), as a small inline SVG. */
function variantSwatch(v) {
  const dashes = Array.from({ length: v.dashes }, (_, k) => `<path d="M${f1(3 + k * 3.6)},4 h2" stroke="${P.navy}" stroke-width="1.1"/>`).join('');
  return `<svg class="ah-sw" viewBox="0 0 18 8" width="16" height="7" aria-hidden="true"><rect x=".4" y="1.8" width="17.2" height="4.4" rx="1" fill="${v.hex}" stroke="${P.navy}" stroke-width=".7"/>${dashes}</svg>`;
}

/**
 * The standings as an HTML table: rank, model (provider colour mark, variant
 * band, NEW / VALUE), the gap to #1 in the board's own units, the week's
 * move and the blended price, each column with its unit in the header. Every
 * model name is a link that opens the model panel; the whole row is its target.
 */
function standingsTable(list, r, previous) {
  const T = standing.tableText(r);
  const exMap = explorerMap(list);
  const since = previous?.generated_at ? shortDate(previous.generated_at) : null;
  const move = (c) => {
    if (!previous) return '<span class="ah-mv" aria-label="not tracked yet">—</span>';
    if (c.oldRank == null) return '<span class="ah-mv">new</span>';
    if (c.move > 0) return `<span class="ah-up"><span aria-hidden="true">▲${c.move}</span><span class="sr-only">up ${c.move}</span></span>`;
    if (c.move < 0) return `<span class="ah-dn"><span aria-hidden="true">▼${-c.move}</span><span class="sr-only">down ${-c.move}</span></span>`;
    return '<span class="ah-mv"><span aria-hidden="true">–</span><span class="sr-only">no change</span></span>';
  };
  const rows = list.map((c, i) => {
    const ex = exMap.get(c.id);
    const tag = c.isNew ? ' <span class="ah-tag">NEW</span>' : c.isValue ? ' <span class="ah-tag ah-val">VALUE</span>' : '';
    return `<tr><td class="ah-rk">${i + 1}</td><th scope="row"><span class="ah-mark" style="background:${charFor(c.provider).jacket}" aria-hidden="true"></span>${ex ? variantSwatch(ex.variant) : '<span class="ah-sw" aria-hidden="true"></span>'}<a href="${href(c, false)}" data-model="${esc(c.id)}">${esc(c.name)}</a>${tag}</th><td class="n">${esc(c.behind)}</td><td class="n">${move(c)}</td><td class="n">${esc(usdShort(c.price))}</td></tr>`;
  }).join('\n');
  const providers = [...new Set(list.map(c => c.provider))];
  const key = providers.map(p => {
    const ex = exMap.get(list.find(c => c.provider === p && exMap.has(c.id))?.id);
    const label = `<i style="background:${charFor(p).jacket}" aria-hidden="true"></i>${esc(p.replace(/ \(.*\)$/, ''))}${ex ? ` · ${esc(ex.name)}` : ''}`;
    const about = ex && Object.values(EXPLORERS?.families || {}).find(f => f.family === ex.family)?.about;
    // A named explorer opens a short note: what the instrument is, how ours is
    // drawn, and why companies get characters at all. <details> works with a
    // tap, a click or the keyboard, with no script.
    return about
      ? `<details class="ah-ex"><summary>${label}</summary><div class="ah-exnote"><b>${esc(ex.name.replace(/^the /, 'The '))}.</b> ${esc(about.what)} ${esc(about.drawn)}${EXPLORERS.why ? ` ${esc(EXPLORERS.why)}` : ''}</div></details>`
      : `<span>${label}</span>`;
  }).join('');
  return `<table class="ah-table">
<caption>Standings · top ${list.length}</caption>
<colgroup><col class="c-rk"><col><col class="c-gap"><col class="c-mv"><col class="c-pr"></colgroup>
<thead><tr><th scope="col" class="ah-rk"><abbr title="Rank">#</abbr></th><th scope="col">Model</th><th scope="col" class="n">${esc(T.head)}<span class="ah-u">${esc(T.unit)}</span></th><th scope="col" class="n">7-day<span class="ah-u">places</span></th><th scope="col" class="n">Price<span class="ah-u">$ per 1M tokens, blended<span class="ah-u2"> (3 input : 1 output)</span></span></th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<div class="ah-key">${key}</div>
<p class="ah-explain">${esc(T.explainer)}${since ? ` 7-day = places gained (▲) or lost (▼) since ${esc(since)}.` : ''}</p>`;
}

/**
 * Name labels on the picture: hovering an explorer, or hovering or focusing its
 * row in the standings, shows "#rank Name · gap" above that explorer and rings
 * it. Clicks still open the model panel. Without JS the SVG <title> still gives
 * the browser's own tooltip; with JS those are removed so only one label shows.
 */
const TIP_JS = `(function(){var art=document.querySelector('.ah-art');if(!art)return;var tip=art.querySelector('.ah-tip');
art.querySelectorAll('a.ah-hit title').forEach(function(t){t.remove()});
var cur=null;function vis(a){var r=a.getBoundingClientRect();return r.width>0&&r.height>0}
function show(a){if(!a||!vis(a))return hide();if(cur)cur.classList.remove('ah-on');cur=a;a.classList.add('ah-on');
var f=(a.querySelector('.ah-focus')||a).getBoundingClientRect(),b=art.getBoundingClientRect();tip.textContent=a.getAttribute('data-tip');tip.hidden=false;
var w=tip.offsetWidth,h=tip.offsetHeight,x=f.left-b.left+f.width/2-w/2,y=f.top-b.top-h-6;
x=Math.max(2,Math.min(b.width-w-2,x));if(y<2)y=f.bottom-b.top+6;tip.style.left=x+'px';tip.style.top=y+'px'}
function hide(){if(cur)cur.classList.remove('ah-on');cur=null;tip.hidden=true}
function fig(id){var all=art.querySelectorAll('a.ah-hit[data-model]');for(var k=0;k<all.length;k++)if(all[k].getAttribute('data-model')===id&&vis(all[k]))return all[k]}
art.addEventListener('pointerover',function(e){var a=e.target.closest&&e.target.closest('a.ah-hit');if(a)show(a)});
art.addEventListener('pointerout',function(e){var a=e.target.closest&&e.target.closest('a.ah-hit');if(a&&!(e.relatedTarget&&a.contains(e.relatedTarget)))hide()});
var tb=document.querySelector('.ah-table');if(tb){tb.addEventListener('pointerover',function(e){var l=e.target.closest('tr')&&e.target.closest('tr').querySelector('a[data-model]');if(l)show(fig(l.getAttribute('data-model')))});
tb.addEventListener('pointerleave',hide);tb.addEventListener('focusin',function(e){var l=e.target.closest('a[data-model]');if(l)show(fig(l.getAttribute('data-model')))});tb.addEventListener('focusout',hide)}
addEventListener('resize',hide)})();`;

/**
 * Motion: explorers move only when the standings changed since the comparison
 * snapshot. Each one with data-mv walks from its old spot to today's (climb in
 * short steps, descend more slowly, a new #1 raises the flag, a new model fades
 * in at its rank), once per change set per visitor. Otherwise they stand still,
 * apart from a rare small shift of weight. Nothing moves for prefers-reduced-motion.
 */
const MOTION_JS = `(function(){var art=document.querySelector('.ah-art');if(!art||!art.animate)return;
var rm=matchMedia('(prefers-reduced-motion: reduce)');if(rm.matches)return;
var sig=art.getAttribute('data-moves')||'',btn=art.closest('.climb-fig')&&art.closest('.climb-fig').querySelector('.ah-replay');
function svgs(){var cur=document.querySelector('.ah-art')||art;return [].slice.call(cur.querySelectorAll('svg')).filter(function(s){return s.getBoundingClientRect().width>0})}
function tr(x,y,r){return 'translate('+x.toFixed(2)+'px,'+y.toFixed(2)+'px)'+(r!=null?' rotate('+r.toFixed(2)+'deg)':'')}
function walk(dx,dy,n,up,lean){var f=[],m=n*14,j;for(j=0;j<=m;j++){var t=j/m,u=t*t*(3-2*t),q=Math.PI*2*n*u,p=u-0.55*Math.sin(q)/(Math.PI*2*n),a=1-p,
bob=-(up?1.3:0.7)*Math.pow(Math.sin(q/2),2);f.push({transform:tr(dx*a,dy*a+bob,lean==null?null:lean*(0.6+0.4*Math.pow(Math.sin(q/2),2))*Math.sin(Math.PI*t)),offset:t})}return f}
var NS='http://www.w3.org/2000/svg';
function frames(a,dur,delay){var wf=a.getAttribute('data-wf'),st=a.querySelector('.ah-st');if(!wf||!st)return;var p=wf.split('|'),mir=p[0]==='1',url=p[1],fr=p[2].split(';'),n=fr.length,cyc=1000;
var g=document.createElementNS(NS,'g');g.setAttribute('class','ah-wf');st.parentNode.insertBefore(g,st.nextSibling);
fr.forEach(function(f,i){var q=f.split(',').map(Number),im=document.createElementNS(NS,'image');im.setAttribute('href',url.replace('%',i+1));im.setAttribute('x',q[2]);im.setAttribute('y',q[3]);im.setAttribute('width',q[0]);im.setAttribute('height',q[1]);im.setAttribute('preserveAspectRatio','none');
if(mir)im.setAttribute('transform','matrix(-1 0 0 1 '+(2*q[2]+q[0])+' 0)');im.style.opacity=0;g.appendChild(im);
im.animate([{opacity:0,offset:0},{opacity:0,offset:i/n},{opacity:1,offset:i/n},{opacity:1,offset:(i+1)/n},{opacity:0,offset:(i+1)/n},{opacity:0,offset:1}],{duration:cyc,delay:delay,iterations:Math.max(1,Math.round(dur/cyc))})});
st.animate([{opacity:0},{opacity:0}],{duration:Math.max(1,Math.round(dur/cyc))*cyc,delay:delay});
setTimeout(function(){g.remove()},delay+Math.max(1,Math.round(dur/cyc))*cyc+50)}
var busy=false;
function play(){if(busy)return;busy=true;var end=0;svgs().forEach(function(svg){var mv=[].slice.call(svg.querySelectorAll('a.ah-hit[data-mv]'));
mv.forEach(function(a,k){var kind=a.getAttribute('data-mv'),dx=+a.getAttribute('data-dx')||0,dy=+a.getAttribute('data-dy')||0;
var g=a.querySelector('.ah-mo'),b=svg.querySelector('.ah-bdg[data-for="'+a.getAttribute('data-model')+'"]'),delay=400+k*260;
if(kind==='arrive'){dx=a.getAttribute('data-face')==='left'?16:-16;dy=14}
var up=kind!=='descend',n=Math.max(3,Math.min(9,Math.round(Math.hypot(dx,dy)/12))),dur=n*(up?950:1150),dir=dx>0?-1:1,els=[g,b].filter(Boolean);
if(g){g.style.transformBox='fill-box';g.style.transformOrigin='50% 100%';g.animate(walk(dx,dy,n,up,dir*(up?2.2:1.2)),{duration:dur,delay:delay,fill:'backwards'})}
if(b)b.animate(walk(dx,dy,n,up,null),{duration:dur,delay:delay,fill:'backwards'});
frames(a,dur,delay);
if(kind==='arrive')els.forEach(function(e){e.animate([{opacity:0},{opacity:1,offset:0.35},{opacity:1}],{duration:dur,delay:delay,fill:'backwards'})});
if(kind==='summit'){var fl=svg.querySelector('.ah-flag');if(fl)fl.animate([{transform:'scaleY(.05)',opacity:.2},{transform:'scaleY(1)',opacity:1}],{duration:1100,delay:delay+dur,easing:'ease-out',fill:'backwards'})}
end=Math.max(end,delay+dur+1100)})});setTimeout(function(){busy=false},end)}
if(sig){if(btn){btn.hidden=false;btn.addEventListener('click',play)}setTimeout(play,500)}
if(!window.__albIdle){window.__albIdle=1;setInterval(function(){if(document.hidden||rm.matches||busy)return;var s=svgs()[0];if(!s)return;var all=s.querySelectorAll('a.ah-hit:not(.ah-on) .ah-mo');if(!all.length)return;
var g=all[Math.floor(Math.random()*all.length)];g.animate([{transform:'translate(0,0)'},{transform:'translate(.7px,-.5px)'},{transform:'translate(0,0)'}],{duration:1800,easing:'ease-in-out'})},11000)}})();`;

/**
 * The woven ribbons: thirty days of rank under the mountain, one thread per
 * model in today's top ten. Days run left to right, rank #1 is the top lane.
 * Each thread is its company's colour with its model line stitched along it
 * (the same band as in the table). On each day's span the thread that ranks
 * better at the end of it is woven over the other, so a climber visibly
 * passes over the model it overtakes. A thread below #10 sinks into the
 * selvage at the bottom; a model not yet released starts where it arrives.
 */
function weaveBand(list, days, today, layout, uid) {
  const wide = layout !== 'narrow';
  const W = wide ? 720 : 400, fs = wide ? 11 : 12.5;
  const left = wide ? 52 : 30, right = W - (wide ? 168 : 132), top = wide ? 30 : 32, lane = wide ? 13 : 14.5;
  const nL = Math.min(10, list.length), sel = top + nL * lane + (wide ? 6 : 8), H = sel + (wide ? 34 : 44);
  const all = days.concat([today]), n = all.length, dx = (right - left) / (n - 1);
  const xOf = k => left + k * dx, yOf = r => r == null ? null : r > nL ? sel : top + (r - 0.5) * lane;
  const exMap = explorerMap(list.slice(0, ART_WIDE.n));
  const sw = wide ? 1 : 1.05;
  // Each thread's rank on each day (today from the live standings).
  const ranks = list.slice(0, nL).map((c, i) => (c.hist || []).map(h => h ? h.r : null).concat([i + 1]));
  // Each thread joins its observed days; a day with no observation is bridged
  // (drawn fainter). Spans are woven in order of the day they end on, and on
  // each day the better-ranked thread goes on top.
  const spans = [];
  list.slice(0, nL).forEach((c, i) => {
    let prev = null;
    ranks[i].forEach((r, k) => { if (r == null) return; if (prev != null) spans.push({ i, k0: prev, k1: k, r0: ranks[i][prev], r1: r }); prev = k; });
  });
  spans.sort((a, b) => a.k1 - b.k1 || b.r1 - a.r1);
  const segs = spans.map(({ i, k0, k1, r0, r1 }) => {
    const c = list[i], y0 = yOf(r0), y1 = yOf(r1), x0 = xOf(k0), x1 = xOf(k1), xm = (x0 + x1) / 2;
    const d = `M${f1(x0)},${f1(y0)} C${f1(xm)},${f1(y0)} ${f1(xm)},${f1(y1)} ${f1(x1)},${f1(y1)}`;
    const ex = exMap.get(c.id), jacket = charFor(c.provider).jacket, line = ex?.variant?.hex || P.snow;
    const faint = (r0 > nL && r1 > nL) || k1 - k0 > 1;
    return `<g class="rb" data-m="${esc(c.id)}"${faint ? ' opacity=".45"' : ''}><path d="${d}" stroke="${P.navy}" stroke-width="${f1(5.4 * sw)}" stroke-linecap="round" fill="none"/><path d="${d}" stroke="${jacket}" stroke-width="${f1(3.8 * sw)}" stroke-linecap="round" fill="none"/><path d="${d}" stroke="${line}" stroke-width="${f1(1.1 * sw)}" stroke-dasharray="${f1(2.2 * sw)} ${f1(2.4 * sw)}" fill="none" opacity=".9"/></g>`;
  });
  // A knot where a thread starts partway along: the day its model arrived.
  const knots = list.slice(0, nL).map((c, i) => {
    const k = ranks[i].findIndex(r => r != null);
    if (k <= 0) return '';
    return `<g class="rb" data-m="${esc(c.id)}"><circle cx="${f1(xOf(k))}" cy="${f1(yOf(ranks[i][k]))}" r="${f1(3.6 * sw)}" fill="${charFor(c.provider).jacket}" stroke="${P.navy}" stroke-width="${f1(1.3 * sw)}"/></g>`;
  }).join('');
  // Loom: faint warp lines for the lanes, a weft line per day, a selvage for "below #10".
  const warp = Array.from({ length: nL }, (_, j) => `<line x1="${left}" x2="${right}" y1="${f1(top + (j + 0.5) * lane)}" y2="${f1(top + (j + 0.5) * lane)}" stroke="${P.navy}" stroke-opacity=".08"/>`).join('');
  const weft = all.map((_, k) => `<line x1="${f1(xOf(k))}" x2="${f1(xOf(k))}" y1="${top - 4}" y2="${f1(sel + 4)}" stroke="${P.navy}" stroke-opacity="${k === n - 1 ? '.3' : '.07'}"/>`).join('');
  const selvage = `<path d="M${left},${f1(sel)} H${right}" stroke="${P.navy}" stroke-opacity=".35" stroke-dasharray="4 3"/><text x="${left - 6}" y="${f1(sel + fs * 0.35)}" font-size="${f1(fs * 0.82)}" text-anchor="end" class="ah-sans ah-muted">&gt;${nL}</text>`;
  const lanesLbl = Array.from({ length: nL }, (_, j) => `<text x="${left - 6}" y="${f1(top + (j + 0.5) * lane + fs * 0.35)}" font-size="${f1(fs * 0.82)}" text-anchor="end" class="ah-mono ah-muted">${j + 1}</text>`).join('');
  const md = (s) => { const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; return `${m[+s.slice(5, 7) - 1]} ${+s.slice(8, 10)}`; };
  const dates = `<text x="${left}" y="${f1(H - 8)}" font-size="${fs}" class="ah-sans ah-muted">${md(all[0])}</text><text x="${f1(xOf(Math.floor((n - 1) / 2)))}" y="${f1(H - 8)}" font-size="${fs}" text-anchor="middle" class="ah-sans ah-muted">${md(all[Math.floor((n - 1) / 2)])}</text><text x="${right}" y="${f1(H - 8)}" font-size="${fs}" text-anchor="end" class="ah-sans ah-muted">Today</text>`;
  // Today's end of each thread: its rank badge and name.
  // Today's end of each thread: its rank badge and name. During playback the
  // label rides the leading edge of its thread (data-p: x,y,rank per day, x = absent).
  const ends = list.slice(0, nL).map((c, i) => {
    const p = ranks[i].map((r, k) => r == null ? 'x' : `${f1(xOf(k) - right)},${f1(yOf(r) - yOf(i + 1))},${r > nL ? '' : r}`).join(';');
    return `<g class="rb ah-end" data-m="${esc(c.id)}" data-p="${p}"><g class="ah-endi">${badge(right + 12 * sw, yOf(i + 1), i + 1, 5.8 * sw)}<text x="${f1(right + 22 * sw)}" y="${f1(yOf(i + 1) + fs * 0.35)}" font-size="${fs}" class="ah-sans">${esc(clip(c.name, wide ? 22 : 15))}</text></g></g>`;
  }).join('');
  const title = `<text x="${left}" y="${f1(top - 12)}" font-size="${fs}" font-weight="600" class="ah-sans">Rank, day by day · last ${n} days</text>`;
  // Playback weaves the cloth from the left: the clip grows one day at a time.
  const loom = `<clipPath id="${uid}-loom"><rect class="ah-loomr" x="0" y="0" width="${W}" height="${f1(H)}"/></clipPath>`;
  return `<svg class="ah-weave ${wide ? 'climb-wide' : 'climb-narrow'}" viewBox="0 0 ${W} ${f1(H)}" data-x0="${f1(left)}" data-dx="${f1(dx)}" data-w="${W}" role="img" aria-labelledby="${uid}-wt"><title id="${uid}-wt">Rank of today's top ${nL} on each of the last ${n} days, as woven threads: a thread that rises overtook the ones it crosses.</title>${loom}${title}${warp}${weft}${selvage}${lanesLbl}<g clip-path="url(#${uid}-loom)">${segs.join('')}${knots}</g>${ends}${dates}</svg>`;
}

/**
 * Timeline slider: drag (or press Play) to see where each explorer stood on
 * each of the last 30 days. Explorers not on the board that day fade out, and
 * the rank badges show that day's rank. Instant under reduced motion.
 */
const TIME_JS = `(function(){var box=document.querySelector('.ah-art .ah-time');if(!box)return;var art=box.closest('.ah-art');
var days=box.getAttribute('data-days').split(','),rng=box.querySelector('.ah-trange'),out=box.querySelector('.ah-tday'),btn=box.querySelector('.ah-tplay'),last=days.length-1,timer=null;
var rm=matchMedia('(prefers-reduced-motion: reduce)');box.hidden=false;
function fmt(s){var d=new Date(s+'T12:00:00Z');return d.toLocaleDateString(undefined,{month:'short',day:'numeric',timeZone:'UTC'})}
function set(k){out.textContent=k===last?'Today':fmt(days[k]);art.classList.toggle('ah-past',k!==last);
[].slice.call(art.querySelectorAll('svg.ah-weave')).forEach(function(w){var x=(+w.getAttribute('data-x0'))+k*(+w.getAttribute('data-dx')),lr=w.querySelector('.ah-loomr');if(lr){lr.style.transition=rm.matches?'none':'width .6s ease-in-out';lr.setAttribute('width',k===last?w.getAttribute('data-w'):x+1.5)}
[].slice.call(w.querySelectorAll('.ah-end')).forEach(function(e){var g=e.querySelector('.ah-endi'),q=k===last?'0,0,':(e.getAttribute('data-p').split(';')[k]||'x'),p=q.split(','),gone=q==='x',c=g.querySelector('circle'),t=g.querySelector('text');g.style.transition=rm.matches?'none':'transform .6s ease-in-out, opacity .4s';g.style.transform=gone?g.style.transform:'translate('+p[0]+'px,'+p[1]+'px)';g.style.opacity=gone?'0':'';
if(t){if(!t.hasAttribute('data-now'))t.setAttribute('data-now',t.textContent);var rk=k===last?t.getAttribute('data-now'):(p[2]||'·');t.textContent=rk;if(c){if(!c.hasAttribute('data-f'))c.setAttribute('data-f',c.getAttribute('fill'));c.setAttribute('fill',rk==='1'?'#b3371f':'#1c2940')}if(k===last&&c)c.setAttribute('fill',c.getAttribute('data-f'))}})});
[].slice.call(art.querySelectorAll('svg')).forEach(function(svg){[].slice.call(svg.querySelectorAll('a.ah-hit[data-hist]')).forEach(function(a){
var h=k===last?'0,0':(a.getAttribute('data-hist').split(';')[k]||'x'),g=a.querySelector('.ah-mo'),b=svg.querySelector('.ah-bdg[data-for="'+a.getAttribute('data-model')+'"]'),p=h.split(','),gone=h==='x';
var t=gone?'':'translate('+p[0]+'px,'+p[1]+'px)',tr=rm.matches?'none':'transform .6s ease-in-out, opacity .4s';
[g,b].forEach(function(e){if(!e)return;e.style.transition=tr;e.style.transform=t;e.style.opacity=gone?(e===b?'0':'.18'):''});
if(b){var tx=b.querySelector('text');if(tx){if(!tx.hasAttribute('data-now'))tx.setAttribute('data-now',tx.textContent);tx.textContent=gone?'':(k===last?tx.getAttribute('data-now'):(p[2]||tx.getAttribute('data-now')))}}})})}
rng.addEventListener('input',function(){stop();set(+rng.value)});
function stop(){if(timer){clearInterval(timer);timer=null;btn.textContent='Play'}}
btn.addEventListener('click',function(){if(timer)return stop();var k=+rng.value>=last?0:+rng.value;btn.textContent='Pause';rng.value=k;set(k);
timer=setInterval(function(){k++;rng.value=k;set(k);if(k>=last)stop()},rm.matches?400:700)})})();`;

/** Point at a thread or an explorer: its thread stands out and the rest fade. */
const WEAVE_JS = `(function(){var art=document.querySelector('.ah-art');if(!art||!art.querySelector('svg.ah-weave'))return;
function mark(id){[].slice.call(art.querySelectorAll('svg.ah-weave')).forEach(function(w){w.classList.toggle('hl',!!id);[].slice.call(w.querySelectorAll('.rb')).forEach(function(g){g.classList.toggle('on',g.getAttribute('data-m')===id)})})}
art.addEventListener('mouseover',function(e){var t=e.target.closest&&e.target.closest('.rb,[data-model]');if(!t)return mark(null);mark(t.getAttribute('data-m')||t.getAttribute('data-model'))});
art.addEventListener('mouseleave',function(){mark(null)});
art.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('.rb');if(!t)return;var a=art.querySelector('a.ah-hit[data-model="'+t.getAttribute('data-m')+'"]');if(a)a.click()})})();`;

/** The mountains people can switch between on the homepage, in this order. */
const HERO_BOARDS = [['agentic', 'Agents'], ['coding', 'Coding'], ['math', 'Maths'], ['general', 'General']];

/**
 * Board switcher: each tab is a link to that board's page (no-JS fallback);
 * with JS it fetches that mountain's prebuilt fragment and swaps it in place.
 * Installed once, by event delegation, so swapped-in copies don't stack.
 */
const SWITCH_JS = `(function(){if(window.__albSw)return;window.__albSw=1;
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('.ah-tabs a[data-board]');if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.button)return;
var fig=a.closest('.climb-fig');if(!fig||!window.fetch)return;e.preventDefault();if(a.getAttribute('aria-current'))return;fig.setAttribute('aria-busy','true');
fetch('/hero/frag-'+a.getAttribute('data-board')+'.html').then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(h){var t=document.createElement('div');t.innerHTML=h;var nf=t.querySelector('.climb-fig');if(!nf)throw 0;
fig.replaceWith(nf);nf.querySelectorAll('script').forEach(function(s){var n=document.createElement('script');n.textContent=s.textContent;s.replaceWith(n)});var na=nf.querySelector('.ah-tabs a[aria-current]');if(na)na.focus()}).catch(function(){location.href=a.href})})})();`;

function heroTabs(d, task) {
  const boards = HERO_BOARDS.filter(([t]) => d.routes?.[t]);
  if (boards.length < 2) return '';
  return `<div class="ah-tabs" role="navigation" aria-label="Choose a mountain">${boards.map(([t, label]) =>
    `<a href="/best-model-for-${t}.html" data-board="${t}"${t === task ? ' aria-current="true"' : ''}>${label}</a>`).join('')}</div>`;
}

/** The five answers as HTML: label over value, values wrap instead of being cut. */
const factsHtml = (facts) => `<dl class="ah-facts">${facts.map(([k, v]) => `<div><dt>${esc(k.charAt(0) + k.slice(1).toLowerCase())}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;

function heroInline(d, task = 'agentic', previous = null, timeline = []) {
  const r = d.routes?.[task];
  const climbers = boardClimbers(d, task, previous);
  if (!r || !climbers || climbers.length < 3) return '';
  // Where each explorer stood on each earlier day (altitude and rank, or null
  // when it was not on the board), for the timeline slider.
  const days = (timeline || []).filter(t => t.snap?.routes?.[task]);
  if (days.length >= 5) {
    const byDay = days.map(t => new Map(boardClimbers(d, task, t.snap).map(c => [c.id, c])));
    for (const c of climbers) c.hist = byDay.map(m => { const o = m.get(c.id); return o && o.oldStrength != null ? { s: o.oldStrength, r: o.oldRank } : null; });
  }
  const histDays = days.length >= 5 ? days.map(t => t.day) : null;
  const optsW = sceneOpts(d, r, climbers, previous, { layout: 'wide', id: 'ah-w', className: 'climb climb-wide' });
  const optsN = sceneOpts(d, r, climbers, previous, { layout: 'narrow', id: 'ah-n', className: 'climb climb-narrow' });
  const wide = renderArt(climbers, optsW), narrow = renderArt(climbers, optsN);
  const exMap = explorerMap(climbers.slice(0, ART_WIDE.n));
  const fams = [...new Set([...exMap.values()].map(e => e.name))];
  const linen = SCENE ? ` style="background-image:url(${artHref('scene', 'linen')})"` : '';
  // The moves this picture shows, as one signature: the page plays them once
  // per visitor and plays again only when the set of moves changes.
  const moved = climbers.slice(0, ART_WIDE.n).filter(c => c.oldRank !== c.rank && (c.oldRank != null || c.isNew));
  const sig = previous ? moved.map(c => `${c.id}:${c.oldRank ?? 'new'}>${c.rank}`).join('|') : '';
  return `<figure class="climb-fig">
${heroTabs(d, task)}
<div class="ah-poster"${linen}>
<div class="ah-grid">
<div class="ah-art"${sig ? ` data-moves="${esc(sig)}"` : ''}>
${wide.svg}
${narrow.svg}
${histDays ? weaveBand(climbers, histDays, d.generated_at.slice(0, 10), 'wide', 'ah-ww') + weaveBand(climbers, histDays, d.generated_at.slice(0, 10), 'narrow', 'ah-wn') : ''}
<div class="ah-tip" role="status" aria-live="polite" hidden></div>
${histDays ? `<div class="ah-time" data-days="${esc(histDays.concat(d.generated_at.slice(0, 10)).join(','))}" hidden><button type="button" class="ah-tplay" aria-label="Play the last ${histDays.length + 1} days">Play</button><input type="range" class="ah-trange" min="0" max="${histDays.length}" value="${histDays.length}" step="1" aria-label="Day to show on the mountain"><output class="ah-tday">Today</output></div>` : ''}
</div>
<div class="ah-side">
${standingsTable(climbers.slice(0, ART_WIDE.n), r, previous?.routes?.[task] ? previous : null)}
</div>
</div>
${factsHtml(optsW.story.facts)}
</div>
<script>${TIP_JS}</script>
<figcaption class="src">${sig ? '<button type="button" class="ah-replay" hidden>Replay this week\'s climb</button> ' : ''}Drawn from today's <a href="/best-model-for-${esc(task)}.html">${esc(r.label)}</a> board. Height is each model's gap to #1; the threads below show its rank on each of the last 30 days. <details class="ah-how"><summary>How to read this</summary>Height on the mountain is ${standing.isElo(r) ? "each model's chance of beating the leader head-to-head" : "each model's gap to the leader in Arena agent score points"}; every explorer faces the summit. The 95% interval for each score is in the full board's table. ${histDays ? `The timeline under the mountain replays the last ${histDays.length + 1} days, each day measured against that day's leader; where two explorers would share a spot, the lower-ranked one stands a little further down. ` : "Height shows today's standings only: the leader is always at the summit, so it can't show progress over time. "}${fams.length ? `Each company has its own original machine explorer (${fams.join(', ')}); the stitched band beside each name in the table tells one company's models apart (colour = model line, dashes = version). Other companies keep a climber until their machine is drawn. ` : ''}Models that moved this week walk to today's place when the page loads. Click or tap any explorer or row for details. Redrawn daily. <a href="/hero/${esc(task)}.svg">Image file</a>.</details></figcaption>
<script>${MOTION_JS}</script>
${histDays ? `<script>${TIME_JS}</script><script>${WEAVE_JS}</script>` : ''}
<script>${SWITCH_JS}</script>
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

/** The homepage art's placement (for test/hero.test.js). */
function heroPlacement(d, task = 'agentic', previous = null, layout = 'wide') {
  const r = d.routes?.[task];
  const climbers = boardClimbers(d, task, previous);
  if (!r || !climbers || climbers.length < 3) return null;
  return renderArt(climbers, sceneOpts(d, r, climbers, previous, { layout, id: 'ah-t', className: 'climb' })).placement;
}

module.exports = { heroPlacement, explorerMap, heroInline, heroData, buildHeroFiles, renderClimb, boardClimbers, story, CHARACTERS, poseFor, HERO_BOARDS };
