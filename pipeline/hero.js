// Ranking-driven hero: "The Climb", v2.
//
// A data graphic first and an illustration second. Each model on a task board
// is a climber on one mountain face, and its altitude is its measured strength
// relative to the leader, read off contour lines (100%, 90%, 80% ...). Every
// climber carries an annotation card: rank, name, strength, blended price, the
// week's move, and NEW or BEST VALUE where they apply. Models whose confidence
// intervals overlap the one above are roped together: a statistical tie.
//
// Character: each company's climbers share one look, a jacket colour and a
// helmet silhouette (dome, visor, crest ...) chosen to evoke the company. These
// are original drawings: no logos, wordmarks, symbols or official mascots, and
// names appear only as plain text, exactly as in the tables.
//
// Pure generation from the canonical data object, rebuilt by the daily build,
// so the picture can never disagree with the numbers.
//
//   heroInline(d, task)      SVG scenes + text equivalent for the homepage
//   buildHeroFiles(d, write) standalone /hero/<task>.svg for every board

const { esc } = require('./templates');

// ---------- company characters (original; no marks) ----------

const CHARACTERS = {
  Anthropic: { jacket: '#d97757', pack: '#8a4a33', helmet: 'dome' },
  OpenAI: { jacket: '#8f9aa6', pack: '#2b3138', helmet: 'visor' },
  Google: { jacket: '#4c8bf5', pack: '#f2b705', helmet: 'round' },
  xAI: { jacket: '#b9c0c8', pack: '#16181b', helmet: 'peak' },
  DeepSeek: { jacket: '#4d6bfe', pack: '#1d2b7a', helmet: 'crest' },
  'Qwen (Alibaba)': { jacket: '#7c5cff', pack: '#3f2c99', helmet: 'crest' },
  'Moonshot AI': { jacket: '#5b6577', pack: '#e9edf2', helmet: 'flat' },
  Meta: { jacket: '#1877f2', pack: '#0b3f86', helmet: 'flat' },
  Mistral: { jacket: '#ff7a1a', pack: '#a33f00', helmet: 'flat' },
  'Z.ai (Zhipu)': { jacket: '#14b8a6', pack: '#0b5f57', helmet: 'visor' },
  MiniMax: { jacket: '#e5486b', pack: '#7e1f36', helmet: 'peak' },
  Cohere: { jacket: '#3e7a63', pack: '#ff8f6b', helmet: 'dome' },
  'Nous Research': { jacket: '#a06cd5', pack: '#4a2a73', helmet: 'round' },
};
const DEFAULT_CHAR = { jacket: '#7d8590', pack: '#3d434b', helmet: 'dome' };
const charFor = p => CHARACTERS[p] || DEFAULT_CHAR;
const TIER = ['#e3a91a', '#aeb7c2', '#c27c45'];
const tierColor = i => TIER[i] || '#58a6ff';

// ---------- theme ----------

const STYLE = `
.alh-sky1{stop-color:var(--alh-sky1)}.alh-sky2{stop-color:var(--alh-sky2)}
.alh-far{fill:var(--alh-far)}.alh-mtn{fill:var(--alh-mtn)}.alh-snow{fill:var(--alh-snow)}
.alh-contour{stroke:var(--alh-contour);stroke-width:1;fill:none}.alh-guide{stroke:var(--alh-contour);stroke-width:1;stroke-dasharray:2 5;fill:none;opacity:.8}.alh-edge{stroke:var(--alh-edge);stroke-width:2;fill:none;stroke-linecap:round}
.alh-t{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;fill:var(--alh-text)}
.alh-m{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;fill:var(--alh-muted)}
.alh-k{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;fill:var(--alh-muted);letter-spacing:.12em;font-weight:700}
.alh-card{fill:var(--alh-card);stroke:var(--alh-cardline);stroke-width:1}
.alh-lead{fill:none;stroke:var(--alh-lead);stroke-width:1}
.alh-rope{fill:none;stroke:var(--alh-rope);stroke-width:1.6;stroke-linecap:round;opacity:.85}
.alh-ink{stroke:var(--alh-ink);stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;fill:none}
.alh-skin{fill:#f1d3b3}.alh-visor{fill:#1b2230}
.alh-ghost{fill:none;stroke:var(--alh-muted);stroke-width:1.4;stroke-dasharray:2 2}
.alh-up{fill:var(--alh-up)}.alh-down{fill:var(--alh-down)}
.alh-pill-new{fill:#e3a91a}.alh-pill-val{fill:var(--alh-up)}
.alh-pilltext{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-weight:800;letter-spacing:.06em;fill:#0d1117}
.alh-pole{stroke:var(--alh-ink);stroke-width:2}.alh-pennant{fill:#e3a91a}`;

// Inline on the homepage the palette derives from the page's own theme
// variables; standalone files carry both palettes themselves.
const VARS_INLINE = `--alh-sky1:color-mix(in srgb,var(--accent2) 14%,var(--bg));--alh-sky2:var(--bg);--alh-far:color-mix(in srgb,var(--text) 4%,var(--bg));--alh-mtn:color-mix(in srgb,var(--text) 11%,var(--bg));--alh-edge:color-mix(in srgb,var(--text) 30%,var(--bg));--alh-snow:var(--text);--alh-contour:var(--border);--alh-text:var(--text);--alh-muted:var(--muted);--alh-card:var(--panel);--alh-cardline:var(--border);--alh-lead:var(--muted);--alh-rope:var(--accent);--alh-ink:var(--text);--alh-up:var(--good);--alh-down:var(--muted)`;
const VARS_FILE_DARK = `--alh-sky1:#15233b;--alh-sky2:#0d1117;--alh-far:#131a24;--alh-mtn:#283242;--alh-edge:#4a5668;--alh-snow:#e6edf3;--alh-contour:#3a4555;--alh-text:#e6edf3;--alh-muted:#8b949e;--alh-card:#161b22;--alh-cardline:#2d333b;--alh-lead:#6e7681;--alh-rope:#f0b429;--alh-ink:#e6edf3;--alh-up:#3fb950;--alh-down:#8b949e`;
const VARS_FILE_LIGHT = `--alh-sky1:#dde9f6;--alh-sky2:#f6f8fa;--alh-far:#e7edf4;--alh-mtn:#d9e1ea;--alh-edge:#aeb9c6;--alh-snow:#ffffff;--alh-contour:#c3ccd6;--alh-text:#1f2328;--alh-muted:#57606a;--alh-card:#ffffff;--alh-cardline:#d0d7de;--alh-lead:#8c959f;--alh-rope:#9a6700;--alh-ink:#1f2328;--alh-up:#1a7f37;--alh-down:#57606a`;

// ---------- drawing helpers ----------

const f1 = n => (Math.round(n * 10) / 10).toString();
const clip = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
const usdShort = n => n == null ? '—' : n >= 10 ? `$${Math.round(n)}` : n >= 1 ? `$${n.toFixed(1).replace(/\.0$/, '')}` : `$${n.toFixed(2)}`;

function helmet(kind, jacket) {
  switch (kind) {
    case 'visor': return `<path d="M-6.5,-37 A6.5,6.5 0 0 1 6.5,-37 L6.5,-35 L-6.5,-35 Z" fill="${jacket}"/><rect class="alh-visor" x="-1" y="-36" width="7.5" height="3.2" rx="1.4"/>`;
    case 'flat': return `<rect x="-6.8" y="-42" width="13.6" height="6" rx="1.5" fill="${jacket}"/><rect x="-1" y="-37" width="9" height="2" rx="1" fill="${jacket}"/>`;
    case 'crest': return `<path d="M-6.5,-36 A6.5,6.5 0 0 1 6.5,-36 Z" fill="${jacket}"/><path d="M-2,-42.5 L3,-45 L2,-40.5 Z" fill="${jacket}"/>`;
    case 'peak': return `<path d="M-6.5,-35.5 L0,-45 L6.5,-35.5 Z" fill="${jacket}"/>`;
    case 'round': return `<circle cx="0" cy="-36" r="7.4" fill="none" stroke="${jacket}" stroke-width="2.6"/>`;
    default: return `<path d="M-6.5,-36 A6.5,6.5 0 0 1 6.5,-36 Z" fill="${jacket}"/><rect x="2" y="-37" width="6" height="1.8" rx=".9" fill="${jacket}"/>`;
  }
}

/** One original climber, leaning into the slope, facing up-right. Feet at (0,0). */
function climber(x, y, ch, s) {
  return `<g transform="translate(${f1(x)},${f1(y)}) scale(${s})">
<path class="alh-ink" d="M-2,-12 L-6,-1 L-3,0"/><path class="alh-ink" d="M2,-12 L5,-5 L9,-4"/>
<rect x="-10.5" y="-29" width="7" height="13" rx="2.5" fill="${ch.pack}" transform="rotate(-10 -7 -22)"/>
<rect x="-5.5" y="-30" width="11" height="19" rx="5" fill="${ch.jacket}" transform="rotate(-10 0 -20)"/>
<path class="alh-ink" d="M3,-24 L10,-17"/><line class="alh-ink" x1="10" y1="-25" x2="12" y2="0" stroke-width="1.6"/>
<circle class="alh-skin" cx="1" cy="-35" r="5.2"/>
<g transform="translate(1,0)">${helmet(ch.helmet, ch.jacket)}</g>
</g>`;
}

function ghost(x, y, s) {
  return `<g transform="translate(${f1(x)},${f1(y)}) scale(${s})" class="alh-ghost" opacity=".55">
<rect x="-5.5" y="-30" width="11" height="19" rx="5" transform="rotate(-10 0 -20)"/><circle cx="1" cy="-35" r="5.2"/><path d="M-2,-12 L-6,-1 M2,-12 L5,-5"/></g>`;
}

function badge(x, y, n, i, r) {
  return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${tierColor(i)}"/><text class="alh-pilltext" x="${f1(x)}" y="${f1(y + r * 0.38)}" font-size="${f1(r * 1.05)}" text-anchor="middle" letter-spacing="0">${n}</text>`;
}

/** A pill right-aligned so that it ends at xEnd; returns its width too. */
function pill(xEnd, y, text, cls, fs) {
  const w = text.length * fs * 0.68 + 12, x = xEnd - w;
  return { w, svg: `<rect class="${cls}" x="${f1(x)}" y="${f1(y - fs - 2)}" width="${f1(w)}" height="${f1(fs + 6)}" rx="${f1((fs + 6) / 2)}"/><text class="alh-pilltext" x="${f1(x + w / 2)}" y="${f1(y + 0.5)}" font-size="${fs}" text-anchor="middle">${text}</text>` };
}

function pills(c, xEnd, y, fs) {
  let out = '', x = xEnd;
  for (const [text, cls] of [c.isValue ? ['BEST VALUE', 'alh-pill-val'] : null, c.isNew ? ['NEW', 'alh-pill-new'] : null].filter(Boolean)) {
    const p = pill(x, y, text, cls, fs);
    out += p.svg; x -= p.w + 5;
  }
  return { svg: out, left: x };
}

function moveText(move) {
  if (!move) return '';
  return move > 0 ? `<tspan class="alh-up"> ▲${move}</tspan>` : `<tspan class="alh-down"> ▼${-move}</tspan>`;
}

const subLine = (c, i) => i === 0 ? `Leader · ${usdShort(c.price)} per 1M tokens` : `${Math.round(c.strength)}% of leader · ${usdShort(c.price)}/1M`;

// ---------- layouts ----------

const WIDE = { w: 1200, h: 560, n: 10, yTop: 128, yBot: 480, xBase: 130, xSummit: 640, cardX: 868, cardW: 312, cardH: 40, gap: 4, scale: 1.05 };
const NARROW = { w: 600, n: 6, yTop: 150, yBot: 420, xBase: 96, xSummit: 440, scale: 1.25 };

/** Axis floor: a round 10% step below the weakest climber shown. */
function axisFloor(list) {
  const min = Math.min(...list.map(c => c.strength));
  return Math.max(0, Math.min(90, Math.floor((min - 3) / 10) * 10));
}

/** Shared scene: sky, mountain, contours, rope teams, ghosts, climbers. */
function scene(list, L, uid, H) {
  const floor = axisFloor(list);
  const yOf = st => L.yBot - (Math.max(floor, Math.min(100, st)) - floor) / (100 - floor) * (L.yBot - L.yTop);
  const xOf = y => L.xBase + (L.yBot - y) / (L.yBot - L.yTop) * (L.xSummit - L.xBase);
  const slope = (L.xSummit - L.xBase) / (L.yBot - L.yTop);
  const wide = L.w === 1200;

  // Each climber stands at its altitude on the face. Near-equal climbers stand
  // shoulder to shoulder on a ledge instead of on top of each other.
  const spots = [];
  list.forEach((c, i) => {
    const y = i === 0 ? L.yTop : yOf(c.strength);
    let x = i === 0 ? L.xSummit : xOf(y) + 5 * L.scale;
    while (spots.some(p => Math.abs(p.y - y) < 44 * L.scale && Math.abs(p.x - x) < 24 * L.scale)) x += 24 * L.scale;
    spots.push({ x, y });
  });

  // The mountain's left face is the altitude scale itself.
  const peakX = L.xSummit + 4, peakY = L.yTop - 2;
  const ext = 70, baseX = L.xBase - ext * slope, baseY = L.yBot + ext;
  const right = wide
    ? `L${peakX + 60},${peakY + 46} L${peakX + 110},${peakY + 120} L${peakX + 150},${peakY + 150} L${peakX + 240},${H}`
    : `L${peakX + 48},${peakY + 64} L${L.w},${peakY + 170} L${L.w},${H}`;
  const mountain = `M0,${H} L0,${f1(baseY + 10)} L${f1(baseX)},${f1(baseY)} L${peakX},${peakY} ${right} Z`;
  const snow = `M${peakX - 20},${peakY + 32} L${peakX},${peakY} L${peakX + 26},${peakY + 22} L${peakX + 15},${peakY + 27} L${peakX + 7},${peakY + 18} L${peakX - 3},${peakY + 30} L${peakX - 11},${peakY + 24} Z`;
  const far = wide
    ? `M0,${H} L0,330 L140,250 L250,290 L400,190 L520,250 L600,220 L720,170 L820,230 L860,215 L860,${H} Z`
    : `M0,${H} L0,320 L120,250 L230,300 L340,220 L600,250 L600,${H} Z`;

  // Contours every 10% of leader strength, on the rock only, labelled at the face.
  const contours = [], ticks = [];
  for (let p = floor; p <= 100; p += 10) {
    const y = yOf(p);
    contours.push(`<line class="alh-contour" x1="0" x2="${L.w}" y1="${f1(y)}" y2="${f1(y)}"/>`);
    ticks.push(`<text class="alh-m" x="24" y="${f1(y + 4)}" font-size="${wide ? 11 : 13}">${p}%</text><line class="alh-guide" x1="${wide ? 58 : 64}" x2="${f1(xOf(y))}" y1="${f1(y)}" y2="${f1(y)}"/>`);
  }

  // Rope teams: consecutive climbers whose confidence intervals overlap.
  const ropes = [];
  list.forEach((c, i) => {
    if (!i) return;
    const a = list[i - 1];
    if (c.ciUpper != null && a.ciLower != null && c.ciUpper >= a.ciLower) {
      const p = spots[i - 1], q = spots[i];
      const y1 = p.y - 19 * L.scale, y2 = q.y - 19 * L.scale;
      ropes.push(`<path class="alh-rope" d="M${f1(p.x)},${f1(y1)} Q${f1((p.x + q.x) / 2)},${f1(Math.max(y1, y2) + 9)} ${f1(q.x)},${f1(y2)}"/>`);
    }
  });

  // Ghosts: last week's altitude, when it moved at least 3 points.
  const ghosts = list.map(c => {
    if (c.oldStrength == null || Math.abs(c.oldStrength - c.strength) < 3) return '';
    const y = yOf(c.oldStrength);
    return ghost(xOf(y) - 24 * L.scale, y, L.scale);
  }).join('');

  const figures = list.map((c, i) => climber(spots[i].x, spots[i].y, charFor(c.provider), L.scale)).reverse().join('\n');
  const badges = list.map((c, i) => badge(spots[i].x + 1, spots[i].y - 56 * L.scale, i + 1, i, 8 * L.scale)).join('');
  const fx = spots[0].x + 14 * L.scale, fy = spots[0].y;
  const flag = `<line class="alh-pole" x1="${f1(fx)}" y1="${f1(fy)}" x2="${f1(fx)}" y2="${f1(fy - 52 * L.scale)}"/><path class="alh-pennant" d="M${f1(fx + 1)},${f1(fy - 52 * L.scale)} L${f1(fx + 24 * L.scale)},${f1(fy - 45 * L.scale)} L${f1(fx + 1)},${f1(fy - 38 * L.scale)} Z"/>`;

  const svg = `<defs><linearGradient id="${uid}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="alh-sky1"/><stop offset="1" class="alh-sky2"/></linearGradient>
<clipPath id="${uid}-rock"><path d="${mountain}"/></clipPath></defs>
<rect width="${L.w}" height="${H}" fill="url(#${uid}-sky)"/>
<path class="alh-far" d="${far}"/>
<path class="alh-mtn" d="${mountain}"/>
<g clip-path="url(#${uid}-rock)">${contours.join('')}</g>
<path class="alh-edge" d="M${f1(baseX)},${f1(baseY)} L${peakX},${peakY}"/>
<path class="alh-snow" d="${snow}" opacity=".9"/>
${ticks.join('')}
${ghosts}
${ropes.join('')}
${flag}
${figures}
${badges}`;
  return { svg, spots };
}

function header(L, r, date, providers, wide) {
  const fs = wide ? 11.5 : 14;
  const chips = [];
  const x0 = wide ? L.cardX : 24;
  let x = x0, y = wide ? 40 : 88;
  for (const p of providers) {
    const label = p.replace(/ \(.*\)$/, '');
    const w = label.length * fs * 0.6 + 24;
    if (x + w > L.w - 16) { x = x0; y += fs + 10; }
    chips.push(`<circle cx="${f1(x + 5)}" cy="${f1(y - fs * 0.35)}" r="5" fill="${charFor(p).jacket}"/><text class="alh-m" x="${f1(x + 14)}" y="${f1(y)}" font-size="${fs}">${esc(label)}</text>`);
    x += w;
  }
  return `<text class="alh-k" x="24" y="${wide ? 40 : 34}" font-size="${wide ? 12 : 14}">THE CLIMB · ${esc(r.label.toUpperCase())}</text>
<text class="alh-m" x="24" y="${wide ? 60 : 56}" font-size="${wide ? 12 : 14}">${esc(r.capability_metric.name)} board, ${esc(date)} · altitude is strength vs the leader</text>
${chips.join('')}`;
}

function legend(w, H, wide) {
  const fs = wide ? 11 : 13;
  const text = wide
    ? 'Rope: statistically tied with the climber above · faint figure: last week · price blended per 1M tokens · colour and helmet: the company'
    : 'Rope: statistical tie · faint figure: last week';
  return `<text class="alh-m" x="24" y="${H - (wide ? 16 : 20)}" font-size="${fs}">${text}</text>`;
}

/** Wide layout: scene left, annotation cards right, leader lines between. */
function renderWide(list, opts) {
  const L = WIDE, H = L.h, uid = opts.id;
  const { svg, spots } = scene(list, L, uid, H);
  // Cards follow their climber's altitude where they can, never overlapping.
  const step = L.cardH + L.gap, top = 74, bottom = H - 40 - L.cardH;
  const ys = spots.map(p => p.y - 28 - L.cardH / 2);
  for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], i ? ys[i - 1] + step : top);
  for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], i < ys.length - 1 ? ys[i + 1] - step : bottom);
  for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], i ? ys[i - 1] + step : top);
  const cards = list.map((c, i) => {
    const y = ys[i], cx = L.cardX, cy = y + L.cardH / 2, p = spots[i];
    const lead = `<path class="alh-lead" d="M${f1(p.x + 16)},${f1(p.y - 28)} L${f1(cx - 16)},${f1(cy)} L${cx},${f1(cy)}"/>`;
    const pl = pills(c, cx + L.cardW - 10, y + 18, 9);
    const maxName = Math.floor((pl.left - 6 - (cx + 42)) / 7.4);
    return `${lead}<rect class="alh-card" x="${cx}" y="${f1(y)}" width="${L.cardW}" height="${L.cardH}" rx="8"/>
${badge(cx + 17, cy, i + 1, i, 9)}
<rect x="${cx + 32}" y="${f1(y + 9)}" width="3" height="${L.cardH - 18}" rx="1.5" fill="${charFor(c.provider).jacket}"/>
<text class="alh-t" x="${cx + 42}" y="${f1(y + 17)}" font-size="13.5" font-weight="600">${esc(clip(c.name, Math.max(10, maxName)))}</text>${pl.svg}
<text class="alh-m" x="${cx + 42}" y="${f1(y + 32)}" font-size="11.5">${esc(subLine(c, i))}${moveText(c.move)}</text>`;
  }).join('\n');
  return wrap(L.w, H, uid, opts, `${svg}
${header(L, opts.route, opts.date, providersIn(list), true)}
${cards}
${legend(L.w, H, true)}`);
}

/** Narrow layout: scene on top with numbered climbers, a ranked list below. */
function renderNarrow(list, opts) {
  const L = NARROW, uid = opts.id;
  const rowH = 64, top = L.yBot + 96;
  const H = top + list.length * rowH + 40;
  const { svg } = scene(list, L, uid, H);
  const rows = list.map((c, i) => {
    const y = top + i * rowH, cx = 20, w = L.w - 40, h = rowH - 8;
    const pl = pills(c, cx + w - 12, y + 25, 11);
    const maxName = Math.floor((pl.left - 6 - (cx + 56)) / 9.4);
    return `<rect class="alh-card" x="${cx}" y="${y}" width="${w}" height="${h}" rx="10"/>
${badge(cx + 22, y + h / 2, i + 1, i, 12)}
<rect x="${cx + 42}" y="${y + 12}" width="4" height="${h - 24}" rx="2" fill="${charFor(c.provider).jacket}"/>
<text class="alh-t" x="${cx + 56}" y="${y + 24}" font-size="17" font-weight="600">${esc(clip(c.name, Math.max(10, maxName)))}</text>${pl.svg}
<text class="alh-m" x="${cx + 56}" y="${y + 44}" font-size="14">${esc(subLine(c, i))}${moveText(c.move)}</text>`;
  }).join('\n');
  return wrap(L.w, H, uid, opts, `${svg}
${header(L, opts.route, opts.date, providersIn(list), false)}
${rows}
${legend(L.w, H, false)}`);
}

const providersIn = list => [...new Set(list.map(c => c.provider))];

function wrap(w, h, uid, opts, inner) {
  const vars = opts.standalone
    ? `svg{${VARS_FILE_DARK}}@media (prefers-color-scheme: light){svg{${VARS_FILE_LIGHT}}}`
    : `#${uid}{${VARS_INLINE}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" id="${uid}" class="${opts.className || ''}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="${uid}-t ${uid}-d" preserveAspectRatio="xMidYMid meet">
<title id="${uid}-t">${esc(opts.title)}</title><desc id="${uid}-d">${esc(opts.desc)}</desc>
<style>${vars}${STYLE}</style>
${inner}
</svg>`;
}

/** Renders one board. climbers: from boardClimbers(), in rank order. */
function renderClimb(climbers, opts) {
  const n = opts.layout === 'narrow' ? NARROW.n : WIDE.n;
  const list = climbers.slice(0, n);
  return opts.layout === 'narrow' ? renderNarrow(list, opts) : renderWide(list, opts);
}

// ---------- data ----------

/**
 * Climbers for one task board: strength vs the leader (100 = parity), blended
 * price, confidence interval, and change since the newest daily snapshot at
 * least 7 days old (when the server's history archive has one).
 */
function boardClimbers(d, task, previous) {
  const r = d.routes?.[task];
  if (!r) return null;
  const parity = r.retention?.parity_value || 1;
  const old = previous?.routes?.[task] || null;
  const oldParity = old?.retention?.parity_value || parity;
  const valueId = r.picks?.best_value?.id;
  return r.models
    .filter(m => m.capability && m.capability.score != null)
    .map((m, i) => {
      const j = old ? old.models.findIndex(x => x.id === m.id) : -1;
      const om = j >= 0 ? old.models[j] : null;
      const isNew = m.released && (Date.parse(d.generated_at) - Date.parse(m.released)) / 86400e3 <= 21;
      return {
        id: m.id, name: m.name, provider: m.provider, rank: i + 1,
        score: m.capability.score, ciLower: m.capability.ci_lower ?? null, ciUpper: m.capability.ci_upper ?? null,
        strength: (m.capability.retention_vs_leader / parity) * 100,
        oldStrength: om?.capability?.retention_vs_leader != null ? (om.capability.retention_vs_leader / oldParity) * 100 : null,
        price: m.price?.blended_per_mtok ?? null,
        move: j >= 0 ? j - i : 0, isNew: !!isNew, isValue: m.id === valueId && i > 0,
      };
    });
}

const standing = (c, i) => `${c.name} (${c.provider}), ${i ? `${Math.round(c.strength)}% of the leader's strength` : 'the leader'}, ${usdShort(c.price)} per million tokens${c.move ? (c.move > 0 ? `, up ${c.move} this week` : `, down ${-c.move} this week`) : ''}${c.isNew ? ', new this month' : ''}${c.isValue ? ', best value' : ''}`;

function sceneOpts(d, r, climbers, extra) {
  const date = String(d.generated_at).slice(0, 10);
  const n = extra.layout === 'narrow' ? NARROW.n : WIDE.n;
  return {
    route: r, date,
    title: `The climb: ${r.label}, ${date}`,
    desc: `Illustrated chart of models climbing one mountain. Altitude is each model's measured strength relative to the leader on the ${r.capability_metric.name} board, marked by contour lines every 10%. Models roped together are statistically tied. Standings: ${climbers.slice(0, n).map((c, i) => `${i + 1}. ${standing(c, i)}`).join('; ')}.`,
    ...extra,
  };
}

/** Homepage block: a wide and a narrow scene (CSS shows one) plus the same standings as text. */
function heroInline(d, task = 'agentic', previous = null) {
  const r = d.routes?.[task];
  const climbers = boardClimbers(d, task, previous);
  if (!r || !climbers || climbers.length < 3) return '';
  const wide = renderClimb(climbers, sceneOpts(d, r, climbers, { layout: 'wide', id: 'alh-w', className: 'climb climb-wide' }));
  const narrow = renderClimb(climbers, sceneOpts(d, r, climbers, { layout: 'narrow', id: 'alh-n', className: 'climb climb-narrow' }));
  const items = climbers.slice(0, 10).map((c, i) => `<li>${esc(standing(c, i))}</li>`).join('');
  return `<figure class="climb-fig">
${wide}
${narrow}
<figcaption class="src">The climb is drawn from today's <a href="/best-model-for-${esc(task)}.html">${esc(r.label)}</a> board. Altitude is measured strength relative to the leader, read off the contour lines, and climbers roped together sit within each other's confidence interval. Each company's climbers share a jacket colour and helmet shape; the names are the only identifiers. Redrawn every day with the numbers. <a href="/hero/${esc(task)}.svg">Image file</a>.</figcaption>
<ol class="sr-only" aria-label="${esc(r.label)} standings">${items}</ol>
</figure>`;
}

/** Standalone, theme-aware SVGs for every board: /hero/<task>.svg and /hero/<task>-mobile.svg. */
function buildHeroFiles(d, write, previous = null) {
  const paths = [];
  for (const r of Object.values(d.routes || {})) {
    const climbers = boardClimbers(d, r.task, previous);
    if (!climbers || climbers.length < 3) continue;
    write(`hero/${r.task}.svg`, renderClimb(climbers, sceneOpts(d, r, climbers, { layout: 'wide', id: 'alh', standalone: true })));
    write(`hero/${r.task}-mobile.svg`, renderClimb(climbers, sceneOpts(d, r, climbers, { layout: 'narrow', id: 'alh', standalone: true })));
    paths.push(`hero/${r.task}.svg`);
  }
  return paths;
}

module.exports = { heroInline, buildHeroFiles, renderClimb, boardClimbers, CHARACTERS };
