// Price range across hosts for open-weight models.
//
// OpenRouter's catalog gives one price per model: its top provider's. An
// open-weight model is often sold by many hosts at very different prices
// (Dec 25 spot check: one model's catalog price was 88x its cheapest host).
// fetch.js reads each open-weight model's endpoint list into
// data/sources/host_prices.json; this module turns that into a range.
//
// We show the range next to the catalog price and leave ranking on the
// catalog price for now: a switch of the ranking basis is a separate decision.

const BLEND = (i, o) => (i * 3 + o) / 4; // same weighting as router.blended
const LOW_PRECISION = /^(u?int[1-4]|n?v?fp[1-4]|mxfp4|nvfp4|q[1-4].*)$/i;

function perMtok(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n * 1e6 : null;
}

// endpoints: [{ provider_name, pricing: { prompt, completion }, quantization, status }]
function rangeFor(endpoints) {
  const rows = (endpoints || [])
    .filter(e => e && e.pricing && (e.status == null || e.status >= 0))
    .map(e => ({ provider: e.provider_name || e.name || 'unknown', quantization: e.quantization || null,
      input: perMtok(e.pricing.prompt), output: perMtok(e.pricing.completion) }))
    .filter(r => r.input != null && r.output != null)
    .map(r => ({ ...r, blended: BLEND(r.input, r.output) }))
    .sort((a, b) => a.blended - b.blended);
  if (rows.length < 2) return null; // one host: the catalog price already is the market
  // 4-bit and lower endpoints are a materially different product from the
  // fp8/bf16 service most buyers assume, so the range is over the other hosts
  // and the cheapest low-precision host is named separately.
  const low = rows.filter(r => LOW_PRECISION.test(r.quantization || ''));
  const full = rows.filter(r => !LOW_PRECISION.test(r.quantization || ''));
  const base = full.length >= 2 ? full : rows;
  const lowNote = base === full && low.length && low[0].blended < full[0].blended
    ? { provider: low[0].provider, quantization: low[0].quantization, blended_per_mtok: +low[0].blended.toFixed(4) } : null;
  return summarize(base, lowNote, rows.length);
}

function summarize(rows, lowNote, totalHosts) {
  const mid = rows.length >> 1;
  const median = rows.length % 2 ? rows[mid].blended : (rows[mid - 1].blended + rows[mid].blended) / 2;
  const r4 = x => +x.toFixed(4);
  return {
    hosts: totalHosts,
    hosts_in_range: rows.length,
    min_blended_per_mtok: r4(rows[0].blended),
    median_blended_per_mtok: r4(median),
    max_blended_per_mtok: r4(rows[rows.length - 1].blended),
    cheapest: { provider: rows[0].provider, quantization: rows[0].quantization,
      input_per_mtok: r4(rows[0].input), output_per_mtok: r4(rows[0].output) },
    cheaper_low_precision: lowNote, // null unless a 4-bit-or-lower host undercuts the range
  };
}

module.exports = { rangeFor, BLEND };
