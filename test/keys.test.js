#!/usr/bin/env node
// Self-serve API key checks: an agent can get a key in one request, the key
// works at its own limits, nothing secret is stored, claim and block links do
// what they say, and every refusal tells the agent how to get a key.
//   npm run test:keys
// No network, no built site needed. Exits non-zero on the first failure.

'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { KeyStore, TIERS, SIGNUP, makeKey, parseKey, cleanName } = require('../server/keys.js');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`✓ ${name}`); } catch (e) { console.error(`✗ ${name}\n  ${e.stack || e.message}`); process.exit(1); }
}
const DAY = 86400e3;
const ok = { agent_name: 'test-agent', accept_terms: true };

(async () => {
  await test('keys have the alb_ shape and a checksum that catches typos', () => {
    const { key, id } = makeKey();
    assert.match(key, /^alb_[0-9A-Za-z]{10}_[0-9A-Za-z]{32}_[0-9A-Za-z]{6}$/);
    assert.deepStrictEqual(parseKey(key), { id });
    const typo = key.slice(0, 20) + (key[20] === 'a' ? 'b' : 'a') + key.slice(21);
    assert.strictEqual(parseKey(typo), null);
    assert.strictEqual(parseKey('sk-something'), null);
  });

  await test('agent names are cleaned and bounded', () => {
    assert.strictEqual(cleanName('  my <b>agent</b>\n v2 '), 'my bagent/b v2');
    assert.strictEqual(cleanName('x'), null);
    assert.strictEqual(cleanName('y'.repeat(65)), null);
    assert.strictEqual(cleanName(42), null);
  });

  await test('sign-up needs a name and an explicit accept_terms: true', () => {
    const s = new KeyStore();
    assert.strictEqual(s.create({}, '1.1.1.1').error, 'agent_name');
    assert.strictEqual(s.create({ agent_name: 'bot' }, '1.1.1.1').error, 'accept_terms');
    assert.strictEqual(s.create({ agent_name: 'bot', accept_terms: 'yes' }, '1.1.1.1').error, 'accept_terms');
    assert.strictEqual(s.create(ok, '1.1.1.1').status, 201);
  });

  await test('the key is shown once and only its hash is stored', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'albkeys-')), 'keys.json');
    const s = new KeyStore({ file });
    const r = s.create(ok, '1.1.1.1');
    s.flush();
    const disk = fs.readFileSync(file, 'utf8');
    assert(!disk.includes(r.body.api_key), 'raw key on disk');
    assert(!disk.includes(r.body.claim.code), 'raw claim code on disk');
    assert(!disk.includes('1.1.1.1'), 'address on disk');
    assert.strictEqual((fs.statSync(file).mode & 0o777), 0o600);
    const again = new KeyStore({ file });
    assert(again.verify('Bearer ' + r.body.api_key).rec, 'reloaded store accepts the key');
  });

  await test('a new key works at once at the unclaimed limits', () => {
    const s = new KeyStore();
    const r = s.create(ok, '1.1.1.1');
    assert.strictEqual(r.body.tier, 'unclaimed');
    assert.strictEqual(r.body.limits.per_day, TIERS.unclaimed.perDay);
    const v = s.verify('Bearer ' + r.body.api_key);
    assert(v.rec);
    assert.strictEqual(s.charge(v.rec), null);
    assert.strictEqual(s.me(v.rec).used_today, 1);
  });

  await test('missing, wrong and mistyped keys get a 401 that says how to sign up', () => {
    const s = new KeyStore();
    for (const h of [undefined, 'Basic abc', 'Bearer nope', 'Bearer ' + makeKey().key]) {
      const v = s.verify(h);
      assert.strictEqual(v.status, 401, String(h));
      assert.strictEqual(v.signup.method, 'POST');
      assert.match(v.signup.url, /\/api\/v1\/keys$/);
    }
  });

  await test('per-minute and per-day limits return 429 with retry_after', () => {
    let t = Date.parse('2026-12-24T10:00:00Z');
    const s = new KeyStore({ now: () => t });
    const rec = s.verify('Bearer ' + s.create(ok, '1.1.1.1').body.api_key).rec;
    for (let i = 0; i < TIERS.unclaimed.perMinute; i++) assert.strictEqual(s.charge(rec), null);
    const m = s.charge(rec);
    assert.strictEqual(m.status, 429); assert.strictEqual(m.error, 'rate_limited'); assert(m.retry_after > 0);
    for (let i = TIERS.unclaimed.perMinute; i < TIERS.unclaimed.perDay; i++) { if (i % TIERS.unclaimed.perMinute === 0) t += 60e3; assert.strictEqual(s.charge(rec), null); }
    t += 60e3;
    const d = s.charge(rec);
    assert.strictEqual(d.error, 'daily_limit'); assert(d.retry_after > 0);
    t = Date.parse('2026-12-25T00:00:01Z');
    assert.strictEqual(s.charge(rec), null, 'new day resets');
  });

  await test('sign-ups are capped per connection per hour and in total per hour', () => {
    let t = Date.parse('2026-12-24T10:00:00Z');
    const s = new KeyStore({ now: () => t });
    for (let i = 0; i < SIGNUP.perIpPerHour; i++) assert.strictEqual(s.create(ok, '2.2.2.2').status, 201);
    assert.strictEqual(s.create(ok, '2.2.2.2').error, 'signup_rate_limited');
    assert.strictEqual(s.create(ok, '3.3.3.3').status, 201, 'other connections unaffected');
    let n = s.globalN;
    for (let i = 0; n < SIGNUP.globalPerHour; i++) { const r = s.create(ok, `10.0.${i >> 8}.${i & 255}`); if (r.status === 201) n++; }
    assert.strictEqual(s.create(ok, '4.4.4.4').error, 'signup_busy');
    t += 3600e3;
    assert.strictEqual(s.create(ok, '2.2.2.2').status, 201, 'next hour opens again');
  });

  await test('unclaimed keys expire after 30 days; claiming removes the expiry and raises limits', () => {
    let t = Date.parse('2026-12-24T10:00:00Z');
    const s = new KeyStore({ now: () => t });
    const a = s.create(ok, '1.1.1.1').body, b = s.create(ok, '1.1.1.1').body;
    assert.strictEqual(s.claimLookup(b.claim.code).body.agent_name, 'test-agent');
    assert.strictEqual(s.claimLookup(b.claim.code.toLowerCase().replace('-', ' ')).status, 200, 'code typed loosely still works');
    const c = s.claim(b.claim.code, 'claim');
    assert.strictEqual(c.body.tier, 'claimed');
    assert.strictEqual(c.body.limits.per_day, TIERS.claimed.perDay);
    t += 31 * DAY;
    assert.strictEqual(s.verify('Bearer ' + a.api_key).error, 'expired_key');
    assert(s.verify('Bearer ' + b.api_key).rec, 'claimed key still works');
    assert.strictEqual(s.claim(a.claim.code, 'claim').status, 409, 'expired key cannot be claimed');
  });

  await test('block revokes the key; the owner can revoke it too', () => {
    const s = new KeyStore();
    const a = s.create(ok, '1.1.1.1').body, b = s.create(ok, '1.1.1.1').body;
    s.claim(a.claim.code, 'block');
    assert.strictEqual(s.verify('Bearer ' + a.api_key).error, 'revoked_key');
    s.revoke(s.verify('Bearer ' + b.api_key).rec);
    assert.strictEqual(s.verify('Bearer ' + b.api_key).error, 'revoked_key');
    assert.strictEqual(s.claimLookup('ZZZZ-ZZZZ').status, 404);
  });

  await test('claim-code guessing is capped per connection', () => {
    const s = new KeyStore();
    for (let i = 0; i < SIGNUP.claimTriesPerIpPerHour; i++) assert.strictEqual(s.claimLimited('5.5.5.5'), null);
    assert.strictEqual(s.claimLimited('5.5.5.5').error, 'claim_rate_limited');
  });

  // ---------- over HTTP, through the API process ----------
  const { server } = require('../server/ask-server.js');
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const call = (method, p, body, headers = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { ...(data ? { 'content-type': 'application/json' } : {}), ...headers } }, res => {
      let s = ''; res.on('data', c => s += c); res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, json: s ? JSON.parse(s) : null }));
    });
    req.on('error', reject); if (data) req.write(data); req.end();
  });

  let key;
  await test('HTTP: POST /api/v1/keys returns a working key and a claim link', async () => {
    const r = await call('POST', '/api/v1/keys', ok);
    assert.strictEqual(r.code, 201);
    assert.strictEqual(r.headers['cache-control'], 'no-store');
    assert.strictEqual(r.headers['access-control-allow-origin'], '*');
    assert.match(r.json.claim.url, /^https:\/\/agentleaderboards\.com\/keys\/claim\.html#[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    key = r.json.api_key;
    const me = await call('GET', '/api/v1/keys/me', undefined, { authorization: 'Bearer ' + key });
    assert.strictEqual(me.code, 200); assert.strictEqual(me.json.agent_name, 'test-agent');
  });

  await test('HTTP: GET /api/v1/keys explains how to sign up', async () => {
    const r = await call('GET', '/api/v1/keys');
    assert.strictEqual(r.code, 200); assert.strictEqual(r.json.method, 'POST'); assert(r.json.tiers.claimed);
  });

  await test('HTTP: a bad key on /api/v1/ask gets 401, WWW-Authenticate and a signup link', async () => {
    const r = await call('GET', '/api/v1/ask?q=best+model', undefined, { authorization: 'Bearer alb_nope' });
    assert.strictEqual(r.code, 401);
    assert.match(r.headers['www-authenticate'], /^Bearer /);
    assert.match(r.headers.link, /rel="signup"/);
    assert.strictEqual(r.json.signup.url, 'https://agentleaderboards.com/api/v1/keys');
  });

  await test('HTTP: claim lookup, claim, then DELETE revokes', async () => {
    const made = await call('POST', '/api/v1/keys', { agent_name: 'claim-me', accept_terms: true });
    const look = await call('POST', '/api/v1/keys/claim/lookup', { code: made.json.claim.code });
    assert.strictEqual(look.json.agent_name, 'claim-me');
    const c = await call('POST', '/api/v1/keys/claim', { code: made.json.claim.code, action: 'claim' });
    assert.strictEqual(c.json.tier, 'claimed');
    const del = await call('DELETE', '/api/v1/keys/me', undefined, { authorization: 'Bearer ' + made.json.api_key });
    assert.strictEqual(del.code, 200);
    const after = await call('GET', '/api/v1/keys/me', undefined, { authorization: 'Bearer ' + made.json.api_key });
    assert.strictEqual(after.json.error, 'revoked_key');
  });

  await test('HTTP: health shows counts only', async () => {
    const r = await call('GET', '/api/v1/keys/health');
    assert.strictEqual(r.code, 200);
    assert.deepStrictEqual(Object.keys(r.json).sort(), ['calls_today', 'claimed', 'keys', 'live', 'ok']);
  });

  await test('ended keys are deleted 90 days after they end, with their claim codes', async () => {
    const { KeyStore, RETAIN_ENDED_DAYS } = require('../server/keys.js');
    let now = Date.parse('2026-01-01T00:00:00Z');
    const ks = new KeyStore({ now: () => now });
    const a = ks.create({ agent_name: 'keep-me', accept_terms: true }, '1.1.1.1').body;
    const b = ks.create({ agent_name: 'revoke-me', accept_terms: true }, '1.1.1.2').body;
    ks.revoke(ks.verify('Bearer ' + b.api_key).rec);
    now += (RETAIN_ENDED_DAYS - 1) * 86400e3;
    assert.strictEqual(ks.prune(), 0);                       // revoked 89 days ago: kept
    now += 2 * 86400e3;
    assert.strictEqual(ks.prune(), 1);                       // b revoked 91 days ago: deleted
    assert.ok(!ks.keys[b.key_id] && !Object.values(ks.claims).includes(b.key_id));
    assert.ok(ks.keys[a.key_id]);                            // a expired on day 30, ended 61 days ago: kept
    now += 30 * 86400e3;
    assert.strictEqual(ks.prune(), 1);                       // a ended 91 days ago: deleted
    assert.strictEqual(Object.keys(ks.keys).length, 0);
  });

  await test('HTTP: a body of null, a number or an array gets 400 and the server keeps running', async () => {
    for (const p of ['/api/v1/ask', '/api/v1/keys', '/api/v1/keys/claim', '/api/v1/keys/claim/lookup', '/api/v1/route-prompt']) {
      for (const body of [null, 7, ['x'], 'text']) {
        const r = await call('POST', p, body, { 'x-forwarded-for': 'body-test' });
        assert.ok(r.code === 400, `${p} ${JSON.stringify(body)} -> ${r.code}`);
      }
    }
    const h = await call('GET', '/api/v1/keys/health');
    assert.strictEqual(h.code, 200);
  });

  await test('one connection can claim at most 3 keys a day (an agent gets its own claim code)', () => {
    let now = Date.parse('2026-03-01T00:00:00Z');
    const ks = new KeyStore({ now: () => now });
    const codes = [];
    for (let i = 0; i < 5; i++) { codes.push(ks.create({ agent_name: 'farm-' + i, accept_terms: true }, '9.9.9.9').body.claim.code); now += 3600e3; }
    for (let i = 0; i < SIGNUP.claimsPerIpPerDay; i++) assert.strictEqual(ks.claim(codes[i], 'claim', '9.9.9.9').status, 200);
    const over = ks.claim(codes[3], 'claim', '9.9.9.9');
    assert.strictEqual(over.status, 429); assert.strictEqual(over.error, 'claim_rate_limited'); assert.ok(over.retry_after > 0);
    assert.strictEqual(ks.claimRecord(codes[3]).tier, 'unclaimed');
    assert.strictEqual(ks.claim(codes[3], 'claim', '8.8.8.8').status, 200);   // the person, from their own connection
    assert.strictEqual(ks.claim(codes[0], 'claim', '9.9.9.9').status, 200);   // claiming again is a no-op, not counted
    assert.strictEqual(ks.claim(codes[4], 'block', '9.9.9.9').status, 200);   // blocking is never capped
    now += 86400e3;
    const ks2codes = ks.create({ agent_name: 'farm-next', accept_terms: true }, '9.9.9.9').body.claim.code;
    assert.strictEqual(ks.claim(ks2codes, 'claim', '9.9.9.9').status, 200);   // next day: allowed again
  });

  await test('sign-ups are capped at 20 a day per connection, across hours', () => {
    let now = Date.parse('2026-03-02T00:00:00Z');
    const ks = new KeyStore({ now: () => now });
    let made = 0;
    for (let hour = 0; hour < 6; hour++) {
      for (let i = 0; i < SIGNUP.perIpPerHour; i++) if (ks.create({ agent_name: 'day-' + hour + '-' + i, accept_terms: true }, '7.7.7.7').status === 201) made++;
      now += 3600e3;
    }
    assert.strictEqual(made, SIGNUP.perIpPerDay);
    assert.strictEqual(ks.create({ agent_name: 'other', accept_terms: true }, '7.7.7.8').status, 201);
  });

  await test('the total-keys cap counts live keys only, so revoked ones cannot close sign-up', () => {
    const was = SIGNUP.maxKeys; SIGNUP.maxKeys = 3;
    try {
      const ks = new KeyStore();
      for (let i = 0; i < 3; i++) { const b = ks.create({ agent_name: 'cap-' + i, accept_terms: true }, '6.6.6.' + i).body; ks.revoke(ks.verify('Bearer ' + b.api_key).rec); }
      assert.strictEqual(ks.create({ agent_name: 'cap-live', accept_terms: true }, '6.6.6.9').status, 201);
    } finally { SIGNUP.maxKeys = was; }
  });

  server.close();
  console.log(`\n${passed} key checks passed`);
})();
