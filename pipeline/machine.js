// Machine surfaces for agents and data users, beyond the JSON endpoints that
// build.js already writes:
//
//   /api/v1/openapi.json          OpenAPI 3.1 description of every static endpoint
//   /api/v1/models.csv            the model table as CSV (spreadsheets, pandas, R)
//   /api/v1/route/<task>.csv      one ranked board per task as CSV
//
// Pure generation from the canonical data object. No network calls.

const SITE = 'https://agentleaderboards.com';
const SCHEMA_VERSION = '1.1';

// ---------- CSV ----------

function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csv = (header, rows) => [header, ...rows].map(r => r.map(csvCell).join(',')).join('\n') + '\n';

function modelsCsv(d) {
  const header = ['id', 'name', 'provider', 'released', 'context_length', 'price_input_per_mtok', 'price_output_per_mtok',
    'price_blended_per_mtok', 'price_varies_by_schedule', 'tool_calling', 'reasoning',
    'arena_general_score', 'arena_general_rank', 'arena_coding_score', 'arena_coding_rank', 'arena_agent_score', 'arena_agent_rank',
    'aa_intelligence_index', 'aa_coding_index', 'aa_agentic_index', 'pricing_retrieved_at', 'generated_at'];
  const rows = d.models.map(m => {
    const c = m.capability || {}, aa = m.artificial_analysis || {};
    return [m.id, m.name, m.provider_name, m.released, m.context_length, m.price_input_per_mtok, m.price_output_per_mtok,
      m.price_blended_per_mtok, m.price_varies_by_schedule, m.tool_calling, m.reasoning,
      c.general?.score, c.general?.rank, c.coding?.score, c.coding?.rank, c.agentic?.score, c.agentic?.rank,
      aa.intelligence_index, aa.coding_index, aa.agentic_index, d.sources.openrouter.retrieved_at, d.generated_at];
  });
  return csv(header, rows);
}

function routeCsv(d, r) {
  const header = ['rank', 'id', 'name', 'provider', 'score', 'scale', 'ci_lower', 'ci_upper', 'votes', 'strength_vs_leader_pct',
    'price_blended_per_mtok', 'context_length', 'tool_calling', 'pareto', 'measured_variant', 'board', 'board_published', 'generated_at'];
  const parity = r.retention?.parity_value || 1;
  const rows = r.models.map((m, i) => [i + 1, m.id, m.name, m.provider, m.capability.score, m.capability.scale,
    m.capability.ci_lower, m.capability.ci_upper, m.capability.votes,
    Math.round((m.capability.retention_vs_leader / parity) * 100), m.price?.blended_per_mtok, m.context_length,
    m.tool_calling, !!m.pareto, m.capability.measured_variant, r.capability_metric.name, r.capability_metric.published, d.generated_at]);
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
      '/api/v1/models.json': get('Models', 'Tracked frontier models with live pricing, context, modalities, tool calling and capability scores.',
        json('Models', { type: 'object', properties: { generated_at: { type: 'string', format: 'date-time' }, source: ref('Source'), models: { type: 'array', items: ref('Model') } } })),
      '/api/v1/models.csv': get('Models as CSV', 'The same model table as CSV, one row per model.', csvResp('CSV with a header row')),
      '/api/v1/frameworks.json': get('Agent frameworks', 'Agent frameworks with GitHub adoption metrics. Stars measure adoption, not task success.', json('Frameworks', { type: 'object' })),
      '/api/v1/swebench.json': get('SWE-bench extracts', 'Top entries of the SWE-bench Verified, Lite, Multilingual and bash-only boards, with how stale each board is.', json('SWE-bench', { type: 'object' })),
      '/api/v1/usage.json': get('Usage rankings', 'Which models people route to most per category on OpenRouter: popularity, not capability.', json('Usage', { type: 'object' })),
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
            price_input_per_mtok: { type: ['number', 'null'], description: 'USD per million input tokens' },
            price_output_per_mtok: { type: ['number', 'null'], description: 'USD per million output tokens' },
            price_blended_per_mtok: { type: ['number', 'null'], description: '(input x 3 + output x 1) / 4, USD per million tokens' },
            price_varies_by_schedule: { type: 'boolean' }, tool_calling: { type: 'boolean' }, reasoning: { type: 'boolean' },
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
              retention_vs_leader: { type: 'number' } } },
            price: { type: 'object', properties: { input_per_mtok: { type: 'number' }, output_per_mtok: { type: 'number' }, blended_per_mtok: { type: 'number' } } },
            context_length: { type: ['integer', 'null'] }, tool_calling: { type: 'boolean' }, pareto: { type: 'boolean' },
          },
        },
        Route: {
          type: 'object',
          properties: {
            generated_at: { type: 'string', format: 'date-time' }, task: { type: 'string' }, label: { type: 'string' }, description: { type: 'string' },
            capability_metric: { type: 'object' }, picks: { type: 'object', description: 'best_capability, best_value, budget, cheapest_tracked, best_for_agents' },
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

/** Writes the machine surfaces; returns their paths for the API index. */
function buildMachine(d, write) {
  write('api/v1/openapi.json', JSON.stringify(openapi(d), null, 2));
  write('api/v1/models.csv', modelsCsv(d));
  for (const r of Object.values(d.routes || {})) write(`api/v1/route/${r.task}.csv`, routeCsv(d, r));
}

module.exports = { buildMachine, SCHEMA_VERSION };
