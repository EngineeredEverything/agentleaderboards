// Source audit: every ranked position must be backed by the source it cites.
//
// Runs inside build.js after the boards are computed and BEFORE any file is
// written, so a failure leaves yesterday's site in place instead of publishing
// a wrong board. It re-derives each row from the raw Arena snapshot
// (data/sources/lmarena.json) and checks:
//
//   1. the row's Arena entry (measured_variant) exists in the source board,
//      with the same score, votes and Arena rank;
//   2. it is the model's best-scoring entry among its effort variants, so a
//      weaker variant never stands in for a stronger one;
//   3. the board is in score order and its published date matches the source;
//   4. no Arena entry that plausibly IS a priced model is missing because the
//      names are spelled differently (same words in a different order, or the
//      same name with different separators): those fail the build, because a
//      missing model makes every rank below it wrong;
//   5. the source is fresh (a warning past 14 days, not a failure).
//
// Arena entries that no API host sells are not errors: they are listed on each
// board's provenance.not_on_board with the reason. Names that look alike but are
// verified different models can be listed in data/audit-allow.json:
//   { "arena_names": ["Some Arena Name"] }
// with the reason in a commit message.

'use strict';

const STALE_DAYS = 14;

const squash = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
// Same words in any order, but numbers keep their order: "glm-4-5" and
// "glm-5-4" are different versions, not a reordering.
const words = s => {
  const t = String(s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return t.filter(w => !/^\d+$/.test(w)).sort().join(' ') + ' | ' + t.filter(w => /^\d+$/.test(w)).join('.');
};
// A catalog name in the same normalized form as an Arena family key.
const relaxed = (matcher, name) => { const t = matcher.tiers(name); return t.length ? t[t.length - 1].key : ''; };

/**
 * audit({ routes, boards, models, matcher, router, allow, now }) ->
 *   { status: 'pass' | 'fail', checked_at, boards: { task: {...} }, failures: [], warnings: [] }
 */
function audit({ routes, boards, models, matcher, router, allow = [], now = Date.now() }) {
  const failures = [], warnings = [];
  const allowSet = new Set(allow);
  const out = {};
  const taskBoard = Object.fromEntries(router.TASKS.map(t => [t.id, t.board]));

  for (const [task, r] of Object.entries(routes)) {
    const src = boards[taskBoard[task]];
    const f = (msg) => failures.push(`${task}: ${msg}`);
    if (!src) { f('no source board in the Arena snapshot'); continue; }
    const rows = matcher.dedupeRows(src.models); // one row per Arena name, as the build uses
    const byName = new Map(rows.map(x => [x.model_name, x]));
    const idx = matcher.indexArenaRows(rows);
    let exact = 0, effort = 0, version = 0;

    if (r.capability_metric.published !== src.published) f(`published ${r.capability_metric.published} but the source says ${src.published}`);
    const age = (now - Date.parse(src.published)) / 864e5;
    if (age > STALE_DAYS) warnings.push(`${task}: Arena data published ${src.published}, ${Math.floor(age)} days ago`);

    r.models.forEach((m, i) => {
      const c = m.capability;
      const row = byName.get(c.measured_variant);
      if (!row) { f(`#${i + 1} ${m.id}: Arena entry "${c.measured_variant}" is not in the source`); return; }
      if (Math.abs(row.score - c.score) > 1e-6) f(`#${i + 1} ${m.id}: score ${c.score} but the source has ${row.score}`);
      if ((row.votes ?? null) !== (c.votes ?? null)) f(`#${i + 1} ${m.id}: votes ${c.votes} but the source has ${row.votes}`);
      if ((row.rank ?? null) !== (c.rank_on_board ?? null)) f(`#${i + 1} ${m.id}: Arena rank ${c.rank_on_board} but the source has ${row.rank}`);
      const again = matcher.lookup(idx, m.id);
      if (!again || again.model_name !== c.measured_variant) f(`#${i + 1} ${m.id}: re-matching picks "${again && again.model_name}", not "${c.measured_variant}"`);
      // best variant: no sibling entry of the same model scores higher
      const fam = router.familyKey(matcher, row.model_name, row.organization);
      const better = rows.find(x => x.score > row.score && router.familyKey(matcher, x.model_name, x.organization) === fam
        && matcher.tiers(x.model_name)[0].key === matcher.tiers(row.model_name)[0].key);
      if (better) f(`#${i + 1} ${m.id}: uses "${row.model_name}" (${row.score}) though "${better.model_name}" scores ${better.score}`);
      const otherName = rows.find(x => x.score > row.score && router.familyKey(matcher, x.model_name, x.organization) === fam
        && matcher.tiers(x.model_name)[0].key !== matcher.tiers(row.model_name)[0].key);
      if (otherName) warnings.push(`${task}: ${m.id} uses "${row.model_name}" (${row.score}); Arena also lists "${otherName.model_name}" at ${otherName.score}, kept apart because the names differ beyond an effort setting`);
      if (i > 0 && r.models[i - 1].capability.score < c.score) f(`#${i + 1} ${m.id}: out of score order`);
      if (c.match === 'exact') exact++; else if (c.match === 'effort-variant') effort++; else version++;
    });

    // Names that are the same model spelled differently.
    const catalog = models.filter(m => router.blended(m) != null).map(m => ({ id: m.id, provider: m.id.split('/')[0], name: relaxed(matcher, m.id.split('/').slice(1).join('/')) }));
    const onBoard = new Set(r.models.map(m => m.id));
    // Re-derive the full list (the board file keeps only the top 40).
    const full = router.notOnBoardRows({ ...src, models: rows }, r.models, models, matcher, idx);
    for (const x of full) {
      if (x.reason !== 'not_in_price_catalog' || allowSet.has(x.arena_name)) continue;
      const fam = router.familyKey(matcher, x.arena_name, x.organization);
      if (!fam) continue;
      const [prov, key] = [fam.split('/')[0], fam.split('/').slice(1).join('/')];
      const twin = catalog.find(c => c.provider === prov && !onBoard.has(c.id)
        && (squash(c.name) === squash(key) || words(c.name) === words(key)));
      if (twin) f(`Arena "${x.arena_name}" looks like ${twin.id} but did not match it: ranks below #${r.models.findIndex(m => m.capability.score < x.score) + 1} would be off`);
    }

    out[task] = {
      arena_board: src.board, arena_category: src.category, published: src.published,
      rows: r.models.length, exact_name: exact, effort_variant: effort, version_normalized: version,
      not_on_board: full.length,
    };
  }
  return { status: failures.length ? 'fail' : 'pass', checked_at: new Date(now).toISOString(), stale_after_days: STALE_DAYS, boards: out, failures, warnings };
}

module.exports = { audit, STALE_DAYS };
