// ── Settings ─────────────────────────────────────────────
// Your budget: blended price in US dollars per million tokens.
// AgentLeaderboards blends input and output prices 3:1.
const BUDGET = 2.00;
// Only watch models that support tool calling (what agents need).
const TOOLS_ONLY = true;
// Optional: only watch these model ids, e.g. ['openai/gpt-6.3-astra'].
// Leave empty to watch every model on the board.
const WATCH = [];
// n8n only saves memory between runs of an active workflow, so a manual
// test run always looks like the first day. Set this to true to fake a
// "yesterday" and see a sample alert, then set it back to false.
const TEST_MODE = false;
// ─────────────────────────────────────────────────────────

const data = $input.first().json;
const models = (data.models || []).filter(m =>
  m.price_blended_per_mtok != null &&
  (!TOOLS_ONLY || m.tool_calling) &&
  (WATCH.length === 0 || WATCH.includes(m.id)));

// Yesterday's prices, kept by n8n between production runs.
const memory = $getWorkflowStaticData('global');
let yesterday = memory.prices || null;

const today = {};
for (const m of models) today[m.id] = m.price_blended_per_mtok;

if (TEST_MODE) {
  // Pretend the two cheapest models under budget cost double yesterday.
  yesterday = { ...today };
  models.filter(m => m.price_blended_per_mtok <= BUDGET && m.price_blended_per_mtok > BUDGET / 2)
    .slice(0, 2).forEach(m => { yesterday[m.id] = BUDGET * 1.5; });
} else {
  memory.prices = today;
  memory.checkedAt = data.generated_at;
}

// First run: nothing to compare with yet, so remember today and stop.
if (!yesterday) return [];

const drops = models
  .filter(m => m.price_blended_per_mtok <= BUDGET && yesterday[m.id] != null && yesterday[m.id] > BUDGET)
  .map(m => ({ id: m.id, name: m.name, provider: m.provider_name, was: yesterday[m.id], now: m.price_blended_per_mtok }))
  .sort((a, b) => a.now - b.now);

// Nothing crossed under the budget today: return no items, so Slack stays quiet.
if (drops.length === 0) return [];

const lines = drops.map(d => `• *${d.name}* (${d.provider}): $${d.was.toFixed(2)} → $${d.now.toFixed(2)} per 1M tokens`);
return [{ json: {
  drops,
  text: `:chart_with_downwards_trend: ${drops.length} model${drops.length > 1 ? 's' : ''} dropped under your $${BUDGET.toFixed(2)} budget${TEST_MODE ? ' (test run)' : ''}:\n${lines.join('\n')}\nCompare them: https://agentleaderboards.com/router.html`,
} }];
