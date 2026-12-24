// AgentLeaderboards "Ask" answer engine.
//
// Answers plain-language questions about which AI model to use, from ONE
// source: the ask index the build writes (api/v1/ask-index.json). There is no
// language model in this file. Every model name, number and link in an answer
// is copied from the index, so an answer can never cite a model or a score we
// don't publish, and the same question on the same day gets the same answer.
//
// Runs unchanged in the browser (window.ALBAsk) and in Node (require), so the
// site, the /api/v1/ask endpoint and a future MCP tool all give one answer.
//
// Answer shape:
//   { engine, intent, read_as, confidence: 'high'|'medium'|'low',
//     blocks: [ [segment, ...], ... ]   // paragraphs; a segment is a string,
//                                        // {b: text} or {text, href}
//     picks: [{role, id, name, href}], sources: [{text, href, note}],
//     followups: [question, ...], data_as_of }

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ALBAsk = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ENGINE = 'ask-engine/0.2';
  const MAX_Q = 400;

  // ---------- words that pick a board ----------
  // Ordered most specific first; a question that matches several gets the
  // board with the most hits, ties going to the earlier (more specific) one.
  const TASK_WORDS = [
    ['agent-tool-reliability', ['tool call', 'tool calls', 'tool calling', 'function call', 'function calling', 'tool use', 'tool reliability', 'hallucinate tool', 'mcp']],
    ['agent-steerability', ['steer', 'steerable', 'steerability', 'follow operator', 'operator instructions', 'stay on task', 'stays on task', 'guardrails', 'system prompt']],
    ['agent-recovery', ['recover', 'recovery', 'shell error', 'shell errors', 'terminal', 'bash', 'command line', 'cli errors', 'failed command']],
    ['agentic', ['agent', 'agents', 'agentic', 'autonomous', 'multi step', 'multistep', 'computer use', 'browser automation', 'automate', 'automation', 'workflow', 'workflows', 'long running task']],
    ['software-it', ['devops', 'it support', 'sysadmin', 'infrastructure', 'kubernetes', 'networking', 'it helpdesk', 'cloud ops']],
    ['coding', ['code', 'coding', 'coder', 'program', 'programming', 'programmer', 'developer', 'debug', 'debugging', 'refactor', 'python', 'javascript', 'typescript', 'java', 'rust', 'golang', 'sql', 'react', 'bug', 'bugs', 'pull request', 'software engineering', 'web app', 'frontend', 'backend']],
    ['math', ['math', 'maths', 'mathematics', 'calculus', 'algebra', 'geometry', 'proof', 'proofs', 'equation', 'equations', 'statistics', 'arithmetic']],
    ['reasoning', ['reasoning', 'reason', 'logic', 'logical', 'hard problems', 'hard prompts', 'puzzle', 'puzzles', 'think through', 'complex problems']],
    ['instruction-following', ['instruction following', 'follow instructions', 'follows instructions', 'exact format', 'structured output', 'json output', 'formatting', 'constraints']],
    ['long-input', ['long document', 'long documents', 'long input', 'long inputs', 'long context', 'large context', 'big context', 'whole book', 'large file', 'large files', 'pdf', 'pdfs', 'transcript', 'transcripts', 'summarize', 'summarise', 'summary', 'summaries', 'codebase']],
    ['long-conversation', ['long conversation', 'long conversations', 'multi turn', 'multiturn', 'long chat', 'chatbot', 'customer support', 'customer service', 'companion', 'back and forth']],
    ['creative-writing', ['creative', 'story', 'stories', 'fiction', 'novel', 'poem', 'poems', 'poetry', 'screenplay', 'roleplay', 'role play', 'song lyrics', 'worldbuilding']],
    ['writing', ['writing', 'write', 'email', 'emails', 'blog', 'essay', 'essays', 'copywriting', 'marketing copy', 'proofread', 'grammar', 'translate', 'translation', 'editing text', 'newsletter']],
    ['legal', ['legal', 'law', 'lawyer', 'contract', 'contracts', 'compliance', 'government', 'regulation', 'regulations']],
    ['medicine', ['medical', 'medicine', 'health', 'healthcare', 'clinical', 'doctor', 'nurse', 'diagnosis', 'patient', 'pharma']],
    ['science', ['science', 'scientific', 'physics', 'chemistry', 'biology', 'research paper', 'research papers', 'lab']],
    ['business-finance', ['business', 'finance', 'financial', 'accounting', 'spreadsheet', 'excel', 'budgeting', 'investing', 'investment', 'sales', 'operations', 'strategy']],
    ['general', ['general', 'everyday', 'all round', 'all-round', 'overall', 'general purpose', 'assistant', 'daily use', 'chat']],
  ];
  const AGENT_TASKS = new Set(['agentic', 'agent-tool-reliability', 'agent-steerability', 'agent-recovery']);

  // Brand words -> provider name as the index spells it (only those present are used).
  const PROVIDER_WORDS = {
    anthropic: 'Anthropic', claude: 'Anthropic', openai: 'OpenAI', gpt: 'OpenAI', chatgpt: 'OpenAI',
    google: 'Google', gemini: 'Google', deepseek: 'DeepSeek', qwen: 'Qwen', alibaba: 'Qwen',
    mistral: 'Mistral', xai: 'xAI', grok: 'xAI', glm: 'Z.ai (Zhipu)', zhipu: 'Z.ai (Zhipu)',
    minimax: 'MiniMax', kimi: 'Moonshot AI', moonshot: 'Moonshot AI', llama: 'Meta', meta: 'Meta',
  };

  const UNSUPPORTED = [
    [/\b(self[ -]?host(ed|ing)?|run (it )?local(ly)?|on[ -]prem|offline|ollama|my (own )?(gpu|hardware|laptop|machine))\b/, 'Open weights means you can download the model; whether it fits your hardware depends on its size, which we don\u2019t track yet. Prices shown are for its hosted API.'],
    [/\b(fast|faster|fastest|speed|latency|tokens per second|tps|quick(est)?)\b/, 'We don\u2019t measure speed or latency yet, so this answer ignores it.'],
    [/\b(privacy|data retention|retain|hipaa|gdpr|soc ?2|train on my data)\b/, 'We don\u2019t track providers\u2019 privacy or data-retention terms; check each provider\u2019s own policy.'],
    [/\b(spanish|french|german|japanese|chinese|korean|hindi|arabic|portuguese|italian|russian|multilingual|non[- ]english)\b/, 'There is no per-language board in our data; the ranking below mixes languages.'],
  ];

  // ---------- small helpers ----------
  const norm = s => String(s || '').toLowerCase()
    .replace(/[\u2018\u2019']/g, '')
    .replace(/[^a-z0-9.$]+/g, ' ')
    .split(' ').map(t => t.replace(/^\.+|\.+$/g, '')).filter(Boolean);
  const pct = v => `${Math.round(v * 100)}%`;
  const usd = v => (v == null ? 'price not listed' : v === 0 ? 'listed free' : `$${v < 1 ? ((t) => (t.split('.')[1] || '').length < 2 ? (+t).toFixed(2) : t)(String(+(+v).toPrecision(3))) : (+v).toFixed(v < 10 ? 2 : 0).replace(/\.00$/, '')} per 1M tokens`);
  const ctxText = n => (n == null ? 'context not listed' : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M-token context` : `${Math.round(n / 1000)}K-token context`);
  const day = iso => (iso ? String(iso).slice(0, 10) : 'unknown date');
  const overlap = (a, b) => !!(a && b && a[0] <= b[1] && b[0] <= a[1]);
  const hasSeq = (hay, needle) => {
    if (!needle.length || needle.length > hay.length) return -1;
    outer: for (let i = 0; i + needle.length <= hay.length; i++) {
      for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
      return i;
    }
    return -1;
  };
  const phraseIn = (toks, phrase) => hasSeq(toks, norm(phrase)) >= 0;

  function prep(index) {
    if (index.__prep) return index.__prep;
    const byId = new Map(index.models.map(m => [m.id, m]));
    const tasks = new Map(index.tasks.map(t => [t.id, t]));
    const onBoards = new Set(index.tasks.flatMap(t => t.rows.map(r => r.id)));
    // Name aliases: the full name, and the name without its brand word when
    // what is left still names one model (e.g. "fable 5.2", "astra").
    const aliases = [];
    for (const m of index.models) {
      const full = norm(m.name);
      const tail = norm(m.id.split('/').pop());
      for (const a of [full, tail]) aliases.push({ toks: a, id: m.id });
      if (full.length >= 2) {
        const rest = full.slice(1);
        if (rest.some(t => /\d/.test(t)) || rest.length >= 2 || (rest[0] && rest[0].length >= 5)) aliases.push({ toks: rest, id: m.id, weak: true });
      }
    }
    // A weak alias shared by several models names none of them.
    const weakCount = {};
    for (const a of aliases) if (a.weak) weakCount[a.toks.join(' ')] = (weakCount[a.toks.join(' ')] || 0) + 1;
    const usable = aliases.filter(a => !a.weak || weakCount[a.toks.join(' ')] === 1)
      .sort((a, b) => b.toks.length - a.toks.length || (onBoards.has(b.id) - onBoards.has(a.id)));
    const providers = new Set(index.models.map(m => m.provider));
    const p = { byId, tasks, aliases: usable, providers, onBoards };
    Object.defineProperty(index, '__prep', { value: p, enumerable: false });
    return p;
  }

  function findModels(toks, P) {
    const taken = new Array(toks.length).fill(false);
    const found = [];
    for (const a of P.aliases) {
      let from = 0;
      while (from <= toks.length - a.toks.length) {
        const i = hasSeq(toks.slice(from), a.toks);
        if (i < 0) break;
        const s = from + i, e = s + a.toks.length;
        if (!taken.slice(s, e).some(Boolean)) {
          for (let k = s; k < e; k++) taken[k] = true;
          if (!found.some(f => f.id === a.id)) found.push({ id: a.id, at: s });
        }
        from = e;
      }
    }
    return { ids: found.sort((x, y) => x.at - y.at).map(f => f.id), taken };
  }

  // ---------- parse ----------
  function parse(question, index) {
    const P = prep(index);
    const raw = String(question || '').slice(0, MAX_Q);
    const low = raw.toLowerCase();
    const toks = norm(raw);
    const { ids: models, taken } = findModels(toks, P);
    const free = toks.filter((t, i) => !taken[i]);

    const providers = [];
    for (const t of free) {
      const p = PROVIDER_WORDS[t];
      if (p && P.providers.has(p) && !providers.includes(p)) providers.push(p);
    }

    let task = null, best = 0;
    for (const [id, words] of TASK_WORDS) {
      if (!P.tasks.has(id)) continue;
      const hits = words.filter(w => phraseIn(free, w)).length;
      if (hits > best) { best = hits; task = id; }
    }

    const c = {};
    const m1 = low.match(/(?:under|below|less than|at most|max(?:imum)?|cheaper than|no more than|<)\s*\$\s*(\d+(?:\.\d+)?)/)
      || low.match(/\$\s*(\d+(?:\.\d+)?)\s*(?:per|\/|a)\s*(?:1\s*)?(?:m\b|million)/);
    if (m1) c.maxPrice = +m1[1];
    if (/\b(cheap|cheaper|cheapest|budget|low[- ]cost|inexpensive|afford|affordable|save money|lowest price|least expensive|free)\b/.test(low)) c.cheap = true;
    if (/\b(best|strongest|most capable|smartest|top|highest|most powerful)\b/.test(low)) c.best = true;
    if (/\b(open[ -]?source|open[ -]?weights?|open models?|self[ -]?host(ed|ing)?|run (it )?local(ly)?|on[ -]prem|offline|ollama|download(able)?)\b/.test(low)) c.open = true;
    if (/\b(images?|vision|screenshots?|photos?|pictures?|diagrams?|charts?|ocr|visual)\b/.test(low)) c.images = true;
    if (/\b(tool|function)[ -]?call/.test(low)) c.tools = c.toolsAsked = true;
    else if (task && AGENT_TASKS.has(task)) c.tools = true; // agents need tools; said only if it removes a model
    const ctx = low.match(/(\d+(?:\.\d+)?)\s*(k|m|thousand|million)\b[^.?!]{0,20}?\b(tokens?|context)/);
    if (ctx) c.minCtx = Math.round(+ctx[1] * (/^(m|million)$/.test(ctx[2]) ? 1e6 : 1e3));
    else if (/\b(whole book|entire codebase|huge document|very long)\b/.test(low)) c.minCtx = 200000;

    const notes = UNSUPPORTED.filter(([re]) => re.test(low)).map(([, n]) => n);

    let intent;
    if (/\b(sk|pk|rk)[-_][a-z0-9_-]{12,}|\bAKIA[0-9A-Z]{12,}|ghp_[A-Za-z0-9]{20,}/i.test(raw) || /[\w.+-]+@[\w-]+\.[\w.]+/.test(raw) || /\+?\d[\d\s().-]{8,}\d/.test(raw.replace(/\$\s*\d[\d.,]*/g, ''))) intent = 'personal';
    else if (toks.length === 0) intent = 'help';
    else if (/\b(how do you (rank|measure|score|test)|methodology|where does (the|your) data|data (come|comes) from|how (is|are) (it|this|they|models?) (ranked|scored|measured)|can i trust|are you biased|who pays|sponsored|affiliate)\b/.test(low)) intent = 'methodology';
    else if (/\b(frameworks?|langchain|langgraph|crewai|autogen|llamaindex|sdk|library|libraries|harness)\b/.test(low)
      || index.frameworks.some(f => phraseIn(free, f.name) || phraseIn(free, f.id.replace(/-/g, ' ')))) intent = 'frameworks';
    else if (models.length >= 2) intent = 'compare';
    else if (models.length === 1) intent = /\b(cost|price|pricing|how much|per token|tokens cost)\b/.test(low) && !task ? 'price' : 'model';
    else if (task || providers.length || c.cheap || c.best || c.maxPrice || c.images || c.minCtx
      || /\b(model|models|llm|llms|ai|which one|what should i use|recommend|use for)\b/.test(low)) intent = 'recommend';
    else intent = 'out_of_scope';

    return { question: raw, intent, task, taskFromWords: !!task, models, providers, constraints: c, notes };
  }

  // ---------- structured recommendation (shared with the routing API) ----------
  /**
   * recommend(index, {task, maxPrice, images, tools, minCtx, provider})
   * Strongest, value and budget picks on one board after the filters. Value =
   * the cheapest model still close to #1 (tier leader/near_parity); budget =
   * the cheapest at the budget tier or better. Tiers are the site's published
   * ones, measured against the board's overall leader.
   */
  function recommend(index, want) {
    const P = prep(index);
    const t = P.tasks.get(want.task || 'general') || index.tasks[0];
    const fits = r => {
      const m = P.byId.get(r.id);
      if (!m) return false;
      if (want.images && !m.images) return false;
      if (want.open && !m.open) return false;
      if (want.tools && !m.tools) return false;
      if (want.minCtx && !(m.ctx >= want.minCtx)) return false;
      if (want.provider && m.provider !== want.provider) return false;
      if (want.maxPrice != null && !(r.price != null && r.price <= want.maxPrice)) return false;
      return true;
    };
    const rows = t.rows.filter(fits);
    const leader = t.rows[0] || null;
    const cheapestAt = tiers => rows.filter(r => tiers.includes(r.tier) && r.price != null)
      .sort((a, b) => a.price - b.price || a.rank - b.rank)[0] || null;
    const strongest = rows[0] || null;
    const value = cheapestAt(['leader', 'near_parity']);
    const budget = cheapestAt(['leader', 'near_parity', 'budget_tier']);
    // Middle ground: the cheapest of the ten strongest that fit, for boards
    // where the budget pick sits far down and the value pick is the leader.
    // Shown only when it ranks above the budget pick and still clears the budget tier.
    const top10 = rows.slice(0, 10).filter(r => r.price != null && ['leader', 'near_parity', 'budget_tier'].includes(r.tier));
    let middle = top10.length ? top10.slice().sort((a, b) => a.price - b.price || a.rank - b.rank)[0] : null;
    if (middle && budget && !(middle.rank < budget.rank && middle.id !== budget.id)) middle = null;
    const tied = leader && leader.ci ? t.rows.filter(r => r !== leader && overlap(r.ci, leader.ci)) : [];
    return { task: t, leader, strongest, value, budget, middle, tied, considered: rows.length, total: t.rows.length };
  }

  // ---------- wording ----------
  // Places are on OUR board (row.rank, 1..rows), the same numbers the board page
  // shows, never Arena's full-board rank, which counts models we don't list.
  const place = (t, row) => `#${row.rank} of ${t.rows.length}`;
  function standingText(t, row) {
    if (!row) return '';
    if (row.rank === 1) return t.kind === 'elo' ? `${place(t, row)}, rated ${Math.round(row.score)} Elo` : `${place(t, row)} on the board`;
    if (t.kind === 'elo' && row.win != null) return `${place(t, row)}, wins about ${pct(row.win)} of head-to-head votes against #1`;
    if (row.behind != null) return Math.abs(row.behind) < 0.05 ? `${place(t, row)}, level with #1 after rounding` : `${place(t, row)}, ${(+row.behind).toFixed(1)} pts behind #1`;
    return place(t, row);
  }
  const mlink = (P, id) => { const m = P.byId.get(id); return m ? { text: m.name, href: m.page } : id; };
  const taskLink = t => ({ text: t.label.toLowerCase(), href: t.page });

  function sourcesFor(index, tasks) {
    const out = [];
    for (const t of tasks) {
      out.push({ text: `Best model for ${t.label.toLowerCase()}`, href: t.page });
      out.push({ text: `${t.metric.name}, published ${day(t.metric.published)}`, href: t.metric.source, note: t.metric.note });
    }
    if (index.sources.openrouter) out.push({ text: `Prices: ${index.sources.openrouter.label}, read ${day(index.sources.openrouter.retrieved_at)}`, href: index.sources.openrouter.url });
    return dedupe(out);
  }
  function dedupe(list) { const seen = new Set(); return list.filter(s => (seen.has(s.href + s.text) ? false : seen.add(s.href + s.text))); }

  function describeFilters(c, provider) {
    const f = [];
    if (provider) f.push(`from ${provider}`);
    if (c.maxPrice != null) f.push(`costing at most $${c.maxPrice} per 1M tokens`);
    if (c.open) f.push('with open weights');
    if (c.images) f.push('that take images');
    if (c.toolsAsked) f.push('with tool calling');
    if (c.minCtx) f.push(`with at least a ${ctxText(c.minCtx)}`);
    return f;
  }

  function answerRecommend(q, index, P) {
    const c = q.constraints;
    const taskId = q.task || 'general';
    const provider = q.providers.length === 1 ? q.providers[0] : null;
    const rec = recommend(index, { task: taskId, ...c, provider });
    const t = rec.task;
    const filters = describeFilters(c, provider);
    const blocks = [];
    const picks = [];
    if (!rec.strongest) {
      blocks.push([`No model on the `, taskLink(t), ` board fits all of that (${filters.join(', ')}). `, `${rec.total} models are on the board; try loosening one condition.`]);
      return { t, blocks, picks, confidence: 'medium', filters };
    }
    const s = rec.strongest, sm = P.byId.get(s.id);
    const lead = c.cheap && !c.best && rec.budget ? 'budget' : 'strongest';
    const say = (role, row, why) => {
      const m = P.byId.get(row.id);
      picks.push({ role, id: row.id, name: m.name, href: m.page });
      return [{ b: { strongest: 'Strongest', value: 'Best value', middle: 'Middle ground', budget: 'Budget' }[role] }, ': ', mlink(P, row.id), ` (${standingText(t, row)}; ${usd(row.price)}). `, why || ''];
    };
    const dropped = rec.total - rec.considered;
    if (c.tools && !c.toolsAsked && dropped > 0) filters.push('with tool calling');
    const head = filters.length && dropped > 0
      ? [`For `, taskLink(t), `, filtered to models ${filters.join(', ')} (${rec.considered} of ${rec.total} on the board):`]
      : [`For `, taskLink(t), `, here is what our data shows today:`];
    blocks.push(head);
    const sameTop = rec.value && rec.value.id === s.id;
    const order = lead === 'budget' ? ['budget', 'middle', 'value', 'strongest'] : ['strongest', 'value', 'middle', 'budget'];
    const done = new Set();
    for (const role of order) {
      const row = rec[role];
      if (!row || done.has(row.id) || (role === 'value' && sameTop)) continue; // value said with the strongest pick
      done.add(row.id);
      let why = '';
      if (role === 'strongest' && sameTop) why = rec.leader && s.id === rec.leader.id
        ? 'No cheaper model is close to it on this board, so it is also the value pick.'
        : 'No cheaper model that fits is as close to #1, so it is also the value pick.';
      if (role === 'value' && rec.strongest.price && row.price != null) {
        const save = Math.min(row.price > 0 ? 99 : 100, Math.round((1 - row.price / rec.strongest.price) * 100));
        if (save > 0) why = `About ${save}% cheaper than ${P.byId.get(rec.strongest.id).name} and still close to #1 (${t.kind === 'elo' ? 'it wins 45% or more of head-to-head votes against #1' : 'its 95% interval overlaps #1\u2019s'}).`;
      }
      if (role === 'middle') { if (rec.value && rec.value.id !== s.id) continue; why = `The cheapest of the ten strongest${filters.length ? ' that fit' : ''}.`; }
      if (role === 'budget') why = t.kind === 'elo' ? 'The cheapest model that still wins 30% or more of head-to-head votes against #1.' : 'The cheapest model that is measurably better than the average model on this board.';
      blocks.push(say(role, row, why));
    }
    if (sameTop && lead === 'budget' && !done.has(s.id)) { done.add(s.id); blocks.push(say('strongest', s, 'No cheaper model is close to it on this board.')); }
    if (!rec.value && rec.strongest) blocks.push([`None of the models that fit is close to #1 on this board.`]);
    if (rec.leader && s.id !== rec.leader.id) blocks.push([`The board\u2019s overall #1, `, mlink(P, rec.leader.id), `, doesn\u2019t fit your conditions.`]);
    if (!filters.length && rec.tied.length) {
      const names = rec.tied.slice(0, 3).map(r => P.byId.get(r.id)?.name).filter(Boolean);
      blocks.push([`Uncertainty: ${rec.tied.length} other model${rec.tied.length > 1 ? 's are' : ' is'} within the 95% interval of #1 (${names.join(', ')}${rec.tied.length > 3 ? ', and more' : ''}), so this data can\u2019t separate them from the leader.`]);
    }
    if (sm && AGENT_TASKS.has(t.id) === false && t.kind === 'elo') blocks.push([`This board is human preference votes, not a pass/fail test, so treat small gaps as noise.`]);
    if (AGENT_TASKS.has(t.id)) blocks.push([`Agent scores compare each model with the average model on real agent sessions; points are only comparable within this board.`]);
    return { t, blocks, picks, confidence: q.taskFromWords ? 'high' : 'low', filters };
  }

  function answerModel(q, index, P) {
    const m = P.byId.get(q.models[0]);
    const blocks = [], picks = [{ role: 'asked', id: m.id, name: m.name, href: m.page }];
    const ranks = index.tasks.map(t => ({ t, row: t.rows.find(r => r.id === m.id) })).filter(x => x.row);
    const weights = m.open ? `open weights${m.licence ? (m.licence === 'other' ? " (maker's own licence)" : ' (' + (m.licence_name || m.licence) + ' licence)') : ', licence not listed'}${m.non_commercial ? ', non-commercial use only' : ''}; ` : '';
    const facts = `${m.provider}; ${weights}${usd(m.blended)} (input $${m.in}, output $${m.out}); ${ctxText(m.ctx)}; ${m.tools ? 'tool calling' : 'no tool calling'}; ${m.images ? 'takes images' : 'text only'}; listed ${day(m.released)}.`;
    blocks.push([mlink(P, m.id), `: ${facts}`, ...(m.open && m.weights_url ? [' ', { text: 'Download page', href: m.weights_url }, '.'] : [])]);
    let tasksUsed = [];
    if (q.task) {
      const t = P.tasks.get(q.task), row = t.rows.find(r => r.id === m.id);
      tasksUsed = [t];
      if (!row) blocks.push([`It isn\u2019t on the `, taskLink(t), ` board in our data, so I can\u2019t rank it there.`]);
      else {
        blocks.push([`On `, taskLink(t), `: ${standingText(t, row)}.`]);
        const rec = recommend(index, { task: t.id });
        if (rec.value && rec.value.id !== m.id && rec.value.price != null && row.price != null && rec.value.price < row.price && rec.value.rank <= row.rank)
          blocks.push([`For less money, `, mlink(P, rec.value.id), ` ranks as well or better there (${standingText(t, rec.value)}; ${usd(rec.value.price)}).`]);
        else if (rec.leader && rec.leader.id !== m.id) blocks.push([`The leader there is `, mlink(P, rec.leader.id), ` (${usd(rec.leader.price)}).`]);
      }
    } else if (ranks.length) {
      const top = ranks.sort((a, b) => a.row.rank - b.row.rank).slice(0, 3);
      tasksUsed = top.map(x => x.t);
      blocks.push([`Its best boards: `, ...top.flatMap((x, i) => [i ? '; ' : '', taskLink(x.t), ` (${place(x.t, x.row)})`]), '.']);
    } else blocks.push([`It isn\u2019t on any capability board yet, only in the price catalog.`]);
    if (m.price_varies) blocks.push([`Its price changes by time of day, so the figure above is the listed base price.`]);
    return { blocks, picks, tasksUsed, confidence: 'high' };
  }

  function answerCompare(q, index, P) {
    const t = P.tasks.get(q.task || 'general');
    const ms = q.models.slice(0, 4).map(id => P.byId.get(id));
    const rows = ms.map(m => ({ m, row: t.rows.find(r => r.id === m.id) }));
    const blocks = [[`On `, taskLink(t), `:`]];
    for (const { m, row } of rows) blocks.push(row ? [mlink(P, m.id), `: ${standingText(t, row)}; ${usd(row.price)}.`] : [mlink(P, m.id), `: not on this board in our data; ${usd(m.blended)}.`]);
    const ranked = rows.filter(x => x.row).sort((a, b) => a.row.rank - b.row.rank);
    if (ranked.length >= 2) {
      const [a, b] = ranked;
      if (overlap(a.row.ci, b.row.ci)) blocks.push([`Their 95% intervals overlap, so this data can\u2019t separate ${a.m.name} and ${b.m.name}. `, a.row.price != null && b.row.price != null && a.row.price !== b.row.price ? `On price, ${(a.row.price < b.row.price ? a : b).m.name} is cheaper.` : '']);
      else blocks.push([`${a.m.name} is ahead beyond the measurement uncertainty. `, a.row.price != null && b.row.price != null && b.row.price < a.row.price ? `${b.m.name} costs ${Math.round((1 - b.row.price / a.row.price) * 100)}% less.` : '']);
    }
    if (!q.task) blocks.push([`I compared them on the general board. Name a task (for example \u201cfor coding\u201d) to compare on that board.`]);
    return { blocks, picks: ms.map(m => ({ role: 'compared', id: m.id, name: m.name, href: m.page })), tasksUsed: [t], confidence: q.task ? 'high' : 'medium' };
  }

  function answerFrameworks(q, index, P) {
    const toks = norm(q.question);
    const named = index.frameworks.filter(f => phraseIn(toks, f.name) || phraseIn(toks, f.id.replace(/-/g, ' ')));
    const blocks = [];
    if (named.length) {
      for (const f of named.slice(0, 3)) blocks.push([{ text: f.name, href: f.repo }, `: ${f.category || 'agent framework'}, ${f.language || 'language not listed'}, ${f.stars != null ? f.stars.toLocaleString('en-US') + ' GitHub stars' : 'stars not listed'}, last code push ${day(f.pushed_at)}${f.license ? ', ' + f.license + ' licence' : ''}.`]);
    } else {
      const top = index.frameworks.slice().sort((a, b) => (b.stars || 0) - (a.stars || 0)).slice(0, 5);
      blocks.push([`The most-adopted agent frameworks we track, by GitHub stars:`]);
      top.forEach((f, i) => blocks.push([`${i + 1}. `, { text: f.name, href: f.repo }, ` (${f.category || 'framework'}, ${f.language || '?'}): ${(f.stars || 0).toLocaleString('en-US')} stars.`]));
    }
    blocks.push([`Stars measure adoption, not how well a framework does a task. We haven\u2019t tested frameworks head to head yet, so pick on fit with your stack. `, { text: 'All frameworks', href: '/frameworks.html' }, '.']);
    return { blocks, picks: [], tasksUsed: [], confidence: named.length ? 'high' : 'medium', extraSources: [{ text: `${index.sources.github?.label || 'GitHub'}, read ${day(index.data_as_of.frameworks_retrieved_at)}`, href: index.sources.github?.url || 'https://api.github.com' }] };
  }

  function answerMethodology(index) {
    const src = Object.values(index.sources);
    return {
      blocks: [
        [`Every ranking here comes from a named outside source that we fetch daily and link: `, ...src.flatMap((s, i) => [i ? ', ' : '', { text: s.label, href: s.url }]), '.'],
        [`Prices come from the provider catalog. We publish the formulas and the confidence intervals, and nobody can pay to change a ranking. `, { text: 'How we rank', href: '/methodology.html' }, ' and ', { text: 'conflicts of interest', href: '/conflicts.html' }, '.'],
        [`This answer box only repeats that same data; it doesn\u2019t use a language model to make anything up.`],
      ], picks: [], tasksUsed: [], confidence: 'high',
    };
  }

  const FOLLOWUPS = {
    general: ['Which model is best for coding?', 'What is the cheapest good model for agents?', 'Which model handles long documents?'],
    coding: ['Best open-weight model for coding?', 'Which coding model takes screenshots?', 'Which model is best for agents?'],
    agentic: ['Which model is most reliable at tool calls?', 'Cheapest good model for agents?', 'Which agent frameworks are most used?'],
  };

  /** Main entry: question + index -> answer object (see top of file). */
  function answer(question, index) {
    const P = prep(index);
    const q = parse(question, index);
    let r;
    if (q.intent === 'personal') r = { blocks: [[`That looks like it includes a key, an email address or a phone number. I don\u2019t need any of that to answer, so please ask again without it.`]], picks: [], tasksUsed: [], confidence: 'high' };
    else if (q.intent === 'help') r = { blocks: [[`Ask which AI model to use for a task, for example \u201cbest model for coding under $5\u201d, \u201cClaude Fable 5.2 vs GPT-6.3 Astra for agents\u201d or \u201ccheapest model that reads images\u201d.`]], picks: [], tasksUsed: [], confidence: 'high' };
    else if (q.intent === 'out_of_scope') r = { blocks: [[`I can only answer questions about AI models and agent frameworks, from the data on this site. Try asking which model to use for a task, or `, { text: 'browse the boards', href: '/router.html' }, '.']], picks: [], tasksUsed: [], confidence: 'high' };
    else if (q.intent === 'methodology') r = answerMethodology(index);
    else if (q.intent === 'frameworks') r = answerFrameworks(q, index, P);
    else if (q.intent === 'compare') r = answerCompare(q, index, P);
    else if (q.intent === 'model' || q.intent === 'price') r = answerModel(q, index, P);
    else { r = answerRecommend(q, index, P); r.tasksUsed = [r.t]; }

    const blocks = r.blocks.slice();
    for (const n of q.notes) blocks.push([n]);
    const t = r.t || (q.task && P.tasks.get(q.task));
    const readAs = q.intent === 'recommend'
      ? `${t ? t.label : 'General assistant'}${(r.filters || []).length ? ', ' + r.filters.join(', ') : ''}${q.constraints.cheap && !q.constraints.best ? ', cheapest first' : ''}`
      : { compare: 'Comparison', model: 'About one model', price: 'Price of one model', frameworks: 'Agent frameworks', methodology: 'How the data works', personal: 'Contains personal details', help: 'Help', out_of_scope: 'Outside what this site covers' }[q.intent];
    if (q.intent === 'recommend' && !q.taskFromWords) blocks.push([`I didn\u2019t see a task in your question, so I used the general board. Say what it\u2019s for (coding, agents, writing, maths\u2026) for a sharper answer.`]);
    return {
      engine: ENGINE,
      intent: q.intent,
      read_as: readAs,
      confidence: r.confidence,
      blocks,
      picks: r.picks,
      sources: dedupe([...sourcesFor(index, r.tasksUsed || []), ...(r.extraSources || [])]),
      followups: (FOLLOWUPS[(t && t.id) || 'general'] || FOLLOWUPS.general).filter(f => norm(f).join(' ') !== norm(q.question).join(' ')),
      data_as_of: { built: index.generated_at, ...index.data_as_of },
    };
  }

  /** Answer -> Markdown (API, transcripts, MCP). Links stay site-relative unless absolute. */
  function toMarkdown(a, base) {
    const href = h => (h && h.startsWith('/') && base ? base.replace(/\/$/, '') + h : h);
    const seg = s => (typeof s === 'string' ? s : s.b ? `**${s.b}**` : `[${s.text}](${href(s.href)})`);
    const body = a.blocks.map(b => b.map(seg).join('')).join('\n\n');
    const src = a.sources.length ? '\n\nSources:\n' + a.sources.map(s => `- [${s.text}](${href(s.href)})`).join('\n') : '';
    return `${body}${src}`;
  }

  /**
   * Answer -> DocumentFragment, for the Ask page and the chat bubble. Built
   * with createElement and textContent only; links are kept to this site's own
   * paths or https addresses copied from the index.
   */
  function renderAnswer(a, doc) {
    const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const safe = h => (typeof h === 'string' && (/^\/[^/]/.test(h) || /^https:\/\//.test(h)) ? h : null);
    const seg = s => {
      if (typeof s === 'string') return doc.createTextNode(s);
      if (s.b) return el('b', null, s.b);
      const h = safe(s.href);
      if (!h) return doc.createTextNode(s.text || '');
      const x = el('a', null, s.text); x.href = h;
      if (/^https:/.test(h)) x.rel = 'noopener';
      return x;
    };
    const f = doc.createDocumentFragment();
    const ra = el('p', 'alb-readas');
    ra.appendChild(doc.createTextNode('I read this as: '));
    ra.appendChild(el('b', null, a.read_as));
    if (a.confidence === 'low') ra.appendChild(el('span', 'alb-guess', ' (a guess; add the task for a sharper answer)'));
    f.appendChild(ra);
    for (const b of a.blocks) { const p = el('p'); b.forEach(s => p.appendChild(seg(s))); f.appendChild(p); }
    if (a.sources.length) {
      const d = el('details', 'alb-sources');
      d.appendChild(el('summary', null, `Sources and data date (built ${String(a.data_as_of.built).slice(0, 10)})`));
      const ul = el('ul');
      for (const s of a.sources) { const li = el('li'); li.appendChild(seg({ text: s.text, href: s.href })); ul.appendChild(li); }
      d.appendChild(ul); f.appendChild(d);
    }
    if (a.followups && a.followups.length) {
      const c = el('div', 'alb-chips'); c.setAttribute('aria-label', 'Related questions');
      for (const q of a.followups) { const b = el('button', null, q); b.type = 'button'; b.setAttribute('data-q', q); c.appendChild(b); }
      f.appendChild(c);
    }
    return f;
  }

  return { ENGINE, MAX_Q, parse, recommend, answer, toMarkdown, renderAnswer, norm };
});
