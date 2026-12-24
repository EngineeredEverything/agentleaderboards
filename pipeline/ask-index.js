// Ask index: one compact file holding everything the "Ask" answer engine may
// say. The engine (js/ask-engine.js) answers ONLY from this file, so every
// sentence it writes can be traced to a field here, and every field here is
// copied from the same build that made the boards (data/leaderboard.json).
//
// Kept small on purpose (~100 KB raw, ~20 KB gzipped) so a browser can load it
// and answer with no server, no model call and no question ever leaving the
// visitor's device.

const standing = require('./standing');

const slug = id => String(id).toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
const r2 = v => (v == null ? null : +(+v).toFixed(4));

function buildAskIndex(data) {
  const routes = data.routes || {};
  const tasks = [];
  const rankByModel = {};
  for (const r of Object.values(routes)) {
    const elo = standing.isElo(r);
    // rank = the model's place on OUR board (1..rows), as the board page shows
    // it. arena_rank = its place on Arena's full board, which also ranks models
    // we don't list, so it can read "#150" on a 37-row board: kept for reference.
    const sorted = (r.models || []).slice().sort((a, b) => (a.capability?.rank_on_board ?? 1e9) - (b.capability?.rank_on_board ?? 1e9));
    const rows = sorted.map((m, i) => {
      const c = m.capability || {};
      (rankByModel[m.id] ||= {})[r.task] = i + 1;
      return {
        id: m.id,
        rank: i + 1,
        arena_rank: c.rank_on_board ?? null,
        score: r2(c.score),
        ci: c.ci_lower != null && c.ci_upper != null ? [r2(c.ci_lower), r2(c.ci_upper)] : null,
        tier: c.tier_vs_leader || null,
        win: elo ? r2(c.win_prob_vs_leader) : null,
        behind: standing.pointsBehind(m, r),
        price: m.price ? m.price.blended_per_mtok : null,
        pareto: !!m.pareto,
      };
    });
    const pick = p => (p ? { id: p.id, why: p.why } : null);
    tasks.push({
      id: r.task,
      label: r.label,
      blurb: r.description,
      kind: elo ? 'elo' : 'agent',
      metric: {
        name: r.capability_metric?.name,
        scale: r.capability_metric?.scale,
        published: r.capability_metric?.published,
        source: r.capability_metric?.source,
        note: r.capability_metric?.note,
      },
      page: `/best-model-for-${r.task}.html`,
      api: `/api/v1/route/${r.task}.json`,
      picks: Object.fromEntries(Object.entries(r.picks || {}).map(([k, v]) => [k, pick(v)])),
      rows,
    });
  }
  const models = (data.models || []).map(m => ({
    id: m.id,
    name: m.name,
    provider: m.provider_name || m.provider,
    page: `/model/${slug(m.id)}.html`,
    in: m.price_input_per_mtok,
    out: m.price_output_per_mtok,
    blended: m.price_blended_per_mtok ?? null,
    ctx: m.context_length,
    tools: !!m.tool_calling,
    reasoning: !!m.reasoning,
    images: (m.input_modalities || []).includes('image'),
    released: m.released,
    price_varies: !!m.price_varies_by_schedule,
    open: m.open_weight === true,
    licence: m.weights?.licence ?? null,
    licence_name: m.weights?.licence_name ?? null,
    non_commercial: m.weights?.non_commercial ?? null,
    weights_url: m.weights?.url ?? null,
  }));
  const frameworks = (data.frameworks || []).map(f => ({
    id: f.id, name: f.name, category: f.category, language: f.language,
    repo: f.repo, homepage: f.homepage,
    stars: f.github?.stars ?? null, pushed_at: f.github?.pushed_at ?? null, license: f.github?.license ?? null,
  }));
  const src = data.sources || {};
  return {
    schema: 'ask-index/1.1',
    rank_note: 'rows[].rank is the place on this site\'s board (1 = top); rows[].arena_rank is the place on Arena\'s full board, which includes models this site does not list.',
    generated_at: data.generated_at,
    data_as_of: {
      capability_published: tasks.map(t => t.metric.published).filter(Boolean).sort().pop() || null,
      prices_retrieved_at: src.openrouter?.retrieved_at || null,
      frameworks_retrieved_at: src.github?.retrieved_at || null,
    },
    sources: Object.fromEntries(Object.entries(src).map(([k, v]) => [k, { label: v.label, url: v.url, retrieved_at: v.retrieved_at }])),
    price_note: 'Blended price per million tokens = (input x 3 + output x 1) / 4, from the OpenRouter catalog.',
    tasks,
    models,
    frameworks,
  };
}

module.exports = { buildAskIndex };
