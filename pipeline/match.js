// Model identity matching between LMArena leaderboard names and OpenRouter
// catalog IDs.
//
// Attaching the wrong capability score to a model is worse than showing no score
// at all, so matching is deliberately conservative:
//
//  1. TIERED normalization — try the exact name first, relax only if it misses.
//     This keeps "qwen3.8-max" (where Max is a product tier) from being treated
//     like an effort suffix, while still matching "gpt-5.6-sol-xhigh" -> "gpt-5.6-sol".
//  2. STAMP CONFLICT rule — vendors like Mistral encode the model generation as a
//     YYMM stamp (mistral-small-2603 vs mistral-small-2506 are different models).
//     If both names carry a stamp and the stamps differ, the match is refused.
//     A stamp on only one side is fine: "deepseek-v4-pro-0813" -> "deepseek-v4-pro".
//  3. LETTER-DIGIT SPACING — Arena writes "Qwen2.5-72B" where the catalog has
//     "qwen-2.5-72b", and "Qwen 3.8 27B" where it has "qwen3.8-27b". Both sides
//     get a hyphen between a letter and the digit after it, so the spacing no
//     longer decides whether two names match. No two models we list differ
//     only in that hyphen.
//  4. DUPLICATE ROWS — Arena sometimes lists one name twice with different
//     scores. dedupeRows keeps the row with the most votes (the better-measured
//     one), and every reader of the snapshot sees only that row.

const ORG_TO_PROVIDER = {
  anthropic: 'anthropic', openai: 'openai', google: 'google', deepseek: 'deepseek',
  moonshot: 'moonshotai', moonshotai: 'moonshotai', zai: 'z-ai', 'z-ai': 'z-ai',
  alibaba: 'qwen', qwen: 'qwen', xai: 'x-ai', 'x-ai': 'x-ai', meta: 'meta-llama',
  mistral: 'mistralai', mistralai: 'mistralai', minimax: 'minimax', tencent: 'tencent',
  nvidia: 'nvidia', microsoft: 'microsoft', cohere: 'cohere', amazon: 'amazon',
  nousresearch: 'nousresearch', bytedance: 'bytedance', baidu: 'baidu',
};

// Reasoning-effort / speed markers. Only stripped at the most relaxed tier,
// because for some vendors these words are part of the product name.
const EFFORT = ['xxhigh', 'xhigh', 'xlow', 'high', 'medium', 'low', 'max', 'thinking', 'nothinking', 'reasoning', 'instant'];
const CONTEXT = ['32k', '64k', '128k', '200k', '256k', '512k', '1m'];
// Release-channel noise that is never part of a model's identity.
const CHANNEL = ['preview', 'beta', 'latest'];

const DATE_STAMP = /(?:^|-)((?:19|20)\d{6}|\d{2}-\d{2}|\d{4})(?=-|$)/g;

const base = (raw) => String(raw).toLowerCase().trim()
  .replace(/\([^)]*\)/g, ' ')
  .replace(/[\s_.]+/g, '-')
  .replace(/([a-z])(\d)/g, '$1-$2')
  .replace(/-+/g, '-').replace(/^-|-$/g, '');

function stripSuffixes(s, list) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const suf of list) {
      if (s.endsWith('-' + suf) && s.length > suf.length + 1) { s = s.slice(0, -(suf.length + 1)); changed = true; }
    }
  }
  return s;
}

/** All date/version stamps in a name, e.g. "mistral-small-2603" -> ["2603"]. */
function stamps(raw) {
  const s = base(raw);
  return [...s.matchAll(DATE_STAMP)].map(m => m[1]);
}

const stripDates = (s) => s.replace(DATE_STAMP, '').replace(/-+/g, '-').replace(/^-|-$/g, '');

/**
 * Normalization tiers, least -> most aggressive. Returns [{tier, key}] with the
 * tier number preserved even when an intermediate tier collapses to the previous
 * one, so match provenance is reported honestly.
 */
function tiers(raw) {
  const t0 = base(raw);
  const t1 = stripDates(stripSuffixes(stripSuffixes(t0, CONTEXT), CHANNEL));
  const t2 = stripSuffixes(t1, EFFORT);
  const out = [{ tier: 0, key: t0 }];
  if (t1 && t1 !== t0) out.push({ tier: 1, key: t1 });
  if (t2 && t2 !== t1 && t2 !== t0) out.push({ tier: 2, key: t2 });
  return out.filter(e => e.key);
}

function normalizeOpenRouterId(id) {
  const [provider, ...rest] = String(id).split('/');
  return { provider, name: rest.join('/') };
}

/**
 * One row per Arena name: where a name appears more than once, keep the row
 * with the most votes (ties: the higher score). Order is otherwise kept.
 */
function dedupeRows(rows) {
  const best = new Map();
  for (const r of rows) {
    const prev = best.get(r.model_name);
    const v = r.votes ?? -1, pv = prev ? (prev.votes ?? -1) : -2;
    if (!prev || v > pv || (v === pv && r.score > prev.score)) best.set(r.model_name, r);
  }
  return rows.filter(r => best.get(r.model_name) === r);
}

/**
 * Index LMArena rows by provider + normalized key at every tier. A more specific
 * (lower-tier) entry always wins; among equals we keep the best score, so effort
 * variants collapse to the model's best published result.
 */
function indexArenaRows(rows) {
  const idx = new Map();
  for (const r of dedupeRows(rows)) {
    const provider = ORG_TO_PROVIDER[String(r.organization || '').toLowerCase()];
    if (!provider) continue;
    const rowStamps = stamps(r.model_name);
    for (const { tier, key } of tiers(r.model_name)) {
      const k = `${provider}/${key}`;
      const prev = idx.get(k);
      if (!prev || tier < prev.tier || (tier === prev.tier && r.score > prev.row.score)) {
        idx.set(k, { tier, stamps: rowStamps, row: { ...r, variant: r.model_name } });
      }
    }
  }
  return idx;
}

/**
 * Look up an OpenRouter model id. Returns the arena row plus `match_tier`
 * (0 = exact name, 2 = matched only after stripping effort markers), or null.
 * Refuses matches where both names carry conflicting generation stamps.
 */
function lookup(idx, openrouterId) {
  const { provider, name } = normalizeOpenRouterId(openrouterId);
  const mine = stamps(name);
  for (const { tier, key } of tiers(name)) {
    const hit = idx.get(`${provider}/${key}`);
    if (!hit) continue;
    if (mine.length && hit.stamps.length && !hit.stamps.some(s => mine.includes(s))) continue; // generation conflict
    return { ...hit.row, match_tier: Math.max(tier, hit.tier) };
  }
  return null;
}

module.exports = { tiers, stamps, dedupeRows, normalizeOpenRouterId, indexArenaRows, lookup, ORG_TO_PROVIDER };
