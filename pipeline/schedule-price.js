// Prices that change by time of day (e.g. a peak and an off-peak rate).
//
// For such models the catalog's top-level price is whatever applies at the
// moment of the fetch, so with checks every 15 minutes the headline would
// flip between rates through the day and rankings would follow the clock.
// Instead the headline is the average over a week of the scheduled rates:
// what a steady workload actually pays. The full schedule stays in
// price_schedule. Context-length tiers (min_prompt_tokens) are not time
// schedules and are left alone.

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const hhmmToMin = v => Math.floor(v / 100) * 60 + (v % 100);

function isTimeSchedule(overrides) {
  return Array.isArray(overrides) && overrides.some(o => Array.isArray(o.utc_days));
}

// Returns { prompt, completion } in USD per token, or null when the schedule
// doesn't cover (nearly) the whole week, in which case the caller keeps the
// catalog price.
function weeklyAverage(pricing) {
  const ov = (pricing && pricing.overrides) || [];
  if (!isTimeSchedule(ov)) return null;
  let minutes = 0, sumP = 0, sumC = 0;
  const covered = new Set();
  for (const o of ov) {
    if (!Array.isArray(o.utc_days)) continue;
    const p = parseFloat(o.prompt), c = parseFloat(o.completion);
    if (!Number.isFinite(p) || !Number.isFinite(c)) continue;
    const start = o.utc_start == null ? 0 : hhmmToMin(o.utc_start);
    let end = o.utc_end == null ? 1440 : hhmmToMin(o.utc_end);
    if (end <= start) end = 1440; // utc_end 0 means midnight, the end of the day
    for (const day of o.utc_days) {
      const di = DAYS.indexOf(String(day).toLowerCase());
      if (di < 0) continue;
      for (let t = start; t < end; t++) {
        const key = di * 1440 + t;
        if (covered.has(key)) continue; // first matching rule wins
        covered.add(key);
        minutes++; sumP += p; sumC += c;
      }
    }
  }
  if (minutes < 7 * 1440 * 0.99) return null;
  return { prompt: sumP / minutes, completion: sumC / minutes };
}

// A key that changes only when the published schedule changes, not when the
// clock moves from one rate to another (used by quick-refresh).
function scheduleKey(pricing) {
  return JSON.stringify((pricing && pricing.overrides) || []);
}

module.exports = { isTimeSchedule, weeklyAverage, scheduleKey };
