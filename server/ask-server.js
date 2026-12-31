#!/usr/bin/env node
// /api/v1/ask: the same answer engine as the site's Ask box, over HTTP, for
// API users, bots and (later) the MCP server. No dependencies.
//
//   GET  /api/v1/ask?q=best+model+for+coding        -> JSON answer
//   POST /api/v1/ask   {"q": "..."}                  -> JSON answer
//   GET  /api/v1/ask/health                          -> counts only
//   /api/v1/keys...                                  -> self-serve API keys (server/keys.js)
//   POST /mcp                                        -> remote MCP server (server/mcp.js)
//
// What it will not do, by design:
//  * Write a sentence with a language model. Answers are assembled by
//    js/ask-engine.js from api/v1/ask-index.json only.
//  * Keep questions. Nothing here writes a question to disk or to the log.
//    The only state kept is monthly counters (calls, spend) in ALB_ASK_STATE.
//  * Spend past its cap. The optional language-model step is off unless
//    ALB_ASK_LLM_MODEL and OPENROUTER_API_KEY are set, and it stops for the
//    month at ALB_ASK_MONTHLY_CAP_USD (default $5).
//
// Optional language-model step (off by default): when the plain-word parser
// can't tell what a question is about, a small model is asked ONLY to map the
// question to a board id, filters and model ids from fixed lists, as JSON. The
// reply is checked against those lists, then the engine answers as usual. So
// the model can help understand a question but can never put words, names or
// numbers into an answer.
//
// Env: PORT (8787), ALB_ROOT (repo root), ALB_TRUST_PROXY_HEADER (e.g.
// cf-connecting-ip; unset = socket address), ALB_ASK_LLM_MODEL,
// OPENROUTER_API_KEY, ALB_ASK_MONTHLY_CAP_USD, ALB_ASK_STATE.

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Ask = require('../js/ask-engine.js');
const { KeyStore } = require('./keys.js');
const mcp = require('./mcp.js');
const RoutePrompt = require('./route-prompt.js');

const ROOT = process.env.ALB_ROOT || path.join(__dirname, '..');
const INDEX_FILE = path.join(ROOT, 'api', 'v1', 'ask-index.json');
const PORT = +process.env.PORT || 8787;
const BASE = 'https://agentleaderboards.com';
const LIMITS = { perMinute: 10, perDay: 100, globalPerDay: 5000, bodyBytes: 2048 };
const ROUTE_BODY_BYTES = 40000; // a prompt's first 8,000 characters plus options, JSON-escaped
const LLM_MODEL = process.env.ALB_ASK_LLM_MODEL || '';
const LLM_KEY = process.env.OPENROUTER_API_KEY || '';
const CAP_USD = +(process.env.ALB_ASK_MONTHLY_CAP_USD || 5);
// Outside the web root on purpose: counts only, but nothing here needs serving.
const mcpStore = mcp.makeStore(ROOT);
const STATE_FILE = process.env.ALB_ASK_STATE || '/var/lib/alb-ask/state.json';
// Self-serve API keys (server/keys.js). Tests load this module and get an
// in-memory store; the running service keeps hashes in ALB_KEYS_STATE.
const keys = new KeyStore({ base: BASE, file: process.env.ALB_KEYS_STATE || (require.main === module ? '/var/lib/alb-keys/keys.json' : null) });

// ---------- index, reloaded when the nightly build replaces it ----------
let index = null, indexMtime = 0;
function getIndex() {
  try {
    const st = fs.statSync(INDEX_FILE);
    if (!index || st.mtimeMs !== indexMtime) {
      index = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
      indexMtime = st.mtimeMs;
    }
  } catch (e) {
    if (!index) throw e; // nothing to fall back on yet
    // mid-rebuild or a bad file: keep the last good index (data_as_of says how old)
  }
  return index;
}

// ---------- rate limits: hashed client keys, memory only ----------
// The salt is random per process and never written, so the keys can't be
// turned back into addresses, even by us, and they vanish on restart.
const SALT = crypto.randomBytes(16);
const buckets = new Map();
let globalDay = '', globalCount = 0;
function clientIp(req) {
  const h = process.env.ALB_TRUST_PROXY_HEADER;
  return (h && String(req.headers[h.toLowerCase()] || '').split(',').pop().trim()) || req.socket.remoteAddress || '?';
}
function clientKey(req) {
  return crypto.createHmac('sha256', SALT).update(clientIp(req)).digest('base64url').slice(0, 16);
}
function allow(key, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (day !== globalDay) { globalDay = day; globalCount = 0; buckets.clear(); }
  if (globalCount >= LIMITS.globalPerDay) return 'The answer service is busy today. The boards are still at ' + BASE + '/router.html';
  const b = buckets.get(key) || { minute: 0, inMinute: 0, today: 0 };
  const m = Math.floor(now / 60000);
  if (b.minute !== m) { b.minute = m; b.inMinute = 0; }
  if (b.inMinute >= LIMITS.perMinute) return 'Too many questions in a minute. Try again shortly.';
  if (b.today >= LIMITS.perDay) return 'Daily question limit reached for this connection. The full data is free at ' + BASE + '/api.html';
  b.inMinute++; b.today++; globalCount++;
  buckets.set(key, b);
  return null;
}

// ---------- counters (no questions) ----------
function loadState() {
  const month = new Date().toISOString().slice(0, 7);
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (s.month === month) return s;
  } catch { /* first run */ }
  return { month, answers: 0, by_intent: {}, llm_calls: 0, llm_spent_usd: 0, llm_rejected: 0 };
}
let state = loadState();
function saveState() {
  try { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(state)); } catch (e) { console.error('state not saved:', e.message); }
}
function count(intent) {
  if (state.month !== new Date().toISOString().slice(0, 7)) state = loadState();
  state.answers++; state.by_intent[intent] = (state.by_intent[intent] || 0) + 1;
}

// ---------- optional language-model parser ----------
function needsHelp(a) {
  return a.confidence === 'low' || a.intent === 'out_of_scope';
}
function llmPrompt(idx) {
  return [
    'Map a question about choosing an AI model to JSON. Reply with JSON only, no prose.',
    'Shape: {"about_models": true|false, "task": <one id or null>, "models": [<ids>], "cheap": bool, "images": bool, "max_price": <number or null>, "min_context": <tokens or null>}',
    'Task ids: ' + idx.tasks.map(t => `${t.id} (${t.label})`).join('; '),
    'Model ids: ' + idx.models.map(m => `${m.id} (${m.name})`).join('; '),
    'Use only ids from these lists. If the question is not about AI models, set about_models false.',
    'List a model only when the question names it. Never suggest one: if none is named, models is [].',
    'Set max_price and min_context only when the question gives a number.',
  ].join('\n');
}
/** Check the model's JSON against the fixed lists; anything else is dropped. */
function checkLlm(json, idx) {
  let o;
  try { o = JSON.parse(String(json).replace(/^```(?:json)?|```$/g, '').trim()); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const tasks = new Set(idx.tasks.map(t => t.id)), models = new Set(idx.models.map(m => m.id));
  return {
    about_models: o.about_models === true,
    task: tasks.has(o.task) ? o.task : null,
    models: Array.isArray(o.models) ? o.models.filter(id => models.has(id)).slice(0, 4) : [],
    cheap: o.cheap === true, images: o.images === true,
    max_price: Number.isFinite(o.max_price) && o.max_price > 0 ? o.max_price : null,
    min_context: Number.isFinite(o.min_context) && o.min_context > 0 ? Math.round(o.min_context) : null,
  };
}
/** Rebuild a plain question from checked fields, so the engine parses it the normal way. */
function restate(p, idx) {
  const t = idx.tasks.find(x => x.id === p.task);
  const names = p.models.map(id => idx.models.find(m => m.id === id).name);
  const parts = [];
  if (names.length >= 2) parts.push(names.join(' vs '));
  else if (names.length === 1) parts.push(`is ${names[0]} good`);
  else parts.push(p.cheap ? 'cheapest model' : 'best model');
  if (t) parts.push(`for ${t.label.toLowerCase()}`);
  if (p.images) parts.push('that reads images');
  if (p.max_price) parts.push(`under $${p.max_price} per million`);
  if (p.min_context) parts.push(`with ${p.min_context} tokens context`);
  return parts.join(' ');
}
async function llmParse(question, idx) {
  if (!LLM_MODEL || !LLM_KEY) return null;
  if (state.llm_spent_usd >= CAP_USD) return null;
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${LLM_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: LLM_MODEL, max_tokens: 300, temperature: 0, usage: { include: true },
      // Hidden reasoning counts toward max_tokens and can use it all up, leaving no reply.
      reasoning: { enabled: false },
      // Only hosts that don't store or train on what they are sent. With none
      // available OpenRouter returns an error and the plain answer is used.
      provider: { data_collection: 'deny' },
      messages: [{ role: 'system', content: llmPrompt(idx) }, { role: 'user', content: question }],
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const j = await res.json();
  const u = j.usage || {};
  const m = idx.models.find(x => x.id === LLM_MODEL);
  const cost = u.cost ?? (m ? ((u.prompt_tokens || 0) * m.in + (u.completion_tokens || 0) * m.out) / 1e6 : 0.01);
  state.llm_calls++; state.llm_spent_usd = +(state.llm_spent_usd + cost).toFixed(6);
  const p = checkLlm(j.choices?.[0]?.message?.content, idx);
  if (!p) state.llm_rejected++;
  return p;
}

// ---------- answer ----------
async function respond(question, idx) {
  let a = Ask.answer(question, idx);
  let helped = null;
  if (needsHelp(a) && a.intent !== 'personal') {
    try {
      const p = await llmParse(question, idx);
      if (p && p.about_models) {
        const b = Ask.answer(restate(p, idx), idx);
        if (b.intent !== 'out_of_scope') { a = b; helped = LLM_MODEL; }
      }
    } catch { /* fall back to the plain answer */ }
  }
  count(a.intent);
  return {
    engine: a.engine, read_as: a.read_as, intent: a.intent, confidence: a.confidence,
    answer_markdown: Ask.toMarkdown(a, BASE), blocks: a.blocks, picks: a.picks,
    sources: a.sources.map(s => ({ ...s, href: s.href.startsWith('/') ? BASE + s.href : s.href })),
    followups: a.followups, data_as_of: a.data_as_of,
    question_understood_with: helped, // null, or the model that only mapped the question to a board
    cite: 'agentleaderboards.com',
  };
}

function send(res, code, obj, extra = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    'access-control-max-age': '86400',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extra,
  });
  res.end(body);
}
/** Error objects from keys.js -> HTTP, with the headers clients look for. */
function sendErr(res, e) {
  const { status, retry_after, ...rest } = e;
  const extra = {};
  if (retry_after) extra['retry-after'] = String(retry_after);
  if (status === 401) {
    extra['www-authenticate'] = `Bearer realm="agentleaderboards", error="invalid_token", error_description="${rest.error}"`;
    extra.link = `<${BASE}/api/v1/keys>; rel="signup"; method="POST", <${BASE}/api-terms.html>; rel="terms-of-service"`;
  }
  send(res, status, rest, extra);
}
/** A JSON body as a plain object, or a 400. A body of null, a number or an
 *  array used to reach handlers that read j.q / j.code, and the TypeError
 *  crashed the whole API process (one request took /api/v1/*, /mcp down). */
function parseBody(body, res) {
  let j;
  try { j = body ? JSON.parse(body) : {}; } catch { send(res, 400, { error: 'bad_json', message: 'Body must be JSON.' }); return null; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) { send(res, 400, { error: 'bad_json', message: 'Body must be a JSON object.' }); return null; }
  return j;
}
function readJson(req, res, then, max = LIMITS.bodyBytes) {
  let body = '', over = false;
  req.on('data', c => { body += c; if (body.length > max) { over = true; send(res, 413, { error: 'Body too large.' }); req.destroy(); } });
  req.on('end', () => {
    if (over) return;
    const j = parseBody(body, res);
    if (!j) return;
    try { const r = then(j); if (r && typeof r.catch === 'function') r.catch(e => fail500(res, e)); } catch (e) { fail500(res, e); }
  });
}
function fail500(res, e) {
  console.error('request failed:', e && e.message);
  if (!res.headersSent) send(res, 500, { error: 'Something went wrong on our side. Try again shortly.' });
}

// ---------- /api/v1/keys: agents get a key by themselves ----------
function handleKeys(req, res, p) {
  const out = r => (r.status >= 400 ? sendErr(res, r) : send(res, r.status, r.body));
  if (p === '/api/v1/keys' && req.method === 'POST') return readJson(req, res, j => out(keys.create(j, clientIp(req))));
  if (p === '/api/v1/keys' && req.method === 'GET') {
    return send(res, 200, { how: 'POST this URL with JSON {"agent_name": "...", "accept_terms": true} to get a free key. No account needed.', ...keys.signupHint(), tiers: { unclaimed: keys.limits('unclaimed'), claimed: keys.limits('claimed') }, keyed_endpoints: keys.keyedEndpoints() });
  }
  if (p === '/api/v1/keys/me') {
    const v = keys.verify(req.headers.authorization);
    if (!v.rec) return sendErr(res, v);
    if (req.method === 'GET') return send(res, 200, keys.me(v.rec));
    if (req.method === 'DELETE') return send(res, 200, keys.revoke(v.rec));
    return send(res, 405, { error: 'Use GET or DELETE' });
  }
  if ((p === '/api/v1/keys/claim' || p === '/api/v1/keys/claim/lookup') && req.method === 'POST') {
    const lim = keys.claimLimited(clientIp(req));
    if (lim) return sendErr(res, lim);
    return readJson(req, res, j => out(p.endsWith('/lookup') ? keys.claimLookup(j.code) : keys.claim(j.code, j.action, clientIp(req))));
  }
  if (p === '/api/v1/keys/health') return send(res, 200, { ok: true, ...keys.stats() });
  send(res, 404, { error: 'not found', endpoints: ['POST /api/v1/keys', 'GET|DELETE /api/v1/keys/me', 'POST /api/v1/keys/claim/lookup', 'POST /api/v1/keys/claim'] });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') return send(res, 204, {});
  if (url.pathname === '/api/v1/ask/health') {
    return send(res, 200, { ok: true, month: state.month, answers: state.answers, by_intent: state.by_intent, llm: { on: !!(LLM_MODEL && LLM_KEY), calls: state.llm_calls, spent_usd: state.llm_spent_usd, cap_usd: CAP_USD, rejected: state.llm_rejected } });
  }
  if (url.pathname === '/api/v1/keys' || url.pathname.startsWith('/api/v1/keys/')) return handleKeys(req, res, url.pathname);
  // Remote MCP server (server/mcp.js). Each tools/call counts against the same
  // limits as /api/v1/ask: the caller's key if it sends one, else the shared
  // per-connection limit.
  if (url.pathname === '/mcp') {
    return mcp.handleHttp(req, res, {
      store: mcpStore,
      ask: q => respond(String(q).slice(0, Ask.MAX_Q), getIndex()),
      limit: () => {
        if (req.headers.authorization) {
          const v = keys.verify(req.headers.authorization);
          if (!v.rec) return v.message || v.error || 'That API key is not valid. Get a free one: POST ' + BASE + '/api/v1/keys';
          const over = keys.charge(v.rec);
          return over ? (over.message || over.error || 'Key limit reached.') : null;
        }
        return allow(clientKey(req));
      },
    });
  }
  // Prompt router (server/route-prompt.js): label a prompt by rules and pick the
  // best-value model. Same limits as /api/v1/ask; the prompt is not stored.
  if (url.pathname === '/api/v1/route-prompt') {
    const go = async (j) => {
      if (req.headers.authorization) {
        const v = keys.verify(req.headers.authorization);
        if (!v.rec) return sendErr(res, v);
        const over = keys.charge(v.rec);
        if (over) return sendErr(res, over);
      } else {
        const limited = allow(clientKey(req));
        if (limited) return send(res, 429, { error: limited, more_with_a_key: keys.signupHint() });
      }
      try { const r = await RoutePrompt.route(mcpStore, j); send(res, r.status, r.body); }
      catch (e) { console.error('route-prompt failed:', e.message); send(res, 500, { error: 'Could not route just now.' }); }
    };
    if (req.method === 'GET') {
      // Prompts belong in a POST body: a query string ends up in web server and
      // network logs, which we promise prompts never do.
      if (url.searchParams.has('prompt')) return send(res, 400, { error: 'prompt_in_url', message: 'Send the prompt in a POST body, not the address: addresses are written to web server logs. GET takes only label and the limits.' });
      return go(Object.fromEntries(url.searchParams));
    }
    if (req.method === 'POST') {
      let body = '', over = false;
      req.on('data', c => { body += c; if (body.length > ROUTE_BODY_BYTES) { over = true; send(res, 413, { error: 'Body too large. Send only the first part of the prompt plus in_tokens.' }); req.destroy(); } });
      req.on('end', () => { if (over) return; const j = parseBody(body, res); if (j) go(j).catch(e => fail500(res, e)); });
      return;
    }
    return send(res, 405, { error: 'Use GET or POST' });
  }
  if (url.pathname !== '/api/v1/ask') return send(res, 404, { error: 'not found' });
  const go = async (q) => {
    if (typeof q !== 'string' || !q.trim()) return send(res, 400, { error: 'Send a question as q, for example ?q=best+model+for+coding' });
    if (q.length > Ask.MAX_Q) return send(res, 413, { error: `Questions are limited to ${Ask.MAX_Q} characters.` });
    // With a key: the key's own limits. Without: the shared per-connection limits.
    if (req.headers.authorization) {
      const v = keys.verify(req.headers.authorization);
      if (!v.rec) return sendErr(res, v);
      const over = keys.charge(v.rec);
      if (over) return sendErr(res, over);
    } else {
      const limited = allow(clientKey(req));
      if (limited) return send(res, 429, { error: limited, more_with_a_key: keys.signupHint() });
    }
    try { send(res, 200, await respond(q, getIndex())); }
    catch (e) { console.error('answer failed:', e.message); send(res, 500, { error: 'Could not answer just now.' }); }
    if (state.answers % 20 === 0) saveState();
  };
  if (req.method === 'GET') return go(url.searchParams.get('q'));
  if (req.method === 'POST') return readJson(req, res, j => go(j.q));
  send(res, 405, { error: 'Use GET or POST' });
});

// Slow or stalled clients: nginx buffers requests in front of us, but don't rely
// on it alone. Our bodies are at most 40 KB and answers take milliseconds.
server.headersTimeout = 10000;
server.requestTimeout = 15000;
server.keepAliveTimeout = 5000;

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => console.log(`ask server on 127.0.0.1:${PORT}, index ${INDEX_FILE}, language-model step ${LLM_MODEL && LLM_KEY ? 'on (' + LLM_MODEL + ', cap $' + CAP_USD + '/month)' : 'off'}`));
  process.on('SIGTERM', () => { saveState(); keys.flush(); process.exit(0); });
}

module.exports = { server, allow, checkLlm, restate, respond, LIMITS, keys };
