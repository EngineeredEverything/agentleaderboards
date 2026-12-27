// Model events: new models, dropped models and price changes, recorded the
// moment a build first sees them, and published as feeds people and agents can
// follow:
//
//   /feed.xml             Atom feed (feed readers, Slack/Discord RSS apps, n8n/Make/Zapier RSS triggers)
//   /feed.json            JSON Feed 1.1, same entries
//   /api/v1/events.json   the latest 300 events, one per model change
//
// How events are found: every build compares the OpenRouter catalog snapshot
// with data/sources/catalog-seen.json (what the last build saw) and writes the
// differences to data/sources/events.json. Both files live in data/sources/,
// which deploys keep, so the history survives a deploy. Because the build does
// the diff, changes are caught whether the 15-minute quick refresh or the
// nightly run fetched them. The first build with no seen-file records nothing
// (it would otherwise call every model "new").
//
// Pure: no network calls.

const fs = require('fs');
const path = require('path');
const schedulePrice = require('./schedule-price');

const SITE = 'https://agentleaderboards.com';
const KEEP = 2000;        // events kept on disk
const API_KEEP = 300;     // events in api/v1/events.json
const FEED_GROUPS = 50;   // feed entries (one per build that saw changes)

const slug = id => String(id).toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
const xml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const round = n => (n == null ? null : Math.round(n * 10000) / 10000);

/** USD per million tokens, input and output, as the site shows them. */
function pricePerMtok(pricing) {
  const p = pricing || {};
  const weekly = schedulePrice.weeklyAverage(p);
  const inp = weekly ? weekly.prompt : parseFloat(p.prompt);
  const out = weekly ? weekly.completion : parseFloat(p.completion);
  return {
    input: Number.isFinite(inp) && inp >= 0 ? round(inp * 1e6) : null,
    output: Number.isFinite(out) && out >= 0 ? round(out * 1e6) : null,
  };
}

/** What we remember about each catalog model between builds. */
function seenOf(list) {
  const seen = {};
  for (const m of list || []) {
    if (!m || !m.id) continue;
    const pr = pricePerMtok(m.pricing);
    seen[m.id] = { name: m.name || m.id, input: pr.input, output: pr.output };
  }
  return seen;
}

const pct = (a, b) => (a > 0 && b != null ? Math.round(((b - a) / a) * 1000) / 10 : null);

/** Events between two seen-maps. Price changes need a real move in a shown price. */
function diffSeen(before, after, at) {
  const ev = [];
  for (const [id, m] of Object.entries(after)) {
    const b = before[id];
    if (!b) { ev.push({ type: 'new_model', at, id, name: m.name, price: { input: m.input, output: m.output } }); continue; }
    if (b.input !== m.input || b.output !== m.output) {
      ev.push({ type: 'price_change', at, id, name: m.name,
        from: { input: b.input, output: b.output }, to: { input: m.input, output: m.output },
        change_pct: { input: pct(b.input, m.input), output: pct(b.output, m.output) } });
    }
  }
  for (const [id, b] of Object.entries(before)) {
    if (!after[id]) ev.push({ type: 'removed', at, id, name: b.name });
  }
  return ev;
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', text);
  fs.renameSync(file + '.tmp', file);
}

/**
 * Compare the catalog with what the last build saw, record new events, and
 * return every stored event, newest first.
 */
function record(srcDir, catalog, at) {
  const seenFile = path.join(srcDir, 'catalog-seen.json');
  const evFile = path.join(srcDir, 'events.json');
  const after = seenOf(catalog);
  const prev = readJson(seenFile, null);
  const store = readJson(evFile, { events: [] });
  let events = Array.isArray(store.events) ? store.events : [];
  // A catalog that shrank by more than half is a bad fetch, not a mass removal.
  const sane = Object.keys(after).length >= 50 && (!prev || Object.keys(after).length >= Object.keys(prev.models || {}).length / 2);
  if (prev && prev.models && sane) {
    const fresh = diffSeen(prev.models, after, at);
    if (fresh.length) {
      events = [...fresh, ...events].slice(0, KEEP);
      writeAtomic(evFile, JSON.stringify({ updated_at: at, events }));
    }
  }
  if (sane) writeAtomic(seenFile, JSON.stringify({ seen_at: at, models: after }));
  return events;
}

const usd = n => (n == null ? '?' : n === 0 ? 'free' : '$' + (n < 0.1 ? n.toFixed(4) : n < 10 ? n.toFixed(2) : n.toFixed(1)).replace(/\.?0+$/, ''));

function eventLine(e) {
  if (e.type === 'new_model') return `New model: ${e.name}, ${usd(e.price.input)} in / ${usd(e.price.output)} out per 1M tokens`;
  if (e.type === 'removed') return `No longer listed: ${e.name}`;
  const a = [e.from.input, e.to.input], b = [e.from.output, e.to.output];
  const down = (x, y) => x != null && y != null && y < x, up = (x, y) => x != null && y != null && y > x;
  const label = (down(...a) || down(...b)) && !up(...a) && !up(...b) ? 'Price cut'
    : (up(...a) || up(...b)) && !down(...a) && !down(...b) ? 'Price rise' : 'Price change';
  return `${label}: ${e.name}, ${usd(e.from.input)} → ${usd(e.to.input)} in, ${usd(e.from.output)} → ${usd(e.to.output)} out per 1M tokens`;
}

function linkFor(e, pages) {
  return pages.has(slug(e.id)) ? `${SITE}/model/${slug(e.id)}.html` : `${SITE}/changes.html`;
}

/** One feed entry per build that saw changes, newest first. */
function groups(events) {
  const by = new Map();
  for (const e of events) {
    if (!by.has(e.at)) by.set(e.at, []);
    by.get(e.at).push(e);
  }
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, FEED_GROUPS);
}

function groupTitle(list) {
  const n = t => list.filter(e => e.type === t);
  const parts = [];
  const nw = n('new_model'), pc = n('price_change'), rm = n('removed');
  if (nw.length) parts.push(nw.length === 1 ? `New model: ${nw[0].name}` : `${nw.length} new models (${nw.slice(0, 3).map(e => e.name).join(', ')}${nw.length > 3 ? ', …' : ''})`);
  if (pc.length) parts.push(pc.length === 1 ? `price change: ${pc[0].name}` : `${pc.length} price changes`);
  if (rm.length) parts.push(rm.length === 1 ? `dropped: ${rm[0].name}` : `${rm.length} models dropped`);
  const s = parts.join('; ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function atom(events, pages) {
  const gs = groups(events);
  const updated = gs.length ? gs[0][0] : new Date(0).toISOString();
  const entries = gs.map(([at, list]) => {
    const items = list.map(e => `<li><a href="${xml(linkFor(e, pages))}">${xml(eventLine(e))}</a></li>`).join('');
    const link = list.length === 1 ? linkFor(list[0], pages) : `${SITE}/changes.html`;
    return `<entry>
<id>${SITE}/feed/${xml(at)}</id>
<title>${xml(groupTitle(list))}</title>
<updated>${xml(at)}</updated>
<link rel="alternate" type="text/html" href="${xml(link)}"/>
<content type="html">${xml(`<ul>${items}</ul><p>Prices from the OpenRouter catalog, checked every 15 minutes. Rankings: <a href="${SITE}/">agentleaderboards.com</a></p>`)}</content>
</entry>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<id>${SITE}/feed.xml</id>
<title>AgentLeaderboards: new AI models and price changes</title>
<subtitle>New models, dropped models and API price changes, within about 15 minutes of the catalog changing.</subtitle>
<link rel="self" type="application/atom+xml" href="${SITE}/feed.xml"/>
<link rel="alternate" type="text/html" href="${SITE}/changes.html"/>
<icon>${SITE}/icon-192.png</icon>
<author><name>AgentLeaderboards</name><uri>${SITE}/</uri></author>
<updated>${xml(updated)}</updated>
${entries}
</feed>
`;
}

function jsonFeed(events, pages) {
  return JSON.stringify({
    version: 'https://jsonfeed.org/version/1.1',
    title: 'AgentLeaderboards: new AI models and price changes',
    home_page_url: `${SITE}/changes.html`,
    feed_url: `${SITE}/feed.json`,
    description: 'New models, dropped models and API price changes, within about 15 minutes of the catalog changing.',
    icon: `${SITE}/icon-512.png`,
    authors: [{ name: 'AgentLeaderboards', url: `${SITE}/` }],
    items: groups(events).map(([at, list]) => ({
      id: `${SITE}/feed/${at}`,
      url: list.length === 1 ? linkFor(list[0], pages) : `${SITE}/changes.html`,
      title: groupTitle(list),
      content_text: list.map(eventLine).join('\n'),
      date_published: at,
      _events: list.map(e => ({ ...e, page: linkFor(e, pages) })),
    })),
  });
}

function api(events, pages, generatedAt) {
  return JSON.stringify({
    generated_at: generatedAt,
    note: 'New models, dropped models and price changes in the OpenRouter catalog, newest first, as first seen by our builds (every 15 minutes). Prices are USD per million tokens; time-of-day schedules use the weekly average.',
    feeds: { atom: `${SITE}/feed.xml`, json: `${SITE}/feed.json` },
    events: events.slice(0, API_KEEP).map(e => ({ ...e, page: linkFor(e, pages) })),
  });
}

/** Records events and writes the three outputs. Returns the events. */
function build(srcDir, catalog, at, modelSlugs, write) {
  const events = record(srcDir, catalog, at);
  const pages = new Set(modelSlugs);
  write('feed.xml', atom(events, pages));
  write('feed.json', jsonFeed(events, pages));
  write('api/v1/events.json', api(events, pages, at));
  return events;
}

module.exports = { build, record, diffSeen, seenOf, pricePerMtok, eventLine, groupTitle, atom, jsonFeed };
