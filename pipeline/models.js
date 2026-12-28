// One page per model, plus the homepage "inspect" panel.
//
//   /model/<slug>.html   everything we hold on one model: price, context,
//                        features, its rank and gap to the leader on every task board,
//                        independent indices, comparison pages, sources.
//   modelPanel(d)        a <dialog> and a small script for the homepage: click
//                        or tap any model (in the hero or the tables) to see
//                        its key facts without leaving the page. Without
//                        JavaScript the same links open the model's page.
//
// Pure generation from the canonical data object. No network calls.

const { layout, modelPageLd, esc, usd, day, ctx, modelSlug, modelLink } = require('./templates');
const standing = require('./standing');

/** Every board a model appears on, best rank first. */
function boardsFor(d, id) {
  return Object.values(d.routes || {}).map(r => {
    const i = r.models.findIndex(m => m.id === id);
    // vs: the gap to the board leader in that board's own terms (standing.js);
    // boards use different scales, so ties in rank are broken by name, not gap.
    return i < 0 ? null : { task: r.task, label: r.label, rank: i + 1, of: r.models.length, vs: i === 0 ? 'leader' : standing.short(r.models[i], r, false), pareto: !!r.models[i].pareto };
  }).filter(Boolean).sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
}

function modelPage(d, m, comparePaths) {
  const boards = boardsFor(d, m.id);
  const aa = m.artificial_analysis;
  const s = modelSlug(m.id);
  const cmp = comparePaths.filter(p => p.includes(`/${s}-vs-`) || p.includes(`-vs-${s}.html`));
  const rows = boards.map(b => `<tr><td><a href="/best-model-for-${esc(b.task)}.html">${esc(b.label)}</a></td><td class="r">#${b.rank} <span class="rank">of ${b.of}</span></td><td class="r">${esc(b.vs)}</td><td>${b.pareto ? '<span class="tag yes">best for its price</span>' : ''}</td></tr>`).join('');
  const isNew = d.new_releases.some(x => x.id === m.id);
  // On its best board: models ranked above it that cost less. Real value for a
  // reader pricing this model, and honest when there are none.
  let alt = '';
  if (boards.length && boards[0].rank > 1) {
    const r = d.routes[boards[0].task], i = boards[0].rank - 1, me = r.models[i];
    const p = me.price.blended_per_mtok;
    const list = r.models.slice(0, i).filter(x => x.price.blended_per_mtok < p)
      .sort((a, b) => a.price.blended_per_mtok - b.price.blended_per_mtok).slice(0, 3);
    alt = `<section><h2>Stronger and cheaper</h2><div class="card">${list.length
      ? `<p class="sub" style="margin-top:0">On the ${esc(r.label.toLowerCase())} board, where ${esc(m.name)} places best (#${i + 1}), these rank higher and cost less per million tokens:</p><ul>${list.map(x => {
          const j = r.models.indexOf(x);
          const save = p > 0 ? Math.min(99, Math.round(100 * (1 - x.price.blended_per_mtok / p))) : null;
          return `<li><b>${modelLink(x)}</b>: #${j + 1}, ${usd(x.price.blended_per_mtok)} per 1M blended${save ? ` (${save}% cheaper)` : ''}</li>`;
        }).join('')}</ul>`
      : `<p style="margin:0">Nothing ranked above ${esc(m.name)} on the ${esc(r.label.toLowerCase())} board costs less, so it is the strongest model you can get there at its price.</p>`}</div></section>`;
  }
  // Retirement notice: its host has named a date after which requests fail.
  let retire = '';
  if (m.retires_on) {
    const r = boards.length ? d.routes[boards[0].task] : null;
    const alt = r && [r.picks.best_value, r.picks.best_capability].find(p => p && p.id !== m.id);
    const past = Date.parse(m.retires_on) < Date.now();
    retire = `<div class="card retire" role="note"><b>${past ? 'Retired' : 'Retiring'} on ${esc(longDay(m.retires_on))}.</b> Its host lists this as the date it stops serving ${esc(m.name)}, so requests to <code>${esc(m.id)}</code> will fail after it. ${Date.parse(m.retires_on) <= Date.now() + 30 * 864e5 ? 'Our routing picks already skip it.' : 'Our routing picks start skipping it 30 days before that date.'}${alt ? ` On the ${esc(r.label.toLowerCase())} board, where it places best, today's ${alt === r.picks.best_value ? 'value pick' : 'leader'} is <b>${modelLink(alt)}</b>.` : ''}</div>`;
  }
  const body = `
<header class="hero"><div class="wrap">
<p class="sub"><a href="/">Models</a> › ${esc(m.provider_name)}</p>
<h1>${esc(m.name)}${isNew ? ' <span class="tag new">new</span>' : ''}</h1>
<p class="answer">${boards.length ? `Ranked on ${boards.length} of ${Object.keys(d.routes).length} task boards; best placing <b>#${boards[0].rank}</b> for ${esc(boards[0].label.toLowerCase())}.` : 'No published capability score on our task boards yet.'} It costs ${usd(m.price_blended_per_mtok)} per million tokens blended (${usd(m.price_input_per_mtok)} in, ${usd(m.price_output_per_mtok)} out), as of ${esc(day(d.sources.openrouter.retrieved_at))}.</p>
<p class="stamp">Model id <b>${esc(m.id)}</b> · released ${esc(m.released)}</p>
${retire}
</div></header>
<div class="wrap">
<section><h2>Key facts</h2>
<div class="tablewrap"><table><tbody>
<tr><td>Provider</td><td>${esc(m.provider_name)}</td></tr>
<tr><td>Released</td><td>${esc(m.released)}</td></tr>
${m.retires_on ? `<tr><td>Retires</td><td>${esc(longDay(m.retires_on))} (date its host lists)</td></tr>` : ''}
<tr><td>Context window</td><td>${ctx(m.context_length)} tokens</td></tr>
<tr><td>Price, input / output / blended</td><td>${usd(m.price_input_per_mtok)} / ${usd(m.price_output_per_mtok)} / ${usd(m.price_blended_per_mtok)} per 1M tokens${m.price_varies_by_schedule ? ' <span class="tag">varies by time</span>' : ''}${m.price_basis === 'weekly_average_of_time_schedule' ? ' (average over a week of its peak and off-peak rates; full schedule in the API)' : ''}</td></tr>
${m.price_range ? `<tr><td>Across hosts</td><td class="wide">${m.price_range.hosts} hosts sell it${m.price_range.hosts_in_range < m.price_range.hosts ? ` (${m.price_range.hosts_in_range} at 8-bit or better)` : ''}, from ${usd(m.price_range.min_blended_per_mtok)} to ${usd(m.price_range.max_blended_per_mtok)} per 1M tokens blended (median ${usd(m.price_range.median_blended_per_mtok)}). Cheapest: ${esc(m.price_range.cheapest.provider)}${m.price_range.cheapest.quantization ? ` (${esc(m.price_range.cheapest.quantization)})` : ''}. ${m.price_range.cheaper_low_precision ? `Lower-precision hosts (${esc(m.price_range.cheaper_low_precision.quantization)}) start at ${usd(m.price_range.cheaper_low_precision.blended_per_mtok)}; the range above leaves them out. ` : ''}The price above is the catalog's default host.</td></tr>\n` : ''}<tr><td>Weights</td><td class="wide">${m.open_weight
  ? `Open: published on <a href="${esc(m.weights?.url ?? '#')}">Hugging Face</a>${m.weights?.licence ? (m.weights.licence === 'other' ? " under the maker's own licence (read it on the model card)" : ` under the ${esc(m.weights.licence_name || m.weights.licence)} licence`) : ' (licence on the model card)'}${m.weights?.non_commercial ? ', <b>non-commercial use only</b>' : ''}${m.weights?.gated ? ', access gated' : ''}. You can run it yourself; the price above is the hosted API price, and self-hosting costs depend on your hardware.`
  : 'API only: the weights are not published.'}</td></tr>
<tr><td>Tool calling</td><td>${m.tool_calling ? 'yes' : 'no'}</td></tr>
<tr><td>Reasoning mode</td><td>${m.reasoning ? 'yes' : 'no'}</td></tr>
<tr><td>Inputs</td><td>${esc((m.input_modalities || []).join(', '))}</td></tr>
${aa ? `<tr><td>Artificial Analysis indices</td><td>Intelligence ${aa.intelligence_index ?? '—'} · Coding ${aa.coding_index ?? '—'} · Agentic ${aa.agentic_index ?? '—'}</td></tr>` : ''}
</tbody></table></div>
<p class="src">Price and features: <a href="${esc(d.sources.openrouter.url)}">${esc(d.sources.openrouter.label)}</a>, retrieved ${esc(day(d.sources.openrouter.retrieved_at))} (vendor reported). ${aa ? 'Indices: Artificial Analysis, republished in the OpenRouter catalog (third-party measured).' : ''}</p></section>
<section><h2>Where it ranks</h2>
${rows ? `<p class="sub">“vs leader” is the gap to the board's leader in that board's own terms (third-party measured by Arena): on agent boards, points of Arena's agent score behind the leader (“−5.3 pts”); on the other boards, the chance of winning a head-to-head human vote against the leader (“48% win”, where 50% is even odds). "Best for its price" means nothing tracked is both stronger and cheaper on that board.</p>
<div class="tablewrap"><table><thead><tr><th>Task board</th><th class="r">Rank</th><th class="r">vs leader</th><th><span class="sr">Note</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="card">No Arena board has a published score for this model yet. We leave it blank rather than estimate.</div>'}</section>
${alt}
${cmp.length ? `<section><h2>Compare</h2><div class="card"><ul style="columns:2;padding-left:18px">${cmp.map(p => `<li><a href="/${esc(p)}">${esc(p.replace('compare/', '').replace('.html', '').split('-vs-').join(' vs '))}</a></li>`).join('')}</ul></div></section>` : ''}
<section><h2>Use this data</h2><div class="card">As JSON: <a href="/api/v1/models.json">/api/v1/models.json</a> (find <code>${esc(m.id)}</code>) · per-task boards under <a href="/api/v1/route/index.json">/api/v1/route/</a> · CSV: <a href="/api/v1/models.csv">/api/v1/models.csv</a>. ${boards.length ? `Rank badge: <a href="/badges.html">badges</a>.` : ''}</div></section>
</div>`;
  return layout(`${m.name}: price, context and rankings — Agent Leaderboards`,
    `${m.name} by ${m.provider_name}: ${usd(m.price_blended_per_mtok)} per million tokens blended, ${ctx(m.context_length)} context${boards.length ? `, best rank #${boards[0].rank} for ${boards[0].label.toLowerCase()}` : ''}. Updated daily.`,
    'models', body, d, `model/${s}.html`,
    // WebPage + SoftwareApplication + BreadcrumbList in one graph. Until now a
    // model page carried a breadcrumb and nothing else, so nothing in the markup
    // said what the page was about or tied it to the site's Organization.
    modelPageLd(m, s, [['AgentLeaderboards', ''], [m.provider_name, ''], [m.name, `model/${s}.html`]]));
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "2026-12-28" -> "December 28, 2026". */
function longDay(iso) {
  const [y, mo, da] = String(iso).slice(0, 10).split('-').map(Number);
  return mo ? `${MONTHS[mo - 1]} ${da}, ${y}` : String(iso);
}

/** Reads the model id, name and best board from a page this build no longer
 *  writes: a model page from an earlier build, or a retired page. */
function retiredInfo(html) {
  const un = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
  const meta = html.match(/<meta name="alb-retired" content="([^"]*)"/);
  if (meta) { const [id, name, task, provider] = meta[1].split('|').map(un); return id && name ? { id, name, task: task || null, provider: provider || null } : null; }
  const id = (html.match(/Model id <b>([^<]+)<\/b>/) || [])[1];
  const name = (html.match(/<h1>([^<]+)/) || [])[1];
  if (!id || !name) return null;
  const task = (html.match(/<td><a href="\/best-model-for-([a-z0-9-]+)\.html">/) || [])[1] || null;
  const provider = (html.match(/<a href="\/">Models<\/a> › ([^<]+)</) || [])[1] || null;
  return { id: un(id), name: un(name), task, provider: provider && un(provider) };
}

/** A model that left the catalog keeps a short page, so links to it still
 *  help: what happened, and today's picks on the board it ranked best on. */
function retiredPage(d, info, rel) {
  const r = info.task && d.routes[info.task];
  const pk = r ? [['Value pick', r.picks.best_value], ['Leader', r.picks.best_capability]].filter(([, p]) => p) : [];
  const seen = new Set();
  const picks = pk.filter(([, p]) => !seen.has(p.id) && seen.add(p.id))
    .map(([k, p]) => `<li><b>${esc(k)}:</b> ${modelLink(p)}, ${usd(p.blended_per_mtok)} per 1M tokens blended</li>`).join('');
  const body = `
<header class="hero"><div class="wrap">
<p class="sub"><a href="/">Models</a>${info.provider ? ` › ${esc(info.provider)}` : ''}</p>
<h1>${esc(info.name)} is no longer available</h1>
<p class="answer">Its host has stopped serving <code>${esc(info.id)}</code>, so it has left our catalog and our boards. Requests to that id will fail.</p>
</div></header>
<div class="wrap">
${r ? `<section><h2>What to use instead</h2><div class="card"><p class="sub" style="margin-top:0">It placed best on the <a href="/best-model-for-${esc(r.task)}.html">${esc(r.label.toLowerCase())} board</a>. Today's picks there:</p><ul>${picks}</ul></div></section>` : ''}
<section><div class="card"><a href="/models.html">All ${d.models.length} models</a> · <a href="/router.html">All task boards</a> · <a href="/ask.html">Ask which model to use</a></div></section>
</div>`;
  const tag = [info.id, info.name, info.task || '', info.provider || ''].map(x => esc(String(x).replace(/\|/g, '/'))).join('|');
  return layout(`${info.name} is no longer available — Agent Leaderboards`, `${info.name} has left the catalog. See today's picks on its task board.`, 'models', body, d, rel)
    .replace(/<link rel="canonical"[^>]*>/, `<meta name="robots" content="noindex"><meta name="alb-retired" content="${tag}">`);
}

/** Writes /model/<slug>.html for every tracked model; returns the paths. */
function buildModelPages(d, write, comparePaths = []) {
  const paths = [];
  for (const m of d.models) {
    const p = `model/${modelSlug(m.id)}.html`;
    write(p, modelPage(d, m, comparePaths));
    paths.push(p);
  }
  return paths;
}

// ---------------------------------------------------------------- homepage panel

const PANEL_CSS = `
dialog.mpanel{border:1px solid var(--border);border-radius:12px;background:var(--panel);color:var(--text);padding:0;width:min(440px,92vw);box-shadow:0 18px 50px rgba(0,0,0,.35)}
dialog.mpanel::backdrop{background:rgba(0,0,0,.45)}
.mpanel .mp-h{padding:18px 20px 10px;border-bottom:1px solid var(--border)}
.mpanel .mp-h h2{margin:0;font-size:1.25rem}.mpanel .mp-sub{color:var(--muted);font-size:.88rem}
.mpanel .mp-b{padding:12px 20px}.mpanel dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0;font-size:.92rem}
.mpanel dt{color:var(--muted)}.mpanel dd{margin:0;font-variant-numeric:tabular-nums}
.mpanel ol{margin:10px 0 0;padding-left:0;list-style:none;font-size:.9rem}.mpanel li{display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-top:1px solid var(--border)}
.mpanel li span:last-child{font-variant-numeric:tabular-nums;color:var(--muted)}
.mpanel .mp-f{display:flex;justify-content:space-between;align-items:center;padding:12px 20px 16px}
.mpanel button{background:none;border:1px solid var(--border);color:var(--text);border-radius:7px;padding:6px 12px;cursor:pointer;font:inherit}
a[data-model]:focus-visible{outline:2px solid var(--accent2);outline-offset:2px;border-radius:4px}`;

// Builds the panel with textContent only, so no data value is ever parsed as HTML.
const PANEL_JS = `(function(){var D=JSON.parse(document.getElementById('mpanel-data').textContent),dlg=document.getElementById('mpanel');if(!dlg||!dlg.showModal)return;
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
document.addEventListener('click',function(ev){var a=ev.target.closest&&ev.target.closest('[data-model]');if(!a||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.button)return;var m=D[a.getAttribute('data-model')];if(!m)return;ev.preventDefault();
var h=dlg.querySelector('.mp-h'),b=dlg.querySelector('.mp-b');h.textContent='';b.textContent='';
var t=el('h2',null,m.n);t.id='mpanel-title';h.appendChild(t);h.appendChild(el('div','mp-sub',m.p+' · released '+m.r+(m.new?' · new':'')));
var dl=el('dl');[['Price, blended',m.pb+' per 1M tokens'],['Input / output',m.pi+' / '+m.po],['Context',m.c+' tokens'],['Tool calling',m.t?'yes':'no']].forEach(function(r){dl.appendChild(el('dt',null,r[0]));dl.appendChild(el('dd',null,r[1]));});b.appendChild(dl);
if(m.b.length){b.appendChild(el('p','mp-sub','Best boards (rank · vs leader)'));var ol=el('ol');m.b.slice(0,5).forEach(function(x){var li=el('li');li.appendChild(el('span',null,x[0]));li.appendChild(el('span',null,'#'+x[1]+' · '+x[2]));ol.appendChild(li);});b.appendChild(ol);}
else b.appendChild(el('p','mp-sub','No published capability score on our boards yet.'));
dlg.querySelector('.mp-link').setAttribute('href',a.getAttribute('href'));dlg.showModal();});
dlg.querySelector('.mp-close').addEventListener('click',function(){dlg.close();});
dlg.addEventListener('click',function(e){if(e.target===dlg)dlg.close();});})();`;

/**
 * Homepage panel: the <dialog>, its style and script, and data for the models
 * the page links with data-model (pass their ids; without them, every model).
 * The page links ~18 of 72 models, so this keeps ~22 KB of unused JSON out.
 */
function modelPanel(d, ids = null) {
  const data = {};
  for (const m of d.models) {
    if (ids && !ids.has(m.id)) continue;
    data[m.id] = {
      n: m.name, p: m.provider_name, r: m.released, new: d.new_releases.some(x => x.id === m.id),
      pb: usd(m.price_blended_per_mtok), pi: usd(m.price_input_per_mtok), po: usd(m.price_output_per_mtok),
      c: ctx(m.context_length), t: !!m.tool_calling,
      b: boardsFor(d, m.id).map(b => [b.label, b.rank, b.vs]),
    };
  }
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<style>${PANEL_CSS}</style>
<dialog class="mpanel" id="mpanel" aria-labelledby="mpanel-title"><div class="mp-h"></div><div class="mp-b"></div>
<div class="mp-f"><a class="mp-link" href="/">Full details and sources →</a><button class="mp-close" type="button">Close</button></div></dialog>
<script type="application/json" id="mpanel-data">${json}</script>
<script>${PANEL_JS}</script>`;
}

module.exports = { retiredInfo, retiredPage, longDay, buildModelPages, modelPanel, boardsFor, modelPage };
