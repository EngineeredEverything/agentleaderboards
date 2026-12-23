// Shared, dependency-free helpers for the living tapestry (weave.js), its
// server-side export (history-export.js) and its demonstration data
// (weave-demo.js).
//
// Everything here is deterministic: dates are plain UTC YYYY-MM-DD strings,
// variation comes from hashes of stable ids (never Math.random), and the same
// input always produces the same output.

const crypto = require('crypto');

const SCHEMA = 'agentleaderboards/weave-observations';
const SCHEMA_VERSION = 1;

// ---------- dates (UTC calendar days) ----------

const DAY_MS = 86400e3;
/** Whole days since 1970-01-01 for a YYYY-MM-DD string. */
const dayNum = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const isoOf = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const addDays = (iso, k) => isoOf(dayNum(iso) + k);
/** Every calendar day from..to inclusive. */
function dateRange(from, to) {
  const out = [];
  for (let n = dayNum(from), end = dayNum(to); n <= end; n++) out.push(isoOf(n));
  return out;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 3" */
const shortDate = (iso) => `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}`;
/** "3 Dec 2026" */
const longDate = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;

// ---------- hashing and seeded variation ----------

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
/** 32-bit unsigned hash of a string (first 8 hex digits of its SHA-256). */
const hash32 = (s) => parseInt(sha256(s).slice(0, 8), 16) >>> 0;
/** A number in [0, 1) fixed by the given key. */
const unit = (key) => hash32(key) / 4294967296;

/** Seeded PRNG (mulberry32). Same seed, same sequence, on every machine. */
function prng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : hash32(seed);
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable, URL- and CSS-safe key for a model id: "anthropic/claude-x-5.2" -> "anthropic-claude-x-5-2". */
const strandKey = (id) => String(id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------- methodology versions ----------

/**
 * A methodology is what decides a day's ordering: which published metric, on
 * which scale, ranked how. Its version is a short hash of that description, so
 * any change in it shows up as a new version (a visible seam in the weave).
 */
// The scale's wording is a description, not the method: on Dec 22 the agent
// boards' scale text changed from "Bradley-Terry score" to "Arena agent score"
// with no change to the data or the ordering. So the version hashes the kind of
// scale, and the wording is kept for display only.
function scaleKind(scale) {
  const s = String(scale || '');
  if (/^elo/i.test(s)) return 'elo-rating';
  if (/bradley-terry|arena agent score/i.test(s)) return 'arena-agent-score';
  return s || null;
}

function methodologyOf(metric) {
  const m = {
    metric: metric?.name ?? null,
    scale: metric?.scale ?? null,
    source: metric?.source ?? null,
    ranking: 'Position in the board\'s models[] list: capability score, highest first, among models this site tracks.',
  };
  const key = { ...m, scale: scaleKind(m.scale) };
  return { version: `m-${sha256(JSON.stringify(key)).slice(0, 8)}`, ...m };
}

/**
 * Exports made before scaleKind existed hashed the scale's wording, so a
 * rewording looked like a method change. Re-derive each day's version from its
 * stored methodology so seams only mark real changes. Deterministic; the file
 * itself is left as exported.
 */
function canonicalMethods(obs) {
  if (!obs || !obs.methodologies) return obs;
  const map = {}, methodologies = {};
  for (const [v, m] of Object.entries(obs.methodologies)) {
    const c = methodologyOf({ name: m.metric, scale: m.scale, source: m.source });
    map[v] = c.version;
    if (!methodologies[c.version]) methodologies[c.version] = { ...m, version: c.version, scale_wording: [m.scale] };
    else if (!methodologies[c.version].scale_wording.includes(m.scale)) methodologies[c.version].scale_wording.push(m.scale);
  }
  const days = (obs.days || []).map(d => (d.methodology_version && map[d.methodology_version] && map[d.methodology_version] !== d.methodology_version)
    ? { ...d, methodology_version: map[d.methodology_version] } : d);
  return { ...obs, methodologies, days };
}

// ---------- corrections (versioned revisions) ----------

/**
 * Observations as they stood at a given revision. A correction never edits a
 * day in place without a trace: each one records the revision it arrived in and
 * the value it replaced, so any published revision can be rebuilt exactly.
 */
function atRevision(obs, revision) {
  if (revision == null || revision >= (obs.revision ?? 1)) return obs;
  const later = (obs.corrections || []).filter(c => c.revision > revision)
    .sort((a, b) => b.revision - a.revision);
  const copy = JSON.parse(JSON.stringify(obs));
  for (const c of later) {
    const day = copy.days.find(d => d.date === c.date);
    const m = day?.models?.find(x => x.id === c.model_id);
    if (m) m[c.field] = c.from;
  }
  copy.revision = revision;
  copy.corrections = (obs.corrections || []).filter(c => c.revision <= revision);
  copy.revisions = (obs.revisions || []).filter(r => r.revision <= revision);
  return copy;
}

module.exports = {
  SCHEMA, SCHEMA_VERSION, dayNum, isoOf, addDays, dateRange, shortDate, longDate,
  sha256, hash32, unit, prng, strandKey, methodologyOf, canonicalMethods, scaleKind, atRevision,
};
