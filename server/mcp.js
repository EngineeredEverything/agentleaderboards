// /mcp: a remote MCP server (Streamable HTTP, stateless, JSON replies) so AI
// assistants and agents can use AgentLeaderboards as a tool: pick a model for a
// task and budget, look a model up, compare two, or ask in plain words.
//
// Read-only and free: every tool reads the same static files the site serves
// (api/v1/route/*.json, api/v1/models.json, api/v1/ask-index.json). No sign-in,
// no prompt or question is stored. Only `ask` can reach a language model (to reword
// a question the rules can't place, see ask-server.js). It runs inside the
// API process (server/ask-server.js), which applies its rate limits per call.
//
// Protocol: JSON-RPC 2.0 over POST. Supports initialize, notifications,
// ping, tools/list and tools/call. GET (server-to-client stream) and DELETE
// (session end) answer 405, which the Streamable HTTP spec allows for a
// stateless server. No Mcp-Session-Id is issued.

'use strict';
const fs = require('fs');
const path = require('path');
const RoutePrompt = require('./route-prompt.js');

const BASE = 'https://agentleaderboards.com';
const SERVER_INFO = { name: 'agentleaderboards', title: 'AgentLeaderboards', version: '0.1.0', websiteUrl: BASE };
const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26'];
const INSTRUCTIONS = 'AgentLeaderboards ranks AI models per task on measured capability against live API price, refreshed daily. '
  + 'Use route_prompt to send a prompt and get the best-value model for it, choose_model to pick a model for a task and budget, get_model for one model\'s ranks and prices, compare_models for two, agent_results for whole agents (tool + model) with cost per solved task, '
  + 'list_tasks for the task boards, recent_changes for new models and price changes, and ask for a plain-language question. Cite agentleaderboards.com with any numbers you use.';

const slug = id => String(id).toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
const pageOf = id => `${BASE}/model/${slug(id)}.html`;
const money = n => (n == null ? null : Math.round(n * 1000) / 1000);

// ---------- data, re-read when the nightly build replaces a file ----------
function makeStore(root) {
  const cache = new Map();
  const read = rel => {
    const f = path.join(root, rel);
    const hit = cache.get(f);
    try {
      const st = fs.statSync(f);
      if (hit && hit.mtime === st.mtimeMs) return hit.data;
      const data = JSON.parse(fs.readFileSync(f, 'utf8'));
      cache.set(f, { mtime: st.mtimeMs, data });
      return data;
    } catch (e) {
      // Missing or half-written file mid-rebuild: keep answering from the last
      // good copy (its generated_at says how old it is) rather than failing.
      if (hit) return hit.data;
      throw e;
    }
  };
  return {
    tasks: () => read('api/v1/route/index.json').tasks,
    route: task => read(`api/v1/route/${task}.json`),
    agents: () => { try { return read('api/v1/agent-results.json'); } catch { return null; } },
    models: () => read('api/v1/models.json').models,
    all: () => read('api/v1/route/all.json'),
    freshness: () => { try { return read('api/v1/freshness.json'); } catch { return null; } },
    events: () => { try { return read('api/v1/events.json').events || []; } catch { return []; } },
  };
}

// When prices were last checked against the source (quick refresh, every 15 min).
function checkedAt(store) {
  const f = store.freshness && store.freshness();
  return f && f.prices_checked_at ? f.prices_checked_at : null;
}
function hostNote(pr) { return pr ? ` Sold by ${pr.hosts} hosts from $${pr.min_blended_per_mtok} to $${pr.max_blended_per_mtok} per 1M blended (median $${pr.median_blended_per_mtok}; cheapest ${pr.cheapest.provider})${pr.cheaper_low_precision ? `; ${pr.cheaper_low_precision.quantization} hosts from $${pr.cheaper_low_precision.blended_per_mtok}` : ''}.` : ''; }
function checkedNote(at, store) {
  const f = store && store.freshness && store.freshness();
  const paused = f && f.build_failed_since ? ` Updates paused since ${String(f.build_failed_since).slice(0, 16).replace('T', ' ')} UTC: the latest rebuild failed its rank check, so this is the last build that passed.` : '';
  return (at ? ` Prices checked ${String(at).slice(0, 16).replace('T', ' ')} UTC.` : '') + paused;
}

function strengthPct(m, r) {
  const p = r.retention?.parity_value || 0.5;
  const v = m.capability?.retention_vs_leader;
  return v == null ? null : Math.round((v / p) * 100);
}

/** Exact id, name or slug first; a partial match only when it is unambiguous.
 *  It used to return the first model containing the text, so "a" answered with
 *  Mistral 5 Flash and "gpt" with whichever GPT came first: confident, wrong data.
 *  Returns a model, or { candidates: [...] } when several partly match, or null. */
function findModel(store, q) {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return null;
  const all = store.models();
  const exact = all.find(m => m.id.toLowerCase() === s)
    || all.find(m => m.name.toLowerCase() === s)
    || all.find(m => slug(m.id) === slug(s))
    || all.find(m => m.id.toLowerCase().endsWith('/' + s));
  if (exact) return exact;
  if (s.length < 3) return null;
  const part = all.filter(m => m.name.toLowerCase().includes(s) || m.id.toLowerCase().includes(s));
  if (part.length === 1) return part[0];
  return part.length ? { candidates: part.slice(0, 8).map(m => m.id) } : null;
}
const isModel = m => m && !m.candidates;
const notFound = (q, m) => m && m.candidates
  ? `"${String(q).slice(0, 80)}" matches several models: ${m.candidates.join(', ')}. Send the full id.`
  : `No model matches "${String(q).slice(0, 80)}". Try an id like openai/gpt-6.3-astra, or call choose_model to browse a board.`;

function ranksFor(store, id) {
  const out = [];
  for (const t of store.tasks()) {
    const r = store.route(t.task);
    const i = r.models.findIndex(m => m.id === id);
    if (i >= 0) out.push({ task: t.task, label: t.label, rank: i + 1, of: r.models.length, strength_vs_leader_pct: strengthPct(r.models[i], r), board: `${BASE}/best-model-for-${t.task}.html` });
  }
  return out;
}

// ---------- tools ----------
function toolDefs(store) {
  const taskIds = store.tasks().map(t => t.task);
  const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  return [
    {
      name: 'choose_model', title: 'Choose a model for a task',
      description: 'Rank AI models for one task on measured capability against price, filtered by your limits. Returns the top models with strength versus the board leader, blended price per million tokens, context length and links. Leaves out models whose host retires them within 30 days.',
      inputSchema: { type: 'object', properties: {
        task: { type: 'string', enum: taskIds, description: 'Task board id. Call list_tasks for descriptions.' },
        max_price_per_mtok: { type: 'number', minimum: 0, description: 'Most you will pay, in US dollars per million tokens, blended 3:1 input to output.' },
        min_strength_pct: { type: 'number', minimum: 0, maximum: 100, description: 'Least acceptable strength versus the leader, where 100 means even odds against it.' },
        needs_tools: { type: 'boolean', description: 'Only models that support tool calling.' },
        open_weight_only: { type: 'boolean', description: 'Only models whose weights are published.' },
        limit: { type: 'integer', minimum: 1, maximum: 25, description: 'How many models to return (default 5).' },
      }, required: ['task'], additionalProperties: false },
      annotations: { title: 'Choose a model for a task', ...ro },
    },
    {
      name: 'route_prompt', title: 'Route a prompt to a model',
      description: 'Send the prompt you are about to run (or its first part) and your limits; get back its task type, the best-value model and two alternatives with estimated cost per call. The prompt is labelled by rules, with no model call, and is not stored.',
      inputSchema: { type: 'object', properties: {
        prompt: { type: 'string', maxLength: 8000, description: 'The request text, or its first part. Only used to label the task. To keep prompts on your side, send label instead, or use choose_model, which takes no prompt.' },
        label: { type: 'string', description: 'Skip the classifier and use this task type (coding, agentic, math, reasoning, writing, creative, long_document, extraction, legal, medicine, chat).' },
        max_cost_per_call: { type: 'number', minimum: 0, description: 'Most you will pay for this one call, in US dollars.' },
        min_quality: { type: 'number', minimum: 0, maximum: 1, description: 'Least quality versus the board leader, 0 to 1 (1 = near-parity). Default depends on difficulty.' },
        in_tokens: { type: 'integer', minimum: 1, description: 'Full prompt size in tokens, if you sent only part of it.' },
        out_tokens: { type: 'integer', minimum: 1, description: 'Expected reply size in tokens (default 800).' },
        cached_tokens: { type: 'integer', minimum: 0, description: 'Prompt tokens you expect to hit the provider cache, priced at the cached rate.' },
        needs_tools: { type: 'boolean', description: 'Only models with tool calling.' },
        needs_json: { type: 'boolean', description: 'Only models with JSON mode or structured outputs.' },
        needs_vision: { type: 'boolean', description: 'Only models that take images.' },
        allow: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'Only these model ids (your allowlist). An empty list allows none.' },
        deny: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'Never these model ids.' },
        providers: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'Only models from these providers, e.g. ["anthropic", "google"].' },
        prefer: { type: 'string', enum: ['cheapest', 'best'], description: 'cheapest (default): cheapest model that meets the quality floor; best: strongest within the cost limit.' },
      }, additionalProperties: false },
      annotations: { title: 'Route a prompt to a model', ...ro },
    },
    {
      name: 'get_model', title: 'Look up a model',
      description: 'One model\'s prices, context length, tool calling, open-weight status and its rank on every task board where it has a score.',
      inputSchema: { type: 'object', properties: { model: { type: 'string', description: 'Model id (e.g. openai/gpt-6.3-astra) or name.' } }, required: ['model'], additionalProperties: false },
      annotations: { title: 'Look up a model', ...ro },
    },
    {
      name: 'compare_models', title: 'Compare two models',
      description: 'Side-by-side ranks on each task board both models appear on, plus prices and specs.',
      inputSchema: { type: 'object', properties: { a: { type: 'string', description: 'First model id or name.' }, b: { type: 'string', description: 'Second model id or name.' } }, required: ['a', 'b'], additionalProperties: false },
      annotations: { title: 'Compare two models', ...ro },
    },
    {
      name: 'list_tasks', title: 'List task boards',
      description: 'The task boards AgentLeaderboards ranks models on, with what each measures and its current leader and best-value pick.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: 'List task boards', ...ro },
    },
    ...(store.agents && store.agents() ? [{
      name: 'agent_results', title: 'Compare AI agents',
      description: 'AI agents (a tool plus the model inside it, such as Claude Code or Codex CLI) ranked by the share of benchmark tasks they solve, with cost per solved task where published. One benchmark per call: scores from different benchmarks do not compare.',
      inputSchema: { type: 'object', properties: {
        benchmark: { type: 'string', enum: Object.keys(store.agents().boards), description: 'Which board (default: terminal-bench when present).' },
        agent: { type: 'string', maxLength: 80, description: 'Only agents whose name contains this, e.g. "claude code".' },
        model: { type: 'string', maxLength: 80, description: 'Only models whose name contains this.' },
        max_cost_per_solve: { type: 'number', minimum: 0, description: 'Most you will pay per solved task, in US dollars. Leaves out results with no published cost.' },
        min_score_pct: { type: 'number', minimum: 0, maximum: 100, description: 'Least acceptable share of tasks solved.' },
        sort: { type: 'string', enum: ['score', 'cost'], description: 'score (default): most solved first; cost: cheapest per solve first.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many results to return (default 10).' },
      }, additionalProperties: false },
      annotations: { title: 'Compare AI agents', ...ro },
    }] : []),
    {
      name: 'recent_changes', title: 'New models and price changes',
      description: 'What changed lately in the model catalog: new models, dropped models and API price changes (USD per million tokens), newest first, as caught by a check every 15 minutes.',
      inputSchema: { type: 'object', properties: {
        days: { type: 'integer', minimum: 1, maximum: 90, description: 'How far back to look (default 7).' },
        type: { type: 'string', enum: ['new_model', 'price_change', 'removed'], description: 'Only this kind of change.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many changes to return (default 20).' },
      }, additionalProperties: false },
      annotations: { title: 'New models and price changes', ...ro },
    },
    {
      name: 'ask', title: 'Ask which model',
      description: 'Answer a plain-language question about which AI model to use (for example "best model for coding under $5"), built only from AgentLeaderboards data, with sources.',
      inputSchema: { type: 'object', properties: { question: { type: 'string', maxLength: 300, description: 'The question.' } }, required: ['question'], additionalProperties: false },
      annotations: { title: 'Ask which model', ...ro },
    },
  ];
}

const ok = (text, structured) => ({ content: [{ type: 'text', text }], structuredContent: structured, isError: false });
const fail = text => ({ content: [{ type: 'text', text }], isError: true });

async function callTool(store, name, args, ask) {
  args = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  if (name === 'list_tasks') {
    const tasks = store.tasks().map(t => ({ task: t.task, label: t.label, description: t.description, measured_by: t.capability_metric, models_ranked: t.model_count, leader: t.best_capability, best_value: t.best_value, board: `${BASE}/best-model-for-${t.task}.html` }));
    return ok(tasks.map(t => `${t.task}: ${t.label}. Leader ${t.leader}, best value ${t.best_value}.`).join('\n'), { tasks });
  }
  if (name === 'recent_changes') {
    const days = Math.min(90, Math.max(1, args.days || 7));
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const limit = Math.min(50, Math.max(1, args.limit || 20));
    const all = store.events().filter(e => e.at >= since && (!args.type || e.type === args.type));
    const list = all.slice(0, limit);
    const out = { days, since, total: all.length, prices_checked_at: checkedAt(store), feed: `${BASE}/feed.xml`, changes: list };
    const p = n => (n == null ? '?' : `$${n}`);
    const line = e => e.type === 'new_model' ? `${e.at.slice(0, 16).replace('T', ' ')} new: ${e.name} (${e.id}), ${p(e.price?.input)} in / ${p(e.price?.output)} out per 1M. ${e.page || pageOf(e.id)}`
      : e.type === 'removed' ? `${e.at.slice(0, 16).replace('T', ' ')} dropped: ${e.name} (${e.id})`
      : `${e.at.slice(0, 16).replace('T', ' ')} price: ${e.name} (${e.id}), input ${p(e.from?.input)} -> ${p(e.to?.input)}, output ${p(e.from?.output)} -> ${p(e.to?.output)} per 1M. ${e.page || pageOf(e.id)}`;
    if (!list.length) return ok(`No ${args.type ? args.type.replace('_', ' ') + ' ' : ''}changes recorded in the last ${days} days.${checkedNote(out.prices_checked_at, store)} Feed: ${out.feed}`, out);
    return ok(`${all.length} change${all.length === 1 ? '' : 's'} in the last ${days} days${all.length > list.length ? `, newest ${list.length} shown` : ''}:\n${list.map(line).join('\n')}\nTimes are UTC. Feed: ${out.feed} (source: agentleaderboards.com).${checkedNote(out.prices_checked_at, store)}`, out);
  }
  if (name === 'agent_results') {
    const data = store.agents();
    if (!data) return fail('Agent results are not available right now.');
    const id = args.benchmark || (data.boards['terminal-bench'] ? 'terminal-bench' : Object.keys(data.boards)[0]);
    const b = Object.hasOwn(data.boards, id) ? data.boards[id] : null;
    if (!b) return fail(`Unknown benchmark. Use one of: ${Object.keys(data.boards).join(', ')}.`);
    const has = (s, q) => q == null || String(s).toLowerCase().includes(String(q).toLowerCase());
    const hits = b.results.filter(r => has(r.agent, args.agent) && has(r.model, args.model)
      && (args.max_cost_per_solve == null || (r.cost_per_solve_usd != null && r.cost_per_solve_usd <= args.max_cost_per_solve))
      && (args.min_score_pct == null || r.score_pct >= args.min_score_pct));
    if (args.sort === 'cost') hits.sort((x, y) => (x.cost_per_solve_usd ?? Infinity) - (y.cost_per_solve_usd ?? Infinity));
    const list = hits.slice(0, Math.min(50, Math.max(1, Math.floor(Number(args.limit)) || 10)));
    const name_ = `${b.name}${b.version ? ` ${b.version}` : ''}`;
    const out = { benchmark: b.id, version: b.version, status: b.status, newest_result: b.newest_result, source: b.url, page: `${BASE}/agents.html#${b.id}`, matched: hits.length, results: list };
    const foot = `Source: ${b.url}, newest result ${b.newest_result} (via agentleaderboards.com).${b.status === 'active' ? '' : ` This board has had no new result for ${b.age_days} days.`}`;
    if (!list.length) return ok(`No result on ${name_} matches those limits. ${foot}`, out);
    const line = r => `#${r.rank} ${r.agent} + ${r.model}${r.effort ? ` (${r.effort})` : ''}: ${r.score_pct}%${r.ci95_pts != null ? ` ±${r.ci95_pts}` : ''} solved${r.cost_per_solve_usd != null ? `, $${r.cost_per_solve_usd.toFixed(2)} per solve` : ''}`;
    return ok(`${name_}, ${hits.length} of ${b.count} results match:\n${list.map(line).join('\n')}\n${foot}`, out);
  }
  if (name === 'choose_model') {
    const ids = store.tasks().map(t => t.task);
    if (!ids.includes(args.task)) return fail(`Unknown task. Use one of: ${ids.join(', ')}.`);
    const r = store.route(args.task);
    const limit = Math.min(25, Math.max(1, Math.floor(Number(args.limit)) || 5));
    const picked = r.models
      .map((m, i) => ({ m, rank: i + 1, strength: strengthPct(m, r) }))
      .filter(x => args.max_price_per_mtok == null || (x.m.price?.blended_per_mtok != null && x.m.price.blended_per_mtok <= args.max_price_per_mtok))
      .filter(x => args.min_strength_pct == null || (x.strength != null && x.strength >= args.min_strength_pct))
      .filter(x => !args.needs_tools || x.m.tool_calling)
      .filter(x => !args.open_weight_only || x.m.open_weight)
      // A model its host retires within 30 days is no answer to "which model should I use".
      .filter(x => !x.m.retiring_soon)
      .slice(0, limit)
      .map(x => ({ id: x.m.id, name: x.m.name, provider: x.m.provider, rank_on_board: x.rank, of: r.models.length, strength_vs_leader_pct: x.strength,
        blended_price_per_mtok: money(x.m.price?.blended_per_mtok), input_per_mtok: money(x.m.price?.input_per_mtok), output_per_mtok: money(x.m.price?.output_per_mtok),
        context_length: x.m.context_length, tool_calling: !!x.m.tool_calling, open_weight: !!x.m.open_weight, pareto_frontier: !!x.m.pareto, retires_on: x.m.retires_on ?? null, page: pageOf(x.m.id) }));
    const out = { task: r.task, label: r.label, measured_by: r.capability_metric?.name, data_as_of: r.generated_at, board: `${BASE}/best-model-for-${r.task}.html`, prices_checked_at: checkedAt(store), models: picked };
    if (!picked.length) return ok(`No model on the ${r.label} board meets those limits. Loosen the price or strength limit, or see ${out.board}.`, out);
    const lines = picked.map(p => `${p.rank_on_board}. ${p.name} (${p.provider}): ${p.strength_vs_leader_pct ?? '?'}% of leader strength, $${p.blended_price_per_mtok}/1M blended${p.tool_calling ? ', tools' : ''}${p.open_weight ? ', open weights' : ''}. ${p.page}`);
    return ok(`${r.label}, ranked by ${out.measured_by}, data as of ${String(r.generated_at).slice(0, 10)}:\n${lines.join('\n')}\nBoard: ${out.board} (source: agentleaderboards.com).${checkedNote(out.prices_checked_at, store)}`, out);
  }
  if (name === 'route_prompt') {
    const r = await RoutePrompt.route(store, args);
    if (r.status !== 200) return fail(r.body.message);
    const b = r.body;
    if (!b.pick) return ok(`Task type: ${b.label}. ${b.reason}`, b);
    const alt = b.alternatives.map(x => `${x.name} ($${x.est_cost_per_call_usd})`).join(', ');
    return ok(`Task type: ${b.label}${b.intuition ? ` (confidence ${b.intuition.confidence}, ${b.difficulty})` : ''}. Use ${b.pick.name} (${b.pick.id}), about $${b.pick.est_cost_per_call_usd} per call, ${Math.round(b.quality_vs_leader * 100)}% of the leader on ${b.board}.${alt ? ` Alternatives: ${alt}.` : ''} ${b.tip}${checkedNote(b.prices_checked_at, store)} (source: agentleaderboards.com)`, b);
  }
  if (name === 'get_model') {
    const m = findModel(store, args.model);
    if (!isModel(m)) return fail(notFound(args.model, m));
    const ranks = ranksFor(store, m.id);
    const out = { id: m.id, name: m.name, provider: m.provider_name || m.provider, released: m.released, context_length: m.context_length,
      input_per_mtok: money(m.price_input_per_mtok), output_per_mtok: money(m.price_output_per_mtok), blended_price_per_mtok: money(m.price_blended_per_mtok),
      tool_calling: !!m.tool_calling, open_weight: !!m.open_weight, price_range: m.price_range || null, retires_on: m.retires_on ?? null, page: pageOf(m.id), prices_checked_at: checkedAt(store), ranks };
    const r = ranks.length ? ranks.map(x => `#${x.rank} of ${x.of} on ${x.label}`).join('; ') : 'no published score on any board yet';
    return ok(`${m.name} (${out.provider}): $${out.input_per_mtok} in / $${out.output_per_mtok} out per 1M tokens, ${m.context_length ?? '?'} context${m.tool_calling ? ', tool calling' : ''}.${m.retires_on ? ` Its host retires it on ${m.retires_on}; requests fail after that.` : ''} Ranks: ${r}.${hostNote(m.price_range)} ${out.page}${checkedNote(out.prices_checked_at, store)}`, out);
  }
  if (name === 'compare_models') {
    const a = findModel(store, args.a), b = findModel(store, args.b);
    if (!isModel(a)) return fail(notFound(args.a, a));
    if (!isModel(b)) return fail(notFound(args.b, b));
    const ra = ranksFor(store, a.id), rb = ranksFor(store, b.id);
    const boards = ra.filter(x => rb.some(y => y.task === x.task)).map(x => {
      const y = rb.find(z => z.task === x.task);
      return { task: x.task, label: x.label, a_rank: x.rank, b_rank: y.rank, higher: x.rank < y.rank ? a.id : b.id };
    });
    const winsA = boards.filter(x => x.higher === a.id).length;
    const out = { a: { id: a.id, name: a.name, blended_price_per_mtok: money(a.price_blended_per_mtok), context_length: a.context_length, page: pageOf(a.id) },
      b: { id: b.id, name: b.name, blended_price_per_mtok: money(b.price_blended_per_mtok), context_length: b.context_length, page: pageOf(b.id) }, boards };
    const head = boards.length ? `Across ${boards.length} boards with both, ${a.name} ranks higher on ${winsA} and ${b.name} on ${boards.length - winsA}.` : 'They share no task board yet.';
    return ok(`${head} Blended price: ${a.name} $${out.a.blended_price_per_mtok}, ${b.name} $${out.b.blended_price_per_mtok} per 1M tokens.\n${boards.map(x => `${x.label}: #${x.a_rank} vs #${x.b_rank}`).join('\n')}`, out);
  }
  if (name === 'ask') {
    const q = String(args.question || '').trim();
    if (!q) return fail('Send a question.');
    if (!ask) return fail('The ask tool is not available here.');
    const a = await ask(q);
    return ok(`${a.answer_markdown}\n\n(source: agentleaderboards.com, data as of ${a.data_as_of})`, { intent: a.intent, picks: a.picks, sources: a.sources, data_as_of: a.data_as_of });
  }
  return null;
}

// ---------- JSON-RPC over HTTP ----------
const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/**
 * handle(msg, ctx) -> reply object, or null for notifications.
 * ctx: { store, ask(q) -> Promise<answer>, limit() -> error string | null }
 */
async function handleMessage(msg, ctx) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcErr(msg && msg.id, -32600, 'Invalid request');
  const isNote = !('id' in msg);
  const { id, method, params } = msg;
  if (isNote) return null; // notifications/initialized, cancelled, etc.: nothing to do
  try {
    if (method === 'initialize') {
      const want = params && params.protocolVersion;
      return { jsonrpc: '2.0', id, result: { protocolVersion: SUPPORTED.includes(want) ? want : SUPPORTED[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS } };
    }
    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: toolDefs(ctx.store) } };
    if (method === 'tools/call') {
      const name = params && params.name;
      if (!toolDefs(ctx.store).some(t => t.name === name)) return rpcErr(id, -32602, `Unknown tool: ${String(name).slice(0, 60)}`);
      const limited = ctx.limit ? ctx.limit() : null;
      if (limited) return { jsonrpc: '2.0', id, result: fail(limited) };
      return { jsonrpc: '2.0', id, result: await callTool(ctx.store, name, params.arguments, ctx.ask) };
    }
    if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: [] } };
    if (method === 'prompts/list') return { jsonrpc: '2.0', id, result: { prompts: [] } };
    return rpcErr(id, -32601, `Method not found: ${method.slice(0, 60)}`);
  } catch (e) {
    console.error('mcp error:', e.message);
    return rpcErr(id, -32603, 'Internal error');
  }
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, authorization, mcp-protocol-version, mcp-session-id',
  'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS', 'access-control-max-age': '86400', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

/** HTTP entry point for /mcp. ctx as above, plus bodyBytes. */
function handleHttp(req, res, ctx) {
  if (req.method === 'OPTIONS') { res.writeHead(204, HEADERS); return res.end(); }
  if (req.method !== 'POST') {
    res.writeHead(405, { ...HEADERS, allow: 'POST, OPTIONS' });
    return res.end(JSON.stringify(rpcErr(null, -32000, 'This server is stateless: POST JSON-RPC to /mcp. No event stream or session to open or close.')));
  }
  let body = '', over = false;
  const max = ctx.bodyBytes || 16384;
  req.on('data', c => { body += c; if (body.length > max) { over = true; res.writeHead(413, HEADERS); res.end(JSON.stringify(rpcErr(null, -32600, 'Body too large'))); req.destroy(); } });
  req.on('end', async () => {
    if (over) return;
    let msg;
    try { msg = JSON.parse(body); } catch { res.writeHead(400, HEADERS); return res.end(JSON.stringify(rpcErr(null, -32700, 'Parse error'))); }
    const batch = Array.isArray(msg);
    const msgs = batch ? msg.slice(0, 20) : [msg];
    const replies = (await Promise.all(msgs.map(m => handleMessage(m, ctx)))).filter(Boolean);
    if (!replies.length) { res.writeHead(202, HEADERS); return res.end(); }
    res.writeHead(200, HEADERS);
    res.end(JSON.stringify(batch ? replies : replies[0]));
  });
}

module.exports = { makeStore, handleMessage, handleHttp, toolDefs, callTool, SERVER_INFO };
