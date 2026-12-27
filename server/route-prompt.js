// Prompt router: an agent sends its prompt (or just the start of it) and its
// limits, and gets back the task label, the best-value model and two
// alternatives, priced at the latest checked prices.
//
// The "cheap first look" runs here with no model call: the same rules-based
// classifier as the router library (sdk/js/alb-router.mjs), about a
// millisecond per prompt. Labels are the library's labels, which map to the
// site's task boards and to the Gauntlet's categories, so cost per successful
// task slots in once the Gauntlet's paid runs publish it.
//
// Privacy: the prompt is classified in memory and dropped. The app never logs,
// stores or forwards it. GET refuses ?prompt= so prompts never reach web server
// logs (nginx logs request lines). Callers can send only the first part of a long
// prompt plus in_tokens for its full size.
//
// Used by POST /api/v1/route-prompt (server/ask-server.js) and the MCP tool
// route_prompt (server/mcp.js).

'use strict';
const path = require('path');
const { pathToFileURL } = require('url');

const SDK = path.join(__dirname, '..', 'sdk', 'js', 'alb-router.mjs');
const MAX_PROMPT = 8000;          // characters classified; the rest isn't needed to label a request
const BASE = 'https://agentleaderboards.com';
let sdk = null;
const loadSdk = async () => (sdk = sdk || await import(pathToFileURL(SDK).href));

const num = (v, lo, hi) => (v == null || v === '' ? undefined : (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : NaN));
const list = v => (v == null ? undefined : (Array.isArray(v) ? v : String(v).split(',')).map(s => String(s).trim()).filter(Boolean).slice(0, 20));

/** Check and normalise the caller's arguments. Returns { args } or { error }. */
function parseArgs(a) {
  a = a || {};
  const prompt = typeof a.prompt === 'string' ? a.prompt : '';
  if (!prompt.trim() && !a.label) return { error: 'Send prompt (the request text, or its first part), or a label.' };
  const out = {
    prompt: prompt.slice(0, MAX_PROMPT),
    label: a.label ? String(a.label) : undefined,
    maxCostPerCall: num(a.max_cost_per_call, 0, 100),
    maxPricePerMtok: num(a.max_price_per_mtok, 0, 10000),
    minQuality: num(a.min_quality, 0, 1),
    inTokens: num(a.in_tokens, 1, 10_000_000),
    outTokens: num(a.out_tokens, 1, 1_000_000) ?? 800,
    cachedTokens: num(a.cached_tokens, 0, 10_000_000) ?? 0,
    minContext: num(a.min_context, 1, 100_000_000),
    needsTools: a.needs_tools === true || a.needs_tools === 'true',
    needsJson: a.needs_json === true || a.needs_json === 'true',
    modalities: a.needs_vision === true || a.needs_vision === 'true' ? ['image'] : undefined,
    providers: list(a.providers),
    allow: list(a.allow),
    deny: list(a.deny),
    prefer: a.prefer === 'best' ? 'best' : 'cheapest',
  };
  for (const [k, v] of Object.entries(out)) if (Number.isNaN(v)) return { error: `${k.replace(/[A-Z]/g, c => '_' + c.toLowerCase())} is out of range.` };
  if (a.difficulty && ['easy', 'medium', 'hard'].includes(a.difficulty)) out.difficulty = a.difficulty;
  return { args: out };
}

/**
 * route(store, rawArgs) -> { status, body }
 * store: server/mcp.js makeStore() (reads api/v1/route/all.json, freshness.json).
 */
async function route(store, rawArgs) {
  const p = parseArgs(rawArgs);
  if (p.error) return { status: 400, body: { error: 'bad_request', message: p.error } };
  const { LABELS, classify, Router } = await loadSdk();
  const a = p.args;
  // Own keys only: "constructor" or "__proto__" passed a plain lookup and crashed the router (500).
  if (a.label && !Object.prototype.hasOwnProperty.call(LABELS, a.label)) return { status: 400, body: { error: 'bad_request', message: `Unknown label. Use one of: ${Object.keys(LABELS).join(', ')}.` } };

  const intu = a.prompt ? classify(a.prompt) : null;
  const label = a.label || intu.label;
  const difficulty = a.difficulty || (intu ? intu.difficulty : 'medium');
  const inTokens = a.inTokens ?? (intu ? intu.estTokens : 1000);
  const r = new Router({ snapshot: store.all(), fetchImpl: null });
  const c = await r.choose({ ...a, label, difficulty, inTokens });
  const fresh = store.freshness ? store.freshness() : null;
  const priced = id => {
    const m = id && store.all().tasks[c.board]?.models.find(x => x.id === id);
    if (!m) return null;
    const p = m.price;
    const cached = Math.min(a.cachedTokens, inTokens);
    const cost = ((inTokens - cached) * p.input_per_mtok + cached * (p.cache_read_per_mtok ?? p.input_per_mtok) + a.outTokens * p.output_per_mtok) / 1e6;
    return { id: m.id, name: m.name, provider: m.provider, est_cost_per_call_usd: +cost.toFixed(6),
      input_per_mtok: p.input_per_mtok, output_per_mtok: p.output_per_mtok, cache_read_per_mtok: p.cache_read_per_mtok ?? null,
      context_length: m.context_length, tool_calling: !!m.tool_calling, json_mode: !!(m.json_mode || m.structured_outputs),
      rank_on_board: m.capability.rank_on_board, page: `${BASE}/model/${String(m.id).toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '')}.html` };
  };
  const body = {
    label, label_description: LABELS[label][2], board: c.board, board_page: `${BASE}/best-model-for-${c.board}.html`,
    intuition: intu ? { label: intu.label, confidence: intu.confidence, difficulty: intu.difficulty, signals: intu.signals, est_prompt_tokens: intu.estTokens, method: 'rules, no model call' } : null,
    difficulty, min_quality_used: a.minQuality ?? ({ easy: 0.6, medium: 0.9, hard: 1.0 }[difficulty] ?? 0.9),
    pick: priced(c.model), quality_vs_leader: c.quality, tier: c.tier,
    alternatives: c.fallbacks.map(priced).filter(Boolean),
    cost_per_success_usd: null,
    cost_per_success_note: c.evidence?.cost_per_success_note || 'Cost per successful task arrives with the Gauntlet\'s first paid run.',
    reason: c.reason, dropped: c.evidence?.dropped || null,
    tokens_assumed: { input: inTokens, cached: Math.min(a.cachedTokens, inTokens), output: a.outTokens },
    data_as_of: c.snapshot?.generated_at || null, prices_checked_at: fresh?.prices_checked_at || null,
    tip: 'Keep the same model for the rest of a conversation: switching mid-way throws away prompt-cache savings.',
    source: 'agentleaderboards.com',
  };
  if (!c.model) body.pick = null;
  return { status: 200, body };
}

module.exports = { route, parseArgs, MAX_PROMPT };
