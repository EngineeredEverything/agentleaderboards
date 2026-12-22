// Ranking-driven hero: "The Climb". Every model on a task board is a climber
// on one mountain trail, and how far up the trail it stands is its measured
// score relative to the leader on that board. The leader plants the flag.
//
// Pure generation from the canonical data object: rebuilt by the same daily
// build that refreshes the numbers, so the scene can never disagree with the
// tables under it. Original art only (simple shapes), no logos: names appear
// as plain text, exactly as they do in the tables.
//
//   heroInline(d, task)      SVG markup + text equivalent for the homepage
//   buildHeroFiles(d, write) standalone /hero/<task>.svg for every board
//
// Accessibility: each SVG has role="img" with a <title> and <desc> that state
// the standings in words, and the homepage also carries an ordered list of the
// same standings for screen readers and text-only crawlers.

const { esc } = require('./templates');

const LAYOUTS = {
  // Wide: desktop and tablets. Trail runs up the left face to the summit.
  wide: {
    w: 1200, h: 460, n: 10, font: 13, maxName: 22,
    trail: [[60, 396], [430, 404], [640, 196], [930, 86]],
    summit: [930, 70],
    flank: 'L1000,104 C1060,140 1120,190 1200,228 L1200,460',
    ridgeBack: 'M0,460 L0,300 L150,230 L260,270 L410,170 L540,240 L700,150 L820,210 L1000,120 L1200,190 L1200,460 Z',
    ridgeFar: 'M0,460 L0,250 L120,200 L300,230 L460,130 L620,190 L760,110 L960,170 L1100,90 L1200,140 L1200,460 Z',
    snow: 'M860,110 L930,66 L1000,104 L978,112 L955,98 L936,118 L912,100 L888,122 Z',
    leaderLabel: 'right',
  },
  // Narrow: phones. Fewer climbers, bigger type, taller frame.
  narrow: {
    w: 600, h: 560, n: 6, font: 17, maxName: 18,
    trail: [[40, 486], [290, 496], [300, 260], [430, 104]],
    summit: [430, 88],
    flank: 'L475,150 C510,210 560,250 600,280 L600,560',
    ridgeBack: 'M0,560 L0,360 L110,290 L200,330 L300,230 L420,300 L520,220 L600,260 L600,560 Z',
    ridgeFar: 'M0,560 L0,300 L90,250 L220,280 L330,170 L460,230 L600,150 L600,560 Z',
    snow: 'M392,166 L430,84 L475,150 L458,160 L444,140 L430,166 L414,146 L402,170 Z',
    leaderLabel: 'left',
  },
};

// ---------- geometry ----------

const bez = ([p0, p1, p2, p3], t) => {
  const u = 1 - t;
  return [0, 1].map(k => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
};

/** Point at a fraction of the trail's length (not of the curve parameter). */
function trailSampler(ctrl) {
  const N = 400, pts = [], len = [0];
  for (let i = 0; i <= N; i++) pts.push(bez(ctrl, i / N));
  for (let i = 1; i <= N; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = len[N];
  return f => {
    const target = Math.max(0, Math.min(1, f)) * total;
    let i = 1;
    while (i < N && len[i] < target) i++;
    const seg = len[i] - len[i - 1] || 1, k = (target - len[i - 1]) / seg;
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
  };
}

/**
 * Where on the trail each climber stands, 0 = trailhead, 1 = summit.
 * Height follows the measured score, scaled between the lowest climber shown
 * and the leader. A minimum gap keeps labels readable; it can only push a
 * climber down the trail, so order always matches rank.
 */
function trailPositions(scores, minGap) {
  const hi = scores[0], lo = scores[scores.length - 1];
  const span = hi - lo || 1;
  const pos = scores.map(s => 0.04 + 0.96 * (s - lo) / span);
  pos[0] = 1;
  for (let i = 1; i < pos.length; i++) pos[i] = Math.min(pos[i], pos[i - 1] - minGap);
  const floor = pos[pos.length - 1];
  if (floor < 0.02) {
    // Not enough room: squeeze everyone proportionally, keeping the spacing rule.
    const k = (1 - 0.02) / (1 - floor);
    for (let i = 1; i < pos.length; i++) pos[i] = 1 - (1 - pos[i]) * k;
  }
  return pos;
}

// ---------- drawing ----------

const STYLE = `
.alh-sky1{stop-color:var(--alh-sky1)}.alh-sky2{stop-color:var(--alh-sky2)}
.alh-far{fill:var(--alh-far)}.alh-back{fill:var(--alh-back)}.alh-mtn{fill:var(--alh-mtn)}
.alh-snow{fill:var(--alh-snow)}.alh-trail{fill:none;stroke:var(--alh-trail);stroke-width:3;stroke-dasharray:2 9;stroke-linecap:round}
.alh-name{fill:var(--alh-text);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-weight:600}
.alh-halo{fill:var(--alh-halo);stroke:var(--alh-halo);stroke-width:5px;stroke-linejoin:round}
.alh-rank{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-weight:800;fill:#10151c}
.alh-ghost{fill:none;stroke:var(--alh-ink);stroke-width:1.6;stroke-dasharray:2 2}.alh-up{fill:var(--alh-up)}.alh-new{fill:#f0b429;font-weight:800;letter-spacing:.04em}.alh-down{fill:var(--alh-down)}
.alh-skin{fill:#f2d7b6}.alh-line{stroke:var(--alh-ink);stroke-width:2.4;stroke-linecap:round;fill:none}
.alh-pole{stroke:var(--alh-ink);stroke-width:2.5}.alh-pennant{fill:#f0b429}
.alh-cap{fill:var(--alh-muted);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}`;

// Hero palette. Inline on the homepage these derive from the page's own theme
// variables, so the scene follows light and dark mode with the rest of the page.
const VARS_INLINE = `--alh-sky1:var(--panel2);--alh-sky2:var(--bg);--alh-far:var(--panel2);--alh-back:var(--border);--alh-mtn:var(--panel);--alh-snow:var(--text);--alh-trail:var(--muted);--alh-text:var(--text);--alh-halo:var(--bg);--alh-up:var(--good);--alh-down:var(--muted);--alh-ink:var(--text);--alh-muted:var(--muted)`;
// Standalone files have no page around them, so they carry both palettes.
const VARS_FILE_DARK = `--alh-sky1:#1c2a44;--alh-sky2:#0d1117;--alh-far:#1a2230;--alh-back:#222b38;--alh-mtn:#2b3544;--alh-snow:#e6edf3;--alh-trail:#8b949e;--alh-text:#e6edf3;--alh-halo:#0d1117;--alh-up:#3fb950;--alh-down:#8b949e;--alh-ink:#e6edf3;--alh-muted:#8b949e`;
const VARS_FILE_LIGHT = `--alh-sky1:#dbe9f7;--alh-sky2:#f6f8fa;--alh-far:#d5dee8;--alh-back:#c3cfdc;--alh-mtn:#e9eef3;--alh-snow:#ffffff;--alh-trail:#57606a;--alh-text:#1f2328;--alh-halo:#ffffff;--alh-up:#1a7f37;--alh-down:#57606a;--alh-ink:#1f2328;--alh-muted:#57606a`;

const TIER = ['#f0b429', '#c9d1d9', '#d18a4a'];
const tierColor = i => TIER[i] || '#58a6ff';

/** One original climber: rounded body, backpack, helmet, walking pole. */
function climber(x, y, color, scale, rankNo, rankFont) {
  const s = scale;
  return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${s})">
<line class="alh-line" x1="-3" y1="-9" x2="-6" y2="0"/><line class="alh-line" x1="3" y1="-9" x2="5" y2="0"/>
<rect x="-10" y="-25" width="8" height="12" rx="2.5" fill="${color}" opacity=".7"/>
<rect x="-6" y="-26" width="12" height="18" rx="5" fill="${color}" stroke="#10151c" stroke-opacity=".35" stroke-width="1"/>
<line class="alh-line" x1="6" y1="-20" x2="11" y2="0"/>
<circle class="alh-skin" cx="0" cy="-31" r="5.5"/><path d="M-6,-32 A6,6 0 0 1 6,-32 Z" fill="${color}"/>
</g>
<g transform="translate(${x.toFixed(1)},${(y - 46 * s).toFixed(1)})"><circle r="${(rankFont * 0.78).toFixed(1)}" fill="${color}"/>
<text class="alh-rank" text-anchor="middle" y="${(rankFont * 0.36).toFixed(1)}" font-size="${rankFont}">${rankNo}</text></g>`;
}

/** Outline-only climber for last week's position. */
function ghostFigure(x, y, s) {
  return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${s})" class="alh-ghost">
<rect x="-6" y="-26" width="12" height="18" rx="5"/><circle cx="0" cy="-31" r="5.5"/><line x1="-3" y1="-9" x2="-6" y2="0"/><line x1="3" y1="-9" x2="5" y2="0"/></g>`;
}

const clip = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;

function moveMark(move, font) {
  if (!move) return '';
  return move > 0
    ? `<tspan class="alh-up" font-size="${font - 2}" dx="6">▲${move}</tspan>`
    : `<tspan class="alh-down" font-size="${font - 2}" dx="6">▼${-move}</tspan>`;
}

/**
 * Renders one board as a climb.
 * climbers: [{ name, score, move }] in rank order (rank 1 first).
 */
function renderClimb(climbers, opts) {
  const L = LAYOUTS[opts.layout || 'wide'];
  const list = climbers.slice(0, L.n);
  const at = trailSampler(L.trail);
  const pos = trailPositions(list.map(c => c.score), opts.layout === 'narrow' ? 0.13 : 0.085);
  const uid = opts.id || 'alh';
  const scale = opts.layout === 'narrow' ? 1.25 : 1;
  const f = L.font;

  // Place every climber first, then labels greedily: for each climber try a few
  // spots around it and take the first that stays on the canvas and clears
  // every climber, badge and earlier label. Nothing overlaps at any width.
  const spots = list.map((c, i) => (i === 0 ? L.summit : at(pos[i])));
  const figures = list.map((c, i) => climber(spots[i][0], spots[i][1], tierColor(i), scale, i + 1, Math.round(f * 0.85)));
  // Ghosts: a faint outline where a climber stood a week ago, placed with the
  // same scale as today, drawn only when it moved a visible distance.
  const hi = list[0].score, lo = list[list.length - 1].score, span = hi - lo || 1;
  const ghosts = list.map((c, i) => {
    if (c.oldScore == null) return '';
    const gp = Math.max(0, Math.min(1, 0.04 + 0.96 * (c.oldScore - lo) / span));
    if (Math.abs(gp - pos[i]) < 0.04) return '';
    const [gx, gy] = at(gp);
    return `<g opacity=".28">${ghostFigure(gx, gy, scale)}</g>`;
  }).join('');
  const taken = spots.map(([x, y]) => ({ x0: x - 13 * scale, x1: x + 13 * scale, y0: y - 56 * scale, y1: y + 2 }));
  const [sx0, sy0] = L.summit;
  taken.push({ x0: sx0 + 10, x1: sx0 + 42, y0: sy0 - 64, y1: sy0 }); // the flag
  const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const labels = [];
  list.forEach((c, i) => {
    const [x, y] = spots[i];
    const fs = i === 0 ? f + 3 : f;
    const name = clip(c.name, L.maxName);
    const tw = (name.length + (c.move ? 3 : 0) + (c.isNew ? 4 : 0) + (i ? String(i + 1).length + 2 : 0)) * fs * 0.56 + 4;
    const cands = i === 0
      ? (L.leaderLabel === 'right' ? [['start', x + 46, y - 40]] : [['end', x - 18, y - 52 * scale]])
      : [['start', x + 15 * scale, y + fs + 6], ['end', x - 15 * scale, y - 30 * scale], ['start', x + 15 * scale, y - 30 * scale],
         ['end', x - 15 * scale, y + fs + 6], ['start', x + 15 * scale, y - 12 * scale], ['end', x - 15 * scale, y - 12 * scale],
         ['middle', x, y + fs + 14], ['middle', x, y - 56 * scale - 6],
         ['start', x + 15 * scale, y + 2 * fs + 10], ['end', x - 15 * scale, y + 2 * fs + 10]];
    let pick = null;
    // Full size first, then a size smaller; a label that still cannot fit is
    // left off (its rank number stays on the climber, and the name is in the
    // SVG's description and the text list under it).
    for (const size of [fs, fs - 2]) {
      const w = tw * size / fs;
      for (const [anchor, lx, ly0] of cands) {
        const ly = ly0 > y ? ly0 - (fs - size) : ly0;
        const x0 = anchor === 'start' ? lx : anchor === 'end' ? lx - w : lx - w / 2;
        const box = { x0, x1: x0 + w, y0: ly - size, y1: ly + 4 };
        if (box.x0 < 4 || box.x1 > L.w - 4 || box.y0 < 4 || box.y1 > L.h - 22) continue;
        if (taken.some(b => hit(box, b))) continue;
        pick = { anchor, lx, ly, box, size };
        break;
      }
      if (pick) break;
    }
    if (!pick) return;
    taken.push(pick.box);
    const attrs = `x="${pick.lx.toFixed(1)}" y="${pick.ly.toFixed(1)}" font-size="${pick.size}" text-anchor="${pick.anchor}"`;
    // Rank number in front of every name but the leader's: in a crowded stretch
    // of trail it makes plain which label belongs to which climber.
    const body = `${i ? `#${i + 1} ` : ''}${esc(name)}${moveMark(c.move, f)}${c.isNew ? `<tspan class="alh-new" font-size="${f - 3}" dx="6">NEW</tspan>` : ''}`;
    // Halo drawn as a separate stroked copy: works in every SVG renderer.
    labels.push(`<text class="alh-name alh-halo" ${attrs} aria-hidden="true">${body}</text><text class="alh-name" ${attrs}>${body}</text>`);
  });

  const [sx, sy] = L.summit;
  const flag = `<line class="alh-pole" x1="${sx + 12}" y1="${sy - 4}" x2="${sx + 12}" y2="${sy - 62}"/><path class="alh-pennant" d="M${sx + 13},${sy - 62} L${sx + 40},${sy - 54} L${sx + 13},${sy - 46} Z"/>`;
  // The mountain's left face follows the trail a little below it, so the trail
  // always sits on rock whatever the layout.
  const face = []; for (let k = 0; k <= 40; k++) { const [px, py] = at(k / 40); face.push(`${px.toFixed(1)},${(py + 16).toFixed(1)}`); }
  const mountainD = `M0,${L.h} L0,${(L.trail[0][1] + 18).toFixed(1)} L${face.join(' L')} L${L.summit[0]},${L.summit[1] - 4} ${L.flank} Z`;
  const trailD = `M${L.trail[0][0]},${L.trail[0][1]} C${L.trail[1].join(',')} ${L.trail[2].join(',')} ${L.trail[3].join(',')}`;
  const words = list.map((c, i) => `${i + 1}. ${c.name}${c.move ? (c.move > 0 ? ` (up ${c.move})` : ` (down ${-c.move})`) : ''}${c.isNew ? ' (new this month)' : ''}`).join('; ');
  const title = opts.title;
  const desc = `${opts.descLead} ${words}.`;
  const caption = opts.caption
    ? `<text class="alh-cap" x="${L.w - 14}" y="${L.h - 12}" font-size="${opts.layout === 'narrow' ? 14 : 12}" text-anchor="end">${esc(opts.caption)}</text>` : '';
  const vars = opts.standalone
    ? `svg{${VARS_FILE_DARK}}@media (prefers-color-scheme: light){svg{${VARS_FILE_LIGHT}}}`
    : `#${uid}{${VARS_INLINE}}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" id="${uid}" class="${opts.className || ''}" viewBox="0 0 ${L.w} ${L.h}" role="img" aria-labelledby="${uid}-t ${uid}-d" preserveAspectRatio="xMidYMid meet">
<title id="${uid}-t">${esc(title)}</title><desc id="${uid}-d">${esc(desc)}</desc>
<style>${vars}${STYLE}</style>
<defs><linearGradient id="${uid}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="alh-sky1"/><stop offset="1" class="alh-sky2"/></linearGradient></defs>
<rect width="${L.w}" height="${L.h}" fill="url(#${uid}-sky)"/>
<path class="alh-far" d="${L.ridgeFar}" opacity=".7"/><path class="alh-back" d="${L.ridgeBack}" opacity=".8"/>
<path class="alh-mtn" d="${mountainD}"/><path class="alh-snow" d="${L.snow}" opacity=".85"/>
<path class="alh-trail" d="${trailD}"/>
${flag}
${ghosts}
${figures.slice().reverse().join('\n')}
${labels.join('\n')}
${caption}
</svg>`;
}

// ---------- data ----------

/**
 * Climbers for one task board, with rank change since the newest daily
 * snapshot at least 7 days old (when the server's history archive has one).
 */
function boardClimbers(d, task, previous) {
  const r = d.routes?.[task];
  if (!r) return null;
  const old = previous?.routes?.[task]?.models || null;
  return r.models
    .filter(m => m.capability && m.capability.score != null)
    .map((m, i) => {
      const j = old ? old.findIndex(x => x.id === m.id) : -1;
      const was = j >= 0 ? old[j].capability?.score ?? null : null;
      const isNew = m.released && (Date.parse(d.generated_at) - Date.parse(m.released)) / 86400e3 <= 21;
      return { id: m.id, name: m.name, score: m.capability.score, rank: i + 1, move: j >= 0 ? j - i : 0, oldScore: was, isNew: !!isNew };
    });
}

function sceneOpts(d, r, extra) {
  const date = String(d.generated_at).slice(0, 10);
  return {
    title: `The climb: ${r.label}, ${date}`,
    descLead: `Illustration of models climbing one mountain trail. Height up the trail is each model's measured score on the ${r.capability_metric.name} board relative to the leader, who plants the flag at the summit. Faint outlines, when shown, mark where a model stood a week ago. Standings:`,
    caption: `${r.capability_metric.name} board · height = score vs leader · ${date}`,
    ...extra,
  };
}

/** Homepage block: a wide and a narrow scene (CSS shows one) plus the same standings as text. */
function heroInline(d, task = 'agentic', previous = null) {
  const r = d.routes?.[task];
  const climbers = boardClimbers(d, task, previous);
  if (!r || !climbers || climbers.length < 3) return '';
  const wide = renderClimb(climbers, sceneOpts(d, r, { layout: 'wide', id: 'alh-w', className: 'climb climb-wide' }));
  const narrow = renderClimb(climbers, sceneOpts(d, r, { layout: 'narrow', id: 'alh-n', className: 'climb climb-narrow', caption: null }));
  const items = climbers.slice(0, 10).map(c =>
    `<li>${esc(c.name)}${c.move ? (c.move > 0 ? `, up ${c.move} this week` : `, down ${-c.move} this week`) : ''}</li>`).join('');
  return `<figure class="climb-fig">
${wide}
${narrow}
<figcaption class="src">The climb is drawn from today's <a href="/best-model-for-${esc(task)}.html">${esc(r.label)}</a> board. Higher on the trail means a higher measured score relative to the leader; the spacing follows the score gaps, nudged apart only where names would overlap. Redrawn every day with the numbers. <a href="/hero/${esc(task)}.svg">Image file</a>.</figcaption>
<ol class="sr-only" aria-label="${esc(r.label)} standings">${items}</ol>
</figure>`;
}

/** Standalone, theme-aware SVGs for every board: /hero/<task>.svg and /hero/<task>-mobile.svg. */
function buildHeroFiles(d, write, previous = null) {
  const paths = [];
  for (const r of Object.values(d.routes || {})) {
    const climbers = boardClimbers(d, r.task, previous);
    if (!climbers || climbers.length < 3) continue;
    write(`hero/${r.task}.svg`, renderClimb(climbers, sceneOpts(d, r, { layout: 'wide', id: 'alh', standalone: true })));
    write(`hero/${r.task}-mobile.svg`, renderClimb(climbers, sceneOpts(d, r, { layout: 'narrow', id: 'alh', standalone: true, caption: null })));
    paths.push(`hero/${r.task}.svg`);
  }
  return paths;
}

module.exports = { heroInline, buildHeroFiles, renderClimb, trailPositions, boardClimbers };
