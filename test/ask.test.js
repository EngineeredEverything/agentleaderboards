#!/usr/bin/env node
// Ask box checks: answers cite only what the ask index holds, refuse personal
// details and off-topic questions, never echo the question back, and the
// HTTP endpoint enforces its limits. Needs a built site (node pipeline/build.js).
//   npm run test:ask
// No network. Exits non-zero on the first failure.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const Ask = require('../js/ask-engine.js');
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'api', 'v1', 'ask-index.json'), 'utf8'));
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`✓ ${name}`); } catch (e) { console.error(`✗ ${name}\n  ${e.stack || e.message}`); process.exit(1); }
}

const QUESTIONS = [
  'best model for coding', 'cheapest good model for agents', 'Claude Fable 5.2 vs GPT-6.3 Astra for coding',
  'best model that reads screenshots under $2', 'is gemini helium good for math?', 'how much does claude haiku 5.5 cost',
  'which agent framework should I use', 'best open source model for writing', 'best claude model for long documents',
  'most reliable model at tool calls', 'model for a customer support chatbot under $1', 'best model for legal contracts',
  'which model for python debugging with 1M token context', 'fastest model for summarizing pdfs', 'gpt vs gemini',
  'best model for medicine', 'cheapest model', 'which model?', 'how do you rank models', 'OpenClaw',
];
const pages = new Set(idx.models.map(m => m.page));
const taskPages = new Set(idx.tasks.map(t => t.page));
const srcUrls = new Set([...idx.models.map(m => m.weights_url).filter(Boolean), ...idx.tasks.map(t => t.metric.source), ...Object.values(idx.sources).map(s => s.url), ...idx.frameworks.flatMap(f => [f.repo, f.homepage])]);
const SITE_PAGES = new Set(['/router.html', '/methodology.html', '/conflicts.html', '/frameworks.html', '/api.html']);
const links = a => a.blocks.flat().filter(s => s && s.href).concat(a.sources);

(async () => {
  await test('every link in every answer points at an index page or a source the index lists', () => {
    for (const q of QUESTIONS) {
      for (const l of links(Ask.answer(q, idx))) {
        assert(pages.has(l.href) || taskPages.has(l.href) || srcUrls.has(l.href) || SITE_PAGES.has(l.href), `${q}: unknown link ${l.href}`);
      }
    }
  });

  await test('every pick is a real model and the price quoted for it is the index price', () => {
    const byId = new Map(idx.models.map(m => [m.id, m]));
    for (const q of QUESTIONS) {
      const a = Ask.answer(q, idx);
      for (const p of a.picks) {
        assert(byId.has(p.id), `${q}: pick ${p.id} not in index`);
        assert.strictEqual(p.name, byId.get(p.id).name);
      }
      const text = Ask.toMarkdown(a);
      for (const m of text.matchAll(/\[([^\]]+)\]\(\/model\/[^)]+\) \(#\d+[^;]*; \$([\d.]+) per 1M/g)) {
        const model = idx.models.find(x => x.name === m[1]);
        assert(model, `${q}: ${m[1]} not a model name`);
        assert(Math.abs(model.blended - +m[2]) < 0.01, `${q}: ${m[1]} quoted $${m[2]}, index $${model.blended}`);
      }
    }
  });

  await test('the recommended strongest model is the board leader when nothing filters it out', () => {
    for (const t of idx.tasks) {
      const r = Ask.recommend(idx, { task: t.id });
      assert.strictEqual(r.strongest.id, t.rows[0].id, t.id);
      if (r.value) assert(['leader', 'near_parity'].includes(r.value.tier), `${t.id}: value tier ${r.value.tier}`);
      if (r.budget) assert(r.budget.price <= (r.value || r.budget).price, `${t.id}: budget dearer than value`);
    }
  });

  await test('places are on our board ("#N of M", N <= M = rows shown), never Arena\'s full-board rank', () => {
    const sizes = new Set(idx.tasks.map(t => t.rows.length));
    for (const q of QUESTIONS) {
      const text = Ask.toMarkdown(Ask.answer(q, idx));
      for (const m of text.matchAll(/#(\d+)(?: of (\d+))?/g)) {
        if (m[1] === '1' && !m[2]) continue; // "behind #1", "against #1"
        assert(m[2], `${q}: bare place #${m[1]}`);
        assert(+m[1] <= +m[2] && sizes.has(+m[2]), `${q}: #${m[1]} of ${m[2]}`);
      }
    }
    for (const t of idx.tasks) t.rows.forEach((r, i) => assert.strictEqual(r.rank, i + 1, `${t.id} row ${i}`));
  });

  await test('open-weight questions filter to open-weight models', () => {
    const q = Ask.parse('best open source model for coding', idx);
    assert(q.constraints.open);
    const a = Ask.answer('best open source model for coding', idx);
    assert(a.picks.length > 0);
    for (const p of a.picks) assert(idx.models.find(m => m.id === p.id).open, p.id);
  });

  await test('filters hold: images, price cap and provider', () => {
    const r = Ask.recommend(idx, { task: 'coding', images: true, maxPrice: 2, provider: 'Google' });
    for (const row of [r.strongest, r.value, r.budget].filter(Boolean)) {
      const m = idx.models.find(x => x.id === row.id);
      assert(m.images && row.price <= 2 && m.provider === 'Google', row.id);
    }
  });

  await test('questions are read the way a person means them', () => {
    const p = q => Ask.parse(q, idx);
    assert.strictEqual(p('best model for coding').task, 'coding');
    assert.strictEqual(p('which model is best for tool calls').task, 'agent-tool-reliability');
    assert.strictEqual(p('Claude Fable 5.2 vs GPT-6.3 Astra').intent, 'compare');
    assert.deepStrictEqual(p('Claude Fable 5.2 vs GPT-6.3 Astra').models, ['anthropic/claude-fable-5.2', 'openai/gpt-6.3-astra']);
    assert.strictEqual(p('under $2 per million').constraints.maxPrice, 2);
    assert.strictEqual(p('needs 200k tokens of context').constraints.minCtx, 200000);
    assert.strictEqual(p('best claude for writing').providers[0], 'Anthropic');
    assert.strictEqual(p('what is the weather tomorrow').intent, 'out_of_scope');
  });

  await test('keys, emails and phone numbers are refused without being repeated', () => {
    for (const q of ['my key is sk-abcdefghijklmnop1234 which model', 'email me at someone@example.com best model', 'call +1 (843) 555-0199 best coding model']) {
      const a = Ask.answer(q, idx);
      assert.strictEqual(a.intent, 'personal', q);
      const text = Ask.toMarkdown(a);
      assert(!/sk-abc|example\.com|555/.test(text), `${q}: echoed`);
    }
    assert.notStrictEqual(Ask.answer('best model for coding under $5', idx).intent, 'personal', 'a price is not a phone number');
  });

  await test('the question is never copied into an answer (no markup can come back)', () => {
    const evil = '<img src=x onerror=alert(1)> best model for coding';
    const text = JSON.stringify(Ask.answer(evil, idx));
    assert(!text.includes('<img') && !text.includes('onerror'));
  });

  await test('the browser script draws with DOM nodes only and keeps the question out of the query string', () => {
    const js = fs.readFileSync(path.join(ROOT, 'js', 'ask.js'), 'utf8');
    assert(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js));
    assert(/'#q='/.test(js) && !/[?&]q=/.test(js.replace(/\[#&\]q=/, '')));
    for (const f of ['ask-bubble.js', 'ask-engine.js']) {
      const src = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
      assert(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|localStorage|sessionStorage|sendBeacon|XMLHttpRequest/.test(src), `${f}: unsafe or storing API`);
    }
    const bub = fs.readFileSync(path.join(ROOT, 'js', 'ask-bubble.js'), 'utf8');
    assert.deepStrictEqual([...bub.matchAll(/fetch\('([^']+)'/g)].map(m => m[1]), ['/api/v1/ask-index.json'], 'the bubble fetches only the ask index');
    assert(/aria-expanded/.test(bub) && /Escape/.test(bub) && /prefers-reduced-motion/.test(bub));
    const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert(home.includes('<script src="/js/ask-bubble.js" defer></script>'), 'bubble on the homepage');
    assert(!fs.readFileSync(path.join(ROOT, 'ask.html'), 'utf8').includes('ask-bubble.js'), 'no bubble on the Ask page itself');
    const html = fs.readFileSync(path.join(ROOT, 'ask.html'), 'utf8');
    assert(html.includes('/js/ask-engine.js') && html.includes('rel="canonical" href="https://agentleaderboards.com/ask.html"'));
  });

  const srv = require('../server/ask-server.js');
  await test('rate limit: 10 a minute per connection, then 429 text', () => {
    const t0 = Date.parse('2026-12-23T12:00:00Z');
    for (let i = 0; i < 10; i++) assert.strictEqual(srv.allow('k1', t0 + i), null);
    assert(/minute/.test(srv.allow('k1', t0 + 11)));
    assert.strictEqual(srv.allow('k2', t0 + 12), null, 'other connections unaffected');
    assert.strictEqual(srv.allow('k1', t0 + 61000), null, 'next minute allowed');
  });

  await test('the optional language-model step can only return ids from the fixed lists', () => {
    const ok = srv.checkLlm('{"about_models":true,"task":"coding","models":["openai/gpt-6.3-astra","made/up-model"],"cheap":true,"max_price":3}', idx);
    assert.deepStrictEqual(ok.models, ['openai/gpt-6.3-astra']);
    assert.strictEqual(ok.task, 'coding');
    assert.strictEqual(srv.checkLlm('{"task":"world-domination","models":"x"}', idx).task, null);
    assert.strictEqual(srv.checkLlm('Sure! The best model is FooGPT.', idx), null);
    const q = srv.restate(ok, idx);
    const a = Ask.answer(q, idx);
    assert.strictEqual(a.intent, 'model');
  });

  await test('HTTP: GET and POST answer, oversize and empty questions are refused', async () => {
    const server = srv.server;
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const call = (method, p, body) => new Promise((res, rej) => {
      const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'content-type': 'application/json' } }, r => {
        let d = ''; r.on('data', c => (d += c)); r.on('end', () => res({ code: r.statusCode, json: JSON.parse(d || '{}'), headers: r.headers }));
      });
      req.on('error', rej); if (body) req.write(body); req.end();
    });
    const g = await call('GET', '/api/v1/ask?q=' + encodeURIComponent('best model for coding'));
    assert.strictEqual(g.code, 200);
    assert.strictEqual(g.json.picks[0].id, idx.tasks.find(t => t.id === 'coding').rows[0].id);
    assert(g.json.answer_markdown.includes('https://agentleaderboards.com/model/'));
    assert.strictEqual(g.json.question_understood_with, null);
    assert.strictEqual(g.headers['cache-control'], 'no-store');
    const p = await call('POST', '/api/v1/ask', JSON.stringify({ q: 'cheapest model for agents' }));
    assert.strictEqual(p.code, 200);
    assert.strictEqual((await call('GET', '/api/v1/ask?q=' + 'x'.repeat(401))).code, 413);
    assert.strictEqual((await call('GET', '/api/v1/ask')).code, 400);
    assert.strictEqual((await call('POST', '/api/v1/ask', 'not json')).code, 400);
    const h = await call('GET', '/api/v1/ask/health');
    assert.strictEqual(h.json.llm.on, false);
    assert(!JSON.stringify(h.json).includes('coding'), 'health shows counts, not questions');
    server.close();
  });

  console.log(`\n${passed} ask checks passed.`);
})();
