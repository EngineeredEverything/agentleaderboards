// Machine surfaces for agents and data users, beyond the JSON endpoints that
// build.js already writes:
//
//   /api/v1/openapi.json          OpenAPI 3.1 description of every static endpoint
//   /api/v1/models.csv            the model table as CSV (spreadsheets, pandas, R)
//   /api/v1/route/<task>.csv      one ranked board per task as CSV
//   /api/v1/status.json           freshness of every source, with its evidence class
//
// Pure generation from the canonical data object. No network calls.

const SITE = 'https://agentleaderboards.com';
const SCHEMA_VERSION = '1.2'; // 1.2: adds score_points_behind_leader, tier_vs_leader, standing

// ---------- CSV ----------

function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csv = (header, rows) => [header, ...rows].map(r => r.map(csvCell).join(',')).join('\n') + '\n';

function modelsCsv(d) {
  const header = ['id', 'name', 'provider', 'released', 'context_length', 'price_input_per_mtok', 'price_output_per_mtok',
    'price_blended_per_mtok', 'price_varies_by_schedule', 'tool_calling', 'reasoning', 'open_weight', 'weights_licence', 'weights_url',
    'arena_general_score', 'arena_general_rank', 'arena_coding_score', 'arena_coding_rank', 'arena_agent_score', 'arena_agent_rank',
    'aa_intelligence_index', 'aa_coding_index', 'aa_agentic_index', 'pricing_retrieved_at', 'generated_at',
    // Added after generated_at so earlier column positions do not move.
    'weights_non_commercial'];
  const rows = d.models.map(m => {
    const c = m.capability || {}, aa = m.artificial_analysis || {};
    return [m.id, m.name, m.provider_name, m.released, m.context_length, m.price_input_per_mtok, m.price_output_per_mtok,
      m.price_blended_per_mtok, m.price_varies_by_schedule, m.tool_calling, m.reasoning, m.open_weight === true, m.weights?.licence ?? null, m.weights?.url ?? null,
      c.general?.score, c.general?.rank, c.coding?.score, c.coding?.rank, c.agentic?.score, c.agentic?.rank,
      aa.intelligence_index, aa.coding_index, aa.agentic_index, d.sources.openrouter.retrieved_at, d.generated_at,
      m.weights?.non_commercial === true];
  });
  return csv(header, rows);
}

function routeCsv(d, r) {
  const header = ['rank', 'id', 'name', 'provider', 'score', 'scale', 'ci_lower', 'ci_upper', 'votes', 'strength_vs_leader_pct',
    'price_blended_per_mtok', 'context_length', 'tool_calling', 'pareto', 'measured_variant', 'board', 'board_published', 'generated_at',
    // Added in 1.2, at the end so column positions do not move. On agent boards
    // strength_vs_leader_pct is the share of the leader's edge over the average
    // model, not a strength; these say what the site shows instead.
    'score_points_behind_leader', 'win_prob_vs_leader', 'tier_vs_leader'];
  const parity = r.retention?.parity_value || 1;
  const rows = r.models.map((m, i) => [i + 1, m.id, m.name, m.provider, m.capability.score, m.capability.scale,
    m.capability.ci_lower, m.capability.ci_upper, m.capability.votes,
    Math.round((m.capability.retention_vs_leader / parity) * 100), m.price?.blended_per_mtok, m.context_length,
    m.tool_calling, !!m.pareto, m.capability.measured_variant, r.capability_metric.name, r.capability_metric.published, d.generated_at,
    m.capability.score_points_behind_leader, m.capability.win_prob_vs_leader ?? null, m.capability.tier_vs_leader]);
  return csv(header, rows);
}

// ---------- OpenAPI ----------

function openapi(d) {
  const tasks = Object.keys(d.routes || {});
  const json = (desc, schema) => ({ description: desc, content: { 'application/json': { schema } } });
  const csvResp = desc => ({ description: desc, content: { 'text/csv': { schema: { type: 'string' } } } });
  const get = (summary, description, resp, extra = {}) => ({ get: { summary, description, responses: { 200: resp }, ...extra } });
  const taskParam = { name: 'task', in: 'path', required: true, description: 'Task id. See /api/v1/route/index.json.', schema: { type: 'string', enum: tasks } };
  const ref = n => ({ $ref: `#/components/schemas/${n}` });

  return {
    openapi: '3.1.0',
    info: {
      title: 'AgentLeaderboards API',
      version: SCHEMA_VERSION,
      summary: 'Daily, source-linked rankings of AI models and agent frameworks, and per-task model routing by capability and price.',
      description: 'Every endpoint is a static file regenerated once a day. No key, no rate limit, CORS open. Every payload carries generated_at and per-source retrieved_at. Missing values are null, never estimated. Free to use with a visible link to https://agentleaderboards.com; capability data derives from the Arena leaderboard dataset (CC-BY-4.0).',
      contact: { name: 'AgentLeaderboards', url: SITE, email: 'hi@agentleaderboards.com' },
      license: { name: 'Free with attribution', url: `${SITE}/api.html` },
    },
    servers: [{ url: SITE }],
    externalDocs: { description: 'Methodology', url: `${SITE}/methodology.html` },
    paths: {
      '/api/v1/index.json': get('API index', 'Lists every endpoint.', json('Index', { type: 'object' })),
      '/api/v1/leaderboard.json': get('Everything', 'Models, frameworks, SWE-bench boards, routing tables, sources and counts in one file.', json('Full leaderboard', ref('Leaderboard'))),
      '/api/v1/models.json': get('Models', 'Every tracked AI model, open-weight and API-only, with live pricing, context, modalities, tool calling, open_weight and licence, and capability scores.',
        json('Models', { type: 'object', properties: { generated_at: { type: 'string', format: 'date-time' }, source: ref('Source'), models: { type: 'array', items: ref('Model') } } })),
      '/api/v1/status.json': get('Data freshness', 'When each source was last fetched, whether it is stale, and its evidence class: independently verified, third-party measured or vendor reported.', json('Status', { type: 'object' })),
      '/api/v1/models.csv': get('Models as CSV', 'The same model table as CSV, one row per model.', csvResp('CSV with a header row')),
      '/api/v1/agent-results.json': get('Agent leaderboard', 'AI agents (tool + model + effort) on public agent benchmarks. Each board ranks on its own; never average scores across boards. cost_per_solve_usd = cost_usd / solved.', json('Agent boards', { type: 'object', properties: { generated_at: { type: 'string', format: 'date-time' }, format: { type: 'string' }, boards: { type: 'object', description: 'Keyed by board id: version, newest_result, status, picks and results' }, agents: { type: 'array', items: { type: 'object' } } } })),
      '/api/v1/schema/agent-result.json': get('Agent result schema', 'JSON Schema (2020-12) of one entry in boards[].results[].', json('JSON Schema', { type: 'object' })),
      '/api/v1/frameworks.json': get('Agent frameworks', 'Agent frameworks with GitHub adoption metrics. Stars measure adoption, not task success.', json('Frameworks', { type: 'object' })),
      '/api/v1/swebench.json': get('SWE-bench extracts', 'Top entries of the SWE-bench Verified, Lite, Multilingual and bash-only boards, with how stale each board is.', json('SWE-bench', { type: 'object' })),
      '/api/v1/usage.json': get('Usage rankings', 'Which models people route to most per category on OpenRouter: popularity, not capability.', json('Usage', { type: 'object' })),
      '/api/v1/events.json': get('Model events', 'New models, dropped models and price changes (USD per million tokens) as first seen by the 15-minute catalog check, newest first. Also as an Atom feed at /feed.xml and a JSON Feed at /feed.json.', json('Events', { type: 'object' })),
      '/api/v1/changes.json': get('What moved', 'New leaders, big climbers, new and dropped models, price changes and star growth over 7 and 30 days.', json('Changes', { type: 'object' })),
      '/api/v1/badges.json': get('Rank badges', 'Catalog of rank badge SVGs for READMEs and model cards.', json('Badges', { type: 'object' })),
      '/api/v1/route/index.json': get('Routing tasks', 'Every task board with what it measures and its current picks.', json('Task index', { type: 'object' })),
      '/api/v1/route/all.json': get('All routing tables', 'Every task board in one fetch.', json('All tasks', { type: 'object' })),
      '/api/v1/route/{task}.json': {
        parameters: [taskParam],
        ...get('One routing table', 'Ranked models for one task: capability score with confidence interval, blended price, context, tool calling, Pareto frontier, and ready-made picks.', json('Route', ref('Route'))),
      },
      '/api/v1/route/{task}.csv': {
        parameters: [taskParam],
        ...get('One routing table as CSV', 'The same ranked board as CSV.', csvResp('CSV with a header row')),
      },
    },
    components: {
      schemas: {
        Source: { type: 'object', properties: { label: { type: 'string' }, url: { type: 'string', format: 'uri' }, retrieved_at: { type: 'string', format: 'date-time' } } },
        Model: {
          type: 'object', required: ['id', 'name', 'provider'],
          properties: {
            id: { type: 'string', description: 'OpenRouter model id, e.g. provider/model' },
            name: { type: 'string' }, provider: { type: 'string' }, provider_name: { type: 'string' },
            released: { type: 'string', format: 'date' }, context_length: { type: ['integer', 'null'] },
            input_modalities: { type: 'array', items: { type: 'string' } },
            price_input_per_mtok: { type: ['number', 'null'], description: 'USD per million input tokens, 4 decimals; null when the host lists no per-token price (it varies, or is billed per request)' },
            price_output_per_mtok: { type: ['number', 'null'], description: 'USD per million output tokens' },
            price_blended_per_mtok: { type: ['number', 'null'], description: '(input x 3 + output x 1) / 4, USD per million tokens' },
            price_basis: { type: 'string', description: "'list' (the catalog price) or 'weekly_average_of_time_schedule' (peak/off-peak models: the price averaged over a week; schedule in price_schedule)" },
            price_range: { type: ['object', 'null'], description: 'Open-weight models sold by 2+ hosts: hosts, hosts_in_range (8-bit or better when 2+ such hosts exist), min/median/max blended USD per 1M tokens, the cheapest host, and cheaper_low_precision (a 4-bit-or-lower host that undercuts the range). The price fields above are the catalog default host.' },
            price_varies_by_schedule: { type: 'boolean' }, tool_calling: { type: 'boolean' }, reasoning: { type: 'boolean' },
            retires_on: { type: ['string', 'null'], format: 'date', description: 'The date its host says it stops serving this model (from the OpenRouter catalog); null when none is announced. Routing picks skip models retiring within 30 days.' },
            open_weight: { type: 'boolean', description: 'Weights are published (per the OpenRouter catalog) and can be self-hosted' },
            weights: { type: ['object', 'null'], description: 'Open-weight models only', properties: {
              hf_id: { type: 'string' }, url: { type: 'string', format: 'uri' },
              licence: { type: ['string', 'null'], description: 'From the Hugging Face model card; null if not read yet' },
              licence_name: { type: ['string', 'null'], description: 'Readable name for licence ("other" = the maker\'s own licence)' },
              non_commercial: { type: ['boolean', 'null'], description: 'true when the licence id says non-commercial; null means read the licence, not that commercial use is allowed' },
              gated: { type: ['boolean', 'null'] }, licence_source: { type: ['string', 'null'] } } },
            capability: { type: ['object', 'null'], description: 'Arena scores keyed by board (general, coding, agentic); null where the model has no published score' },
            artificial_analysis: { type: ['object', 'null'] },
          },
        },
        RouteModel: {
          type: 'object',
          properties: {
            id: { type: 'string' }, name: { type: 'string' }, provider: { type: 'string' },
            capability: { type: 'object', properties: {
              score: { type: 'number' }, scale: { type: 'string' }, rank_on_board: { type: 'integer' },
              ci_lower: { type: ['number', 'null'] }, ci_upper: { type: ['number', 'null'] }, votes: { type: ['integer', 'null'] },
              measured_variant: { type: 'string', description: 'The exact published entry the score came from' },
              points_behind_leader: { type: 'number', description: "Leader's score minus this model's, in the board's raw units (Elo points, or raw Arena agent score)" },
              score_points_behind_leader: { type: ['number', 'null'], description: 'Gap to the leader as displayed: Elo points on Elo boards; Arena agent score x 100 on agent boards. Comparable only within one board.' },
              win_prob_vs_leader: { type: 'number', description: 'Elo boards only: probability of beating the leader in a head-to-head vote (0.50 = even odds)' },
              tier_vs_leader: { type: 'string', enum: ['leader', 'near_parity', 'budget_tier', 'below'], description: "Tier used by the picks. Elo: near_parity = win chance >= 0.45, budget_tier >= 0.30. Agent: near_parity = 95% CI overlaps the leader's (this data can't separate the two; overlap is not proof they are equal); budget_tier = lower CI bound above 0 (measurably better than the average model). Values are kept for compatibility; standing.tiers.labels gives a plain label for each. See the route's standing object." },
              retention_vs_leader: { type: ['number', 'null'], description: "Elo boards: win_prob_vs_leader. Agent boards: score / leader's score, i.e. the share of the leader's edge over the average model (1 = leader, 0 = average, negative below average); not a strength. Kept for compatibility." } } },
            price: { type: 'object', properties: { input_per_mtok: { type: 'number' }, output_per_mtok: { type: 'number' }, blended_per_mtok: { type: 'number' } } },
            context_length: { type: ['integer', 'null'] }, tool_calling: { type: 'boolean' }, pareto: { type: 'boolean' },
          },
        },
        Route: {
          type: 'object',
          properties: {
            generated_at: { type: 'string', format: 'date-time' }, task: { type: 'string' }, label: { type: 'string' }, description: { type: 'string' },
            capability_metric: { type: 'object' },
            retention: { type: 'object', description: 'Definition of retention_vs_leader and strength_vs_leader_pct on this board' },
            standing: { type: 'object', description: "How the gap to the leader is stated on this board: kind (elo or agent), display field, unit, meaning, the tier rules the picks use (tiers: rules, plain labels and meaning), and limits (the gap describes today's standings only, not progress over time)" },
            picks: { type: 'object', description: "best_capability, best_value, budget, cheapest_tracked, best_for_agents. Each carries strength_vs_leader_pct (retention_vs_leader as a share of parity; on agent boards the share of the leader's edge over the average model, not a strength), score_points_behind_leader, win_prob_vs_leader, tier_vs_leader and vs_leader (the display string, e.g. '−5.3 pts' or '48% win')" },
            pareto_frontier: { type: 'array', items: { type: 'string' } }, models: { type: 'array', items: ref('RouteModel') },
          },
        },
        Leaderboard: { type: 'object', properties: {
          generated_at: { type: 'string', format: 'date-time' }, sources: { type: 'object' }, counts: { type: 'object' },
          models: { type: 'array', items: ref('Model') }, frameworks: { type: 'array' }, swebench: { type: 'object' }, routes: { type: 'object' } } },
      },
    },
  };
}

// ---------- status ----------

// Three evidence classes, so a reader always knows who measured a number.
// Nothing on the site is independently_verified until our own gauntlet runs.
const EVIDENCE = {
  independently_verified: 'Tested or reproduced by AgentLeaderboards itself',
  third_party_measured: 'Measured by a named outside source, which we fetch and link',
  vendor_reported: 'Stated by the model maker, agent maker or seller, not measured by anyone else',
};
const SOURCE_EVIDENCE = {
  openrouter: { class: 'vendor_reported', what: 'Prices, context windows and features as providers list them' },
  lmarena: { class: 'third_party_measured', what: 'Capability scores from human pairwise votes' },
  artificial_analysis: { class: 'third_party_measured', what: 'Benchmark-based capability indices' },
  swebench: { class: 'mixed', what: 'Entries marked checked were re-run by the maintainers (third_party_measured); the rest are submitter-reported (vendor_reported)' },
  terminal_bench: { class: 'third_party_measured', what: 'Share of terminal tasks agents solve, and what each run cost' },
  tau_bench: { class: 'mixed', what: 'Reference entries are run by Sierra, the benchmark\'s maker (third_party_measured); custom systems are submitted by their makers (vendor_reported)' },
  open_agent: { class: 'third_party_measured', what: 'The same models run inside several agents on six task sets' },
  github: { class: 'third_party_measured', what: 'Stars, forks and last push: adoption, not task success' },
  or_categories: { class: 'third_party_measured', what: 'Usage share per category: popularity, not capability' },
};

function status(d) {
  const now = Date.parse(d.generated_at);
  const sources = Object.fromEntries(Object.entries(d.sources).map(([k, s]) => {
    const age = s.retrieved_at ? Math.round((now - Date.parse(s.retrieved_at)) / 36e5) : null;
    return [k, {
      label: s.label, url: s.url, retrieved_at: s.retrieved_at ?? null, age_hours: age,
      stale: age == null ? null : age > 48,
      evidence_class: SOURCE_EVIDENCE[k]?.class ?? null, measures: SOURCE_EVIDENCE[k]?.what ?? null,
      ...(s.board_last_updated ? { board_last_updated: s.board_last_updated, board_stale_days: s.board_stale_days } : {}),
    }];
  }));
  return {
    generated_at: d.generated_at, schema_version: SCHEMA_VERSION, update_frequency: 'daily',
    healthy: Object.values(sources).every(s => s.stale !== true),
    counts: d.counts, evidence_classes: EVIDENCE, sources,
    note: 'stale means the source was last fetched more than 48 hours before this build. A source can be freshly fetched and still describe old results: see board_last_updated where present.',
  };
}

/** Writes the machine surfaces; returns their paths for the API index. */
function buildMachine(d, write) {
  write('api/v1/openapi.json', JSON.stringify(require('./keys-pages').openapiPatch(openapi(d)), null, 2));
  write('api/v1/status.json', JSON.stringify(status(d), null, 2));
  write('api/v1/models.csv', modelsCsv(d));
  for (const r of Object.values(d.routes || {})) write(`api/v1/route/${r.task}.csv`, routeCsv(d, r));
}

module.exports = { buildMachine, SCHEMA_VERSION, EVIDENCE };
