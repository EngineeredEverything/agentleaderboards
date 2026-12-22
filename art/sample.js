#!/usr/bin/env node
// Woven Atlas style test: one sample of the Cartographer from each of two
// painted (raster) image models on OpenRouter, to pick the model by eye.
// Hard cap: stops before any call that could push total spend past CAP_USD.
// Usage: OPENROUTER_API_KEY=... node art/sample.js [outdir]
const fs = require('fs');
const path = require('path');

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) { console.error('OPENROUTER_API_KEY is not set'); process.exit(2); }
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'samples'));
const CAP_USD = 1;          // this test only; well inside Clay's $10
const EST_PER_IMAGE = 0.30; // pessimistic guess used only for the cap check
fs.mkdirSync(OUT, { recursive: true });

// Preferred ids, then patterns to find the current id on the images endpoint.
const WANT = [
  { label: 'openai', prefer: ['openai/gpt-5.4-image-2'], match: id => id.startsWith('openai/') && /image/.test(id) },
  { label: 'google', prefer: ['google/gemini-3-pro-image'], match: id => id.startsWith('google/') && /pro-image|nano-banana/.test(id) },
];

const PROMPT = [
  'A single original character for an illustrated mountaineering tapestry: "The Cartographer", a brass-and-enamel clockwork automaton climber.',
  'It wears a domed helmet and a terracotta jacket with a map case at the hip and a small notebook in its chest pocket.',
  'It stands mid-step on nothing, studying an unfolded route map in both hands, a small brass compass hanging from its harness.',
  'Its face is a round lens with a few stitched lines giving a calm, focused expression.',
  'Full body, three-quarter view, centred, generous empty margin all round.',
  'Style: embroidered tapestry and engraved lithograph on ivory linen. Navy thread linework with fine hatching, raised satin-stitch fills in terracotta, ochre and glacier blue, visible woven texture.',
  'Plain flat ivory linen background only, no scenery, no ground, no shadow, no border.',
  'No text, no letters, no numbers, no logos, no emblems, no starbursts, no crab or animal shapes.',
].join(' ');

function* findImages(obj, trail) {
  trail = trail || '';
  if (obj == null) return;
  if (typeof obj === 'string') {
    if (obj.startsWith('data:image')) yield { kind: 'dataurl', data: obj };
    else if (obj.startsWith('https://') && /image|png|webp|jpe?g/i.test(trail + obj)) yield { kind: 'url', data: obj };
    else if (/b64|base64/i.test(trail) && obj.length > 200) yield { kind: 'b64', data: obj };
    return;
  }
  if (Array.isArray(obj)) { for (let i = 0; i < obj.length; i++) yield* findImages(obj[i], trail + '[' + i + ']'); return; }
  if (typeof obj === 'object') for (const k of Object.keys(obj)) yield* findImages(obj[k], trail + '.' + k);
}

async function save(img, name) {
  let buf;
  let ext = 'png';
  if (img.kind === 'dataurl') {
    const comma = img.data.indexOf(',');
    const head = img.data.slice(5, comma);
    ext = head.includes('webp') ? 'webp' : head.includes('jpeg') ? 'jpg' : 'png';
    buf = Buffer.from(img.data.slice(comma + 1), 'base64');
  } else if (img.kind === 'b64') {
    buf = Buffer.from(img.data, 'base64');
  } else {
    const r = await fetch(img.data);
    const ct = r.headers.get('content-type') || '';
    ext = ct.includes('webp') ? 'webp' : ct.includes('jpeg') ? 'jpg' : 'png';
    buf = Buffer.from(await r.arrayBuffer());
  }
  const file = path.join(OUT, name + '.' + ext);
  fs.writeFileSync(file, buf);
  return path.basename(file);
}

(async () => {
  const lr = await fetch('https://openrouter.ai/api/v1/images/models', { headers: { Authorization: 'Bearer ' + KEY } });
  const lj = lr.ok ? await lr.json() : null;
  const ids = ((lj && (lj.data || lj.models)) || []).map(m => (typeof m === 'string' ? m : m.id)).filter(Boolean);
  console.log('Image models listed: ' + ids.length);
  let spent = 0;
  const log = [];
  for (const w of WANT) {
    const model = w.prefer.find(p => ids.includes(p)) || ids.find(w.match);
    if (!model) { console.log(w.label + ': no matching model on the images endpoint'); log.push({ family: w.label, error: 'not listed' }); continue; }
    if (spent + EST_PER_IMAGE > CAP_USD) { console.log('Stopping: next call could pass the cap'); break; }
    const r = await fetch('https://openrouter.ai/api/v1/images', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-Title': 'AgentLeaderboards art' },
      body: JSON.stringify({ model: model, prompt: PROMPT, aspect_ratio: '3:4', n: 1 }),
    });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch (e) { j = null; }
    if (!r.ok || !j) { console.error(model + ' failed: HTTP ' + r.status + ' ' + text.slice(0, 400)); log.push({ family: w.label, model: model, status: r.status, error: text.slice(0, 400) }); continue; }
    const cost = Number((j.usage && j.usage.cost) != null ? j.usage.cost : EST_PER_IMAGE);
    spent += cost;
    const files = [];
    let i = 0;
    for (const img of findImages(j)) files.push(await save(img, 'cartographer-' + w.label + '-' + (++i)));
    log.push({ family: w.label, model: model, status: r.status, cost: cost, files: files, usage: j.usage || null });
    console.log(model + ': ' + files.length + ' image(s), cost $' + cost.toFixed(3) + ', total $' + spent.toFixed(3));
  }
  fs.writeFileSync(path.join(OUT, 'sample-log.json'), JSON.stringify({ cap_usd: CAP_USD, spent_usd: Number(spent.toFixed(4)), prompt: PROMPT, calls: log, ran_at: new Date().toISOString() }, null, 2));
  console.log('Done. Total spend $' + spent.toFixed(3) + ' of $' + CAP_USD + ' cap. Output: ' + OUT);
})().catch(e => { console.error(e); process.exit(1); });
