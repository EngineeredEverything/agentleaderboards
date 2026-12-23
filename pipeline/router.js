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
  : +(((m.price_input_per_mtok * BLEND_INPUT) + (m.price_output_per_mtok * BLEND_OUTPUT)) / (BLEND_INPUT + BLEND_OUTPUT)).toFixed(3);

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
      },
      context_length: m.context_length,
      tool_calling: m.tool_calling,
      input_modalities: m.input_modalities,
      released: m.released,
    });
  }
  if (entries.length < 3) return null;

  entries.sort((a, b) => b.capability.score - a.capability.score);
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

  // "Capability retained vs the leader" — a scale-free 0-1 number so the picks
  // do not depend on which weakest model happens to be tracked. On Elo boards it
  // is the principled head-to-head win probability; on agent boards (Arena's
  // IPS agent score, an effect vs the average model) it is the score as a share
  // of the leader's, i.e. the share of the leader's edge over the average model. Both are labelled in the payload.
  for (const e of entries) {
    e.capability.retention_vs_leader = isElo
      ? e.capability.win_prob_vs_leader
      : (top.capability.score > 0 ? +(e.capability.score / top.capability.score).toFixed(4) : null);
  }

  // The two board types use different scales, and pretending otherwise would be
  // the kind of invented composite this site exists to avoid. Elo boards report a
  // head-to-head win probability where 0.50 is a DEAD TIE and is the ceiling;
  // agent boards report a share of the leader's edge over the average model.
  const parity = isElo ? 0.5 : 1.0;
  const retentionWord = isElo
    ? 'the probability it beats the board leader in a head-to-head human vote — 0.50 means a dead tie and is the best possible value'
    : "its Arena agent score (an effect relative to the average model, so 0 = average and negative = below average) as a share of the leader's score — 1.0 means parity; only differences between scores are directly comparable";

  const cheapest = [...entries].sort((a, b) => a.price.blended_per_mtok - b.price.blended_per_mtok)[0];
  const cheapestAtLeast = (floor, extra = () => true) => [...entries]
    .filter(e => e.capability.retention_vs_leader != null && e.capability.retention_vs_leader >= floor && extra(e))
    .sort((a, b) => a.price.blended_per_mtok - b.price.blended_per_mtok)[0] || null;

  const savings = (e) => (e && top.price.blended_per_mtok > 0)
    ? Math.round(100 * (1 - e.price.blended_per_mtok / top.price.blended_per_mtok)) : null;
  // Share of parity, so "94% as strong as the leader" reads correctly on both scales.
  const pct = (e) => e && e.capability.retention_vs_leader != null
    ? Math.round((e.capability.retention_vs_leader / parity) * 100) : null;
  const pick = (e, why) => e ? { id: e.id, name: e.name, provider: e.provider, why,
    capability_score: e.capability.score, retention_vs_leader: e.capability.retention_vs_leader,
    strength_vs_leader_pct: pct(e), blended_per_mtok: e.price.blended_per_mtok,
    cheaper_than_leader_pct: savings(e), points_behind_leader: e.capability.points_behind_leader,
    context_length: e.context_length, tool_calling: e.tool_calling } : null;

  // Thresholds are expressed as a fraction of parity so they mean the same thing
  // on both scales: 90% of parity = near-parity, 60% of parity = budget.
  const NEAR = 0.90 * parity, BUDGET = 0.60 * parity;
  const value = cheapestAtLeast(NEAR);
  const budget = cheapestAtLeast(BUDGET);
  const agentReady = cheapestAtLeast(NEAR, e => e.tool_calling) || entries.filter(e => e.tool_calling)[0];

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
      note: 'Human pairwise preference votes. Measures perceived answer quality on this category, not correctness on a fixed test set.',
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
      definition: `For each model this is ${retentionWord}.`,
      parity_value: parity,
      strength_of_parity_note: `strength_vs_leader_pct in the picks below rescales this so 100% = parity with the leader.`,
    },
    picks: {
      best_capability: pick(top, 'Highest measured capability on this board, price ignored.'),
      best_value: pick(value, value && value.id !== top.id
        ? `Near-parity pick: the cheapest model still measuring at least 90% as strong as the leader — about ${savings(value)}% cheaper at ${pct(value)}% of the leader's strength.`
        : 'The capability leader is also the cheapest model at 90% or more of leader strength on this board.'),
      budget: pick(budget, budget && budget.id !== top.id
        ? `Budget pick: the cheapest model still measuring at least 60% as strong as the leader — about ${savings(budget)}% cheaper at ${pct(budget)}% of the leader's strength.`
        : 'No cheaper model reaches 60% of leader strength on this board.'),
      cheapest_tracked: pick(cheapest, `Lowest blended price of any model we track with a score on this board (${pct(cheapest)}% of leader strength). Check that before using it for hard work.`),
      best_for_agents: pick(agentReady, 'Cheapest model with native tool calling (required by agent frameworks) that still measures at least 90% as strong as the leader.'),
    },
    pareto_frontier: entries.filter(e => e.pareto).map(e => e.id),
    models: entries,
  };
}

function build(boards, models, matcher, sources) {
  const tasks = {};
  for (const t of TASKS) {
    const built = buildTask(t, boards, models, matcher, sources);
    if (built) tasks[t.id] = built;
  }
  return tasks;
}

module.exports = { build, TASKS, BLEND_INPUT, BLEND_OUTPUT, blended };
