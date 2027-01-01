// Router builder: turns capability boards + live pricing into per-task
// "which model should I use?" answers.
//
// Honesty rules that shape every choice here:
//  * No invented composite score. Capability is one named, sourced benchmark per
//    task, reported on its own scale, with the exact measured variant attached.
//  * The headline recommendation is the PARETO FRONTIER — models where nothing
//    tracked is both better AND cheaper. That is an objective fact about the
//    data, not a weighting we made up.
//  * The practical picks ("save 97% for 20 Elo") are stated as the tradeoff
//    itself, so a reader can disagree with our threshold and still use the data.

// Blended price convention: 3 input tokens per 1 output token. This is the
// common industry convention (Artificial Analysis and others use 3:1); we state
// it everywhere it is used rather than hiding it inside a score.
const BLEND_INPUT = 3, BLEND_OUTPUT = 1;
// Picks skip a model whose host has announced it stops serving it within this many days.
const RETIRING_DAYS = 30;

const standing = require('./standing');

const TASKS = [
  { id: 'coding', board: 'coding', label: 'Writing & editing code',
    blurb: 'General programming: writing functions, refactoring, explaining code, debugging.' },
  { id: 'agentic', board: 'agent_overall', label: 'Autonomous agent work',
    blurb: 'Multi-step tool-using tasks judged by humans on real agentic sessions — the closest signal to "will this model run my agent well".' },
  { id: 'agent-tool-reliability', board: 'agent_tool_hallucination', label: 'Tool-call reliability',
    blurb: 'How rarely the model hallucinates or misuses tool calls during agent runs. Higher is better.' },
  { id: 'agent-steerability', board: 'agent_steerability', label: 'Following operator instructions',
    blurb: 'How well an agent stays on the rails it was given during a session.' },
  { id: 'agent-recovery', board: 'agent_bash_recovery', label: 'Recovering from shell errors',
    blurb: 'How well the model recovers after a failed terminal command instead of thrashing.' },
  { id: 'reasoning', board: 'hard_prompts', label: 'Hard reasoning',
    blurb: 'Difficult prompts that separate frontier models from mid-tier ones.' },
  { id: 'math', board: 'math', label: 'Mathematics', blurb: 'Quantitative and symbolic problem solving.' },
  { id: 'instruction-following', board: 'instruction_following', label: 'Precise instruction following',
    blurb: 'Doing exactly what was asked, including format and constraint compliance.' },
  { id: 'long-conversation', board: 'multi_turn', label: 'Long multi-turn chat',
    blurb: 'Holding context and coherence across a long back-and-forth.' },
  { id: 'long-input', board: 'longer_query', label: 'Long inputs',
    blurb: 'Handling long prompts well. Pair this with the context-window column.' },
  { id: 'creative-writing', board: 'creative_writing', label: 'Creative writing', blurb: 'Fiction, copy, and stylistic work.' },
  { id: 'general', board: 'overall', label: 'General assistant', blurb: 'Broad everyday use with no single specialism.' },
  { id: 'software-it', board: 'software_it', label: 'Software & IT services', blurb: 'Professional software/IT domain questions.' },
  { id: 'legal', board: 'legal', label: 'Legal & government', blurb: 'Legal-domain prompts. Not legal advice; check outputs.' },
  { id: 'medicine', board: 'medicine', label: 'Medicine & healthcare', blurb: 'Clinical and healthcare prompts. Not medical advice; check outputs.' },
  { id: 'science', board: 'science', label: 'Science', blurb: 'Life, physical and social science prompts.' },
  { id: 'business-finance', board: 'business_finance', label: 'Business & finance', blurb: 'Management, operations and financial prompts.' },
  { id: 'writing', board: 'writing', label: 'Writing & language', blurb: 'Literature, language and professional writing.' },
];

const blended = (m) => (m.price_input_per_mtok == null || m.price_output_per_mtok == null)
  ? null
  : +(((m.price_input_per_mtok * BLEND_INPUT) + (m.price_output_per_mtok * BLEND_OUTPUT)) / (BLEND_INPUT + BLEND_OUTPUT)).toFixed(4);

/** Elo -> probability this model beats `top` in a head-to-head human vote. */
const winProbVs = (score, top) => +(1 / (1 + Math.pow(10, (top - score) / 400))).toFixed(4);

/**
 * Pareto frontier on (capability high, price low). A model is on the frontier
 * when no other tracked model is at least as capable AND strictly cheaper.
 * Free models (price 0) are handled naturally.
 */
function markPareto(entries) {
  for (const e of entries) {
    e.pareto = !entries.some(o =>
      o !== e && o.capability.score >= e.capability.score && o.price.blended_per_mtok < e.price.blended_per_mtok
    );
  }
  return entries;
}

function buildTask(task, boards, models, matcher, sources) {
  const board = boards[task.board];
  if (!board) return null;
  const idx = matcher.indexArenaRows(board.models);

  const entries = [];
  for (const m of models) {
    const hit = matcher.lookup(idx, m.id);
    if (!hit) continue;
    const price = blended(m);
    if (price == null) continue;
    entries.push({
      id: m.id,
      name: m.name,
      provider: m.provider_name,
      capability: {
        score: hit.score,
        scale: board.scale,
        rank_on_board: hit.rank,
        measured_variant: hit.variant,
        match: hit.match_tier === 0 ? 'exact' : hit.match_tier === 1 ? 'version-normalized' : 'effort-variant',
        votes: hit.votes,
        ci_lower: hit.ci_lower,
        ci_upper: hit.ci_upper,
      },
      price: {
        input_per_mtok: m.price_input_per_mtok,
        output_per_mtok: m.price_output_per_mtok,
        blended_per_mtok: price,
        blend: `${BLEND_INPUT}:${BLEND_OUTPUT} input:output`,
        // Added in 1.4: cached-input prices (null when the catalog lists none) and the price date.
        cache_read_per_mtok: m.price_cache_read_per_mtok ?? null,
        cache_write_per_mtok: m.price_cache_write_per_mtok ?? null,
        as_of: sources.openrouter.retrieved_at,
      },
      context_length: m.context_length,
      tool_calling: m.tool_calling,
      // Added in 1.4: declared support only (from the catalog), not a measured success rate.
      json_mode: m.json_mode === true,
      structured_outputs: m.structured_outputs === true,
      input_modalities: m.input_modalities,
      released: m.released,
      // Added in 1.3: weights published (downloadable, self-hostable) and the licence.
      open_weight: m.open_weight === true,
      weights_licence: m.weights?.licence ?? null,
      // Added Dec 2026: the date its host stops serving it (null = none announced); retiring_soon = within 30 days.
      retires_on: m.retires_on ?? null,
    });
  }
  if (entries.length < 3) return null;

  entries.sort((a, b) => b.capability.score - a.capability.score);
  const notOnBoard = notOnBoardRows(board, entries, models, matcher, idx);
  const combined = combineBoard(task, board, entries, models, boards, matcher, sources);
  if (combined) for (const e of entries) e.combined = combined.rows[e.id] || null;
  const top = entries[0];
  const isElo = board.scale === 'elo';

  for (const e of entries) {
    if (isElo) {
      e.capability.win_prob_vs_leader = winProbVs(e.capability.score, top.capability.score);
      e.capability.points_behind_leader = +(top.capability.score - e.capability.score).toFixed(1);
    } else {
      e.capability.points_behind_leader = +(top.capability.score - e.capability.score).toFixed(4);
    }
  }
  markPareto(entries);

  // retention_vs_leader is kept for API compatibility. On Elo boards it is the
  // principled head-to-head win probability. On agent boards (Arena's IPS agent
  // score, an effect vs the average model) it is the score divided by the
  // leader's, i.e. the share of the leader's edge over the average model: not a
  // strength, and it goes negative below average. Nothing on the site ranks or
  // picks by that ratio any more; see pipeline/standing.js for what is shown.
  for (const e of entries) {
    e.capability.retention_vs_leader = isElo
      ? e.capability.win_prob_vs_leader
      : (top.capability.score > 0 ? +(e.capability.score / top.capability.score).toFixed(4) : null);
    e.capability.score_points_behind_leader = standing.pointsBehind(e, board);
    e.capability.tier_vs_leader = standing.tierOf(e, top, isElo);
  }

  // The two board types use different scales, and pretending otherwise would be
  // the kind of invented composite this site exists to avoid. Elo boards report a
  // head-to-head win probability where 0.50 is even odds and is the ceiling;
  // agent boards report a gap in score points (see standing.js).
  const parity = isElo ? 0.5 : 1.0;
  const kind = isElo ? 'elo' : 'agent';
  const rules = standing.RULES[kind];
  const retentionWord = isElo
    ? 'the probability it beats the board leader in a head-to-head human vote — 0.50 means even odds (equal ratings) and is the best possible value'
    : "its Arena agent score divided by the leader's score. The agent score is an effect relative to the average model (0 = average, negative = below average), so this ratio is the share of the leader's edge over the average model, not a strength: it is 1.0 for the leader, 0 for an average model and negative below average. Only differences between scores are directly comparable; use score_points_behind_leader for the gap and tier_vs_leader for whether a model's 95% interval overlaps the leader's";

  // A pick should still work next month: skip models whose host has announced
  // they retire within RETIRING_DAYS. They stay ranked on the board.
  const soon = Date.now() + RETIRING_DAYS * 864e5;
  for (const e of entries) e.retiring_soon = !!(e.retires_on && Date.parse(e.retires_on) <= soon);
  const pickable = entries.filter(e => !e.retiring_soon);
  const cheapest = [...pickable].sort((a, b) => a.price.blended_per_mtok - b.price.blended_per_mtok)[0];
  // Cheapest model at or above a tier. Elo tiers are the long-standing 90% / 60%
  // of parity on the win probability; agent tiers come from the confidence
  // intervals Arena publishes (interval overlaps the leader's / measurably above average).
  const cheapestAtLeast = (floor, extra = () => true) => [...pickable]
    .filter(e => standing.atLeast(e.capability.tier_vs_leader, floor) && extra(e))
    .sort((a, b) => a.price.blended_per_mtok - b.price.blended_per_mtok)[0] || null;

  // A paid model is never "100% cheaper": 99.5% and up reads as 99.
  const savings = (e) => (e && top.price.blended_per_mtok > 0)
    ? Math.min(e.price.blended_per_mtok > 0 ? 99 : 100, Math.round(100 * (1 - e.price.blended_per_mtok / top.price.blended_per_mtok))) : null;
  // retention as a share of parity. Kept in the picks for API compatibility; on
  // agent boards it is the share of the leader's edge, so pages do not show it.
  const pct = (e) => e && e.capability.retention_vs_leader != null
    ? Math.round((e.capability.retention_vs_leader / parity) * 100) : null;
  const pick = (e, why) => e ? { id: e.id, name: e.name, provider: e.provider, why,
    capability_score: e.capability.score, retention_vs_leader: e.capability.retention_vs_leader,
    strength_vs_leader_pct: pct(e), blended_per_mtok: e.price.blended_per_mtok,
    cheaper_than_leader_pct: savings(e), points_behind_leader: e.capability.points_behind_leader,
    score_points_behind_leader: e.capability.score_points_behind_leader,
    win_prob_vs_leader: e.capability.win_prob_vs_leader ?? null,
    tier_vs_leader: e.capability.tier_vs_leader,
    vs_leader: standing.short(e, board, e === top),
    context_length: e.context_length, tool_calling: e.tool_calling, open_weight: e.open_weight } : null;

  const value = cheapestAtLeast('near_parity');
  // Highest-scoring model whose weights are published (entries are sorted by score).
  const openTop = pickable.find(e => e.open_weight) || null;
  const budget = cheapestAtLeast('budget_tier');
  const agentReady = cheapestAtLeast('near_parity', e => e.tool_calling) || pickable.filter(e => e.tool_calling)[0];
  const gap = (e) => standing.phrase(e, board, e === top);
  // How the near-parity rule reads in a pick's "why", by board type.
  const nearWhy = isElo ? `close to the leader (${rules.near_parity})`
    : "with a 95% interval that overlaps the leader's, so this data can't separate it from the leader (overlap is not proof that they are equal)";
  const cheapestWhy = `Lowest blended price of any model we track with a score on this board (${gap(cheapest)}${!isElo && cheapest.capability.score < 0 ? ', and below the average model' : ''}). Check that before using it for hard work.`;

  return {
    task: task.id,
    label: task.label,
    description: task.blurb,
    capability_metric: {
      name: `Arena ${board.board}${board.category !== 'overall' ? ' / ' + board.category : ''}`,
      scale: board.scale === 'elo' ? 'Elo rating (higher is better)' : "Arena agent score (higher is better; 0 = the average model's effect)",
      published: board.published,
      source: sources.lmarena.url,
      license: 'CC-BY-4.0',
      note: isElo
        ? 'Human pairwise preference votes. Measures perceived answer quality on this category, not correctness on a fixed test set.'
        : "Arena Agent Arena: the estimated effect of choosing this model on outcomes in real agent sessions, relative to the average model (inverse-propensity weighting, 95% confidence interval). Not a fixed test set, and not a pairwise Elo rating.",
    },
    price_metric: {
      name: 'Blended price per million tokens',
      formula: `(input x ${BLEND_INPUT} + output x ${BLEND_OUTPUT}) / ${BLEND_INPUT + BLEND_OUTPUT}`,
      source: sources.openrouter.url,
      retrieved_at: sources.openrouter.retrieved_at,
    },
    model_count: entries.length,
    retention: {
      field: 'retention_vs_leader',
      definition: `For each model this is ${retentionWord}. The picks use tiers, published per model as tier_vs_leader: near-parity (best_value, best_for_agents) means ${rules.near_parity}; budget means ${rules.budget_tier}.`,
      parity_value: parity,
      strength_of_parity_note: isElo
        ? 'strength_vs_leader_pct in the picks rescales this so 100% = parity with the leader (it is 2 x the head-to-head win probability; 96 means a 48% win chance, not 96% as good).'
        : "strength_vs_leader_pct in the picks is this ratio x 100: the share of the leader's edge over the average model, not a strength. Kept for compatibility; prefer score_points_behind_leader.",
    },
    standing: {
      kind,
      display: isElo ? 'win_prob_vs_leader' : 'score_points_behind_leader',
      unit: isElo ? 'head-to-head win chance against the leader (0.50 = even odds)' : 'agent score points behind the leader (score x 100)',
      meaning: standing.MEANING[kind],
      tiers: {
        field: 'tier_vs_leader',
        values: standing.TIERS,
        near_parity: rules.near_parity,
        budget_tier: rules.budget_tier,
        labels: standing.LABELS[kind],
        meaning: standing.TIER_MEANING,
      },
      // Distance behind the leader describes today's standings only.
      limits: "Points behind the leader (or win chance against it) describe today's standings only. The leader always reads 0, so this number can't show whether models got better in absolute terms over time, and a rank history is an ordering, not a measure of capability.",
    },
    picks: {
      best_capability: pick(top, `Highest measured capability on this board, price ignored.${top.retiring_soon ? ` Its host retires it on ${top.retires_on}, so the other picks skip it.` : ''}`),
      best_value: pick(value, value && value.id !== top.id
        ? `${isElo ? 'Near-parity' : 'Overlap'} pick: the cheapest model ${nearWhy}. About ${savings(value)}% cheaper than the leader; ${gap(value)}.`
        : `No cheaper model qualifies (${rules.near_parity}), so the leader is also the value pick.`),
      budget: pick(budget, budget && budget.id !== top.id
        ? `Budget pick: the cheapest model in the budget tier or better (budget tier: ${rules.budget_tier}). About ${savings(budget)}% cheaper than the leader; ${gap(budget)}.`
        : `No cheaper model reaches the budget tier (${rules.budget_tier}) on this board.`),
      cheapest_tracked: pick(cheapest, cheapestWhy),
      best_open_weight: openTop ? pick(openTop, openTop.id === top.id
        ? 'The leader itself has open weights.'
        : `Highest-scoring model with open weights (downloadable, self-hostable): #${entries.indexOf(openTop) + 1} on this board, ${gap(openTop)}.`) : null,
      best_for_agents: pick(agentReady, agentReady && standing.atLeast(agentReady.capability.tier_vs_leader, 'near_parity')
        ? `Cheapest model with native tool calling (required by agent frameworks) that is the leader or one ${nearWhy}.`
        : `No model with native tool calling qualifies (${rules.near_parity}), so this is the highest-scoring model with tool calling.`),
    },
    pareto_frontier: entries.filter(e => e.pareto).map(e => e.id),
    // Where every rank comes from, so anyone can check a row against the source.
    provenance: {
      source: 'Arena (formerly LMArena) leaderboard dataset',
      arena_board: board.board,
      arena_category: board.category,
      published: board.published,
      read_at: sources.lmarena.retrieved_at,
      dataset_url: sources.lmarena.url,
      how: 'Each row is the Arena entry named in capability.measured_variant, with its published score, votes and Arena rank (capability.rank_on_board). '
        + 'When Arena lists a model at several effort settings, the row uses the highest-scoring one. A model is on this board only if an API host in the OpenRouter catalog sells it with a price; '
        + 'not_on_board lists the Arena entries scored within this board\'s range that we could not price, and why.',
      arena_entries: board.models.length,
      // Highest-scoring first, capped so the all-boards file stays small; the total says how many there are.
      not_on_board: notOnBoard.slice(0, 40),
      not_on_board_total: notOnBoard.length,
    },
    // Several sources averaged on one scale (pipeline/combine.js). Shown beside
    // the Arena ranking; the board is not re-ordered by it yet.
    combined_method: combined ? combined.method : null,
    models: entries,
  };
}

// Which other sources each board averages in, with weights. Only sources that
// measure the board's skill: Artificial Analysis's general Intelligence Index
// counts half on coding boards until its Coding Index is in the catalog, and
// writing and chat boards have no second source yet.
const AA = (field, weight) => ({ kind: 'aa', field, weight });
const COMBINE = {
  coding: [{ kind: 'arena_board', board: 'webdev', label: 'Arena WebDev', measures: 'human votes on models building working web apps', weight: 1 }, AA('coding_index', 1), AA('intelligence_index', 0.5)],
  'software-it': [AA('coding_index', 1), AA('intelligence_index', 0.5)],
  agentic: [AA('agentic_index', 1)], 'agent-tool-reliability': [AA('agentic_index', 1)], 'agent-steerability': [AA('agentic_index', 1)], 'agent-recovery': [AA('agentic_index', 1)],
  reasoning: [AA('intelligence_index', 1)], math: [AA('intelligence_index', 1)], science: [AA('intelligence_index', 1)],
  general: [AA('intelligence_index', 1)], legal: [AA('intelligence_index', 1)], medicine: [AA('intelligence_index', 1)],
  'business-finance': [AA('intelligence_index', 1)], 'instruction-following': [AA('intelligence_index', 1)], 'long-input': [AA('intelligence_index', 1)],
};
const AA_LABEL = { coding_index: 'Artificial Analysis Coding Index', intelligence_index: 'Artificial Analysis Intelligence Index', agentic_index: 'Artificial Analysis Agentic Index' };
const AA_MEASURES = { coding_index: 'coding benchmarks run by Artificial Analysis', intelligence_index: 'a composite of reasoning, knowledge, maths and coding benchmarks run by Artificial Analysis', agentic_index: 'agentic benchmarks run by Artificial Analysis' };

/**
 * The board's models only (every row keeps its Arena score), with each extra
 * source's values for those models. When a coding index exists for a model the
 * general index is not also counted for it.
 */
function combineBoard(task, board, entries, models, boards, matcher, sources) {
  const plan = COMBINE[task.id];
  if (!plan) return null;
  const { combine } = require('./combine');
  const ids = new Set(entries.map(e => e.id));
  const byId = new Map(models.map(m => [m.id, m]));
  const list = [{ key: 'arena', label: `Arena ${board.board}${board.category !== 'overall' ? ' / ' + board.category.replace(/_/g, ' ') : ''}`, measures: board.scale === 'elo' ? 'human votes between two answers' : 'outcomes in real agent sessions',
    url: sources.lmarena.url, date: board.published, weight: 1, values: Object.fromEntries(entries.map(e => [e.id, e.capability.score])) }];
  const hasCoding = id => byId.get(id)?.artificial_analysis?.coding_index != null;
  for (const src of plan) {
    const values = {};
    if (src.kind === 'aa') {
      for (const id of ids) {
        const v = byId.get(id)?.artificial_analysis?.[src.field];
        if (v == null) continue;
        if (src.field === 'intelligence_index' && plan.some(p => p.field === 'coding_index') && hasCoding(id)) continue;
        values[id] = v;
      }
      list.push({ key: `aa_${src.field}`, label: AA_LABEL[src.field], measures: AA_MEASURES[src.field], url: sources.artificial_analysis?.url || 'https://artificialanalysis.ai/', date: sources.artificial_analysis?.retrieved_at?.slice(0, 10) || null, weight: src.weight, values });
    } else if (src.kind === 'arena_board') {
      const b = boards[src.board];
      if (!b) continue; // not fetched yet
      const bidx = matcher.indexArenaRows(b.models);
      for (const id of ids) { const hit = matcher.lookup(bidx, id); if (hit) values[id] = hit.score; }
      list.push({ key: `arena_${src.board}`, label: src.label, measures: src.measures, url: sources.lmarena.url, date: b.published, weight: src.weight, values });
    }
  }
  return combine(list);
}

/** provider/most-relaxed-name for an Arena row: every effort variant of one model shares it. */
function familyKey(matcher, name, org) {
  const p = matcher.ORG_TO_PROVIDER[String(org || '').toLowerCase()];
  const t = matcher.tiers(name);
  return p && t.length ? `${p}/${t[t.length - 1].key}` : null;
}

/**
 * Arena entries scored at or above this board's lowest row that are not on it,
 * with the reason: no OpenRouter listing, a listing without a price, or an
 * organisation we don't map. Other effort variants of a model that is on the
 * board are not listed (the board shows that model's best variant).
 */
function notOnBoardRows(board, entries, models, matcher, idx) {
  const covered = new Set();
  for (const e of entries) {
    const row = board.models.find(r => r.model_name === e.capability.measured_variant);
    if (row) covered.add(familyKey(matcher, row.model_name, row.organization));
  }
  const unpriced = new Map();
  for (const m of models) {
    if (blended(m) != null) continue;
    const hit = matcher.lookup(idx, m.id);
    if (hit) unpriced.set(familyKey(matcher, hit.model_name, hit.organization), m.id);
  }
  const floor = entries[entries.length - 1].capability.score;
  const out = [], seen = new Set();
  for (const r of [...board.models].sort((a, b) => b.score - a.score)) {
    if (r.score < floor) break;
    const fam = familyKey(matcher, r.model_name, r.organization);
    if (fam && covered.has(fam)) continue;
    const k = fam || r.model_name;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      arena_name: r.model_name, organization: r.organization || null, score: r.score, arena_rank: r.rank ?? null, votes: r.votes ?? null,
      reason: !fam ? 'organization_not_mapped' : unpriced.has(fam) ? 'listed_without_price' : 'not_in_price_catalog',
      catalog_id: unpriced.get(fam) || null,
    });
  }
  return out;
}

function build(boards, models, matcher, sources) {
  const tasks = {};
  for (const t of TASKS) {
    const built = buildTask(t, boards, models, matcher, sources);
    if (built) tasks[t.id] = built;
  }
  return tasks;
}

module.exports = { build, TASKS, BLEND_INPUT, BLEND_OUTPUT, blended, familyKey, notOnBoardRows };
