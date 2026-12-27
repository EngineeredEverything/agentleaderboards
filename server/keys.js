// API keys an agent can get by itself: one POST, no account, no dashboard.
//
//   POST   /api/v1/keys                 {agent_name, accept_terms: true} -> key, shown once
//   GET    /api/v1/keys/me              Bearer key -> tier, limits, use today, expiry
//   DELETE /api/v1/keys/me              Bearer key -> key revoked
//   POST   /api/v1/keys/claim/lookup    {code} -> which agent a claim link is for
//   POST   /api/v1/keys/claim           {code, action: "claim" | "block"}
//
// How it stays small and safe:
//  * The data endpoints stay open with no key. A key only raises limits on the
//    endpoints that run code (/api/v1/ask today; /api/v1/choose and
//    /api/v1/outcomes when the router work ships), and lets us reach a key's
//    owner by revoking it rather than blocking an address.
//  * A new key works at once with a small daily limit and expires in 30 days.
//    The response carries a claim link for the person who runs the agent:
//    claiming removes the 30-day expiry and raises the limit; blocking revokes
//    the key. Claiming asks for nothing personal.
//  * We keep a SHA-256 of each key and claim code, never the key itself, plus
//    the agent name, tier, dates and a per-day call count. No prompts, no
//    addresses: sign-up limits use per-process salted hashes held in memory.
//  * Keys look like alb_<id>_<secret>_<check>. The check lets us reject typos
//    without a lookup and lets secret scanners recognise a leaked key.
//
// No dependencies. State is one JSON file written atomically (ALB_KEYS_STATE).

'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const TIERS = {
  unclaimed: { perMinute: 30, perDay: 500, expiresDays: 30 },
  claimed: { perMinute: 120, perDay: 5000, idleDays: 365 },
};
// perIpPerDay and claimsPerIpPerDay stop one connection from minting keys and
// claiming them itself all day: the agent gets the claim code too, so without a
// cap it could turn 5 keys an hour into 5 claimed keys an hour (600,000 calls a day).
const SIGNUP = { perIpPerHour: 5, perIpPerDay: 20, globalPerHour: 200, maxKeys: 50000, claimTriesPerIpPerHour: 20, claimsPerIpPerDay: 3 };
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const DAY = 86400e3;
const RETAIN_ENDED_DAYS = 90; // revoked or expired keys are deleted this long after they end

function b62(bytes) {
  let s = '';
  for (const b of bytes) s += B62[b % 62];
  return s;
}
const rand = n => b62(crypto.randomBytes(n));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const check = body => b62(crypto.createHash('sha256').update('alb-check:' + body).digest()).slice(0, 6);

/** alb_<10 id>_<32 secret>_<6 check> */
function makeKey() {
  const id = rand(10), secret = rand(32);
  const body = `alb_${id}_${secret}`;
  return { key: `${body}_${check(body)}`, id };
}
/** Shape and checksum only; null when it can't be one of ours. */
function parseKey(key) {
  const m = /^alb_([0-9A-Za-z]{10})_([0-9A-Za-z]{32})_([0-9A-Za-z]{6})$/.exec(String(key || ''));
  if (!m) return null;
  return check(`alb_${m[1]}_${m[2]}`) === m[3] ? { id: m[1] } : null;
}
/** XXXX-XXXX, no look-alike letters, easy to read aloud. */
function makeClaimCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += A[b[i] % A.length] + (i === 3 ? '-' : '');
  return s;
}
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function cleanName(s) {
  if (typeof s !== 'string') return null;
  const t = s.normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f<>]/g, '').replace(/\s+/g, ' ').trim();
  return t.length >= 2 && t.length <= 64 ? t : null;
}

class KeyStore {
  /**
   * @param {object} o
   * @param {string} o.file  JSON state file (ALB_KEYS_STATE); null keeps it in memory (tests)
   * @param {string} o.base  site URL for links in responses
   * @param {() => number} [o.now]
   */
  constructor({ file = null, base = 'https://agentleaderboards.com', now = () => Date.now() } = {}) {
    this.file = file; this.base = base; this.now = now;
    this.salt = crypto.randomBytes(16);
    this.signups = new Map(); // hashed ip -> new keys this hour
    this.claimTries = new Map(); // hashed ip -> claim-code tries this hour
    this.dayKey = ''; this.signupsDay = new Map(); this.claimsDay = new Map(); // hashed ip -> new keys / claims today
    this.globalHour = ''; this.globalN = 0;
    this.minute = new Map(); // key id -> {m, n}
    this.keys = {}; this.claims = {}; // id -> record; sha(code) -> id
    this.dirty = false; this.timer = null;
    if (file) this.load();
  }

  load() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.keys = j.keys || {}; this.claims = j.claims || {};
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (this.prune()) this.touch();
  }
  /** Deletes keys that ended (revoked, or past expiry) more than RETAIN_ENDED_DAYS ago,
   *  with their claim codes. The privacy page states this period. Returns how many went. */
  prune() {
    const t = this.now(), cut = RETAIN_ENDED_DAYS * DAY;
    const gone = new Set();
    for (const [id, r] of Object.entries(this.keys)) {
      const ended = r.revoked_at ? Date.parse(r.revoked_at) : (r.expires_at && Date.parse(r.expires_at) < t ? Date.parse(r.expires_at) : null);
      if (ended != null && t - ended > cut) { delete this.keys[id]; gone.add(id); }
    }
    if (gone.size) for (const [c, id] of Object.entries(this.claims)) if (gone.has(id)) delete this.claims[c];
    return gone.size;
  }
  save() {
    this.prune();
    if (!this.file) { this.dirty = false; return; }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, keys: this.keys, claims: this.claims }), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    this.dirty = false;
  }
  touch() {
    this.dirty = true;
    if (this.file && !this.timer) this.timer = setTimeout(() => { this.timer = null; try { this.save(); } catch (e) { console.error('keys not saved:', e.message); } }, 2000).unref();
  }
  flush() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } if (this.dirty) this.save(); }

  /** Day counters (sign-ups and claims per connection), memory only like the hourly ones. */
  rollDay() {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (day !== this.dayKey) { this.dayKey = day; this.signupsDay.clear(); this.claimsDay.clear(); }
  }
  ipHash(ip) { return crypto.createHmac('sha256', this.salt).update(String(ip)).digest('base64url').slice(0, 16); }

  /** Sign-up limits: per address per hour, everyone per hour, total keys. */
  signupLimited(ip) {
    const t = this.now(), hour = new Date(t).toISOString().slice(0, 13);
    if (hour !== this.globalHour) { this.globalHour = hour; this.globalN = 0; this.signups.clear(); this.claimTries.clear(); }
    if (this.globalN >= SIGNUP.globalPerHour) return { status: 429, retry_after: 3600 - Math.floor(t / 1000) % 3600, error: 'signup_busy', message: 'Too many new keys this hour. Try again later; the data endpoints need no key.' };
    // Only live keys count: ended keys are kept 90 days for the record, and
    // counting them let a burst of throwaway sign-ups close sign-up for months.
    if (Object.values(this.keys).filter(r => !r.revoked_at).length >= SIGNUP.maxKeys) return { status: 503, error: 'signup_closed', message: 'New keys are paused. The data endpoints need no key.' };
    const h = this.ipHash(ip), n = this.signups.get(h) || 0;
    if (n >= SIGNUP.perIpPerHour) return { status: 429, retry_after: 3600 - Math.floor(t / 1000) % 3600, error: 'signup_rate_limited', message: `At most ${SIGNUP.perIpPerHour} new keys an hour from one connection. Reuse the key you have.` };
    this.rollDay();
    if ((this.signupsDay.get(h) || 0) >= SIGNUP.perIpPerDay) return { status: 429, retry_after: Math.ceil((Date.parse(this.dayKey) + DAY - t) / 1000), error: 'signup_rate_limited', message: `At most ${SIGNUP.perIpPerDay} new keys a day from one connection. Reuse the key you have.` };
    return null;
  }

  /** Claim codes are short enough to type, so guessing them is capped per address. */
  claimLimited(ip) {
    const t = this.now(), hour = new Date(t).toISOString().slice(0, 13);
    if (hour !== this.globalHour) { this.globalHour = hour; this.globalN = 0; this.signups.clear(); this.claimTries.clear(); }
    const h = this.ipHash(ip), n = this.claimTries.get(h) || 0;
    if (n >= SIGNUP.claimTriesPerIpPerHour) return { status: 429, retry_after: 3600 - Math.floor(t / 1000) % 3600, error: 'claim_rate_limited', message: 'Too many claim attempts from this connection. Try again in an hour.' };
    this.claimTries.set(h, n + 1);
    return null;
  }

  /** POST /api/v1/keys */
  create(body, ip) {
    if (!body || typeof body !== 'object') return { status: 400, error: 'bad_request', message: 'Send JSON: {"agent_name": "...", "accept_terms": true}' };
    const name = cleanName(body.agent_name);
    if (!name) return { status: 400, error: 'agent_name', message: 'agent_name is required: 2 to 64 characters naming your agent or app.' };
    if (body.accept_terms !== true) return { status: 400, error: 'accept_terms', message: `Read the terms at ${this.base}/api-terms.html and send "accept_terms": true. You accept them for the person or company that runs you.` };
    const limited = this.signupLimited(ip);
    if (limited) return limited;

    const { key, id } = makeKey();
    let code; do { code = makeClaimCode(); } while (this.claims[sha(normCode(code))]);
    const t = this.now();
    this.keys[id] = {
      id, hash: sha(key), agent_name: name, tier: 'unclaimed',
      created_at: new Date(t).toISOString(), expires_at: new Date(t + TIERS.unclaimed.expiresDays * DAY).toISOString(),
      claimed_at: null, revoked_at: null, revoked_by: null, last_used: null, day: null, used_today: 0, used_total: 0,
      terms_accepted_at: new Date(t).toISOString(),
    };
    this.claims[sha(normCode(code))] = id;
    const h = this.ipHash(ip);
    this.signups.set(h, (this.signups.get(h) || 0) + 1); this.globalN++;
    this.signupsDay.set(h, (this.signupsDay.get(h) || 0) + 1);
    this.touch();
    return {
      status: 201,
      body: {
        api_key: key,
        shown_once: true,
        key_id: id,
        agent_name: name,
        tier: 'unclaimed',
        limits: this.limits('unclaimed'),
        expires_at: this.keys[id].expires_at,
        use: { header: 'Authorization: Bearer <api_key>', endpoints: this.keyedEndpoints(), data_endpoints_need_no_key: `${this.base}/api/v1/index.json` },
        claim: {
          url: `${this.base}/keys/claim.html#${code}`,
          code,
          message: 'Give this link to the person or team that runs you. Claiming keeps the key past 30 days and raises the daily limit; blocking revokes it. Claiming asks for nothing personal.',
          claimed_limits: this.limits('claimed'),
        },
        terms_url: `${this.base}/api-terms.html`,
        docs_url: `${this.base}/api.html#keys`,
        store_it: 'We keep only a hash of this key, so it cannot be shown again. If you lose it, make a new one.',
      },
    };
  }

  limits(tier) {
    const l = TIERS[tier];
    return { per_minute: l.perMinute, per_day: l.perDay, ...(l.expiresDays ? { expires_after_days: l.expiresDays } : { expires_after_idle_days: l.idleDays }) };
  }
  keyedEndpoints() {
    return [{ path: '/api/v1/ask', what: 'Plain-language model questions, at your key\'s limits instead of the shared per-connection limit' },
      { path: '/api/v1/route-prompt', what: 'Send a prompt and limits, get its task type and the best-value model (same limits as ask)' },
      { path: '/api/v1/keys/me', what: 'Your key\'s tier, limits and use today' }];
  }

  /** Checks a bearer key. {rec} or {status, error, message}. Expired keys are revoked here. */
  verify(header) {
    const m = /^Bearer\s+(\S+)$/i.exec(String(header || '').trim());
    if (!m) return this.missing();
    const p = parseKey(m[1]);
    const rec = p && this.keys[p.id];
    const ok = rec && crypto.timingSafeEqual(Buffer.from(rec.hash, 'hex'), Buffer.from(sha(m[1]), 'hex'));
    if (!ok) return { status: 401, error: 'invalid_key', message: `This key is not one of ours or was mistyped. Get a new one with POST ${this.base}/api/v1/keys.`, signup: this.signupHint() };
    if (rec.revoked_at) return { status: 401, error: 'revoked_key', message: `This key was revoked (${rec.revoked_by}). Get a new one with POST ${this.base}/api/v1/keys.`, signup: this.signupHint() };
    const t = this.now();
    const idle = rec.tier === 'claimed' && rec.last_used && t - Date.parse(rec.last_used) > TIERS.claimed.idleDays * DAY;
    if ((rec.expires_at && t > Date.parse(rec.expires_at)) || idle) {
      rec.revoked_at = new Date(t).toISOString(); rec.revoked_by = 'expired'; this.touch();
      return { status: 401, error: 'expired_key', message: `This key expired. Unclaimed keys last ${TIERS.unclaimed.expiresDays} days; ask the person who runs you to open the claim link next time. Get a new one with POST ${this.base}/api/v1/keys.`, signup: this.signupHint() };
    }
    return { rec };
  }
  missing() {
    return { status: 401, error: 'missing_key', message: `Send Authorization: Bearer <api_key>. Get a free key in one request: POST ${this.base}/api/v1/keys with {"agent_name": "...", "accept_terms": true}.`, signup: this.signupHint() };
  }
  signupHint() {
    return { method: 'POST', url: `${this.base}/api/v1/keys`, body: { agent_name: 'your-agent-name', accept_terms: true }, terms_url: `${this.base}/api-terms.html` };
  }

  /** Counts one call against the key. null when allowed, else a 429. */
  charge(rec) {
    const t = this.now(), l = TIERS[rec.tier];
    const day = new Date(t).toISOString().slice(0, 10), m = Math.floor(t / 60000);
    if (rec.day !== day) { rec.day = day; rec.used_today = 0; }
    const mm = this.minute.get(rec.id);
    const inMinute = mm && mm.m === m ? mm.n : 0;
    if (inMinute >= l.perMinute) return { status: 429, retry_after: 60 - Math.floor(t / 1000) % 60, error: 'rate_limited', message: `At most ${l.perMinute} calls a minute on a ${rec.tier} key.` };
    if (rec.used_today >= l.perDay) {
      return { status: 429, retry_after: Math.ceil((Date.parse(day) + DAY - t) / 1000), error: 'daily_limit', message: `Daily limit of ${l.perDay} calls reached for this key.${rec.tier === 'unclaimed' ? ' The person who runs you can claim the key for a higher limit.' : ''}`, upgrade: { paid_tier: 'not offered yet' } };
    }
    this.minute.set(rec.id, { m, n: inMinute + 1 });
    rec.used_today++; rec.used_total++; rec.last_used = new Date(t).toISOString();
    this.touch();
    return null;
  }

  /** GET /api/v1/keys/me */
  me(rec) {
    return {
      key_id: rec.id, agent_name: rec.agent_name, tier: rec.tier, limits: this.limits(rec.tier),
      used_today: rec.day === new Date(this.now()).toISOString().slice(0, 10) ? rec.used_today : 0,
      created_at: rec.created_at, claimed_at: rec.claimed_at, expires_at: rec.expires_at, last_used: rec.last_used,
      terms_url: `${this.base}/api-terms.html`,
    };
  }
  /** DELETE /api/v1/keys/me */
  revoke(rec, by = 'owner') {
    if (!rec.revoked_at) { rec.revoked_at = new Date(this.now()).toISOString(); rec.revoked_by = by; this.touch(); }
    return { key_id: rec.id, revoked_at: rec.revoked_at };
  }

  claimRecord(code) {
    const id = this.claims[sha(normCode(code))];
    return id ? this.keys[id] : null;
  }
  /** POST /api/v1/keys/claim/lookup: enough for a person to recognise their agent, nothing more. */
  claimLookup(code) {
    const rec = this.claimRecord(code);
    if (!rec) return { status: 404, error: 'unknown_code', message: 'No key has this claim code. Check the link the agent gave you.' };
    return { status: 200, body: { agent_name: rec.agent_name, created_at: rec.created_at, tier: rec.tier, revoked: !!rec.revoked_at, expires_at: rec.expires_at, claimed_limits: this.limits('claimed') } };
  }
  /** POST /api/v1/keys/claim {code, action}. ip caps claims per connection a day. */
  claim(code, action, ip = '?') {
    const rec = this.claimRecord(code);
    if (!rec) return { status: 404, error: 'unknown_code', message: 'No key has this claim code.' };
    if (action === 'block') return { status: 200, body: { agent_name: rec.agent_name, ...this.revoke(rec, 'blocked from claim link') } };
    if (action !== 'claim') return { status: 400, error: 'action', message: 'action must be "claim" or "block".' };
    if (rec.revoked_at) return { status: 409, error: 'revoked_key', message: 'This key is already revoked or expired. The agent can make a new one.' };
    if (rec.tier !== 'claimed') {
      this.rollDay();
      const h = this.ipHash(ip), n = this.claimsDay.get(h) || 0;
      if (n >= SIGNUP.claimsPerIpPerDay) return { status: 429, retry_after: Math.ceil((Date.parse(this.dayKey) + DAY - this.now()) / 1000), error: 'claim_rate_limited', message: `At most ${SIGNUP.claimsPerIpPerDay} keys can be claimed a day from one connection. The key keeps working at its current limits; try again tomorrow.` };
      this.claimsDay.set(h, n + 1);
      rec.tier = 'claimed'; rec.claimed_at = new Date(this.now()).toISOString(); rec.expires_at = null;
      if (!rec.last_used) rec.last_used = rec.claimed_at;
      this.touch();
    }
    return { status: 200, body: { agent_name: rec.agent_name, tier: rec.tier, claimed_at: rec.claimed_at, limits: this.limits('claimed') } };
  }

  /** Counts only, for /api/v1/keys/health. */
  stats() {
    const all = Object.values(this.keys), live = all.filter(r => !r.revoked_at);
    return { keys: all.length, live: live.length, claimed: live.filter(r => r.tier === 'claimed').length, calls_today: live.reduce((s, r) => s + (r.day === new Date(this.now()).toISOString().slice(0, 10) ? r.used_today : 0), 0) };
  }
}

module.exports = { RETAIN_ENDED_DAYS, KeyStore, TIERS, SIGNUP, makeKey, parseKey, makeClaimCode, cleanName, sha };
