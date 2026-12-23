// How a model's standing against its board leader is stated, by board type.
//
// The two kinds of Arena board measure different things, so they get different
// words and never a shared "% of leader strength":
//
//  * Elo boards (text categories): the rating gap converts to a head-to-head
//    win chance against the leader (Elo's own logistic, 400-point scale). 50%
//    means even odds (equal ratings) and is the best possible value.
//  * Agent boards (Agent Arena): the score is an IPS estimate of the effect of
//    choosing that model versus the average model (0 = average, negative =
//    below average), with a 95% CI. Only differences are comparable and no win
//    chance is defined, so we state the gap in score points (score x 100,
//    "pts"). The outcome measured differs by agent board, so points are only
//    comparable within one board.
//
// Tiers used by the picks, also published per model in the API:
//   leader       rank 1
//   near_parity  Elo: wins >= 45% of head-to-head votes vs the leader.
//                Agent: its 95% CI overlaps the leader's. Overlap means this
//                data can't separate the two; it is not proof they are equal.
//   budget_tier  Elo: wins >= 30% vs the leader.
//                Agent: the lower end of its 95% CI is above 0, i.e. it is
//                measurably better than the average model on that board.
//   below        everything else
// The Elo thresholds are the site's long-standing 90% / 60% of parity.

const ELO_NEAR = 0.45, ELO_BUDGET = 0.30;
const TIERS = ['leader', 'near_parity', 'budget_tier', 'below'];

/** Route payload, a route model's capability, or an older snapshot's route. */
function isElo(r) {
  if (!r) return false;
  if (r.standing?.kind) return r.standing.kind === 'elo';
  if (r.capability_metric?.scale) return String(r.capability_metric.scale).startsWith('Elo');
  return r.scale === 'elo';
}

/** Gap behind the leader in the board's display points: Elo points, or agent score x100. */
function pointsBehind(m, r) {
  const c = m.capability || m;
  const raw = c.points_behind_leader;
  if (raw == null) return null;
  return isElo(r) ? +raw.toFixed(1) : +(raw * 100).toFixed(2);
}

/** Head-to-head win chance against the leader, Elo boards only (0..0.5). */
const winChance = (m, r) => isElo(r) ? ((m.capability || m).win_prob_vs_leader ?? null) : null;

const fmtPts = (v) => (Math.abs(v) < 0.05 ? 0 : Math.abs(v)).toFixed(1);
const isZero = (v) => Math.abs(v) < 0.05;
const fmtElo = (v) => String(Math.round(Math.abs(v)));

/** Compact standing for tables and rows: "lead", "−5.3 pts", "48% win". */
function short(m, r, isLeader) {
  if (isLeader) return 'lead';
  if (isElo(r)) {
    const w = winChance(m, r);
    return w == null ? '—' : `${Math.round(w * 100)}% win`;
  }
  const p = pointsBehind(m, r);
  return p == null ? '—' : isZero(p) ? '0 pts' : `−${fmtPts(p)} pts`;
}

/** Clause for prose ("it is 5.3 points behind the leader ..."). */
function phrase(m, r, isLeader) {
  if (isLeader) return 'it is the leader';
  if (isElo(r)) {
    const w = winChance(m, r);
    return w == null ? 'it has no comparison available' : `it would win about ${Math.round(w * 100)}% of head-to-head votes against the leader`;
  }
  const p = pointsBehind(m, r);
  return p == null ? 'it has no comparison available'
    : isZero(p) ? "it is less than 0.1 points behind the leader on Arena's agent score" : `it is ${fmtPts(p)} points behind the leader on Arena's agent score`;
}

/** Sort value for "closest to the leader" within one board (higher = closer). */
const closeness = (m, r) => isElo(r) ? (winChance(m, r) ?? -1) : -(pointsBehind(m, r) ?? 1e9);

/** Tier of a route model, given the leader's entry. */
function tierOf(e, top, elo) {
  if (e === top || e.id === top.id) return 'leader';
  const c = e.capability, t = top.capability;
  if (elo) {
    const w = c.win_prob_vs_leader;
    return w >= ELO_NEAR ? 'near_parity' : w >= ELO_BUDGET ? 'budget_tier' : 'below';
  }
  const tied = (c.ci_upper != null && t.ci_lower != null) ? c.ci_upper >= t.ci_lower : c.score >= t.score;
  if (tied) return 'near_parity';
  const aboveAvg = c.ci_lower != null ? c.ci_lower > 0 : c.score > 0;
  return aboveAvg ? 'budget_tier' : 'below';
}

const atLeast = (tier, floor) => TIERS.indexOf(tier) <= TIERS.indexOf(floor);

const MEANING = {
  elo: "Elo boards: the gap to the leader is stated as a head-to-head win chance (Elo's logistic on the rating gap). 50% means even odds against the leader (equal ratings) and is the best possible value; it is not a percentage of the leader's quality. score_points_behind_leader on these boards is the gap in Elo points.",
  agent: "Agent boards: Arena's agent score is an estimate of the effect of choosing this model versus the average model (0 = average, negative = below average), with a 95% confidence interval. Only differences between scores are comparable, so the gap to the leader is stated in score points (score x 100). Points measure a different outcome on each agent board, so compare them only within one board. A ratio of two scores is not a strength. When two models' 95% intervals overlap, this data can't separate them; that is not proof they are equal.",
};

const RULES = {
  elo: {
    near_parity: 'it wins at least 45% of head-to-head votes against the leader, where 50% is even odds',
    budget_tier: 'it wins at least 30% of head-to-head votes against the leader',
  },
  agent: {
    near_parity: "its 95% confidence interval overlaps the leader's, so this data can't separate it from the leader (overlap is not proof that they are equal)",
    budget_tier: 'the lower end of its 95% confidence interval is above 0, so it is measurably better than the average model on this board',
  },
};

// Short human labels for the tiers, by board type. The API values in TIERS stay
// as they are for compatibility; these say what each tier's rule actually is.
const LABELS = {
  elo: { leader: 'leader', near_parity: 'close to the leader (45%+ head-to-head)', budget_tier: 'budget (30%+ head-to-head)', below: 'below the budget tier' },
  agent: { leader: 'leader', near_parity: "interval overlaps the leader's", budget_tier: 'interval above the average model', below: 'not measurably above the average model' },
};

// What tier_vs_leader does and doesn't say, for the API and the methodology.
const TIER_MEANING = "tier_vs_leader groups models by the rule written under near_parity and budget_tier. On agent boards near_parity only says the model's 95% interval overlaps the leader's: the gap is within the measurement uncertainty, not shown to be zero. It is not a claim that the two models are equal.";

// The homepage standings table: one column header, its unit, the cell text and
// a one-line plain explainer, worded per board type. Agent cells are the gap as
// a positive number of points ("5.4 pts"); the header already says "behind".
const TABLE = {
  agent: {
    head: 'Behind #1', unit: 'agent-score pts', axis: 'pts behind #1',
    explainer: "Points = how far a model's Arena agent score is below the #1 model's, × 100 (a higher score is better; the leader is 0). Price = blended cost per million tokens from OpenRouter (3 input : 1 output).",
  },
  elo: {
    head: 'Win chance vs #1', unit: 'head-to-head', axis: 'win % vs #1',
    explainer: "Win chance = how often a model would win a head-to-head vote against the #1 model, from Arena's Elo ratings (50% = even odds). Price = blended cost per million tokens from OpenRouter (3 input : 1 output).",
  },
};
const tableText = (r) => TABLE[isElo(r) ? 'elo' : 'agent'];

/** Cell for the homepage table: "leads", "5.4 pts" or "48%". */
function tableCell(m, r, isLeader) {
  if (isLeader) return 'leads';
  if (isElo(r)) {
    const w = winChance(m, r);
    return w == null ? '—' : `${Math.round(w * 100)}%`;
  }
  const p = pointsBehind(m, r);
  return p == null ? '—' : isZero(p) ? '<0.1 pts' : `${fmtPts(p)} pts`;
}

module.exports = { TABLE, tableText, tableCell, LABELS, TIER_MEANING, isElo, pointsBehind, winChance, short, phrase, closeness, tierOf, atLeast, fmtPts, fmtElo, TIERS, MEANING, RULES, ELO_NEAR, ELO_BUDGET };
