// Agentleaderboards router for JavaScript (Node 18+, Deno, browsers). Same logic
// and labels as sdk/python/alb_router.py. Runs locally: the only network call
// is a GET of the public ranking snapshot. Your prompt never leaves your code.
//
//   import { Router, classify } from "./alb-router.mjs";
//   const r = new Router();
//   const pick = await r.choose({ prompt, maxCostPerCall: 0.02, minQuality: 0.9 });

export const VERSION = "0.1.0";
export const DEFAULT_BASE = "https://agentleaderboards.com";

export const LABELS = {
  coding: ["coding", "coding", "Write, fix, refactor or explain code"],
  agentic: ["agentic", "agent_tool_use", "Multi-step work with tools, function calls, browsing, shell"],
  math: ["math", "reasoning", "Maths and quantitative problems"],
  reasoning: ["reasoning", "reasoning", "Hard logic, planning, puzzles, analysis"],
  writing: ["writing", null, "Professional writing, editing, translation"],
  creative: ["creative-writing", null, "Fiction, marketing copy, style"],
  long_document: ["long-input", null, "Long inputs: summarise or answer over big documents"],
  extraction: ["instruction-following", "instruction_following", "Pull fields out, classify, follow a strict format"],
  legal: ["legal", null, "Contracts, law and compliance questions"],
  medicine: ["medicine", null, "Health and medical questions"],
  chat: ["general", null, "Everyday questions and conversation"],
};
const DIFFICULTY_MIN_QUALITY = { easy: 0.6, medium: 0.9, hard: 1.0 };

const SIG = [
  ["coding", 3, /```|Traceback \(most recent call last\)|\bat [\w.$]+\([\w.]+:\d+\)|^\s*(def|class|import|from|function|const|let|var|public|#include)\b/im, "code or stack trace", true],
  ["coding", 2, /\b(python|javascript|typescript|rust|golang|java|c\+\+|sql|regex|bug|compile|refactor|unit tests?|pull request|stack ?trace|exception)\b/i, "programming words"],
  ["coding", 1, /\.(py|js|ts|tsx|go|rs|java|rb|php|cs|cpp|sql|sh|yaml|json)\b/i, "file names", true],
  ["agentic", 3, /\b(use (the )?tools?|call (the )?(api|tool|function)|browse|search the web|run (this|the) command|execute|step[- ]by[- ]step plan and do)\b/i, "asks to act"],
  ["math", 3, /\\frac|\\int|\\sum|\$[^$]+\$|\b(prove|integral|derivative|equation|matrix|probability|theorem|solve for)\b/i, "maths notation"],
  ["math", 1, /(\d+\s*[-+*/^=]\s*\d+.*){2,}/, "arithmetic"],
  ["reasoning", 2, /\b(why|trade-?offs?|step by step|reason|logic puzzle|plan|analy[sz]e|compare|pros and cons|which is better)\b/i, "reasoning words"],
  ["writing", 2, /\b(translate|translation|proofread|rewrite|edit (this|my)|email|cover letter|report|summary for)\b/i, "writing task"],
  ["creative", 3, /\b(story|poem|lyrics|novel|fiction|slogan|tagline|ad copy|character|screenplay|joke)\b/i, "creative task"],
  ["extraction", 3, /\b(extract|classify|categori[sz]e|label (each|these)|return (only )?(valid )?json|json schema|fill (in )?the fields|parse (this|these|the following) (into|as))\b/i, "strict format"],
  ["coding", 2, /\b(pytest|jest|npm|pip install|test suite|failing tests?|linter|type errors?)\b/i, "dev tools"],
  ["agentic", 3, /\b(use the \w+ tool|(edit|update|change) the files?|re-?run (it|them|the tests?)|until (it passes|green|the tests pass)|then (write|save|send|post|commit|upload) (it|them|the))\b/i, "multi-step actions"],
  ["extraction", 3, /\b(pull (out )?(the )?[\w ]{0,40}\bfrom (this|the|these)|invoice number|receipts?|fill in the form)\b/i, "pull fields"],
  ["long_document", 3, /\b(\d{2,4}[- ]page|(whole|entire) (book|document|report|transcript)|summari[sz]e (this|the) (book|document|report|transcript|paper|pdf))\b/i, "long document"],
  ["legal", 3, /\b(contracts?|clauses?|lawsuit|statutes?|liabilit(y|ies)|nda|terms of service|legal advice|court|lease agreement)\b/i, "legal words"],
  ["medicine", 3, /\b(symptoms?|diagnos\w*|dosage|medications?|clinical|patients?|side effects?|blood tests?)\b/i, "medical words"],
];
const HARD = /\b(prove|optimi[sz]e|architecture|design a|edge cases|production|security|concurren|race condition|formal|rigorous|from scratch)\b/i;
const EASY = /^(hi|hello|thanks|what is|what's|who is|define|translate this word)\b/i;

/** Label a request with no model call (rules only, about a millisecond). */
export function classify(prompt = "", { tools = null, system = "" } = {}) {
  const text = system ? `${system}\n${prompt}` : prompt || "";
  const estTokens = Math.max(1, Math.floor(text.length / 4));
  const scores = Object.fromEntries(Object.keys(LABELS).map((k) => [k, 0]));
  const signals = [];
  if (tools && tools.length) { scores.agentic += 4; signals.push("tool schemas attached"); }
  for (const [label, w, rx, name] of SIG) {
    if (rx.test(text)) { scores[label] += w; signals.push(name); }
  }
  if (estTokens > 8000) { scores.long_document += 5; signals.push(`long input (~${estTokens} tokens)`); }
  const best = Object.keys(scores).reduce((a, b) => (scores[b] > scores[a] ? b : a));
  const total = Object.values(scores).reduce((a, b) => a + b, 0);
  let label = "chat", confidence = 0.5;
  if (total > 0) {
    confidence = Math.min(0.95, (scores[best] / total) * Math.min(1, scores[best] / 3));
    label = confidence >= 0.6 || scores[best] >= 3 ? best : "chat";
  }
  const hard = HARD.test(text) || estTokens > 4000 || (label === "agentic" && estTokens > 1500);
  // Short prompts are only "easy" for light labels: a one-line "fix this bug" can still need a strong model.
  const easy = ["chat", "extraction", "writing"].includes(label) &&
    ((estTokens < 60 && !HARD.test(text)) || EASY.test(text.trim()));
  return { label, difficulty: hard ? "hard" : easy ? "easy" : "medium", confidence: +confidence.toFixed(2), signals, estTokens };
}

const isElo = (board) => String(board?.capability_metric?.scale || "").toLowerCase().startsWith("elo");

/** Quality against the board leader, the site's way (see the Python module's docstring). */
export function quality(m, board, leader) {
  const c = m.capability;
  if (m.id === leader.id) return [1, "leader"];
  if (isElo(board)) {
    const w = c.win_prob_vs_leader;
    if (w == null) return [0, "below"];
    return [Math.min(1, +(2 * w).toFixed(3)), w >= 0.45 ? "near_parity" : w >= 0.3 ? "budget_tier" : "below"];
  }
  const lc = leader.capability;
  if (c.ci_upper != null && lc.ci_lower != null && c.ci_upper >= lc.ci_lower) return [0.9, "near_parity"];
  if (c.ci_lower != null && c.ci_lower > 0) return [0.6, "budget_tier"];
  return [0, "below"];
}

/** True when the rankings are over two days old (the site rebuilds daily, prices every 15 minutes). */
export function staleSnapshot(snap, now = Date.now()) {
  const t = Date.parse(snap && snap.generated_at);
  return Number.isFinite(t) ? now - t > 48 * 3600e3 : true;
}

export class Router {
  constructor({ baseUrl = DEFAULT_BASE, snapshot = null, fetchImpl = globalThis.fetch, maxAgeMs = 6 * 3600e3 } = {}) {
    this.base = baseUrl.replace(/\/$/, "");
    this._snap = snapshot; // pass a parsed all.json to work offline
    this._fetch = fetchImpl;
    this._maxAge = maxAgeMs;
    this._at = snapshot ? Date.now() : 0;
    this._etag = null;
    this._sessions = new Map();
  }

  async snapshot() {
    if (this._snap && Date.now() - this._at < this._maxAge) return this._snap;
    if (!this._fetch) throw new Error("no fetch available; pass { snapshot }");
    const headers = { "User-Agent": `alb-router-js/${VERSION}` };
    if (this._etag) headers["If-None-Match"] = this._etag;
    try {
      const res = await this._fetch(`${this.base}/api/v1/route/all.json`, { headers });
      if (res.status === 304 && this._snap) { this._at = Date.now(); return this._snap; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this._snap = await res.json();
      this._etag = res.headers.get("ETag");
      this._at = Date.now();
      return this._snap;
    } catch (e) {
      if (this._snap) return this._snap; // stale beats nothing; generated_at says how stale
      throw e;
    }
  }

  /**
   * Best model for a label under your limits.
   * opts: prompt | label, difficulty, maxCostPerCall, maxPricePerMtok, minQuality, inTokens, outTokens,
   *       needsTools, minContext, modalities, allow, deny, providers, prefer ("cheapest"|"best"), session, tools,
   *       cachedTokens (priced at the cached rate where listed), needsJson
   */
  async choose(opts = {}) {
    const { session } = opts;
    if (session && this._sessions.has(session)) return this._sessions.get(session);
    let { label, difficulty, minQuality, inTokens, outTokens = 800, needsTools = false } = opts;
    let intuition = null;
    if (!label) {
      intuition = classify(opts.prompt || "", { tools: opts.tools });
      label = intuition.label;
      difficulty = difficulty || intuition.difficulty;
      needsTools = needsTools || !!(opts.tools && opts.tools.length);
    }
    if (!Object.prototype.hasOwnProperty.call(LABELS, label)) throw new Error(`unknown label ${label}; use one of ${Object.keys(LABELS).join(", ")}`);
    // A limit that isn't a real number would silently switch that limit off
    // (NaN compares false), and negative tokens make costs negative.
    for (const [k, v] of Object.entries({ maxCostPerCall: opts.maxCostPerCall, maxPricePerMtok: opts.maxPricePerMtok, minQuality, inTokens, outTokens, cachedTokens: opts.cachedTokens, minContext: opts.minContext })) {
      if (v != null && !(typeof v === "number" && Number.isFinite(v) && v >= 0)) throw new Error(`${k} must be a number of 0 or more`);
    }
    if (minQuality == null) minQuality = DIFFICULTY_MIN_QUALITY[difficulty || "medium"] ?? 0.9;
    if (inTokens == null) inTokens = intuition ? intuition.estTokens : opts.prompt ? Math.max(1, Math.floor(opts.prompt.length / 4)) : 1000;
    const snap = await this.snapshot();
    const [boardId, gauntletCat] = LABELS[label];
    const board = snap.tasks[boardId];
    if (!board) throw new Error(`snapshot has no board ${boardId}`);
    const leader = board.models.reduce((a, b) => (b.capability.rank_on_board < a.capability.rank_on_board ? b : a));
    const rows = [], dropped = {};
    const drop = (w) => (dropped[w] = (dropped[w] || 0) + 1);
    const prov = opts.providers && new Set(opts.providers.map((p) => p.toLowerCase()));
    for (const m of board.models) {
      const p = m.price;
      const cached = Math.min(Math.max(opts.cachedTokens || 0, 0), inTokens);
      const cacheRate = p.cache_read_per_mtok ?? p.input_per_mtok;
      const cost = ((inTokens - cached) * p.input_per_mtok + cached * cacheRate + outTokens * p.output_per_mtok) / 1e6;
      const [q, tier] = quality(m, board, leader);
      if (opts.allow && !opts.allow.includes(m.id)) { drop("not in allow list"); continue; }
      if (opts.deny && opts.deny.includes(m.id)) { drop("deny list"); continue; }
      if (prov && !prov.has((m.provider || "").toLowerCase())) { drop("provider"); continue; }
      if (needsTools && !m.tool_calling) { drop("no tool calling"); continue; }
      if (opts.needsJson && !(m.json_mode || m.structured_outputs)) { drop("no JSON mode"); continue; }
      const ctxNeed = opts.minContext ?? inTokens + outTokens;
      if ((m.context_length || 0) < ctxNeed) { drop("context too short"); continue; }
      if (opts.modalities && !opts.modalities.every((x) => (m.input_modalities || []).includes(x))) { drop("modality"); continue; }
      if (opts.maxPricePerMtok != null && p.blended_per_mtok > opts.maxPricePerMtok) { drop("over price limit"); continue; }
      if (opts.maxCostPerCall != null && cost > opts.maxCostPerCall) { drop("over cost limit"); continue; }
      if (q + 1e-9 < minQuality) { drop("below quality floor"); continue; }
      rows.push({ m, q, tier, cost });
    }
    const snapshotInfo = { generated_at: snap.generated_at, stale: staleSnapshot(snap), board_generated_at: board.generated_at,
      capability_metric: board.capability_metric?.name, price_source: board.price_metric?.source };
    if (!rows.length) {
      return { model: null, fallbacks: [], label, board: boardId, quality: null, tier: null, est_cost_per_call: null,
        cost_per_success: null, price: null, reason: `No model on the ${boardId} board meets these limits. Relax max cost or min quality.`,
        evidence: { dropped, intuition }, snapshot: snapshotInfo };
    }
    const best = opts.prefer === "best";
    rows.sort((a, b) => best
      ? b.q - a.q || a.cost - b.cost || a.m.capability.rank_on_board - b.m.capability.rank_on_board
      : a.cost - b.cost || b.q - a.q || a.m.capability.rank_on_board - b.m.capability.rank_on_board);
    const top = rows[0];
    const fallbacks = [], seen = new Set([top.m.provider]);
    for (const r of rows.slice(1)) { if (!seen.has(r.m.provider)) { fallbacks.push(r.m.id); seen.add(r.m.provider); } if (fallbacks.length === 2) break; }
    for (const r of rows.slice(1)) { if (fallbacks.length === 2) break; if (!fallbacks.includes(r.m.id)) fallbacks.push(r.m.id); }
    const choice = {
      model: top.m.id, fallbacks, label, board: boardId, quality: top.q, tier: top.tier,
      est_cost_per_call: +top.cost.toFixed(6), cost_per_success: null, price: top.m.price,
      reason: `${best ? "Strongest" : "Cheapest"} of ${rows.length} models on the '${board.label || boardId}' board that meet your limits: quality ${Math.round(top.q * 100)}% of the leader (${top.tier.replace("_", " ")}), about $${top.cost.toFixed(4)} for ${inTokens} in / ${outTokens} out tokens.`,
      evidence: { rank_on_board: top.m.capability.rank_on_board, score: top.m.capability.score,
        ci: [top.m.capability.ci_lower ?? null, top.m.capability.ci_upper ?? null], measured_variant: top.m.capability.measured_variant,
        leader: leader.id, candidates: rows.length, dropped, intuition,
        cost_per_success_note: gauntletCat ? "Cost per successful task arrives with the Gauntlet's first paid run (January 2027)."
          : "No Gauntlet tasks for this label yet, so cost per successful task stays unknown." },
      snapshot: snapshotInfo,
    };
    if (session) this._sessions.set(session, choice);
    return choice;
  }

  /** Ordered `models` array for OpenRouter's fallback routing. */
  async openrouterModels(label, n = 3, limits = {}) {
    const c = await this.choose({ ...limits, label });
    return [c.model, ...c.fallbacks].filter(Boolean).slice(0, n);
  }
}
