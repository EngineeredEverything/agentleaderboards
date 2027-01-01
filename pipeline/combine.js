// Combined rankings: one board from several independent sources.
//
// No single leaderboard is right about every model, so each board can average
// several. Sources measure different things on different scales (Arena Elo,
// benchmark pass rates, index points), and each covers a different set of
// models, so a plain average of raw numbers would be meaningless. The method:
//
//  1. ANCHOR. The source that covers the most models on the board (Arena for
//     every board today) sets the scale. It gives the scale, not extra weight.
//  2. LINK every other source to that scale with the models both have scored
//     (at least MIN_OVERLAP of them). The link is a straight line fitted with
//     Theil-Sen (the median of all pairwise slopes), which one odd model can't
//     drag. A source whose line slopes the wrong way (it disagrees with the
//     anchor about which models are better) is not used, and the board says so.
//     Linking, not percentiles: a source that only scores strong models would
//     otherwise push its weakest model to the bottom of the board.
//  3. AVERAGE each model's values on that scale, weighted by source. A source
//     that lacks a model is left out of that model's average, never filled in.
//     Every source counts the same unless its weight says otherwise, the anchor
//     included. A model seen by only one source keeps that source's value, and
//     the row says how many sources it rests on.
//  4. SHOW every source per row: raw value, value on the board's scale, weight,
//     date and link. spread = the gap between its highest and lowest source.
//
// Everything here is published on each board as combined_method, so anyone can
// recompute a rank from the source values.

'use strict';

const MIN_OVERLAP = 8;

const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };

/** Theil-Sen fit y = a + b x on paired points. null if fewer than two distinct x. */
function theilSen(pairs) {
  const slopes = [];
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
    const dx = pairs[j][0] - pairs[i][0];
    if (dx !== 0) slopes.push((pairs[j][1] - pairs[i][1]) / dx);
  }
  if (!slopes.length) return null;
  const b = median(slopes);
  const a = median(pairs.map(([x, y]) => y - b * x));
  return { a, b };
}

/**
 * combine(sources) -> { method, rows: { id: {...} }, used: [...], skipped: [...] }
 * sources: [{ key, label, measures, url, date, weight, values: { id: number } }]
 * The first source with the most values is the anchor.
 */
function combine(sources) {
  const withData = sources.filter(s => s && Object.keys(s.values || {}).length);
  if (!withData.length) return null;
  const anchor = [...withData].sort((a, b) => Object.keys(b.values).length - Object.keys(a.values).length)[0];
  const used = [{ key: anchor.key, link: { a: 0, b: 1 }, overlap: Object.keys(anchor.values).length, anchor: true }];
  const skipped = [];
  for (const s of withData) {
    if (s === anchor) continue;
    const pairs = Object.keys(s.values).filter(id => id in anchor.values).map(id => [s.values[id], anchor.values[id]]);
    if (pairs.length < MIN_OVERLAP) { skipped.push({ key: s.key, why: `only ${pairs.length} models in common with ${anchor.label} (need ${MIN_OVERLAP})` }); continue; }
    const fit = theilSen(pairs);
    if (!fit || !(fit.b > 0)) { skipped.push({ key: s.key, why: `it orders models the opposite way to ${anchor.label}, so no fair link exists` }); continue; }
    used.push({ key: s.key, link: fit, overlap: pairs.length });
  }
  const byKey = Object.fromEntries(withData.map(s => [s.key, s]));
  const ids = new Set(used.flatMap(u => Object.keys(byKey[u.key].values)));
  const rows = {};
  for (const id of ids) {
    const parts = [];
    for (const u of used) {
      const s = byKey[u.key], raw = s.values[id];
      if (raw == null) continue;
      parts.push({ key: s.key, label: s.label, raw, on_board_scale: +(u.link.a + u.link.b * raw).toFixed(1), weight: s.weight ?? 1, date: s.date || null, url: s.url || null });
    }
    const wsum = parts.reduce((t, p) => t + p.weight, 0);
    const mean = parts.reduce((t, p) => t + p.weight * p.on_board_scale, 0) / wsum;
    const scaled = parts.map(p => p.on_board_scale);
    rows[id] = {
      score: +mean.toFixed(1), sources_used: parts.length, sources_possible: used.length,
      spread: +(Math.max(...scaled) - Math.min(...scaled)).toFixed(1), parts,
    };
  }
  const order = Object.entries(rows).sort((a, b) => b[1].score - a[1].score).map(([id]) => id);
  order.forEach((id, i) => { rows[id].rank = i + 1; });
  return {
    method: {
      scale: `${anchor.label} (the source that covers the most models sets the scale; it gets no extra weight)`,
      link: `each other source is mapped onto that scale with a Theil-Sen line fitted on the models both have scored (at least ${MIN_OVERLAP})`,
      average: 'weighted mean of the sources that scored the model; a missing source is left out, never estimated',
      coverage: 'each row says how many of the sources scored it (sources_used of sources_possible) and the spread between its highest and lowest source on the board scale',
      sources: used.map(u => ({ key: u.key, label: byKey[u.key].label, measures: byKey[u.key].measures, weight: byKey[u.key].weight ?? 1, date: byKey[u.key].date || null, url: byKey[u.key].url || null, models: Object.keys(byKey[u.key].values).length, overlap_with_anchor: u.overlap, link: u.anchor ? 'anchor' : { intercept: +u.link.a.toFixed(2), slope: +u.link.b.toFixed(4) } })),
      not_used: skipped.map(s => ({ key: s.key, label: byKey[s.key].label, why: s.why })),
    },
    rows, order,
  };
}

module.exports = { combine, theilSen, median, MIN_OVERLAP };
