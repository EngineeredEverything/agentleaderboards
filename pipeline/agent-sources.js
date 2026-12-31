// Fetch stage for the agent board: published results for whole agents (tool +
// model), not bare models. One snapshot per source in data/sources/, written by
// fetch.js. The parsers are pure so the tests can run them on fixtures.
//
// Every parser throws when the page no longer looks as expected. fetch.js then
// keeps the last good snapshot, so a redesign upstream shows as old data with
// an old date, never as wrong data with a new one.

'use strict';

const TBENCH_URL = 'https://www.tbench.ai/';
const TAU_BASE = 'https://raw.githubusercontent.com/sierra-research/tau2-bench/main/web/leaderboard/public/submissions/';
const OPEN_AGENT_URL = 'https://datasets-server.huggingface.co/rows?dataset=open-agent-leaderboard/results&config=default&split=train';

/** The JSON array that starts at s[i] === '[', found by matching brackets outside strings. */
function arrayAt(s, i) {
  let depth = 0, inStr = false;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (inStr) { if (c === '\\') j++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { depth--; if (!depth) return JSON.parse(s.slice(i, j + 1)); }
  }
  throw new Error('unterminated array');
}

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = v => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 160) : null);
const https = v => (typeof v === 'string' && /^https:\/\/[^\s"'<>]+$/.test(v) ? v : null);

/** Terminal-Bench: the page carries its leaderboard rows as JSON in the Next.js stream. */
function parseTerminalBench(html) {
  let s = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) s += JSON.parse(`"${m[1]}"`);
  const version = (s.match(/"Resolution rate of ","Terminal-Bench (\d+(?:\.\d+)*)"/) || [])[1];
  if (!version) throw new Error('Terminal-Bench version not found');
  const boards = [];
  for (let i = s.indexOf('"rows":[{"id":'); i >= 0; i = s.indexOf('"rows":[{"id":', i + 1)) {
    const rows = arrayAt(s, i + 7);
    if (rows[0]?.metrics && rows[0].metadata?.agent_display) boards.push(rows);
  }
  // Two different boards on the page would make "which version is this?" a guess.
  if (new Set(boards.map(b => b[0].leaderboard_id)).size !== 1) throw new Error(`expected one Terminal-Bench board, found ${boards.length}`);
  const entries = boards[0].filter(r => r.status === 'display').map(r => {
    const m = r.metadata, x = r.metrics;
    return {
      id: text(r.id), agent: text(m.agent_display?.label), agent_url: https(m.agent_display?.url), agent_org: text(m.agent_org?.label),
      model: text(m.model_display?.label), model_org: text(m.model_org?.label), effort: text(m.reasoning_effort),
      score: num(x.accuracy), ci95: num(x.accuracy_ci95_half_width), solved: num(x.successes), trials: num(x.n_trials),
      cost_usd: num(x.total_cost_usd), tokens: num(x.total_tokens), avg_seconds: num(x.avg_trial_duration_sec),
      // The day the row was posted. metadata.date is the MODEL's release date (the board's own column header says so).
      date: /^\d{4}-\d{2}-\d{2}T/.test(r.created_at || '') ? r.created_at.slice(0, 10) : null, model_released: text(m.date),
    };
  });
  if (entries.length < 10) throw new Error(`Terminal-Bench board has only ${entries.length} rows`);
  for (const e of entries) {
    if (!e.agent || !e.model || !e.date || e.score == null || e.score < 0 || e.score > 100) throw new Error('Terminal-Bench row shape changed');
    // The score must be the solved share it claims to be, or the columns moved.
    if (e.trials && e.solved != null && Math.abs(e.solved / e.trials * 100 - e.score) > 0.6) throw new Error(`Terminal-Bench score and solves disagree for ${e.agent} + ${e.model}`);
  }
  return { version, entries };
}

/** One tau-bench submission file. Contact names and e-mails in it are never kept. */
function parseTauSubmission(id, d) {
  const domains = {};
  for (const [k, v] of Object.entries(d.results || {})) {
    if (!v || num(v.pass_1) == null) continue;
    domains[k] = { pass_1: v.pass_1, pass_4: num(v.pass_4), setup: text(v.retrieval_config) };
  }
  return { id, name: text(d.model_name), org: text(d.model_organization), submitted_by: text(d.submitting_organization),
    type: d.submission_type === 'custom' ? 'custom' : 'standard', effort: text(d.reasoning_effort), date: text(d.submission_date),
    runs_public: d.trajectories_available === true, version: text(d.methodology?.tau2_bench_version), domains };
}

function parseOpenAgentRows(rows) {
  const out = rows.map(r => ({ agent: text(r.agent_name), benchmark: text(r.benchmark), model: text(r.model_name),
    score: num(r.benchmark_score), sessions: num(r.total_sessions), solved: num(r.successful_sessions), cost_usd: num(r.total_agent_cost) }));
  if (out.length < 50 || out.some(r => !r.agent || !r.benchmark || !r.model || r.score == null || r.score < 0 || r.score > 1)) throw new Error('Open Agent Leaderboard rows changed shape');
  return out;
}

/** The three fetch jobs. `get(url, accept)` and `save(name, payload, url)` come from fetch.js. */
function jobs(get, save) {
  const pause = ms => new Promise(r => setTimeout(r, ms));
  return [
    ['agent_terminalbench', async () => save('agent_terminalbench', parseTerminalBench(await get(TBENCH_URL, 'text/html')), TBENCH_URL)],
    ['agent_tau', async () => {
      const manifest = await get(TAU_BASE + 'manifest.json');
      if (!Array.isArray(manifest.submissions) || manifest.submissions.length < 10) throw new Error('tau-bench manifest looks wrong');
      const entries = [];
      for (const id of manifest.submissions) {
        if (!/^[\w.-]+$/.test(id)) continue;
        entries.push(parseTauSubmission(id, await get(`${TAU_BASE}${id}/submission.json`)));
        await pause(100);
      }
      save('agent_tau', { entries }, 'https://github.com/sierra-research/tau2-bench');
    }],
    ['agent_open', async () => {
      const rows = [];
      for (let offset = 0, total = 1; offset < total && offset < 5000; offset += 100) {
        const d = await get(`${OPEN_AGENT_URL}&offset=${offset}&length=100`);
        total = d.num_rows_total; rows.push(...d.rows.map(r => r.row));
      }
      const info = await get('https://huggingface.co/api/datasets/open-agent-leaderboard/results');
      save('agent_open', { last_modified: String(info.lastModified || '').slice(0, 10) || null, rows: parseOpenAgentRows(rows) }, 'https://huggingface.co/datasets/open-agent-leaderboard/results');
    }],
  ];
}

module.exports = { parseTerminalBench, parseTauSubmission, parseOpenAgentRows, arrayAt, jobs };
