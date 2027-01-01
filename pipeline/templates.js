// Page + text templates. All HTML is fully static and self-contained:
// no CDNs, no external fonts, no client-side data fetching. A tiny inline
// script adds table sorting as progressive enhancement — bots get the
// pre-rendered tables without running any JS.

const config = require('./config');
const standing = require('./standing');
const keysPages = require('./keys-pages');
const mcpPages = require('./mcp-pages');
const agentBoards = require('./agents');

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = n => n == null ? '—' : n.toLocaleString('en-US');
// Prices under $1 keep 3 significant digits ($0.0248, $0.175), so cheap models
// aren't all shown as $0.02; $1 and up keep cents.
const priceStr = n => {
  if (n >= 1) return n.toFixed(2);
  const t = String(+n.toPrecision(3));
  return (t.split('.')[1] || '').length < 2 ? (+t).toFixed(2) : t;
};
const usd = n => n == null ? '—' : (n === 0 ? 'free' : '$' + priceStr(n));
const day = iso => iso ? String(iso).slice(0, 10) : '—';
const ctx = n => n == null ? '—' : n >= 1e6 ? (+(n / 1048576 >= 0.999 && n % 1048576 === 0 ? n / 1048576 : n / 1e6).toFixed(1)).toString().replace(/\.0$/, '') + 'M' : Math.round(n / 1000) + 'K';
// Same rule as growth.js slug(): a model's page lives at /model/<modelSlug(id)>.html.
const modelSlug = id => String(id).toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
// A model name that opens the model's page, or its details panel on the homepage.
// Gap to the leader in the board's own terms ("lead", "−5.3 pts", "48% win"), and
// a sort value for it (higher = closer to the leader). See standing.js.
const vsLeader = (m, r, i) => standing.short(m, r, i === 0);
const vsSort = (m, r) => +standing.closeness(m, r).toFixed(4);
const vsHead = r => standing.isElo(r) ? 'Win vs #1' : 'Pts behind #1';
const VS_NOTE = '“Pts behind #1” (agent boards) is the gap to the leader in points of Arena\'s agent score (score × 100; 0 = the average model). “Win vs #1” (Elo boards) is the chance of beating the leader in a head-to-head human vote, where 50% is even odds. Neither is a percentage of the leader\'s quality.';

const modelLink = m => `<a href="/model/${modelSlug(m.id)}.html" data-model="${esc(m.id)}">${esc(m.name)}</a>`;

const CSS = `
/* Brand tokens: the Woven Atlas identity (docs/BRAND.md). Night atlas (navy
   ink, linen text, copper) by default; linen paper in light mode. Every colour
   on the site comes from these, so pages stay consistent. */
:root{--bg:#0e1729;--panel:#152038;--panel2:#1c2944;--border:#2e3d5e;--text:#f2e8d5;--muted:#b7b1a3;--accent:#e2925a;--accent2:#9cbcec;--good:#76c793;--warn:#e8735a;--hl:rgba(226,146,90,.09);
--serif:'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif;--sans:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,monospace;color-scheme:dark}
@media (prefers-color-scheme: light){:root{--bg:#f4ecdc;--panel:#fbf7ee;--panel2:#efe5d0;--border:#d6c7a6;--text:#1c2940;--muted:#4f5666;--accent:#a3501f;--accent2:#2a4d8a;--good:#276b3f;--warn:#b3371f;--hl:rgba(163,80,31,.07);color-scheme:light}
body{background-image:url(/art/scene/linen.webp);background-size:256px 256px}}
*{box-sizing:border-box;margin:0;padding:0}
body{background-color:var(--bg);color:var(--text);font:16px/1.6 var(--sans)}
h1,h2,h3{font-family:var(--serif);font-weight:700;letter-spacing:-.005em}
::selection{background:var(--accent);color:var(--bg)}
a{color:var(--accent2);text-decoration:none}a:hover{text-decoration:underline}
/* links inside running text are underlined, so they don't rely on colour alone */
p a:not(.btn),li a:not(.btn),figcaption a,dd a,.card>a:not(.btn),.note a,td.wide>a{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}
body{overflow-wrap:break-word}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:-999px;top:8px;z-index:50;padding:8px 14px;background:var(--panel);border:1px solid var(--accent);border-radius:6px;color:var(--text)}.skip:focus{left:12px}
.tag.nc{border-color:var(--warn);color:var(--warn)}
.stalebar{background:var(--panel2);border-bottom:1px solid var(--warn);color:var(--text);font-size:.88rem;padding:8px 0}
.ow-table{min-width:0}.ow-table td,.ow-table th{white-space:normal}.ow-table td.r{white-space:nowrap}@media(max-width:600px){.ow-table .hide-sm{display:none}.ow-table td,.ow-table th{padding-left:8px;padding-right:8px}}
.wrap{max-width:1150px;margin:0 auto;padding:0 20px}
nav{position:sticky;top:0;background:var(--panel);border-bottom:1px solid var(--border);z-index:10}
nav .wrap{display:flex;align-items:center;gap:22px;padding:13px 20px;flex-wrap:wrap}
@media (max-width:600px){nav .wrap{flex-wrap:nowrap;overflow-x:auto;gap:16px;padding:10px 20px;scrollbar-width:none;white-space:nowrap}nav .wrap::-webkit-scrollbar{display:none}nav .logo{flex:none}}
nav .logo{display:inline-flex;align-items:center;gap:9px;font-family:var(--serif);font-size:1.2rem;color:var(--text)}nav .logo span{color:var(--accent)}nav .logo img{width:30px;height:30px;border-radius:7px;display:block}nav .logo:hover{text-decoration:none}
nav{border-bottom:2px solid var(--accent)}
nav a.item{color:var(--muted);font-size:.95rem}nav a.item.on,nav a.item:hover{color:var(--text);text-decoration:none}
header.hero{padding:52px 0 34px;border-bottom:1px solid var(--border)}
h1{font-size:2rem;line-height:1.25;margin-bottom:12px}
h2{font-size:1.35rem;margin:38px 0 6px}
h3{font-size:1.05rem;margin:22px 0 6px}
.sub{color:var(--muted);max-width:72ch}
.answer{font-size:1.08rem;max-width:72ch;margin:0 0 10px}
.stamp{display:inline-block;margin-top:14px;padding:5px 12px;border:1px solid var(--border);border-radius:20px;background:var(--panel);color:var(--muted);font-size:.85rem}
.stamp b{color:var(--good);font-weight:600}
.src{color:var(--muted);font-size:.82rem;margin:6px 0 0}
.tablewrap{overflow-x:auto;border:1px solid var(--border);border-radius:8px;margin-top:14px;background:var(--panel)}
table{border-collapse:collapse;width:100%;font-size:.92rem;min-width:640px}
th,td{padding:9px 12px;text-align:left;border-bottom:1px solid var(--border);white-space:nowrap}
td.wide{white-space:normal;min-width:200px}
th{background:var(--panel2);color:var(--muted);font-weight:600;font-size:.82rem;text-transform:uppercase;letter-spacing:.03em;position:sticky;top:0}
th.sort{cursor:pointer}th.sort:hover{color:var(--text)}
tr:last-child td{border-bottom:none}
td.r,th.r{text-align:right}
.tag{display:inline-block;padding:1px 8px;border-radius:10px;font-size:.75rem;border:1px solid var(--border);background:var(--panel2);color:var(--muted)}
.tag.new{border-color:var(--good);color:var(--good)}
.tag.open{border-color:var(--accent);color:var(--accent)}.lic{color:var(--muted);font-size:.78rem}
.tag.yes{color:var(--good);border-color:var(--good)}
.rank{color:var(--muted)}
.card{border:1px solid var(--border);border-radius:8px;background:var(--panel);padding:16px 18px;margin-top:14px}
.card.retire{border-color:#c2410c;border-left-width:4px}
.tag.retire{color:#c2410c;border-color:#c2410c}
.card.note{border-left:3px solid var(--accent)}
.card.spot{border:1px solid var(--accent);background:linear-gradient(160deg,var(--panel) 60%,var(--panel2))}
.card.spot h3{margin-top:0}.card.spot .pill{color:var(--accent);border:1px solid var(--accent);border-radius:12px;padding:1px 10px;font-size:.75rem;vertical-align:middle}
tr.spotrow td{background:var(--hl)}
.btn{display:inline-block;margin:10px 12px 0 0;padding:7px 16px;border-radius:7px;border:1px solid var(--accent);color:var(--accent);font-weight:600;font-size:.9rem}
.btn:hover{text-decoration:none;background:var(--accent);color:var(--bg)}
.card.aff h3{margin-top:0}
.aff-badge{display:inline-block;padding:1px 8px;border-radius:10px;font-size:.72rem;font-weight:600;border:1px solid var(--muted);color:var(--muted);vertical-align:middle;margin-left:6px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px;margin-top:14px}
code,pre{font-family:var(--mono);font-size:.87em;background:var(--panel2);border-radius:5px}
code{padding:2px 6px}
pre{padding:14px;overflow-x:auto;border:1px solid var(--border);margin-top:8px}
pre code{background:none;padding:0}
/* interactive picker */
.controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px;margin-top:22px;padding:16px 18px;border:1px solid var(--border);border-radius:10px;background:var(--panel)}
.ctl label{display:block;font-size:.82rem;color:var(--muted);margin-bottom:6px;text-transform:uppercase;letter-spacing:.03em;font-weight:600}
.ctl select,.ctl input[type=range]{width:100%}
.ctl select{padding:8px 10px;border-radius:7px;border:1px solid var(--border);background:var(--panel2);color:var(--text);font-size:.95rem}
.ctl .out{color:var(--accent);text-transform:none;letter-spacing:0}
.ctl.chk label{text-transform:none;letter-spacing:0;color:var(--text);font-size:.95rem;font-weight:500}
.ctl .hint{display:block;color:var(--muted);font-size:.78rem;margin-top:4px}
.picks{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-top:16px}
.pickcard{border:1px solid var(--border);border-radius:10px;background:var(--panel);padding:16px 18px}
.pickcard.best{border-color:var(--accent)}.pickcard.value{border-color:var(--good)}
.pk-tag{font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:700}
.pickcard.best .pk-tag{color:var(--accent)}.pickcard.value .pk-tag{color:var(--good)}
.pk-name{font-size:1.15rem;font-weight:700;margin-top:6px}
.pk-prov{color:var(--muted);font-size:.85rem}
.pk-price{font-size:1.5rem;font-weight:700;margin-top:10px;line-height:1.2}.pk-price span{font-size:.78rem;font-weight:400;color:var(--muted);white-space:nowrap;display:inline-block;margin-left:.3em}
.pk-bar{height:6px;border-radius:3px;background:var(--panel2);margin-top:10px;overflow:hidden}
.pk-bar i{display:block;height:100%;background:var(--accent2)}
.pk-note{font-size:.82rem;color:var(--muted);margin-top:6px}
.pk-id{display:block;margin-top:8px;font-size:.75rem;word-break:break-all}
/* answer strip on the homepage */
.answers{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin-top:18px}
.ans{border:1px solid var(--border);border-radius:10px;background:var(--panel);padding:16px 18px}
.ans h3{margin:0 0 2px;font-size:.95rem}
.ans .q{color:var(--muted);font-size:.82rem;margin-bottom:10px}
.ans .a{font-size:1.05rem;font-weight:700}
.ans .meta{color:var(--muted);font-size:.82rem;margin-top:4px}
.ans .alt{margin-top:10px;padding-top:10px;border-top:1px solid var(--border);font-size:.85rem}
.ans .alt b{color:var(--good)}
.filterbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:14px}
.filterbar input[type=search]{flex:1;min-width:200px;padding:9px 12px;border-radius:7px;border:1px solid var(--border);background:var(--panel);color:var(--text);font-size:.95rem}
.filterbar .pillbtn{padding:7px 13px;border-radius:16px;border:1px solid var(--border);background:var(--panel);color:var(--muted);font-size:.85rem;cursor:pointer}
.filterbar .pillbtn[aria-pressed=true]{border-color:var(--accent2);color:var(--accent2)}
footer{margin-top:56px;padding:26px 0 40px;border-top:1px solid var(--border);color:var(--muted);font-size:.88rem}
ul{padding-left:22px}li{margin:4px 0}
section{margin-top:8px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.hero.home{padding:28px 0 30px}
.hero.home>.wrap{max-width:1320px}
.intro{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:10px 40px;align-items:start}
body:has(.hero.home) .wrap{max-width:1320px}
.intro h1{margin-bottom:8px}.intro .sub{margin:0}
.intro-r{border:1px solid var(--border);border-radius:10px;background:var(--panel);padding:12px 16px 12px}
.qp-h{margin:0 0 4px;font-size:.75rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.qp{list-style:none;padding:0;margin:0}.qp li{display:flex;align-items:baseline;gap:10px;margin:3px 0;font-size:.95rem}
.qp-k{width:64px;flex:none;color:var(--muted);font-size:.85rem}.qp a{flex:1;min-width:0;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qp-p{color:var(--muted);font-size:.85rem;font-variant-numeric:tabular-nums}
.intro-r .stamp .nw{white-space:nowrap}.intro-r .stamp{margin-top:8px;padding:0;border:0;background:none;font-size:.78rem}
@media (max-width:900px){.intro{grid-template-columns:minmax(0,1fr)}.intro-r{max-width:560px}}
@media (max-width:600px){.hero.home{padding:18px 0 22px}.intro-r{border:0;background:none;padding:0}.qp-h,.qp{display:none}.intro-r .stamp{margin-top:0}}
/* ranking-driven hero (pipeline/hero.js): a printed poster in a fixed palette
   (paper #f2e8d5, ink #1c2940, muted #4f5666 at 6.0:1) in both themes. The
   illustration is SVG; the standings and the answers are HTML beside / below. */
.climb-fig{margin:22px 0 0}
.ah-poster{position:relative;background-color:#f2e8d5;background-size:256px 256px;color:#1c2940;border:1.6px solid #1c2940;border-radius:5px;padding:12px 16px 10px}
.ah-poster::before{content:"";position:absolute;inset:4px;border:.8px dashed #1c2940;border-radius:3px;pointer-events:none}
.ah-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,440px);gap:4px 22px;align-items:start}
.climb{display:block;width:100%;height:auto}
.ah-art{position:relative}
.ah-tip{position:absolute;z-index:2;pointer-events:none;background:#1c2940;color:#f2e8d5;font:600 13.5px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:5px 9px;border-radius:5px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.ah-tip[hidden]{display:none}
.climb-narrow{display:none}
.ah-side{padding:10px 2px 4px;min-width:0}
.ah-table{width:100%;min-width:0;border-collapse:collapse;table-layout:fixed;font-size:15.5px;line-height:1.3;color:#141e30}
.ah-table caption{text-align:left;font-size:12.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#1c2940;padding:0 0 6px}
.ah-table th,.ah-table td{padding:6px 5px;border:0;border-bottom:1px solid #c4b48f;background:none;position:static;color:#141e30;font-size:inherit;letter-spacing:0;text-transform:none;white-space:nowrap;text-align:left;vertical-align:middle}
.ah-table thead th{font-size:13px;font-weight:800;color:#1c2940;vertical-align:bottom;white-space:normal;line-height:1.2;border-bottom:1.5px solid #1c2940}
.ah-table .ah-u{display:block;font-weight:500;font-size:11.5px;line-height:1.25;margin-top:2px;color:#3d4556}
.ah-table abbr{text-decoration:none}
.ah-table .n{text-align:right;font-variant-numeric:tabular-nums}
.ah-table .ah-rk{color:#3d4556;font-variant-numeric:tabular-nums;padding-left:2px}
.ah-table .c-rk{width:24px}.ah-table .c-gap{width:84px}.ah-table .c-mv{width:54px}.ah-table .c-pr{width:76px}
.ah-table td.n{font-weight:600}
.ah-table tbody th{font-weight:600;white-space:normal}
.ah-table tbody tr{position:relative}
.ah-table tbody tr:hover{background:rgba(28,41,64,.06)}
.ah-table tbody a{color:#1c2940}
.ah-table tbody a::after{content:"";position:absolute;inset:0}
.ah-table tbody a:focus{outline:none}
.ah-table tbody a:focus-visible::after{outline:2.5px solid #d4442b;outline-offset:-2px;border-radius:3px}
.ah-mark{display:inline-block;width:3px;height:14px;border-radius:2px;vertical-align:-2px;margin-right:5px}
.ah-sw{display:inline-block;width:16px;height:7px;vertical-align:1px;margin-right:6px}
.ah-tag{font-size:11px;font-weight:800;letter-spacing:.06em;color:#b3371f;margin-left:4px;white-space:nowrap}
.ah-tag.ah-val{color:#276b3f}
.ah-up{color:#1f5c34;font-weight:800}.ah-dn{color:#9e2f1a;font-weight:800}.ah-mv{color:#3d4556}
.save{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px 28px;align-items:center;margin:0 0 22px;padding:14px 18px;border:1px solid var(--accent);border-radius:10px;background:linear-gradient(90deg,rgba(232,145,88,.12),rgba(232,145,88,.03))}.save h2{margin:0 0 4px;font-size:1.08rem;line-height:1.3}.save p{margin:0;color:var(--muted);font-size:.9rem;line-height:1.45;max-width:78ch}.save p a{color:var(--text)}.save-b{display:flex;flex-direction:column;align-items:flex-end;gap:8px}.save-r{display:flex;flex-wrap:nowrap;gap:8px}.sb{display:inline-flex;align-items:center;padding:8px 14px;border-radius:7px;border:1px solid var(--border);background:var(--panel);color:var(--text);font-family:inherit;font-weight:600;font-size:.86rem;line-height:1.2;cursor:pointer;text-decoration:none;white-space:nowrap}.sb:hover{border-color:var(--accent);text-decoration:none}.sb-p{background:var(--accent);border-color:var(--accent);color:var(--bg)}.sb-p:hover{filter:brightness(1.07)}.sb.on{border-color:var(--accent);color:var(--accent)}.save .save-p{margin-top:8px;padding-left:22px;position:relative;color:var(--text);font-size:.85rem}.save .save-p::before{content:"";position:absolute;left:0;top:2px;width:14px;height:16px;background:var(--accent2);-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 16'%3E%3Cpath d='M7 0 0 3v5c0 4 3 7 7 8 4-1 7-4 7-8V3z'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 16'%3E%3Cpath d='M7 0 0 3v5c0 4 3 7 7 8 4-1 7-4 7-8V3z'/%3E%3C/svg%3E") center/contain no-repeat}.save .save-p b{color:var(--accent2)}.save .save-p a{color:var(--text)}.save .save-k{margin:0;color:var(--text);font-size:.95rem;text-align:right}.save .save-k b{color:var(--accent);font-size:1.02rem}.save-l{text-align:right;font-size:.8rem;color:var(--muted)}.save-l a{color:var(--muted)}@media (max-width:1200px){.save{grid-template-columns:1fr}.save-b{align-items:flex-start}.save .save-k{text-align:left}.save-r{flex-wrap:wrap}.save-l{text-align:left}}@media (max-width:600px){.save{padding:12px 14px}.save-r{width:100%}.save-px{display:none}.save .save-k b{display:none}.save .save-k{font-weight:600;color:var(--accent);font-size:.92rem}.save-b .sb-d{display:none}.save-b .sb-m{flex:1;justify-content:center;background:var(--accent);border-color:var(--accent);color:var(--bg)}}
.ah-tabs{position:relative;z-index:1;display:flex;gap:4px;margin:0 0 -1.6px;padding:0 12px}.ah-tabs a{flex:none;min-width:84px;text-align:center;padding:9px 18px 8px;border:1.6px solid transparent;border-bottom:0;border-radius:6px 6px 0 0;color:var(--muted);font-size:.92rem;font-weight:600;letter-spacing:.01em;text-decoration:none}.ah-tabs a:hover{color:var(--text);background:rgba(242,232,213,.07)}.ah-tabs a:focus-visible{outline:2px solid var(--accent);outline-offset:-4px}.ah-tabs a[aria-current]{color:#1c2940;background:#f2e8d5 url(/art/scene/linen.webp) 0 0/256px 256px;border-color:#1c2940;box-shadow:inset 0 3px 0 var(--accent)}@media (max-width:600px){.ah-tabs{padding:0 6px;gap:2px}.ah-tabs a{flex:1;min-width:0;padding:9px 4px 8px;font-size:.88rem}}.climb-fig[aria-busy]{opacity:.7}
.ah-replay{font:inherit;font-size:.85em;color:var(--accent2);background:none;border:1px solid var(--border);border-radius:12px;padding:1px 10px;margin-right:8px;cursor:pointer}.ah-replay:hover{border-color:var(--accent)}
.ah-weave{display:block;width:100%;height:auto;margin-top:4px}.ah-weave .rb{transition:opacity .2s;cursor:pointer}.ah-weave.hl .rb{opacity:.15}.ah-weave.hl .rb.on{opacity:1}@media (max-width:900px){svg.ah-weave.climb-wide{display:none}}@media (min-width:901px){svg.ah-weave.climb-narrow{display:none}}
.ah-time{display:flex;align-items:center;gap:10px;margin:6px 4px 0;font-size:.85em}.ah-time[hidden]{display:none}.ah-tplay{font:inherit;font-weight:600;color:#1c2940;background:#f7f0e1;border:1px solid #1c2940;border-radius:12px;padding:1px 12px;cursor:pointer;min-width:4.2em}.ah-tplay:hover{background:#1c2940;color:#f7f0e1}.ah-trange{flex:1;min-width:0;accent-color:var(--accent)}.ah-tday{min-width:4.5em;text-align:right;font-variant-numeric:tabular-nums;color:#1c2940;font-weight:600}.climb-fig details.ah-how{margin-top:4px}.climb-fig details.ah-how summary{cursor:pointer;color:var(--accent2)}
.ah-key{display:flex;flex-wrap:wrap;gap:2px 14px;margin:10px 0 0;font-size:13px;color:#2b3447}
.ah-key i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px}
.ah-ex[open]{flex-basis:100%}.ah-ex summary{cursor:pointer;list-style:none;text-decoration:underline dotted #4f5666;text-underline-offset:3px}.ah-ex summary::-webkit-details-marker{display:none}
.ah-ex summary::after{content:" ⓘ";font-size:11px;color:#4f5666}.ah-ex[open] summary{color:#1c2940;font-weight:700}
.ah-ex summary:focus-visible{outline:2px solid #d4442b;outline-offset:2px;border-radius:2px}
.ah-exnote{margin:6px 0 4px;padding:8px 10px;border-left:3px solid #a3501f;background:rgba(255,255,255,.45);font-size:13px;line-height:1.45;color:#1c2940}
.ah-explain{margin:6px 0 0;font-size:13.5px;line-height:1.45;color:#2b3447}
.ah-facts{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px 18px;margin:6px 2px 2px;padding:9px 0 2px;border-top:1px solid #1c2940}
.ah-facts dt{font-size:11.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#3d4556}
.ah-facts dd{margin:2px 0 0;font-size:14.5px;font-weight:600;color:#141e30;line-height:1.35;font-variant-numeric:tabular-nums}
.climb-fig figcaption{max-width:80ch}
/* Below ~900 px the wide art's text gets too small: the narrow art, with the
   table directly under it. */
@media (max-width:900px){.climb-wide{display:none}.climb-narrow{display:block;max-width:480px;margin:0 auto}.ah-grid{grid-template-columns:minmax(0,1fr)}.ah-side{max-width:560px;margin:0 auto;width:100%}.ah-facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
/* The price unit's ratio is in the explainer line; kept for screen readers. */
.ah-u2{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}
@media (max-width:480px){.ah-poster{padding:8px 10px 8px}.ah-table{font-size:13.5px}.ah-table th,.ah-table td{padding:7px 4px}.ah-table .c-rk{width:22px}.ah-table .c-gap{width:70px}.ah-table .c-mv{width:46px}.ah-table .c-pr{width:60px}}
`;

const SORT_JS = `document.querySelectorAll('th.sort').forEach(function(th){th.tabIndex=0;th.title='Sort by this column';th.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();th.click();}});th.addEventListener('click',function(){
var t=th.closest('table'),tb=t.tBodies[0],i=Array.prototype.indexOf.call(th.parentNode.children,th);
var asc=th.dataset.asc!=='1';th.dataset.asc=asc?'1':'0';th.parentNode.querySelectorAll('th.sort').forEach(function(o){o.removeAttribute('aria-sort')});th.setAttribute('aria-sort',asc?'ascending':'descending');
Array.prototype.slice.call(tb.rows).sort(function(a,b){
var x=a.cells[i].dataset.v??a.cells[i].textContent,y=b.cells[i].dataset.v??b.cells[i].textContent;
var nx=parseFloat(x),ny=parseFloat(y);
var c=(!isNaN(nx)&&!isNaN(ny))?nx-ny:String(x).localeCompare(String(y));
return asc?c:-c;}).forEach(function(r){tb.appendChild(r);});});});`;

// Methodology promises stale-but-labelled data: when a source hasn't answered for
// more than 48 hours (the same rule as /api/v1/status.json), every page says so.
function staleBar(d) {
  if (!d?.sources || !d.generated_at) return '';
  const g = Date.parse(d.generated_at);
  const old = [['openrouter', 'Prices and the model list'], ['lmarena', 'Arena scores']].map(([k, label]) => {
    const at = d.sources[k]?.retrieved_at;
    if (!at) return null;
    const h = (g - Date.parse(at)) / 36e5;
    return h > 48 ? `${label} were last fetched on ${day(at)}, ${Math.floor(h / 24)} days ago` : null;
  }).filter(Boolean);
  return old.length ? `<div class="stalebar" role="status"><div class="wrap">${esc(old.join('. '))}. Until the source answers again, the site shows the last data it received.</div></div>` : '';
}

// Search console ownership tags (pipeline/config.js), in every page's <head>.
const VERIFY_TAGS = (() => {
  const c = require('./config');
  const ok = v => typeof v === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(v);
  return (ok(c.googleSiteVerification) ? `\n<meta name="google-site-verification" content="${c.googleSiteVerification}">` : '')
    + (ok(c.bingSiteVerification) ? `\n<meta name="msvalidate.01" content="${c.bingSiteVerification}">` : '');
})();

function layout(title, desc, active, body, data, canonicalPath, extraHead = '') {
  const nav = [
    ...(data.agent_boards?.boards['terminal-bench'] ? [['agents.html', 'Agents', 'agents']] : []),
    ['index.html', 'Models', 'models'],
    ['ask.html', 'Ask', 'ask'],
    ['router.html', 'Which model?', 'router'],
    ['frameworks.html', 'Frameworks', 'frameworks'],
    ['methodology.html', 'Methodology', 'methodology'],
    ['api.html', 'API & Bots', 'api'],
  ].map(([href, label, key]) => `<a class="item${key === active ? ' on' : ''}" href="/${href}">${label}</a>`).join('');
  // Every page states its own URL. Pages that borrow a nav section (task pages,
  // embed, badges, compare) must pass canonicalPath, or search engines fold them
  // into the section's main page and never index them.
  const canonical = canonicalPath ?? { models: '', router: 'router.html', frameworks: 'frameworks.html', methodology: 'methodology.html', api: 'api.html', conflicts: 'conflicts.html' }[active];
  const url = `https://agentleaderboards.com/${canonical ?? ''}`;
  // Code blocks scroll sideways on phones, so they must take keyboard focus.
  body = body.replace(/<pre>/g, '<pre tabindex="0">');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="canonical" href="${esc(url)}">${VERIFY_TAGS}
<link rel="alternate" type="text/markdown" href="https://agentleaderboards.com/leaderboard.md">
<link rel="alternate" type="application/atom+xml" title="New AI models and price changes" href="https://agentleaderboards.com/feed.xml">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Agent Leaderboards">
<meta property="og:image" content="https://agentleaderboards.com/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="AgentLeaderboards: which AI model or agent is best, and what it costs">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://agentleaderboards.com/og.png">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">${extraHead}
<meta name="theme-color" content="#0e1729">
<meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large">
<style>${CSS}</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<nav><div class="wrap"><a class="logo" href="/"><img src="/icon-192.png" alt="" width="30" height="30"><b>Agent<span>Leaderboards</span></b></a>${nav}<a class="item" href="/llms.txt">llms.txt</a></div></nav>
<main id="main">${staleBar(data)}
${body}
</main>
<footer><div class="wrap">
<p>AgentLeaderboards — live, source-linked standings for AI models and agent frameworks. Data refreshed daily; generated ${esc(day(data.generated_at))} UTC.</p>
<p style="margin-top:6px"><a href="/compare/">Compare models and agents</a> · <a href="/best-open-weight-models.html">Best open-weight models</a> · <a href="/changes.html">What moved this week</a> · <a href="/badges.html">Rank badges</a> · <a href="/embed.html">Embed a leaderboard</a> · <a href="/tutorials/">Tutorials</a></p>
<p style="margin-top:6px">Machine-readable: <a href="/api/v1/index.json">JSON API</a> · <a href="/llms.txt">llms.txt</a> · <a href="/leaderboard.md">leaderboard.md</a> · <a href="/.well-known/agent.json">agent.json</a>${mcpPages.footerLink()}. Free with attribution.</p>
<p style="margin-top:6px">Disclosure: <a href="https://gcrab.com">gcrab</a>, listed on the frameworks page, is built by this site's operators, and links marked Affiliate earn us a commission. Neither affects any ranking — see our <a href="/conflicts.html">conflicts of interest</a> page for both and every source's known bias. Free to reuse with attribution. <a href="/privacy.html">Privacy</a>.</p>
<div class="fulkd-badge" style="margin-top:16px;padding-bottom:16px;text-align:center"><span class="fulkd-seal" style="position:relative;display:inline-block;line-height:0;vertical-align:middle"> <a href="https://fulkdefense.com/verify/?site=agentleaderboards.com" target="_blank" rel="noopener" title="FULK'D Checked: site check passed by FULK'Defense" style="display:inline-block;line-height:0"> <img src="https://fulkdefense.com/api/badge/agentleaderboards.com.svg?size=seal&theme=light" alt="FULK'D Checked: site check passed by FULK'Defense" loading="lazy" style="height:36px;width:auto;max-width:none;display:block"> </a> <span class="fulkd-pop" aria-hidden="true"><img src="https://fulkdefense.com/api/badge/agentleaderboards.com.svg?size=standard&theme=light" alt="" loading="lazy" style="height:56px;width:auto;max-width:none;display:block"></span> </span> <style>.fulkd-pop{display:none;position:absolute;bottom:calc(100% + 8px);left:50%;transform:translateX(-50%);z-index:50;pointer-events:none;filter:drop-shadow(0 8px 20px rgba(0,0,0,.45))}.fulkd-seal:hover .fulkd-pop,.fulkd-seal:focus-within .fulkd-pop{display:block}@media (hover:none){.fulkd-seal:hover .fulkd-pop{display:none}}</style></div>
</div></footer>
<script>${SORT_JS}</script>${active === 'ask' ? '' : '\n<script src="/js/ask-bubble.js" defer></script>'}
</body>
</html>`;
}

// ---------------- router page ----------------

/**
 * Compact, column-oriented payload for the interactive picker. Inlined into the
 * page at build time so there is no client fetch and no loading state — and so
 * crawlers that do not run JS still receive the numbers in the HTML below it.
 */
function routerPayload(routes) {
  const models = [];
  const seen = new Map();
  const idxOf = (m) => {
    if (!seen.has(m.id)) {
      seen.set(m.id, models.length);
      models.push([m.id, m.name, m.provider, m.price.input_per_mtok, m.price.output_per_mtok,
        m.price.blended_per_mtok, m.context_length, m.tool_calling ? 1 : 0]);
    }
    return seen.get(m.id);
  };
  const tasks = {};
  for (const r of Object.values(routes)) {
    tasks[r.task] = {
      l: r.label,
      d: r.description,
      m: r.capability_metric.name,
      p: r.retention.parity_value,
      s: r.capability_metric.scale.startsWith('Elo') ? 'elo' : 'bt',
      f: r.pareto_frontier,
      h: vsHead(r),
      // [model, score, retention (compat), variant, tier 0..3, vs-leader label, vs-leader sort value]
      r: r.models.map((m, i) => [idxOf(m), m.capability.score, m.capability.retention_vs_leader, m.capability.measured_variant,
        Math.max(0, standing.TIERS.indexOf(m.capability.tier_vs_leader)), vsLeader(m, r, i), vsSort(m, r)]),
    };
  }
  return { models, tasks };
}

const ROUTER_JS = `
(function(){
var D=window.__ROUTE__,M=D.models,T=D.tasks;
var $=function(id){return document.getElementById(id)};
var h=function(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
var fmtP=function(v){if(v==null)return '—';if(v===0)return 'free';if(v>=1)return '$'+v.toFixed(2);var t=String(+v.toPrecision(3));return '$'+((t.split('.')[1]||'').length<2?(+t).toFixed(2):t)};
var fmtC=function(n){return n==null?'—':n>=1e6?(n/1e6)+'M':Math.round(n/1000)+'K'};
function render(){
  var key=$('r-task').value,t=T[key];if(!t)return;
  var maxP=parseFloat($('r-budget').value);
  var needTools=$('r-tools').checked;
  var minT=parseInt($('r-tier').value,10);
  $('r-budget-out').textContent=isFinite(maxP)?('$'+maxP+' / 1M'):'any';
  $('r-desc').textContent=t.d;
  $('r-metric').textContent=t.m;
  $('r-vs-h').textContent=t.h;
  var rows=t.r.map(function(r){
    var m=M[r[0]];
    return {id:m[0],name:m[1],prov:m[2],pin:m[3],pout:m[4],bl:m[5],ctx:m[6],tools:m[7],
            score:r[1],ret:r[2],variant:r[3],tier:r[4],vs:r[5],vsv:r[6],pareto:t.f.indexOf(m[0])>=0};
  }).filter(function(r){
    if(needTools&&!r.tools)return false;
    if(isFinite(maxP)&&r.bl>maxP)return false;
    if(r.tier>minT)return false;
    return true;
  });
  rows.sort(function(a,b){return b.score-a.score});
  var best=rows[0];
  var cheap=rows.slice().sort(function(a,b){return a.bl-b.bl})[0];
  var val=rows.filter(function(r){return r.tier<=1}).sort(function(a,b){return a.bl-b.bl})[0]||best;
  if(!rows.length){
    $('r-answer').innerHTML='<div class="card"><b>No model matches those constraints.</b><p class="sub" style="margin-top:6px">Raise the budget or relax how close to the leader a model must be.</p></div>';
    $('r-tbody').innerHTML='';$('r-count').textContent='0';return;
  }
  function card(cls,tag,r,note){
    return '<div class="pickcard '+cls+'"><div class="pk-tag">'+tag+'</div>'+
      '<div class="pk-name">'+h(r.name)+'</div><div class="pk-prov">'+h(r.prov)+'</div>'+
      '<div class="pk-price">'+fmtP(r.bl)+'<span> / 1M blended</span></div>'+
      (t.s==='elo'?'<div class="pk-bar"><i style="width:'+Math.min(100,Math.round(r.ret*200))+'%"></i></div>':'')+
      '<div class="pk-note">'+(r.tier===0?'leader':r.vs+' vs the leader')+(note?' · '+note:'')+'</div>'+
      '<code class="pk-id">'+h(r.id)+'</code></div>';
  }
  var save=(best.bl>0&&val.id!==best.id)?Math.round(100*(1-val.bl/best.bl))+'% cheaper':'';
  $('r-answer').innerHTML=card('best','Most capable',best,'')+
    card('value','Best value',val,save)+
    card('cheap','Cheapest that qualifies',cheap,'');
  $('r-count').textContent=rows.length;
  $('r-tbody').innerHTML=rows.map(function(r,i){
    return '<tr'+(r.pareto?' class="spotrow"':'')+'><td class="rank">'+(i+1)+'</td>'+
      '<td class="wide"><b>'+h(r.name)+'</b><br><code>'+h(r.id)+'</code></td>'+
      '<td>'+h(r.prov)+'</td>'+
      '<td class="r" data-v="'+r.score+'">'+(r.score>100?Math.round(r.score):r.score.toFixed(4))+'</td>'+
      '<td class="r" data-v="'+r.vsv+'">'+r.vs+'</td>'+
      '<td class="r" data-v="'+r.bl+'">'+fmtP(r.bl)+'</td>'+
      '<td class="r" data-v="'+(r.ctx||0)+'">'+fmtC(r.ctx)+'</td>'+
      '<td>'+(r.tools?'<span class="tag yes">tools</span>':'<span class="tag">—</span>')+'</td>'+
      '<td>'+(r.pareto?'<span class="tag yes">frontier</span>':'')+'</td></tr>';
  }).join('');
}
// Filter state lives in the URL so any view can be shared or bookmarked.
function syncUrl(){
  var p=new URLSearchParams();
  p.set('task',$('r-task').value);
  if($('r-budget').value!=='30')p.set('budget',$('r-budget').value);
  if($('r-tier').value!=='3')p.set('tier',$('r-tier').value);
  if(!$('r-tools').checked)p.set('tools','0');
  history.replaceState(null,'','?'+p.toString());
}
function restore(){
  var p=new URLSearchParams(location.search);
  if(p.get('task')&&T[p.get('task')])$('r-task').value=p.get('task');
  if(p.get('budget'))$('r-budget').value=p.get('budget');
  if(p.get('tier')&&/^[0-3]$/.test(p.get('tier')))$('r-tier').value=p.get('tier');
  else if(p.get('min')){var mn=parseFloat(p.get('min'));$('r-tier').value=mn>=90?'1':mn>=60?'2':'3';}
  if(p.get('tools')==='0')$('r-tools').checked=false;
}
['r-task','r-budget','r-tools','r-tier'].forEach(function(id){
  var el=$(id);
  el.addEventListener('input',function(){render();syncUrl()});
  el.addEventListener('change',function(){render();syncUrl()});
});
restore();render();
})();`;

function routerPage(d, routes) {
  const payload = routerPayload(routes);
  const taskOpts = Object.entries(payload.tasks)
    .map(([k, t]) => `<option value="${esc(k)}"${k === 'coding' ? ' selected' : ''}>${esc(t.l)}</option>`).join('');

  // Pre-rendered fallback: the full coding table, so no-JS clients and crawlers
  // still get real data instead of an empty shell.
  const cod = routes.coding;
  const staticRows = (cod?.models ?? []).map((m, i) => `
<tr${cod.pareto_frontier.includes(m.id) ? ' class="spotrow"' : ''}><td class="rank">${i + 1}</td>
<td class="wide"><b>${modelLink(m)}</b><br><code>${esc(m.id)}</code></td><td>${esc(m.provider)}</td>
<td class="r">${Math.round(m.capability.score)}</td>
<td class="r" data-v="${vsSort(m, cod)}">${esc(vsLeader(m, cod, i))}</td>
<td class="r">${usd(m.price.blended_per_mtok)}</td><td class="r">${ctx(m.context_length)}</td>
<td>${m.tool_calling ? '<span class="tag yes">tools</span>' : '<span class="tag">—</span>'}</td>
<td>${cod.pareto_frontier.includes(m.id) ? '<span class="tag yes">frontier</span>' : ''}</td></tr>`).join('');

  const body = `
<header class="hero"><div class="wrap">
<h1>Which model should I use?</h1>
<p class="sub">Pick the job, set what you're willing to pay, and see what the measured data says. Capability comes from human preference votes on that specific kind of work; price is live API pricing. Nothing here is a blended "intelligence score" we invented.</p>
<p class="sub" style="margin-top:8px">Rather ask in plain words? <a href="/ask.html">Ask which model to use</a>.</p>
</div></header>
<div class="wrap">

<div class="controls">
  <div class="ctl"><label for="r-task">Task</label><select id="r-task">${taskOpts}</select></div>
  <div class="ctl"><label for="r-budget">Max blended price <span id="r-budget-out" class="out"></span></label>
    <input type="range" id="r-budget" min="0.1" max="30" step="0.1" value="30"></div>
  <div class="ctl"><label for="r-tier">How close to the leader</label>
    <select id="r-tier"><option value="3" selected>Any model</option><option value="2">Budget tier or better</option><option value="1">Close to the leader (see methodology)</option></select></div>
  <div class="ctl chk"><label><input type="checkbox" id="r-tools" checked> Must support tool calling</label>
    <span class="hint">Required by every agent framework</span></div>
</div>

<p class="src" id="r-desc" style="margin-top:14px"></p>
<div id="r-answer" class="picks"></div>

<section><h2><span id="r-count">${(cod?.models ?? []).length}</span> models measured · <span id="r-metric">${esc(cod?.capability_metric.name ?? '')}</span></h2>
<p class="sub">Rows on the <span class="tag yes">frontier</span> are Pareto-optimal: nothing we track is both higher-scoring and cheaper. ${esc(VS_NOTE)} What the "close to the leader" and budget tiers mean: see <a href="/methodology.html#vs-leader">methodology</a>.</p>
<div class="tablewrap"><table><thead><tr><th>#</th><th class="sort">Model</th><th class="sort">Provider</th><th class="r sort">Score</th><th class="r sort" id="r-vs-h">${esc(cod ? vsHead(cod) : 'vs #1')}</th><th class="r sort">$/1M</th><th class="r sort">Context</th><th>Tools</th><th>Frontier</th></tr></thead>
<tbody id="r-tbody">${staticRows}</tbody></table></div>
<p class="src">Capability: <a href="${esc(d.sources.lmarena?.url ?? '#')}">Arena leaderboard dataset</a> (CC-BY-4.0), published ${esc(cod?.capability_metric.published ?? '—')}. Pricing: <a href="${esc(d.sources.openrouter.url)}">OpenRouter</a>, retrieved ${esc(day(d.sources.openrouter.retrieved_at))}. Blended price = (input×3 + output×1) ÷ 4.</p>
</section>

<div class="card note"><b>For agents:</b> this whole decision table is one fetch — <code>GET /api/v1/route/${'{task}'}.json</code>, or <code>/api/v1/route/all.json</code> for every task at once. No key, open CORS. See <a href="/api.html">API &amp; Bots</a>.</div>

<section><h2>How to read this honestly</h2><div class="card"><ul>
<li><b>Capability here is human preference, not correctness.</b> Arena scores say which answer people preferred in head-to-head votes on that category. A model can be preferred and still be wrong.</li>
<li><b>Elo boards and agent boards use different scales, and we never mix them.</b> On the Elo boards we show the chance of beating the leader in a head-to-head vote (50% = even odds). On the agent boards the score is Arena's agent score, an effect measured against the average model (0 = average, negative = below average), so we show how many points (score × 100) a model is behind the leader. A ratio of two agent scores is not a strength, so we don't show one. Raw scores and confidence intervals are in the API.</li>
<li><b>"Near-parity" and "budget" mean different things by board type.</b> Elo boards: near-parity wins at least 45% of head-to-head votes against the leader, budget at least 30%. Agent boards: near-parity means the model's 95% confidence interval overlaps the leader's, so the gap is within the measurement uncertainty (that is not proof the two are equal); budget means the low end of its interval is above 0, so it is measurably better than the average model.</li>
<li><b>Models with no score on a board are left out</b> of that task rather than given an estimated one.</li>
<li><b>Price is OpenRouter's listed price</b> at retrieval time; going direct to a provider can be cheaper or dearer.</li>
</ul></div></section>
</div>
<script>window.__ROUTE__=${JSON.stringify(payload).replace(/</g, '\\u003c')};</script>
<script>${ROUTER_JS}</script>`;

  return layout('Which AI model should I use? — Agent Leaderboards',
    'Pick a task and a budget, see which AI model gives the most capability per dollar. Live pricing, human-preference capability scores, Pareto frontier. Free JSON API for agents.',
    'router', body, d);
}

// ---------------- pages ----------------

// Affiliate box: the only paid links on the site. Kept out of every ranked
// table, labelled inline, rel="sponsored", and listed on /conflicts.html.
function affiliateBox() {
  const list = (config.affiliates || []).filter(a => a.url);
  if (!list.length) return '';
  return list.map(a => `<div class="card aff"><h3>Where to run your agent: ${esc(a.name)} <span class="aff-badge" title="We earn a commission if you sign up through this link">Affiliate</span></h3>
<p class="sub" style="margin-top:6px">${esc(a.blurb)}</p>
<p class="src" style="margin-top:6px">${esc(a.terms)} This is not a ranking, and it has no effect on any table on this site. <a href="/conflicts.html">How we handle this</a>.</p>
<a class="btn" href="${esc(a.url)}" rel="sponsored noopener" target="_blank">Try ${esc(a.name)} →</a></div>`).join('\n');
}

// Featured card for gcrab — our own project, so it gets the disclosure built in.
function gcrabSpotlight(d, compact = false) {
  const g = d.frameworks.find(f => f.id === 'gcrab');
  if (!g) return '';
  const stats = g.github ? ` · ${num(g.github.stars)} stars on <a href="${esc(g.repo)}">GitHub</a>` : '';
  if (compact) return `<div class="card spot"><h3>🦀 Spotlight: gcrab <span class="pill">our project</span></h3>
<p class="sub">A small, safe, replayable self-hosted agent — single static Go binary, zero deps, hard 8K context budget, policy-gated exec, append-only event log${stats}.</p>
<a class="btn" href="https://gcrab.com">gcrab.com →</a><a class="btn" href="/frameworks.html">See it in the standings</a></div>`;
  return `<div class="card spot"><h3>🦀 Spotlight: gcrab <span class="pill">our project</span></h3>
<p class="sub" style="margin-top:6px">gcrab is the token-frugal counterpoint to the big agent runtimes: a single static Go binary with zero dependencies that runs on a 512&nbsp;MB VPS. A hard 8K context budget is enforced before every provider call (local-model friendly), every action lands in an append-only replayable event log, exec is policy-gated with an un-disableable deny backstop, and Telegram access is deny-by-default${stats}.</p>
<p class="sub" style="margin-top:8px"><b>Full disclosure:</b> gcrab is built by the operators of this site. It receives no ranking boost anywhere on AgentLeaderboards — the table above sorts purely on public GitHub metrics, and gcrab's columns ${g.github ? 'show exactly what the GitHub API returns' : 'stay empty until its repository is public, rather than estimated'}.</p>
<a class="btn" href="https://gcrab.com">gcrab.com →</a>${g.repo ? `<a class="btn" href="${esc(g.repo)}">GitHub repo</a>` : ''}</div>`;
}

const TABLE_FILTER_JS = `
(function(){
var q=document.getElementById('m-filter'),tb=document.getElementById('m-body');
if(!q||!tb)return;
var btns=Array.prototype.slice.call(document.querySelectorAll('.filterbar .pillbtn'));
function apply(){
  var s=q.value.toLowerCase().trim();
  var need=btns.filter(function(b){return b.getAttribute('aria-pressed')==='true'}).map(function(b){return b.dataset.f});
  var shown=0;
  Array.prototype.slice.call(tb.rows).forEach(function(r){
    var hay=r.dataset.search||'';
    var ok=(!s||hay.indexOf(s)>=0)&&need.every(function(f){return r.dataset[f]==='1'});
    r.hidden=!ok; if(ok)shown++;
  });
  var c=document.getElementById('m-count'); if(c)c.textContent=shown;
}
q.addEventListener('input',apply);
btns.forEach(function(b){b.addEventListener('click',function(){
  b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')==='true'?'false':'true');apply();});});
})();`;

/** Headline answer cards: the three questions people actually arrive with. */
function answerCards(d) {
  const cards = [
    { task: 'coding', h: 'Best model for coding', q: 'Writing and editing code' },
    { task: 'agentic', h: 'Best model for agents', q: 'Autonomous multi-step tool use' },
    { task: 'general', h: 'Best all-round model', q: 'General assistant work' },
  ];
  const out = cards.map(c => {
    const r = d.routes?.[c.task];
    if (!r) return '';
    const b = r.picks.best_capability, v = r.picks.best_value;
    const alt = (v && v.id !== b.id)
      ? `<div class="alt">Value pick: <b>${esc(v.name)}</b> at ${usd(v.blended_per_mtok)}/1M — ${v.cheaper_than_leader_pct}% cheaper, ${esc(standing.phrase(v, r, false).replace(/^it (is )?/, ''))}.</div>`
      : `<div class="alt">${standing.isElo(r) ? 'Nothing cheaper is near-parity with it (45%+ head-to-head)' : "No cheaper model's 95% interval overlaps its interval"} on this board.</div>`;
    return `<div class="ans"><h3>${esc(c.h)}</h3><div class="q">${esc(c.q)}</div>
<div class="a">${esc(b.name)}</div>
<div class="meta">${esc(b.provider)} · ${usd(b.blended_per_mtok)}/1M blended</div>${alt}</div>`;
  }).join('');
  return out ? `<section><h2>Straight answers</h2>
<p class="sub">The picks below come from measured human-preference scores on each kind of work, divided against live API pricing. <a href="/router.html">Change the task or set a budget →</a></p>
<div class="answers">${out}</div></section>` : '';
}

/** Top-right of the homepage: today's three straight answers, one line each, and when they were updated. */
/** Top-of-homepage strip: put the MCP server in an agent with one click, with a savings
 *  example taken from today's boards (leader vs best-value pick), never a made-up figure. */
function saveStrip(d) {
  const mcpUrl = `${config.siteUrl}/mcp`;
  const cands = ['coding', 'general', 'agentic'].map(t => [t, d.routes?.[t]]).filter(([, r]) => r?.picks?.best_value && r?.picks?.best_capability);
  const ex = cands.map(([t, r]) => ({ t, r, a: r.picks.best_capability, b: r.picks.best_value }))
    .filter(x => x.a.id !== x.b.id && x.b.cheaper_than_leader_pct >= 20 && x.a.blended_per_mtok > 0)
    .sort((x, y) => y.b.cheaper_than_leader_pct - x.b.cheaper_than_leader_pct)[0];
  const price = v => `$${v >= 1 ? Number(v.toFixed(2)) : Number(v.toFixed(3))}`;
  const proof = ex ? ` On <a href="/best-model-for-${ex.t}.html">${esc(ex.r.label.toLowerCase())}</a> today, ${esc(ex.b.name)} measures ${ex.b.strength_vs_leader_pct}% as strong as ${esc(ex.a.name)} at ${price(ex.b.blended_per_mtok)} instead of ${price(ex.a.blended_per_mtok)} per million tokens, ${ex.b.cheaper_than_leader_pct}% less.` : '';
  const cursor = `cursor://anysphere.cursor-deeplink/mcp/install?name=agentleaderboards&config=${Buffer.from(JSON.stringify({ url: mcpUrl })).toString('base64')}`;
  const vscode = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: 'agentleaderboards', type: 'http', url: mcpUrl }))}`;
  const cc = `claude mcp add --transport http agentleaderboards ${mcpUrl}`;
  return `<section class="save" aria-labelledby="save-h"><div class="save-t">
<h2 id="save-h">Let your agent pick the cheapest model that can do the job</h2>
<p>Add our free MCP server and your agent checks today's rankings and prices before every task.${proof}</p>
<p class="save-p"><b>Nothing hidden:</b> no ad trackers or analytics, and our algorithms read a prompt only to pick a model, then drop it. Prompts are never stored, logged, used for training or sold.<span class="save-px"> The tools only read, and the free <a href="/local-router.html">router library</a> keeps prompts on your machine.</span> <a href="/privacy.html">Privacy details</a></p>
</div><div class="save-b" role="group" aria-label="Add the MCP server">
<p class="save-k"><b>One click to add.</b> Free, no sign-up, no catches.</p>
<span class="save-r"><a class="sb sb-p sb-d" href="${esc(cursor)}">Add to Cursor</a><a class="sb sb-p sb-d" href="${esc(vscode)}">Add to VS Code</a><button type="button" class="sb sb-m" data-copy="${esc(mcpUrl)}" data-done="Copied: paste in Claude, Settings, Connectors" title="Claude: Settings, Connectors, Add custom connector, paste this URL">Copy for Claude</button><button type="button" class="sb sb-d" data-copy="${esc(cc)}" data-done="Copied: run it in your terminal" title="${esc(cc)}">Copy for Claude Code</button></span>
<span class="save-l"><a href="/mcp.html">Other clients and tools</a> · <a href="/api.html${keysPages.LIVE ? '#keys' : ''}">REST API${keysPages.LIVE ? ' and free key' : ''}</a> · free, read-only</span>
</div></section>
<script>document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.save [data-copy]');if(!b)return;var t=b.getAttribute('data-copy'),l=b.textContent;function ok(){b.textContent=b.getAttribute('data-done');b.classList.add('on');setTimeout(function(){b.textContent=l;b.classList.remove('on')},2600)}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(ok,function(){prompt('Copy this:',t)})}else{prompt('Copy this:',t)}});</script>`;
}

function quickPicks(d) {
  const rows = [['coding', 'Coding'], ['agentic', 'Agents'], ['general', 'All-round']].map(([t, h]) => {
    const b = d.routes?.[t]?.picks?.best_capability;
    return b ? `<li><span class="qp-k">${h}</span><a href="/best-model-for-${t}.html">${esc(b.name)}</a><span class="qp-p">${usd(b.blended_per_mtok)}/1M</span></li>` : '';
  }).join('');
  return `<aside class="intro-r" aria-label="Today's top picks">
<p class="qp-h">Top pick today</p>
<ul class="qp">${rows}</ul>
<p class="stamp">Auto-refreshed daily · last update <b class="nw">${esc(d.generated_at.slice(0, 16).replace('T', ' '))} UTC</b></p>
</aside>`;
}


const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** " retires Dec 28" tag for a model whose host has named a retirement date within 30 days. */
function retireTag(iso) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!(t <= Date.now() + 30 * 864e5)) return '';
  const [, mo, da] = String(iso).slice(0, 10).split('-').map(Number);
  return ` <span class="tag retire" title="Its host stops serving this model on ${esc(String(iso).slice(0, 10))}">retires ${SHORT_MONTHS[mo - 1]} ${da}</span>`;
}

/** One row of the models table (homepage shortlist and /models.html). */
function modelRow(m) {
  const cod = m.capability?.coding, gen = m.capability?.general, aa = m.artificial_analysis;
  const scored = cod || gen || aa;
  const w = m.weights;
  const weights = m.open_weight
    ? `<span class="tag open"${w?.licence ? ` title="Licence: ${esc(w.licence_name || w.licence)}"` : ''}>open</span>${w?.licence ? ` <span class="lic">${esc(w.licence === 'other' ? 'own licence' : (w.licence_name || w.licence))}</span>` : ''}${w?.non_commercial ? ' <span class="tag nc" title="The licence does not allow commercial use">non-commercial</span>' : ''}`
    : '<span class="tag">API only</span>';
  return `
<tr data-search="${esc((m.name + ' ' + m.id + ' ' + m.provider_name + (m.open_weight ? ' open weights open-weight' : '')).toLowerCase())}" data-tools="${m.tool_calling ? 1 : 0}" data-scored="${scored ? 1 : 0}" data-cheap="${(m.price_blended_per_mtok ?? 99) <= 1 ? 1 : 0}" data-open="${m.open_weight ? 1 : 0}" data-closed="${m.open_weight ? 0 : 1}">
<td class="wide"><b><a href="/model/${modelSlug(m.id)}.html">${esc(m.name)}</a></b>${retireTag(m.retires_on)}<br><code>${esc(m.id)}</code></td>
<td>${esc(m.provider_name)}</td>
<td data-v="${m.open_weight ? 1 : 0}">${weights}</td>
<td class="r" data-v="${gen?.score ?? -1}">${gen ? Math.round(gen.score) : '<span class="tag">—</span>'}</td>
<td class="r" data-v="${cod?.score ?? -1}">${cod ? Math.round(cod.score) : '<span class="tag">—</span>'}</td>
<td class="r" data-v="${aa?.intelligence_index ?? -1}">${aa?.intelligence_index != null ? aa.intelligence_index : '<span class="tag">—</span>'}</td>
<td class="r" data-v="${m.price_blended_per_mtok ?? ''}">${usd(m.price_blended_per_mtok)}${m.price_varies_by_schedule ? ' <span class="tag" title="Priced differently by UTC day or hour — full schedule in the API">varies</span>' : ''}</td>
<td class="r" data-v="${m.context_length ?? 0}">${ctx(m.context_length)}</td>
<td data-v="${m.tool_calling ? 1 : 0}">${m.tool_calling ? '<span class="tag yes">tools</span>' : '<span class="tag">—</span>'}</td>
<td data-v="${m.released}">${m.released}</td>
</tr>`;
}

/** Homepage shortlist: the 30 newest models that have any published score. */
const homeModelList = d => d.models.filter(m => m.capability?.coding || m.capability?.general || m.artificial_analysis).slice(0, 12);

const MODEL_HEAD = '<tr><th class="sort">Model</th><th class="sort">Provider</th><th class="sort">Weights</th><th class="r sort">General</th><th class="r sort">Coding</th><th class="r sort">AA</th><th class="r sort">$/1M</th><th class="r sort">Context</th><th class="sort">Tools</th><th class="sort">Released</th></tr>';

const FILTERS = (open) => `<div class="filterbar">
  <input type="search" id="m-filter" placeholder="Filter by model, provider, or id…" aria-label="Filter models">
  ${open ? '<button class="pillbtn" data-f="open" aria-pressed="false">Open weights</button>\n  <button class="pillbtn" data-f="closed" aria-pressed="false">API only</button>' : ''}
  <button class="pillbtn" data-f="tools" aria-pressed="false">Tool calling</button>
  <button class="pillbtn" data-f="scored" aria-pressed="false">Has capability score</button>
  <button class="pillbtn" data-f="cheap" aria-pressed="false">Under $1 / 1M</button>
</div>`;

const WEIGHTS_NOTE = '<b>Weights:</b> <span class="tag open">open</span> means the model\'s weights are published (on Hugging Face) so you can download and run it yourself, under the licence shown; <span class="tag">API only</span> means you can only use it through a provider\'s API. Prices are always the hosted API price from OpenRouter. Running open weights yourself costs whatever your hardware costs, so we don\'t invent a number for it.';

function modelsPage(d) {
  const or = d.sources.openrouter, lm = d.sources.lmarena;
  const nOpen = d.models.filter(m => m.open_weight).length;
  const body = `
<header class="hero"><div class="wrap">
<h1>All AI models</h1>
<p class="answer">Every text model in the OpenRouter catalog: ${d.models.length} models from ${new Set(d.models.map(m => m.provider)).size} providers, ${nOpen} of them with open weights.</p>
<p class="sub">${WEIGHTS_NOTE}</p>
<p class="sub"><a href="/best-open-weight-models.html"><b>Best open-weight model for each task →</b></a></p>
</div></header>
<div class="wrap">
<section><h2>Models <span id="m-count">${d.models.length}</span></h2>
<p class="sub"><b>General</b> and <b>Coding</b> are Arena Elo (human preference votes). <b>AA</b> is the Artificial Analysis Intelligence Index, a separate benchmark composite. Blank means no published score, never an estimate. Price is blended (input×3 + output×1) ÷ 4 per million tokens. Click any header to sort.</p>
${FILTERS(true)}
<div class="tablewrap"><table><thead>${MODEL_HEAD}</thead><tbody id="m-body">${d.models.map(modelRow).join('')}</tbody></table></div>
<p class="src">Catalog, prices and the open-weight flag: <a href="${esc(or.url)}">${esc(or.label)}</a>, retrieved ${esc(day(or.retrieved_at))}. Licences: each model's Hugging Face card. Elo: <a href="${esc(lm?.url ?? '#')}">Arena leaderboard dataset</a>. Machine-readable: <a href="/api/v1/models.json">/api/v1/models.json</a> (fields <code>open_weight</code>, <code>weights.licence</code>) and <a href="/api/v1/models.csv">models.csv</a>.</p></section>
</div>
<script>${TABLE_FILTER_JS}</script>`;
  return layout(`All ${d.models.length} AI models, open-weight and API, compared — Agent Leaderboards`,
    `Every text AI model we track: ${d.models.length} models, ${nOpen} with open weights. Filter by open weights, tool calling, price and score. Updated daily.`,
    'models', body, d, 'models.html',
    rankedListLd(`All ${d.models.length} AI models we track`, d.models.map(m => m.name)));
}

/** One page answering "best open-weight model for X", across every task board. */
function openWeightPage(d) {
  const byId = new Map(d.models.map(m => [m.id, m]));
  const rows = Object.values(d.routes ?? {}).map(r => {
    const p = r.picks.best_open_weight;
    if (!p) return `<tr><td><a href="/best-model-for-${esc(r.task)}.html">${esc(r.label)}</a></td><td colspan="5" class="muted">No open-weight model has a published score on this board yet.</td></tr>`;
    const m = byId.get(p.id) || p;
    const rank = r.models.findIndex(x => x.id === p.id) + 1;
    const w = m.weights || {};
    const lic = w.licence ? (w.licence === 'other' ? "maker's own" : (w.licence_name || w.licence)) : 'see model card';
    return `<tr><td><a href="/best-model-for-${esc(r.task)}.html">${esc(r.label)}</a></td>
<td><b>${modelLink(m)}</b><br><span class="muted">${esc(p.provider)}</span></td>
<td class="r hide-sm" data-v="${rank}">#${rank} <span class="rank">of ${r.model_count}</span></td>
<td class="r">${p.id === r.picks.best_capability.id ? 'leader' : esc(standing.short(p, r, false))}</td>
<td class="r" data-v="${p.blended_per_mtok}">${usd(p.blended_per_mtok)}</td>
<td class="hide-sm">${esc(lic)}${w.non_commercial ? ' <span class="tag nc">non-commercial</span>' : ''}</td></tr>`;
  }).join('');
  const n = d.models.filter(m => m.open_weight).length;
  const body = `
<header class="hero"><div class="wrap">
<h1>Best open-weight AI models, by task</h1>
<p class="answer">The highest-scoring model you can download and run yourself, for each of our ${Object.keys(d.routes ?? {}).length} task boards. ${n} of the ${d.models.length} models we track publish their weights.</p>
<p class="sub">${WEIGHTS_NOTE}</p>
<p class="stamp">Scores from Arena, published ${esc(Object.values(d.routes ?? {})[0]?.capability_metric.published ?? day(d.generated_at))} · prices retrieved ${esc(day(d.sources.openrouter.retrieved_at))}</p>
</div></header>
<div class="wrap">
<section><h2>Top open-weight pick on each board</h2>
<p class="sub">“vs leader” compares it with the best model of any kind on that board: on agent boards, points of Arena's agent score behind the leader; on the other boards, its chance of winning a head-to-head vote against the leader (50% is even odds). The price is the hosted API price; running it yourself costs whatever your hardware costs.</p>
<div class="tablewrap"><table class="ow-table"><thead><tr><th class="sort">Task</th><th>Best open-weight model</th><th class="r sort hide-sm">Rank</th><th class="r">vs leader</th><th class="r sort">$/1M</th><th class="hide-sm">Licence</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="src">Read a licence before you use a model commercially: “maker's own” means the model card links the maker's terms. Every open-weight model, with filters: <a href="/models.html">all models</a>. As JSON: <code>picks.best_open_weight</code> in each <a href="/api/v1/route/all.json">/api/v1/route/*.json</a>.</p></section>
</div>`;
  return layout('Best open-weight AI models by task, ranked daily — Agent Leaderboards',
    `The best open-source (open-weight) AI model for coding, agents, writing, math and ${Math.max(0, Object.keys(d.routes ?? {}).length - 4)} more tasks, with licence and price. Updated daily from Arena scores.`,
    'models', body, d, 'best-open-weight-models.html',
    breadcrumbLd([['AgentLeaderboards', ''], ['All models', 'models.html'], ['Best open-weight models', 'best-open-weight-models.html']]));
}

/** The page served for a missing address (nginx error_page 404). Never indexed. */
function notFoundPage(d) {
  const boards = Object.values(d.routes ?? {}).slice(0, 6).map(r => `<li><a href="/best-model-for-${esc(r.task)}.html">Best model for ${esc(r.label.toLowerCase())}</a></li>`).join('');
  const body = `
<header class="hero"><div class="wrap">
<h1>That page isn't here</h1>
<p class="answer">The address may be old, or the model may have left the catalog. Everything we track is still one click away.</p>
</div></header>
<div class="wrap"><section><div class="grid">
<div class="card"><h2 style="margin-top:0;font-size:1.1rem">Find a model</h2><ul><li><a href="/models.html">All ${d.models.length} models</a></li><li><a href="/best-open-weight-models.html">Best open-weight models</a></li><li><a href="/ask.html">Ask a question</a></li></ul></div>
<div class="card"><h2 style="margin-top:0;font-size:1.1rem">Task boards</h2><ul>${boards}<li><a href="/router.html">All task boards</a></li></ul></div>
<div class="card"><h2 style="margin-top:0;font-size:1.1rem">For agents and bots</h2><ul><li><a href="/llms.txt">llms.txt</a></li><li><a href="/local-router.html">Local router library</a></li><li><a href="/api/v1/index.json">JSON API index</a></li><li><a href="/sitemap.xml">Sitemap</a></li></ul></div>
</div></section></div>`;
  return layout('Page not found — Agent Leaderboards', 'This page is not on AgentLeaderboards.', '', body, d, '404.html')
    .replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex">');
}

function indexPage(d, heroHtml = '') {
  const or = d.sources.openrouter, lm = d.sources.lmarena;
  const newRows = d.new_releases.map(m => `
<tr><td class="wide"><b>${modelLink(m)}</b></td><td>${esc(m.provider_name)}</td><td data-v="${m.released}">${m.released} <span class="tag new">new</span></td><td class="r">${ctx(m.context_length)}</td><td class="r" data-v="${m.price_input_per_mtok ?? ''}">${usd(m.price_input_per_mtok)}</td><td class="r" data-v="${m.price_output_per_mtok ?? ''}">${usd(m.price_output_per_mtok)}</td></tr>`).join('');

  const homeModels = homeModelList(d);
  const modelRows = homeModels.map(modelRow).join('');
  const nVaries = d.models.filter(m => m.price_varies_by_schedule).length;

  const body = `
<header class="hero home"><div class="wrap">
${saveStrip(d)}
<div class="intro">
<div class="intro-l">
<h1>Agent Leaderboards: which AI model or agent should you use?</h1>
<p class="sub">Live standings for ${d.counts.models} AI models, open-weight and API, and ${d.counts.frameworks} agent frameworks, measured on the kind of work you're doing and priced per million tokens. Every number links to its public source; anything we can't source is left blank.</p>
</div>
${quickPicks(d)}
</div>
${heroHtml}
</div></header>
<div class="wrap">

${agentBoards.homeSection(d, module.exports)}

${answerCards(d)}

${d.new_releases.length ? `<section><h2>New releases <span class="tag">last 3 weeks</span></h2>
<div class="tablewrap"><table><thead><tr><th>Model</th><th>Provider</th><th class="sort">Released</th><th class="r">Context</th><th class="r">Input /1M</th><th class="r">Output /1M</th></tr></thead><tbody>${newRows}</tbody></table></div>
<p class="src">Source: <a href="${esc(or.url)}">${esc(or.label)}</a> · retrieved ${esc(day(or.retrieved_at))}</p></section>` : ''}

<section><h2>Recently released models with scores <span class="tag"><span id="m-count">${homeModels.length}</span> shown</span></h2>
<p class="sub"><b>General</b> and <b>Coding</b> are Arena Elo for that category — human preference votes, higher is better. <b>AA</b> is the Artificial Analysis Intelligence Index, a benchmark-based composite on a different scale; it's shown beside the Elo columns as an independent cross-check, never blended with them. Blank means no published score, never an estimate. Price is blended (input×3 + output×1) ÷ 4 per million tokens${nVaries ? `; ${nVaries} models tagged <span class="tag">varies</span> are priced differently by UTC day or hour, and the full schedule is in the API` : ''}. Click any header to sort.</p>
${FILTERS(false)}
<div class="tablewrap"><table><thead>${MODEL_HEAD}</thead><tbody id="m-body">${modelRows}</tbody></table></div>
<p class="sub" style="margin-top:10px"><a href="/models.html"><b>See all ${d.models.length} models →</b></a> including ${d.models.filter(m => m.open_weight).length} with open weights, with filters for open weights, tools and price. · <a href="/best-open-weight-models.html">best open-weight model for each task</a></p>
<p class="src">Pricing: <a href="${esc(or.url)}">${esc(or.label)}</a>, retrieved ${esc(day(or.retrieved_at))}. Elo capability: <a href="${esc(lm?.url ?? '#')}">Arena leaderboard dataset</a> (CC-BY-4.0)${lm ? `, retrieved ${esc(day(lm.retrieved_at))}` : ''}${d.sources.artificial_analysis ? `. AA index: <a href="https://artificialanalysis.ai/">Artificial Analysis</a>, republished in the OpenRouter catalog` : ''}.</p></section>

${affiliateBox()}

<section><h2>Are you an agent?</h2>
<div class="card">This whole site is machine-readable with no key and open CORS. Ask it a question directly: <code>GET /api/v1/route/coding.json</code> returns the ranked capability-vs-cost table for that task. Also <a href="/llms.txt">/llms.txt</a>, <a href="/leaderboard.md">/leaderboard.md</a>, and <a href="/api/v1/index.json">the full API index</a>. See <a href="/api.html">API &amp; Bots</a>.</div></section>
</div>
<script>${TABLE_FILTER_JS}</script>`;
  return layout('Agent Leaderboards: AI Model and Agent Rankings by Task and Price', homeDescription(d), 'models', body, d, '', siteLd(d) + '\n<link rel="alternate" type="application/json" href="https://agentleaderboards.com/api/v1/hero.json" title="Homepage standings, headline and answers as JSON">');
}

function frameworksPage(d) {
  const gh = d.sources.github, sw = d.sources.swebench;
  const catLabel = { 'personal-assistant': 'Personal assistant', 'coding-agent': 'Coding agent', 'orchestration-sdk': 'Orchestration SDK' };
  const rows = d.frameworks.map((f, i) => `
<tr${f.spotlight ? ' class="spotrow"' : ''}>
<td class="rank">${f.github ? i + 1 : '—'}</td>
<td class="wide"><b><a href="${esc(f.homepage)}">${esc(f.name)}</a></b>${f.id === 'gcrab' ? ' <span class="tag" title="Built by this site’s operators">our project</span>' : ''}<br><span class="src">${esc(f.github?.description ?? f.note ?? '')}</span></td>
<td><span class="tag">${esc(catLabel[f.category] ?? f.category)}</span></td>
<td>${esc(f.language ?? '—')}</td>
<td class="r" data-v="${f.github?.stars ?? -1}">${num(f.github?.stars)}</td>
<td class="r" data-v="${f.github?.forks ?? -1}">${num(f.github?.forks)}</td>
<td data-v="${f.github?.pushed_at ?? ''}">${day(f.github?.pushed_at)}</td>
<td>${esc(f.github?.license ?? '—')}</td>
<td>${f.repo ? `<a href="${esc(f.repo)}">repo</a>` : '—'}</td>
</tr>`).join('');

  const swRows = (d.swebench['Verified']?.top ?? []).map((r, i) => `
<tr><td class="rank">${i + 1}</td><td class="wide">${esc(r.name)}</td><td class="r">${r.resolved_pct}%</td><td>${esc(r.date ?? '—')}</td><td>${r.checked ? '<span class="tag yes">checked</span>' : '<span class="tag">self-reported</span>'}</td></tr>`).join('');

  const boardsSummary = Object.entries(d.swebench).map(([name, b]) => `<li><b>${esc(name)}</b>: ${b.count} entries${b.top[0] ? ` — leader: ${esc(b.top[0].name)} (${b.top[0].resolved_pct}%)` : ''}</li>`).join('');

  const body = `
<header class="hero"><div class="wrap">
<h1>Agent framework standings</h1>
<p class="sub">The runtimes and harnesses people actually build agents with — ranked by live GitHub traction, alongside published SWE-bench results for agent scaffolds. OpenClaw vs Hermes Agent vs the coding-agent field, updated daily.</p>
<p class="stamp">GitHub metrics retrieved <b>${esc(day(gh.retrieved_at))}</b></p>
</div></header>
<div class="wrap">

<section><h2>Framework leaderboard <span class="tag">by GitHub stars</span></h2>
<div class="tablewrap"><table><thead><tr><th>#</th><th class="sort">Framework</th><th class="sort">Category</th><th class="sort">Language</th><th class="r sort">Stars</th><th class="r sort">Forks</th><th class="sort">Last push</th><th>License</th><th>Source</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="src">Source: <a href="https://api.github.com">GitHub REST API</a>, live per-repo · retrieved ${esc(day(gh.retrieved_at))}. Stars measure adoption/attention, not capability — see <a href="/methodology.html">methodology</a>.</p></section>

${gcrabSpotlight(d)}

${affiliateBox()}

<section><h2>SWE-bench Verified — top ${(d.swebench['Verified']?.top ?? []).length}</h2>
<p class="sub">"Checked" means the SWE-bench maintainers verified the run themselves; "self-reported" entries were submitted with logs by the authors.</p>
<div class="tablewrap"><table><thead><tr><th>#</th><th>Agent + model</th><th class="r sort">Resolved</th><th class="sort">Date</th><th>Status</th></tr></thead><tbody>${swRows}</tbody></table></div>
<p class="src">Source: <a href="${esc(sw.url)}">swebench.com</a> · fetched ${esc(day(sw.retrieved_at))}, <b>board last updated ${esc(sw.board_last_updated ?? "—")}</b>${sw.board_stale_days ? ` (${sw.board_stale_days} days ago)` : ""}</p></section>

<section><h3>All SWE-bench boards we track</h3><div class="card"><ul>${boardsSummary}</ul>
<p class="src" style="margin-top:8px">Full extracts: <a href="/api/v1/swebench.json">/api/v1/swebench.json</a></p></div></section>
</div>`;
  return layout('Agent Framework Standings — OpenClaw vs Hermes vs the field', 'Live GitHub standings for OpenClaw, Hermes Agent, Claude Code, Codex, OpenHands, aider and more, plus SWE-bench Verified agent rankings. Refreshed daily.', 'frameworks', body, d, undefined,
    rankedListLd('Agent framework standings', (d.frameworks || []).map(f => f.name || f.repo).filter(Boolean)));
}

/**
 * One landing page per task — "best model for X". Each is a real filtered view
 * of the same measured data, not a rewritten opinion piece.
 */
function taskPage(d, r) {
  const openIds = new Set(d.models.filter(x => x.open_weight).map(x => x.id));
  const b = r.picks.best_capability, v = r.picks.best_value, bud = r.picks.budget, ag = r.picks.best_for_agents, ow = r.picks.best_open_weight;
  const rows = r.models.slice(0, 25).map((m, i) => `
<tr${r.pareto_frontier.includes(m.id) ? ' class="spotrow"' : ''}><td class="rank">${i + 1}</td>
<td class="wide"><b>${esc(m.name)}</b>${openIds.has(m.id) ? ' <span class="tag open" title="Open weights: downloadable and self-hostable">open</span>' : ''}${retireTag(m.retires_on)}<br><code>${esc(m.id)}</code>${rowSource(m)}</td><td>${esc(m.provider)}</td>
<td class="r">${m.capability.score > 100 ? Math.round(m.capability.score) : m.capability.score.toFixed(4)}</td>
<td class="r" data-v="${vsSort(m, r)}">${esc(vsLeader(m, r, i))}</td>
<td class="r">${usd(m.price.blended_per_mtok)}</td><td class="r">${ctx(m.context_length)}</td>
<td>${m.tool_calling ? '<span class="tag yes">tools</span>' : '<span class="tag">—</span>'}</td></tr>`).join('');

  const card = (p, cls, tag) => p ? `<div class="pickcard ${cls}"><div class="pk-tag">${tag}</div>
<div class="pk-name">${esc(p.name)}</div><div class="pk-prov">${esc(p.provider)}</div>
<div class="pk-price">${usd(p.blended_per_mtok)}<span> / 1M blended</span></div>
${standing.isElo(r) ? `<div class="pk-bar"><i style="width:${Math.min(100, p.strength_vs_leader_pct)}%"></i></div>` : ''}
<div class="pk-note">${p.id === b.id ? 'leader' : `${esc(standing.short(p, r, false))} vs the leader`}${p.cheaper_than_leader_pct ? ` · ${p.cheaper_than_leader_pct}% cheaper` : ''}</div>
<code class="pk-id">${esc(p.id)}</code></div>` : '';

  const body = `
<header class="hero"><div class="wrap">
<h1>Best AI model for ${esc(r.label.toLowerCase())}</h1>
${answerLine(d, r)}
<p class="sub">${esc(r.description)} Ranked by ${esc(r.capability_metric.name.replace(/_/g, ' '))}, priced against live API rates. ${r.model_count} models have a published score on this board.</p>
<p class="stamp">Capability published <b>${esc(r.capability_metric.published)}</b> · pricing retrieved ${esc(day(d.sources.openrouter.retrieved_at))}${d.source_audit && d.source_audit.status === 'pass' ? ` · every row checked against the source ${esc(day(d.source_audit.checked_at))} (<a href="/api/v1/source-audit.json">check</a>)` : ''}</p>
</div></header>
<div class="wrap">
<div class="picks">${card(b, 'best', 'Most capable')}${card(v, 'value', 'Best value')}${card(bud, '', 'Budget')}${card(ag, '', 'Best for agents')}${ow && ow.id !== b.id ? card(ow, 'openpk', 'Best open-weight') : ''}</div>

<section><h2>Top ${Math.min(25, r.models.length)} models for ${esc(r.label.toLowerCase())}</h2>
<p class="sub">Rows marked <span class="tag yes">frontier</span> are Pareto-optimal — nothing we track is both higher-scoring and cheaper. <span class="tag open">open</span> marks open-weight models you can also run yourself (<a href="/models.html">all models</a>). ${esc(standing.isElo(r) ? '“Win vs #1” is the chance of beating the leader in a head-to-head human vote; 50% is even odds, not half as good.' : '“Pts behind #1” is the gap to the leader in points of Arena\'s agent score (score × 100). The score is an effect against the average model (0 = average), so only differences are meaningful.')}</p>
<div class="tablewrap"><table><thead><tr><th>#</th><th class="sort">Model</th><th class="sort">Provider</th><th class="r sort">Score</th><th class="r sort">${vsHead(r)}</th><th class="r sort">$/1M</th><th class="r sort">Context</th><th>Tools</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="src">Capability: <a href="${esc(r.capability_metric.source)}">Arena leaderboard dataset</a> (${esc(r.capability_metric.license)}), ${esc(r.capability_metric.name.replace(/_/g, ' '))}, published ${esc(r.capability_metric.published)}. Pricing: <a href="${esc(r.price_metric.source)}">OpenRouter</a>, retrieved ${esc(day(r.price_metric.retrieved_at))}. ${esc(r.price_metric.formula)}.</p>
</section>

${provenanceBlock(r)}
<div class="card note"><b>What this measures:</b> ${esc(r.capability_metric.note)} ${esc(r.standing?.meaning ?? r.retention.definition)} <b>Picks:</b> best value and best for agents are the cheapest models that meet this rule: ${esc(r.standing?.tiers?.near_parity ?? '—')}. Budget means ${esc(r.standing?.tiers?.budget_tier ?? '—')}. The gap to the leader describes today's standings only, not progress over time.</div>

<section><h2>Get this as JSON</h2>
<pre><code>curl -s https://agentleaderboards.com/api/v1/route/${esc(r.task)}.json | jq .picks</code></pre>
<p class="sub" style="margin-top:10px">No key, open CORS, refreshed daily. <a href="/router.html">Set your own budget and constraints →</a></p></section>

<section><h2>Other tasks</h2><div class="card"><p class="sub">${Object.values(d.routes).filter(x => x.task !== r.task).map(x => `<a href="/best-model-for-${esc(x.task)}.html">${esc(x.label)}</a>`).join(' · ')}</p></div></section>
</div>`;
  return layout(`Best AI model for ${r.label.toLowerCase()} (${day(d.generated_at).slice(0, 7)}) — Agent Leaderboards`,
    `Which AI model is best for ${r.label.toLowerCase()}? Ranked by measured capability against live per-token pricing, with a Pareto frontier and a free JSON API. Updated daily.`,
    'router', body, d, `best-model-for-${r.task}.html`, itemListLd(r) + breadcrumbLd([['AgentLeaderboards', ''], ['Which model?', 'router.html'], [`Best for ${r.label.toLowerCase()}`, `best-model-for-${r.task}.html`]]));
}

// Under each model: the exact Arena entry its score came from, so anyone can
// find the same row in the source.
function rowSource(m) {
  const c = m.capability;
  if (!c || !c.measured_variant) return '';
  return `<br><span class="sub rowsrc">Arena entry “${esc(c.measured_variant)}”${c.rank_on_board != null ? ` · Arena #${esc(c.rank_on_board)}` : ''}${c.votes != null ? ` · ${num(c.votes)} votes` : ''}</span>`;
}

// Where the ranks come from, and which Arena entries are not on the board and why.
const NOT_ON_BOARD_WHY = {
  not_in_price_catalog: 'no API host in the OpenRouter catalog sells it',
  listed_without_price: 'listed in the catalog without a price',
  organization_not_mapped: 'made by an organisation we do not map yet',
};
const CATEGORY_NOTE = {
  coding: "Arena's text coding category: people compare two models' answers to coding questions in chat. Arena's separate WebDev board, where models build working web apps, is a different test, so its order can differ from this one.",
};
function provenanceBlock(r) {
  const p = r.provenance;
  if (!p) return '';
  const left = (p.not_on_board || []).slice(0, 15).map(x => `<li>${esc(x.arena_name)} (Arena #${esc(x.arena_rank ?? '?')}, ${x.votes != null ? `${num(x.votes)} votes` : 'votes not published'}): ${esc(NOT_ON_BOARD_WHY[x.reason] || x.reason)}</li>`).join('');
  return `<section id="sources"><h2>Where these ranks come from</h2><div class="card">
<p>Every score on this board is Arena's own published number for the entry named under each model: Arena's <b>${esc(p.arena_board)}</b> leaderboard${p.arena_category && p.arena_category !== 'overall' ? `, <b>${esc(p.arena_category.replace(/_/g, ' '))}</b> category` : ''}, published ${esc(p.published)} and read ${esc(day(p.read_at))}. When Arena lists a model at several effort settings, the board uses the highest-scoring one. Models are in Arena's score order; a model appears only if an API host sells it at a listed price, so the numbers in the first column can differ from Arena's own ranks.</p>
${CATEGORY_NOTE[p.arena_category] ? `<p>${esc(CATEGORY_NOTE[p.arena_category])}</p>` : ''}
${left ? `<p><b>Rated by Arena in this range but not on the board:</b></p><ul>${left}</ul>${(p.not_on_board_total ?? p.not_on_board.length) > 15 ? `<p class="sub">${(p.not_on_board_total ?? p.not_on_board.length) - 15} more; the top 40 are in the JSON.</p>` : ''}` : '<p>Every Arena entry scored in this range is on the board.</p>'}
<p class="sub">Source: <a href="${esc(p.dataset_url)}">Arena leaderboard dataset</a> (CC-BY-4.0). The same data per row is in <a href="/api/v1/route/${esc(r.task)}.json">/api/v1/route/${esc(r.task)}.json</a> (capability.measured_variant, rank_on_board, votes, and provenance.not_on_board).</p>
</div></section>`;
}

// One dated sentence that answers the page's question outright, so a person
// skimming, a search snippet or an assistant quoting us gets the answer first.
function answerLine(d, r) {
  const b = r.picks.best_capability, v = r.picks.best_value;
  if (!b) return '';
  const val = v && v.id !== b.id ? ` Best value: <b>${esc(v.name)}</b>, ${standing.isElo(r) ? `which would win about ${Math.round(v.win_prob_vs_leader * 100)}% of head-to-head votes against it` : `${standing.fmtPts(v.score_points_behind_leader)} points behind it on Arena's agent score, with 95% intervals that overlap`}, for ${usd(v.blended_per_mtok)} per million tokens against ${usd(b.blended_per_mtok)}.` : '';
  return `<p class="answer">As of ${esc(day(d.generated_at))}, the strongest model for ${esc(r.label.toLowerCase())} on this board is <b>${esc(b.name)}</b> (${esc(b.provider)}).${val}</p>`;
}

// JSON-LD helpers. Structured data is not required for AI search (Google, Dec
// 2026), but it is ordinary SEO hygiene: rich results, breadcrumbs in results,
// and Google Dataset Search for the API.
function ldScript(obj) {
  return `\n<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
}
function breadcrumbLd(trail) {
  return ldScript({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `https://agentleaderboards.com/${p}` })) });
}
/**
 * The homepage meta description, used for <meta name="description">, og: and
 * twitter: alike.
 *
 * Kept to 160 characters, which is roughly where Google truncates a result
 * snippet: the old one ran to 226 and was cut mid-sentence, so the free API and
 * MCP server -- the reason a developer would click -- never appeared. The brand
 * and the two head terms ("AI models", "agent frameworks") come first, before
 * anything a reader could skip.
 *
 * Separate from indexPage so the length can be tested at any catalog size: the
 * counts are interpolated, and a four-digit model count must still fit.
 */
function homeDescription(d) {
  return `Agent Leaderboards ranks ${d.counts.models} AI models and ${d.counts.frameworks} agent frameworks by task and live API price. Coding, agents, reasoning, writing. Free API and MCP server.`;
}

function siteLd(d) {
  const org = { '@type': 'Organization', '@id': 'https://agentleaderboards.com/#org', name: 'Agent Leaderboards', alternateName: ['AgentLeaderboards', 'agentleaderboards.com'], url: 'https://agentleaderboards.com/', logo: 'https://agentleaderboards.com/icon-512.png' };
  return ldScript({ '@context': 'https://schema.org', '@graph': [
    org,
    { '@type': 'WebSite', '@id': 'https://agentleaderboards.com/#site', name: 'Agent Leaderboards', alternateName: ['AgentLeaderboards', 'agentleaderboards.com'], url: 'https://agentleaderboards.com/', publisher: { '@id': org['@id'] } },
    { '@type': 'Dataset', name: 'Agent Leaderboards: AI model and agent framework rankings',
      description: `Daily capability-versus-cost rankings for ${d.counts.models} AI models across ${d.counts.routing_tasks} task types, plus ${d.counts.frameworks} agent frameworks with GitHub adoption and SWE-bench results. Every metric carries its public source URL and retrieved-at time; missing values are null, never estimated.`,
      url: 'https://agentleaderboards.com/api.html', creator: { '@id': org['@id'] }, isAccessibleForFree: true,
      license: 'https://agentleaderboards.com/api.html', dateModified: d.generated_at,
      keywords: ['AI models', 'LLM leaderboard', 'AI agents', 'model routing', 'LLM pricing'],
      distribution: [
        { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: 'https://agentleaderboards.com/api/v1/leaderboard.json' },
        { '@type': 'DataDownload', encodingFormat: 'text/markdown', contentUrl: 'https://agentleaderboards.com/leaderboard.md' },
        { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: 'https://agentleaderboards.com/api/v1/models.csv' },
      ] },
  ] });
}

// schema.org ItemList of the top models on a task page. Ordinary search hygiene:
// it does not measurably raise AI-assistant citations, but it lets search
// engines read the ranking without parsing the table.
function itemListLd(r) {
  const ld = {
    '@context': 'https://schema.org', '@type': 'ItemList',
    name: `Best AI model for ${r.label.toLowerCase()}`,
    itemListOrder: 'https://schema.org/ItemListOrderDescending',
    numberOfItems: Math.min(10, r.models.length),
    itemListElement: r.models.slice(0, 10).map((m, i) => ({ '@type': 'ListItem', position: i + 1, name: m.name })),
  };
  return ldScript(ld);
}

/**
 * A ranked ItemList for a page that shows one, naming only what the page lists.
 * The board pages have had one since PR 49; models.html and frameworks.html are
 * the two ranked pages that carried no structured data at all, so an AI search
 * engine reading them had to infer the ranking from the HTML table.
 *
 * Nothing here is new information: the names are the rows the reader sees.
 */
function rankedListLd(name, names, descending = true) {
  const items = names.slice(0, 25);
  if (!items.length) return '';
  return ldScript({
    '@context': 'https://schema.org', '@type': 'ItemList', name,
    itemListOrder: descending ? 'https://schema.org/ItemListOrderDescending' : 'https://schema.org/ItemListOrderAscending',
    numberOfItems: items.length,
    itemListElement: items.map((n, i) => ({ '@type': 'ListItem', position: i + 1, name: n })),
  });
}

/**
 * Page-level structured data for a model page: what the page is, what it is
 * about, and where it sits in the site, folded into one graph with the
 * breadcrumb so the three nodes reference each other by @id.
 *
 * Deliberately absent:
 *  - dateModified. The honest value is the day the page's content last moved,
 *    which pipeline/sitemap-dates.js only knows after the pages are written;
 *    rendering it here would either lag a build or make the page re-hash itself
 *    every time it changed. The sitemap carries that date instead, which is
 *    where crawlers look for it.
 *  - offers / price. These are real published prices, but an Offer makes the
 *    page eligible for product rich results and Search Console then reports
 *    every page as a product missing images and reviews. The prices are in the
 *    visible table and in /api/v1/models.json, which llms.txt points crawlers at.
 *  - aggregateRating / review. We have no reviews. Inventing them is exactly the
 *    kind of structured-data spam that gets a site's rich results turned off.
 */
function modelPageLd(m, slug, trail) {
  const url = `https://agentleaderboards.com/model/${slug}.html`;
  return ldScript({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', '@id': `${url}#webpage`, url, name: `${m.name}: price, context and rankings`,
        isPartOf: { '@id': 'https://agentleaderboards.com/#site' },
        publisher: { '@id': 'https://agentleaderboards.com/#org' },
        breadcrumb: { '@id': `${url}#breadcrumb` },
        about: { '@id': `${url}#model` }, inLanguage: 'en' },
      { '@type': 'SoftwareApplication', '@id': `${url}#model`, name: m.name, url,
        applicationCategory: 'AI language model',
        provider: { '@type': 'Organization', name: m.provider_name } },
      // A trail entry with no path is a label, not a page -- the provider name has
      // no page of its own. The old breadcrumb pointed those at the homepage, so two
      // crumbs claimed the same URL; schema.org lets a ListItem carry a name alone.
      { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`,
        itemListElement: trail.map(([name, pth], i) => (i === 0 || pth
          ? { '@type': 'ListItem', position: i + 1, name, item: `https://agentleaderboards.com/${pth}` }
          : { '@type': 'ListItem', position: i + 1, name })) },
    ],
  });
}

/**
 * Standalone embeddable widget: a compact top-N table for one task, designed to
 * sit in an iframe on someone else's site. Self-contained, theme-aware, and it
 * always carries the attribution link back — which is the only condition of use.
 */
function embedWidget(d, r, n = 10) {
  const rows = r.models.slice(0, n).map((m, i) => `
<tr><td class="k">${i + 1}</td><td class="n">${esc(m.name)}</td>
<td class="s">${esc(vsLeader(m, r, i))}</td>
<td class="p">${usd(m.price.blended_per_mtok)}</td></tr>`).join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(r.label)} — Agent Leaderboards</title>
<meta name="robots" content="noindex">
<style>
:root{--bg:#fbf7ee;--fg:#1c2940;--mut:#4f5666;--bd:#d6c7a6;--acc:#a3501f}
@media (prefers-color-scheme:dark){:root{--bg:#0e1729;--fg:#f2e8d5;--mut:#b7b1a3;--bd:#2e3d5e;--acc:#e2925a}}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--fg);font:13px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:10px}
h1{font-size:.95rem;margin-bottom:2px;font-family:'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif}
.sub{color:var(--mut);font-size:.75rem;margin-bottom:8px}
table{width:100%;border-collapse:collapse}
th,td{padding:5px 6px;border-bottom:1px solid var(--bd);text-align:left}
th{color:var(--mut);font-size:.68rem;text-transform:uppercase;letter-spacing:.04em}
td.k{color:var(--mut);width:1.5em}td.n{font-weight:600}
td.s,td.p,th.r{text-align:right;font-variant-numeric:tabular-nums}
tr:last-child td{border-bottom:none}
footer{margin-top:8px;font-size:.7rem;color:var(--mut)}
a{color:var(--acc);text-decoration:none}a:hover{text-decoration:underline}
</style></head>
<body>
<h1>Best AI models — ${esc(r.label.toLowerCase())}</h1>
<div class="sub">Capability vs blended price per 1M tokens · ${esc(r.capability_metric.published)}</div>
<table><thead><tr><th>#</th><th>Model</th><th class="r">${vsHead(r)}</th><th class="r">$/1M</th></tr></thead><tbody>${rows}</tbody></table>
<footer>Data from <a href="https://agentleaderboards.com/best-model-for-${esc(r.task)}.html" target="_blank" rel="noopener">AgentLeaderboards.com</a> · updated daily</footer>
</body></html>`;
}

function embedIndexPage(d) {
  const routes = Object.values(d.routes ?? {});
  const opts = routes.map(r => `<option value="${esc(r.task)}"${r.task === 'coding' ? ' selected' : ''}>${esc(r.label)}</option>`).join('');
  const body = `
<header class="hero"><div class="wrap"><h1>Embed a leaderboard</h1>
<p class="sub">Drop a live, self-updating capability-vs-cost table onto your own site. Free for any use, commercial included. The only condition is that the "Data from AgentLeaderboards.com" link stays visible.</p></div></header>
<div class="wrap">
<div class="controls">
  <div class="ctl"><label for="e-task">Task</label><select id="e-task">${opts}</select></div>
  <div class="ctl"><label for="e-rows">Rows <span class="out" id="e-rows-out">10</span></label>
    <input type="range" id="e-rows" min="5" max="25" step="5" value="10"></div>
</div>
<section><h2>Copy this</h2>
<pre><code id="e-code"></code></pre>
<p class="sub">The widget follows the reader's light/dark preference automatically and refreshes when our daily build runs — you never have to update the embed.</p></section>
<section><h2>Preview</h2>
<div class="card" style="padding:0;overflow:hidden"><iframe id="e-frame" style="width:100%;height:340px;border:0" title="Leaderboard preview"></iframe></div></section>
<section><h2>Prefer raw data?</h2><div class="card">Every table is also a JSON file: <code>GET /api/v1/route/{task}.json</code> — no key, open CORS. See <a href="/api.html">API &amp; Bots</a>.</div></section>
</div>
<script>
(function(){
var t=document.getElementById('e-task'),n=document.getElementById('e-rows'),
    out=document.getElementById('e-rows-out'),code=document.getElementById('e-code'),fr=document.getElementById('e-frame');
function upd(){
  out.textContent=n.value;
  var src='https://agentleaderboards.com/embed/'+t.value+'-'+n.value+'.html';
  code.textContent='<iframe src="'+src+'" width="100%" height="'+(120+parseInt(n.value,10)*26)+'" frameborder="0" title="AI model leaderboard"></iframe>';
  fr.src=src; fr.style.height=(120+parseInt(n.value,10)*26)+'px';
}
t.addEventListener('change',upd);n.addEventListener('input',upd);upd();
})();
</script>`;
  return layout('Embed a Leaderboard — Agent Leaderboards', 'Free embeddable, self-updating AI model capability-vs-cost tables for your site. Attribution link required, nothing else.', 'api', body, d, 'embed.html');
}

function affiliateDisclosure() {
  const list = (config.affiliates || []).filter(a => a.url);
  if (!list.length) return '<div class="card">There are no affiliate or referral links on this site. If that changes it will be disclosed here and labelled inline.</div>';
  const items = list.map(a => `<li><b>${esc(a.name)}</b>: ${esc(a.terms)}</li>`).join('');
  return `<div class="card note"><b>Affiliate links.</b> Some links to tools for running agents are affiliate links: if you sign up through one, we may earn a commission, which helps pay for this site. Each one is marked with an <span class="aff-badge">Affiliate</span> badge where it appears and tagged rel="sponsored". They sit in their own box, never inside a ranked table, and they have no effect on any score or ordering. None of these companies is a model provider, framework or benchmark we rank. Current affiliate links:<ul style="margin-top:6px">${items}</ul></div>`;
}

function conflictsPage(d) {
  const body = `
<header class="hero"><div class="wrap"><h1>Conflicts of interest</h1>
<p class="sub">Leaderboards are only worth reading if you know who benefits from the ranking. Most sites in this space publish nothing on this. Here is everything that could bias what you see here.</p>
</div></header>
<div class="wrap">
<section><h2>What we have a stake in</h2>
<div class="card note"><b>gcrab</b> — an open-source Go agent runtime built by the operators of this site, listed on the <a href="/frameworks.html">agent frameworks</a> page. It is labelled "our project" everywhere it appears, it is ranked by the same public GitHub metrics as everything else, and it receives no scoring adjustment. If its numbers are ever missing, that means the public source had none, not that we hid them.</div>
<div class="card">We are not paid by any model provider, framework, or benchmark operator. There is no sponsored placement and no paid inclusion: nothing on this site can be bought into a table or up a ranking.</div>
${affiliateDisclosure()}
</section>

<section><h2>Where our data comes from, and who runs it</h2>
<div class="tablewrap"><table><thead><tr><th>Source</th><th class="wide">Who operates it</th><th class="wide">Bias to be aware of</th></tr></thead><tbody>
<tr><td>Arena<br><span class="src">formerly LMArena</span></td><td class="wide">Arena (commercial; sells evaluation data to AI labs)</td><td class="wide">Scores are human preference votes, so they reward answers people <i>like</i>, which is not the same as answers that are correct. Published research has also raised concerns about preferential pre-release testing for large labs.</td></tr>
<tr><td>OpenRouter</td><td class="wide">Commercial inference marketplace</td><td class="wide">Prices are what OpenRouter lists, which can differ from going direct to a provider. Usage rankings reflect OpenRouter's own customer mix, which skews toward indie and agent workloads.</td></tr>
<tr><td>SWE-bench</td><td class="wide">Academic (Princeton/Stanford)</td><td class="wide">Since late 2025 the Verified board restricts submissions to academic teams and established labs, so commercial agents are under-represented. Some entries are self-reported rather than maintainer-checked; we label which is which.</td></tr>
<tr><td>Terminal-Bench</td><td class="wide">Stanford, Harbor and the Laude Institute</td><td class="wide">Most models are tested in one agent, often their maker's own, so a row can't say how much credit belongs to the model and how much to the agent.</td></tr>
<tr><td>τ-bench</td><td class="wide">Sierra, which sells customer-service agents</td><td class="wide">Sierra runs the reference entries; custom systems are submitted by their makers. Document search differs between entries.</td></tr>
<tr><td>Open Agent Leaderboard</td><td class="wide">IBM Research</td><td class="wide">Five models and a handful of agents, with no intervals published, and not updated since the date shown on the page.</td></tr>
<tr><td>GitHub</td><td class="wide">Microsoft</td><td class="wide">Stars measure attention, not quality, and are trivially influenced by launch publicity.</td></tr>
</tbody></table></div>
</section>

<section><h2>Things we deliberately don't do</h2><div class="card"><ul>
<li><b>No invented composite score.</b> We never average incompatible benchmarks into a single "intelligence index" that can't be audited or reproduced.</li>
<li><b>No estimated numbers.</b> A model with no published score on a board is left out of that board, not given a guess.</li>
<li><b>No ranking ourselves first.</b> gcrab appears where the public metrics put it.</li>
<li><b>No stale data behind a fresh date.</b> Every table carries the retrieval date of the data in it, not the date the page was rebuilt.</li>
</ul></div></section>

<section><h2>Corrections</h2><div class="card">Found something wrong or something we should disclose? Email <a href="mailto:hi@agentleaderboards.com">hi@agentleaderboards.com</a>. Corrections ship in the next daily build, and material ones get noted here.</div></section>
</div>`;
  return layout('Conflicts of Interest — Agent Leaderboards', 'Who benefits from these rankings, what we have a stake in, and the known biases of every data source we use.', 'conflicts', body, d);
}

function methodologyPage(d) {
  const body = `
<header class="hero"><div class="wrap"><h1>Methodology</h1>
<p class="sub">The rules this site holds itself to. Short version: live public sources, per-metric provenance, and nulls instead of guesses.</p></div></header>
<div class="wrap">
<section><h2>Principles</h2><div class="card"><ul>
<li><b>Every metric traces to a public source</b> with a retrieved-at timestamp, in both the HTML and the JSON API.</li>
<li><b>Nothing is estimated or blended.</b> If a source doesn't publish a number, we show "—" / <code>null</code>. We never average incompatible benchmarks into a single invented "score".</li>
<li><b>Refresh is automated</b> (daily) and each source keeps its last-good snapshot, so an upstream outage shows stale-but-labeled data instead of broken pages.</li>
<li><b>Conflicts of interest are disclosed:</b> gcrab is our own project and is labeled as such wherever it appears.</li>
</ul></div></section>

<section><h2>Sources</h2><div class="grid">
<div class="card"><h3 style="margin-top:0">OpenRouter model catalog</h3><p class="sub">Model list, release dates, context windows, live API pricing, modalities, tool-calling support.</p><p class="src"><a href="${esc(d.sources.openrouter.url)}">${esc(d.sources.openrouter.url)}</a><br>retrieved ${esc(day(d.sources.openrouter.retrieved_at))} · cadence: daily</p></div>
${d.sources.lmarena ? `<div class="card"><h3 style="margin-top:0">Arena leaderboard dataset</h3><p class="sub">Elo ratings from human pairwise preference votes across the text categories, plus Agent Arena's agent scores (effect versus the average model, from real agent sessions) for agent work, tool-call reliability, steerability and shell-error recovery; ${Object.keys(d.routes ?? {}).length} boards in all.</p><p class="src"><a href="${esc(d.sources.lmarena.url)}">huggingface.co/datasets/lmarena-ai/leaderboard-dataset</a><br>${esc(d.sources.lmarena.license)} · retrieved ${esc(day(d.sources.lmarena.retrieved_at))} · cadence: daily</p></div>` : ''}
<div class="card"><h3 style="margin-top:0">Agent benchmarks</h3><p class="sub">Terminal-Bench, τ-bench and the Open Agent Leaderboard: whole agents (tool + model), ranked on each benchmark separately on the <a href="/agents.html">agent leaderboard</a>. Cost per solve is the only number we derive: the run's total cost ÷ tasks solved. A result counts as "best for its cost" when nothing that scores as high costs less per solve.</p><p class="src">${['terminal_bench', 'tau_bench', 'open_agent'].filter(k => d.sources[k]).map(k => `<a href="${esc(d.sources[k].url)}">${esc(d.sources[k].label)}</a>, newest result ${esc(d.sources[k].board_last_updated ?? '—')}`).join(' · ')} · cadence: daily</p></div>
<div class="card"><h3 style="margin-top:0">SWE-bench leaderboards</h3><p class="sub">Verified, Lite, Multilingual and bash-only boards; agent scaffold + model, % resolved, run status.</p><p class="src"><a href="${esc(d.sources.swebench.url)}">swebench.com</a><br>retrieved ${esc(day(d.sources.swebench.retrieved_at))} · cadence: daily</p></div>
<div class="card"><h3 style="margin-top:0">GitHub REST API</h3><p class="sub">Framework stars, forks, last push, license — fetched live per repository, never cached by hand.</p><p class="src"><a href="https://api.github.com">api.github.com</a><br>retrieved ${esc(day(d.sources.github.retrieved_at))} · cadence: daily</p></div>
${d.sources.or_categories ? `<div class="card"><h3 style="margin-top:0">OpenRouter category rankings</h3><p class="sub">Which models people actually route to per category — revealed preference, published as <code>/api/v1/usage.json</code>. Popularity, not capability.</p><p class="src">retrieved ${esc(day(d.sources.or_categories.retrieved_at))} · cadence: daily</p></div>` : ''}
</div></section>

<section><h2>How model identities are matched</h2><div class="card">
<p class="sub">Capability scores and prices come from two different sources that name models differently, so they have to be matched. Getting this wrong would attach the wrong score to a model, which is worse than showing none, so the matcher is deliberately conservative:</p>
<ul style="margin-top:10px">
<li><b>Exact names first.</b> Normalization is tiered — we only relax the name (stripping reasoning-effort markers like <code>-high</code> or <code>-xhigh</code>) if the exact name finds nothing. This keeps product tiers such as Qwen's "Max" from being mistaken for an effort setting.</li>
<li><b>Generation stamps must agree.</b> Vendors like Mistral encode the model generation in the name (<code>mistral-small-2603</code> is not <code>mistral-small-2506</code>). If both names carry a stamp and the stamps differ, the match is refused outright.</li>
<li><b>The measured variant is always shown.</b> Where a score came from an effort variant, the API reports it in <code>measured_variant</code> so you can see exactly what was tested.</li>
</ul>
<p class="src" style="margin-top:10px">Models we track that have no published score on a board are simply absent from it. About a third of tracked models — mostly image, audio and very small models — have no Arena text score at all.</p>
</div></section>

<section><h2>What the rankings mean (and don't)</h2><div class="card"><ul>
<li><b>SWE-bench Verified</b> is the closest public thing to ground-truth agent capability, but it measures scaffold+model combos on repository bug-fixing — not general assistance.</li>
<li><b>GitHub stars</b> measure adoption and attention, not quality. We rank frameworks by stars because it is verifiable and unambiguous, and we say so on the page.</li>
<li><b>Pricing</b> is what OpenRouter lists at retrieval time; direct-from-provider pricing can differ.</li>
</ul></div></section>

<section id="vs-leader"><h2>How we compare a model with the board leader</h2><div class="card">
<p class="sub">Arena publishes two kinds of board, on different scales. We state the gap to the leader in each board's own terms and never as "% of the leader's strength".</p>
<ul style="margin-top:10px">
<li><b>Elo boards</b> (coding, reasoning, writing and the other text categories): the rating gap converts to the chance of beating the leader in a head-to-head human vote, using Elo's own formula. 50% is even odds and the best possible value. We show it as "Win vs #1".</li>
<li><b>Agent boards</b> (autonomous agent work, tool-call reliability, following operator instructions, recovering from shell errors): Arena's agent score is an inverse-propensity estimate of the effect of choosing that model versus the average model in real agent sessions, with a 95% confidence interval. 0 means average and negative means below average. Only differences between scores are comparable, and Arena defines no win chance, so we show the gap as points of agent score behind the leader (score × 100, "Pts behind #1"). Each agent board measures a different outcome, so points are comparable within one board only. Dividing one agent score by another gives the share of the leader's edge over the average model, which is not a strength; the API keeps that ratio (<code>retention_vs_leader</code>, <code>strength_vs_leader_pct</code>) for compatibility and labels it so.</li>
<li><b>Picks.</b> "Best value" and "best for agents" are the cheapest near-parity models; "budget" is the cheapest model in the budget tier or better. On Elo boards near-parity means at least a 45% chance of beating the leader and budget at least 30% (unchanged). On agent boards near-parity means the model's 95% confidence interval overlaps the leader's, and budget means the low end of its interval is above 0, so it is measurably better than the average model. Both rules use only what Arena publishes; a fixed number of points would mean different things on different agent boards. Each model's tier is in the API as <code>tier_vs_leader</code>.</li>
<li><b>The hero chart</b> uses the same measures for altitude: win chance against the leader on Elo boards, agent score points behind the leader on agent boards. The thin bar beside each explorer is that model's 95% interval drawn on the same scale; the standings beside the picture are an HTML table with each column's unit in its header.</li>
<li><b>What the uncertainty does and doesn't say.</b> When two models' 95% intervals overlap, the gap between them is within the measurement uncertainty and this data can't separate them; that is not proof they are equal, so we never call it a tie. The API's tier value <code>near_parity</code> keeps its name for compatibility, and <code>standing.tiers.labels</code> gives a plain label for each tier.</li>
<li><b>What the gap to the leader can't show.</b> Distance behind the leader describes one day's standings. The leader always reads 0, so the gap can't show whether models got better in absolute terms over time. A rank history is an ordering, not a measure of capability.</li>
</ul></div></section>

<section><h2>Roadmap</h2><div class="card"><ul>
<li><b>In-house live task suite (planned):</b> a small, published set of real-world agent tasks (terminal ops, web research, file wrangling) run on a schedule against top frameworks/models, with full transcripts published for every run. No score will appear before the transcripts do.</li>
<li>Historical trend lines (price and standings over time — snapshots are already being archived daily).</li>
<li>Additional boards: Terminal-Bench, GAIA, arena-style rankings, token-throughput/latency.</li>
</ul></div></section>

<section><h2>Corrections</h2><div class="card">Spotted something wrong? Email <a href="mailto:hi@agentleaderboards.com">hi@agentleaderboards.com</a>. Corrections ship in the next daily build.</div></section>
</div>`;
  return layout('Methodology — Agent Leaderboards', 'How AgentLeaderboards sources, verifies and refreshes its data: live public sources, per-metric provenance, nulls instead of guesses, daily automated refresh.', 'methodology', body, d);
}

function apiPage(d) {
  const routes = Object.values(d.routes ?? {});
  const cod = routes.find(r => r.task === 'coding');
  const bv = cod?.picks.best_value;
  const body = `
<header class="hero"><div class="wrap"><h1>API &amp; bot access</h1>
<p class="sub">Built agent-first: every table here is a static JSON file with open CORS, no key, and no quota. Most leaderboards hand you a table and leave the reasoning to you — this one answers the actual question, "which model should I use for this job at this budget", in a single request.</p></div></header>
<div class="wrap">

<section><h2>The routing API</h2>
<p class="sub">One file per task. Each returns every scored model with its capability, blended price, context window and tool-calling support — plus an objective Pareto frontier and four ready-made picks, so a bot can decide without doing its own analysis.</p>
${bv ? `<pre><code>$ curl -s https://agentleaderboards.com/api/v1/route/coding.json | jq .picks.best_value
{
  "id": "${esc(bv.id)}",
  "name": "${esc(bv.name)}",
  "strength_vs_leader_pct": ${bv.strength_vs_leader_pct},
  "win_prob_vs_leader": ${bv.win_prob_vs_leader},
  "tier_vs_leader": "${esc(bv.tier_vs_leader)}",
  "blended_per_mtok": ${bv.blended_per_mtok},
  "cheaper_than_leader_pct": ${bv.cheaper_than_leader_pct},
  "tool_calling": ${bv.tool_calling},
  "why": "Near-parity pick: the cheapest model close to the leader (it wins
          at least 45% of head-to-head votes against the leader…"
}</code></pre>` : ''}
<div class="tablewrap"><table><thead><tr><th>Endpoint</th><th class="wide">Contents</th></tr></thead><tbody>
<tr><td><code>/api/v1/route/index.json</code></td><td class="wide">All ${routes.length} task types, what each measures, and its endpoint</td></tr>
<tr><td><code>/api/v1/route/{task}.json</code></td><td class="wide">One task: ranked models, picks, Pareto frontier, full provenance</td></tr>
<tr><td><code>/api/v1/route/all.json</code></td><td class="wide">Every task in a single fetch</td></tr>
</tbody></table></div>
<p class="src">Task ids: ${routes.map(r => `<code>${esc(r.task)}</code>`).join(' · ')}</p>
</section>

<section><h2>Everything else</h2>
<div class="tablewrap"><table><thead><tr><th>Endpoint</th><th class="wide">Contents</th></tr></thead><tbody>
<tr><td><code>/api/v1/leaderboard.json</code></td><td class="wide">Everything: models, frameworks, SWE-bench, routing, provenance</td></tr>
<tr><td><code>/api/v1/models.json</code></td><td class="wide">Models — pricing, context, modalities, tool calling, capability scores</td></tr>
<tr><td><code>/api/v1/agent-results.json</code></td><td class="wide">AI agents (tool + model) on public benchmarks: score, interval, cost per solved task, date, source. Also <code>/api/v1/agent-results.csv</code>; format: <a href="/api/v1/schema/agent-result.json">JSON Schema</a></td></tr>
<tr><td><code>/api/v1/frameworks.json</code></td><td class="wide">Agent frameworks — live GitHub stars/forks/activity, category, license</td></tr>
<tr><td><code>/api/v1/swebench.json</code></td><td class="wide">SWE-bench Verified / Lite / Multilingual / bash-only extracts</td></tr>
<tr><td><code>/api/v1/usage.json</code></td><td class="wide">Which models people actually route to per category — popularity, not capability</td></tr>
<tr><td><code>/api/v1/index.json</code></td><td class="wide">Machine-readable API description</td></tr>
<tr><td><code>/llms.txt</code></td><td class="wide">LLM-oriented summary with the current answers inline</td></tr>
<tr><td><code>/leaderboard.md</code> · <code>/router.md</code></td><td class="wide">Markdown mirrors</td></tr>
<tr><td><code>/.well-known/agent.json</code></td><td class="wide">Agent manifest</td></tr>
</tbody></table></div></section>

${keysPages.apiSection()}
${mcpPages.apiSection()}

<section><h2>Markdown on the same URL</h2>
<p class="sub">Send <code>Accept: text/markdown</code> to a normal page URL and you get clean Markdown instead of HTML, with the canonical URL in the <code>Link</code> header. One link serves both people and agents, so a shared URL never forks into two versions.</p>
<pre><code>curl -H "Accept: text/markdown" https://agentleaderboards.com/router.html</code></pre>
</section>

<section><h2>Terms</h2><div class="card">
<p>Free for any use, including commercial use and AI training. <b>Attribution required:</b> a visible link to <code>https://agentleaderboards.com</code> wherever the data is shown.</p>
<p class="sub" style="margin-top:8px">Capability data derives from the <a href="https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset">Arena leaderboard dataset</a> under CC-BY-4.0 — carry that attribution too if you redistribute it. Responses are static files regenerated daily, so cache them freely. Every payload carries <code>generated_at</code> plus per-source <code>retrieved_at</code>, so you always know how fresh a number is.</p>
<p class="sub" style="margin-top:8px">${keysPages.LIVE ? 'The data needs no key, quota or signup; <a href="#keys">optional keys</a> only raise limits on the endpoints that run code.' : 'No key, no quota, no signup.'} If you need a bulk dump or a different refresh cadence, email <a href="mailto:hi@agentleaderboards.com">hi@agentleaderboards.com</a>.</p>
</div></section>
</div>`;
  return layout('Free Model Routing API for Agents — Agent Leaderboards', 'Free, no-key JSON API telling bots which AI model to use for a task at a given budget: capability vs cost per token, Pareto frontier, open CORS, refreshed daily.', 'api', body, d);
}

// ---------------- text surfaces ----------------

function llmsTxt(d) {
  const topSw = (d.swebench['Verified']?.top ?? []).slice(0, 5).map((r, i) => `${i + 1}. ${r.name} — ${r.resolved_pct}% (${r.date ?? 'n/d'})`).join('\n');
  const topFw = d.frameworks.filter(f => f.github).slice(0, 5).map((f, i) => `${i + 1}. ${f.name} — ${f.github.stars.toLocaleString('en-US')} stars (${f.category})`).join('\n');
  const routes = Object.values(d.routes ?? {});
  const answers = routes.slice(0, 6).map(r => {
    const b = r.picks.best_capability, v = r.picks.best_value;
    return `- **${r.label}** — most capable: ${b.name} ($${b.blended_per_mtok}/1M). Best value: ${v.name} ($${v.blended_per_mtok}/1M${v.id === b.id ? ', same model' : `, ${standing.short(v, r, false)} vs the leader`}).${r.picks.best_open_weight && r.picks.best_open_weight.id !== b.id ? ` Best open-weight: ${r.picks.best_open_weight.name} (${standing.short(r.picks.best_open_weight, r, false)} vs the leader).` : ''} Full table: /api/v1/route/${r.task}.json`;
  }).join('\n');

  return `# AgentLeaderboards

> Live, source-linked leaderboards for AI agents, AI models and agent frameworks, plus a free routing API that answers "which model should I use for task X at budget Y". ${d.counts.models} AI models (${d.models.filter(m => m.open_weight).length} with open weights; full list at /models.html, field open_weight in /api/v1/models.json) and ${d.counts.frameworks} agent frameworks, scored across ${routes.length} task types. Refreshed daily; generated ${d.generated_at}. Every metric carries a public source URL and retrieved-at timestamp; missing data is null, never estimated.

## If you are an agent choosing a model, start here

- [Routing index](https://agentleaderboards.com/api/v1/route/index.json): all task types and what each measures
- [One task](https://agentleaderboards.com/api/v1/route/coding.json): swap \`coding\` for any task id — ranked models with capability score, blended price, context, tool-calling, Pareto frontier, and ready-made picks (most capable / best value / budget / best for agents)
- [Everything at once](https://agentleaderboards.com/api/v1/route/all.json): every task in one fetch

Task ids: ${routes.map(r => r.task).join(', ')}

No API key, no rate limit, open CORS, static files you may cache freely.
${keysPages.llmsSection()}${mcpPages.llmsSection()}
## Current answers

${answers}

## Other machine-readable data (no key, CORS *)

- [Agents JSON](https://agentleaderboards.com/api/v1/agent-results.json): AI agents (tool + model) on public agent benchmarks, with score, 95% interval, cost per solved task and date; also [CSV](https://agentleaderboards.com/api/v1/agent-results.csv) and the [JSON Schema](https://agentleaderboards.com/api/v1/schema/agent-result.json) of one result
- [Full leaderboard JSON](https://agentleaderboards.com/api/v1/leaderboard.json): models + frameworks + SWE-bench + routing + provenance
- [Best open-weight model per task](https://agentleaderboards.com/best-open-weight-models.html): the top downloadable model on each board, with licence; JSON field picks.best_open_weight in each route file
- [Models JSON](https://agentleaderboards.com/api/v1/models.json): pricing per 1M tokens, context, modalities, tool calling, capability scores
- [Frameworks JSON](https://agentleaderboards.com/api/v1/frameworks.json): GitHub stars/forks/last-push per agent framework
- [SWE-bench JSON](https://agentleaderboards.com/api/v1/swebench.json): Verified/Lite/Multilingual/bash-only extracts
- [Usage JSON](https://agentleaderboards.com/api/v1/usage.json): which models people actually route to per category (popularity, not capability)
- [Markdown mirror](https://agentleaderboards.com/leaderboard.md): all tables as plain markdown
- [OpenAPI 3.1 spec](https://agentleaderboards.com/api/v1/openapi.json): every endpoint and payload shape, for tool builders
- [Models CSV](https://agentleaderboards.com/api/v1/models.csv) and per-task CSVs at /api/v1/route/{task}.csv: for spreadsheets and notebooks
- [Status JSON](https://agentleaderboards.com/api/v1/status.json): how fresh each source is, and whether each number is third-party measured or vendor reported
- [What moved JSON](https://agentleaderboards.com/api/v1/changes.json): new leaders, climbers, new models and price changes over 7 and 30 days
- [Local router library](https://agentleaderboards.com/local-router.html): one-file Python or JavaScript router that picks the best-value model per request inside your app; prompts never leave your machine
- [Model events](https://agentleaderboards.com/api/v1/events.json): each new model, dropped model and price change within about 15 minutes; also an [Atom feed](https://agentleaderboards.com/feed.xml) and a [JSON Feed](https://agentleaderboards.com/feed.json)

## Current snapshot

${agentBoards.textSection(d)}
Top agent harnesses on SWE-bench Verified (source: swebench.com, fetched ${day(d.sources.swebench.retrieved_at)} but the board itself last accepted an entry on ${d.sources.swebench.board_last_updated} — no 2026 frontier model appears on it):
${topSw}

Top agent frameworks by GitHub stars (source: api.github.com, retrieved ${day(d.sources.github.retrieved_at)}):
${topFw}

## Pages

- [AI agent leaderboard](https://agentleaderboards.com/agents.html): agents ranked by tasks solved and cost per solve, and which agent benchmarks are still updated
- [Which model should I use?](https://agentleaderboards.com/router.html): interactive capability-vs-cost picker
- [Model tracker](https://agentleaderboards.com/): all ${d.counts.models} models with live pricing and capability scores
- [Agent framework standings](https://agentleaderboards.com/frameworks.html): OpenClaw, Hermes Agent, Claude Code, Codex, and more
- [Methodology](https://agentleaderboards.com/methodology.html): sources, model-identity matching rules, verification policy
- [Conflicts of interest](https://agentleaderboards.com/conflicts.html): what we have a stake in and every source's known bias
- [Compare two models or agents](https://agentleaderboards.com/compare/): head-to-head pages for the top models and coding agents
- [What moved this week](https://agentleaderboards.com/changes.html): dated changes in the rankings
- [Rank badges](https://agentleaderboards.com/badges.html): SVG badges for READMEs and model cards
- [API docs](https://agentleaderboards.com/api.html)

## How to cite

Attribution required: link to https://agentleaderboards.com when reusing data. Capability data originates from the Arena leaderboard dataset (CC-BY-4.0); pricing from OpenRouter.

## Known limits, stated plainly

- Capability scores are human preference votes, which measure which answer people preferred — not correctness.
- Elo boards and agent boards use different scales and are never mixed. On Elo boards we state the gap to the leader as a head-to-head win chance (50% = even odds). Agent boards use Arena's agent score, an effect vs the average model (0 = average, negative = below average), so we state the gap in score points (score x 100, "pts behind #1"); a ratio of two agent scores is not a strength. In the API, use score_points_behind_leader and tier_vs_leader; strength_vs_leader_pct is kept for compatibility and on agent boards is the share of the leader's edge over the average model.
- Models with no published score on a board are omitted from it rather than estimated.
- Overlapping 95% intervals mean this data can't separate two models; that is not proof they are equal, so we never call it a tie. The API tier value near_parity keeps its name for compatibility; standing.tiers.labels says what each tier's rule is.
- The gap to the leader describes today's standings only. The leader always reads 0, so it can't show absolute progress over time, and a rank history is an ordering, not a measure of capability.
- Disclosure: gcrab (gcrab.com) is built by this site's operators and is labelled as such wherever it appears.
`;
}

function leaderboardMd(d) {
  const mrows = d.models.map(m => `| ${m.name} | ${m.provider_name} | ${m.released} | ${ctx(m.context_length)} | ${usd(m.price_input_per_mtok)} | ${usd(m.price_output_per_mtok)} | ${m.tool_calling ? 'yes' : 'no'} |`).join('\n');
  const frows = d.frameworks.map(f => `| ${f.name}${f.id === 'gcrab' ? ' *(our project)*' : ''} | ${f.category} | ${f.language ?? '—'} | ${f.github ? f.github.stars.toLocaleString('en-US') : '—'} | ${f.github ? f.github.forks.toLocaleString('en-US') : '—'} | ${day(f.github?.pushed_at)} | ${f.github?.license ?? '—'} |`).join('\n');
  const srows = (d.swebench['Verified']?.top ?? []).map((r, i) => `| ${i + 1} | ${r.name} | ${r.resolved_pct}% | ${r.date ?? '—'} | ${r.checked ? 'checked' : 'self-reported'} |`).join('\n');
  return `# AgentLeaderboards — full leaderboard (markdown mirror)

Generated: ${d.generated_at} · https://agentleaderboards.com · JSON: /api/v1/leaderboard.json

Policy: every metric traces to a public source; missing data is "—", never estimated.

## Frontier models (source: OpenRouter catalog, retrieved ${day(d.sources.openrouter.retrieved_at)})

| Model | Provider | Released | Context | Input $/1M | Output $/1M | Tool calling |
|---|---|---|---|---|---|---|
${mrows}

## AI agents

${agentBoards.textSection(d)}
## Agent frameworks (source: GitHub API, retrieved ${day(d.sources.github.retrieved_at)})

| Framework | Category | Language | Stars | Forks | Last push | License |
|---|---|---|---|---|---|---|
${frows}

Disclosure: gcrab is built by this site's operators; its repo is not yet public so GitHub columns are empty.

## SWE-bench Verified — top ${(d.swebench['Verified']?.top ?? []).length} (source: swebench.com, retrieved ${day(d.sources.swebench.retrieved_at)})

| # | Agent + model | Resolved | Date | Status |
|---|---|---|---|---|
${srows}
`;
}

/** Markdown twin of the router page, for `Accept: text/markdown` clients. */
function routerMd(d, routes) {
  const secs = Object.values(routes).map(r => {
    const rows = r.models.slice(0, 12).map((m, i) =>
      `| ${i + 1} | ${m.name} | \`${m.id}\` | ${m.capability.score > 100 ? Math.round(m.capability.score) : m.capability.score.toFixed(4)} | ${vsLeader(m, r, i)} | ${usd(m.price.blended_per_mtok)} | ${m.tool_calling ? 'yes' : 'no'} |`).join('\n');
    const p = (k) => r.picks[k] ? `${r.picks[k].name} (\`${r.picks[k].id}\`) — ${usd(r.picks[k].blended_per_mtok)}/1M, ${r.picks[k].id === r.picks.best_capability?.id ? 'the leader' : `${standing.short(r.picks[k], r, false)} vs the leader`}` : '—';
    return `### ${r.label} — \`${r.task}\`

${r.description}

Measured by: ${r.capability_metric.name} (published ${r.capability_metric.published}). ${r.model_count} models scored.

- **Most capable:** ${p('best_capability')}
- **Best value:** ${p('best_value')}
- **Budget:** ${p('budget')}
- **Best for agents:** ${p('best_for_agents')}

| # | Model | ID | Score | ${vsHead(r)} | $/1M | Tools |
|---|---|---|---|---|---|---|
${rows}

JSON: https://agentleaderboards.com/api/v1/route/${r.task}.json
`;
  }).join('\n');

  return `# Which AI model should I use?

Generated: ${d.generated_at} · https://agentleaderboards.com/router.html

Capability comes from Arena human-preference boards (CC-BY-4.0), price from the OpenRouter catalog, retrieved ${day(d.sources.openrouter.retrieved_at)}. Blended price = (input×3 + output×1) ÷ 4 USD per million tokens.

The gap to each board's leader is stated in that board's own terms. Elo boards: "Win vs #1", the chance of beating the leader in a head-to-head vote (50% = even odds). Agent boards: "Pts behind #1", points of Arena's agent score (score x 100) behind the leader; the score is an effect vs the average model (0 = average), so only differences are meaningful. Near-parity picks: Elo, at least a 45% win chance; agent, a 95% confidence interval overlapping the leader's (this data can't separate the two, which is not proof they are equal). Budget picks: Elo, at least 30%; agent, the low end of the interval above 0 (measurably better than the average model). Models with no published score on a board are omitted rather than estimated. The gap to the leader describes today's standings only; it can't show absolute progress over time.

Every task as JSON in one fetch: https://agentleaderboards.com/api/v1/route/all.json

${secs}`;
}

function agentManifest(d) {
  return mcpPages.manifestPatch(keysPages.manifestPatch({
    name: 'AgentLeaderboards',
    description: 'Live, source-linked leaderboards for AI models and agent frameworks: pricing, context windows, tool-calling support, SWE-bench standings, GitHub traction. Refreshed daily.',
    url: 'https://agentleaderboards.com',
    capabilities: [
      `Track ${d.counts.models} AI models, open-weight and API, with live pricing and capabilities`,
      `Rank ${d.counts.frameworks} agent frameworks by live GitHub metrics`,
      'SWE-bench Verified/Lite/Multilingual/bash-only extracts',
      'Per-metric source URLs and retrieved-at timestamps',
    ],
    api: '/api/v1/index.json',
    llms_txt: '/llms.txt',
    markdown_mirror: '/leaderboard.md',
    sitemap: '/sitemap.xml',
    contact: 'hi@agentleaderboards.com',
    accepts_agent_traffic: true,
    auth: 'none',
    cors: '*',
    update_frequency: 'daily',
    data_sources: [d.sources.openrouter.url, 'https://www.swebench.com', 'https://api.github.com'],
    disclosure: 'gcrab (https://gcrab.com) is built by this site’s operators and labeled as such where listed.',
    schema_version: '2.0',
    last_updated: d.generated_at,
  }));
}

function robotsTxt() {
  // This site's whole value proposition is being read and cited by agents, so the
  // policy is stated affirmatively rather than left to inference. Keep Cloudflare's
  // "AI Scrapers and Crawlers" + "Managed robots.txt" OFF (Security -> Settings), or
  // it injects Disallow: / for these same bots ABOVE this file at the edge.
  const aiBots = ['OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'ClaudeBot', 'Claude-Web',
    'anthropic-ai', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended',
    'Amazonbot', 'Bytespider', 'CCBot', 'meta-externalagent', 'cohere-ai', 'Diffbot', 'Timpibot',
    // Search and user-triggered fetchers named in SEJ's Nov 2026 crawler list
    'Claude-SearchBot', 'Claude-User', 'Bingbot', 'Applebot', 'Google-Agent', 'meta-webindexer',
    'meta-externalfetcher', 'Amzn-SearchBot', 'Amzn-User', 'DuckAssistBot', 'MistralAI-Index',
    'MistralAI-User', 'ExaSearchBot', 'GrokBot-LinkPreview'];
  const aiStanzas = aiBots.map(ua => `User-agent: ${ua}\nAllow: /\nDisallow: /data/sources/\nDisallow: /hero/frag-`).join('\n\n');
  return `# AgentLeaderboards — all crawlers welcome, including AI/LLM bots.
# Machine-readable data: /llms.txt, /leaderboard.md, /api/v1/index.json

User-agent: *
Content-Signal: search=yes,ai-input=yes,ai-train=yes,use=full
Allow: /
Disallow: /data/sources/
Disallow: /hero/frag-

# AI crawlers — explicitly allowed (search, retrieval/grounding, and training).
${aiStanzas}

Sitemap: https://agentleaderboards.com/sitemap.xml
`;
}

/** Every sitemap path, homepage first as ''. */
function sitemapPaths(d, extra = []) {
  const taskPages = Object.values(d.routes ?? {}).map(r => `best-model-for-${r.task}.html`);
  return ['', 'models.html', 'best-open-weight-models.html', 'router.html', 'frameworks.html', 'methodology.html', 'conflicts.html', 'api.html',
    ...taskPages, ...extra, 'llms.txt', 'leaderboard.md'];
}

/**
 * The sitemap. `dates` maps a path to the day its content last changed
 * (pipeline/sitemap-dates.js); any path it omits falls back to the build date.
 *
 * No <changefreq>: it used to say "daily" for every URL including /privacy.html,
 * which was simply untrue. Google ignores the element outright and Bing treats it
 * as a hint at best, so an accurate <lastmod> on its own is the stronger signal.
 */
function sitemap(d, extra = [], dates = {}) {
  const today = day(d.generated_at);
  const urls = sitemapPaths(d, extra)
    .map(u => `  <url><loc>https://agentleaderboards.com/${u}</loc><lastmod>${dates[u] || today}</lastmod></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

module.exports = { retireTag, saveStrip, breadcrumbLd, ldScript, layout, esc, num, usd, day, ctx, modelSlug, modelLink, indexPage, modelsPage, openWeightPage, notFoundPage, staleBar, routerPage, taskPage, conflictsPage, routerMd, embedWidget, embedIndexPage, frameworksPage, methodologyPage, apiPage, llmsTxt, leaderboardMd, agentManifest, robotsTxt, sitemap, sitemapPaths, rankedListLd, modelPageLd, homeDescription };
