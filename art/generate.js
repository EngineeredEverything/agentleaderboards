#!/usr/bin/env node
// Character art, batch 1, stage 1: the master lineup sheet only.
// Calls OpenRouter's image endpoint with Recraft's vector model and saves the images.
// Hard spending cap: stops before any call that could push total spend past CAP_USD.
// Usage: OPENROUTER_API_KEY=... node art/generate.js [outdir]
const fs = require('fs');
const path = require('path');

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) { console.error('OPENROUTER_API_KEY is not set'); process.exit(2); }
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'batch1'));
const CAP_USD = 10;            // Clay's approved maximum for batch 1
const EST_PER_IMAGE = 0.08;    // recraft/recraft-v4.1-vector list price
const MODEL = 'recraft/recraft-v4.1-vector';
fs.mkdirSync(OUT, { recursive: true });

const STYLE = 'Vintage expedition lithograph poster style: crisp navy ink linework with fine hatching, flat limited palette of navy, glacier blue, ivory, vermilion red and ochre, like a 1930s mountaineering travel poster. Plain flat ivory background, no scenery, no ground, no shadows.';
const RULES = 'No text, no letters, no numbers, no logos, no emblems, no badges, no brand marks anywhere.';
const CAST = [
  'a clockwork mountaineer robot in a rust-orange jacket with a dome helmet, holding a folded map it is studying',
  'a slender robot alpinist in a slate-grey jacket with a smooth visor helmet and an ice axe',
  'a sturdy robot climber in a cobalt-blue jacket with a round helmet and a coil of rope over one shoulder',
  'a sleek robot climber in a charcoal jacket with a sharply peaked helmet and crampons',
  'a robot climber in a deep teal jacket with a brass diving-style helmet and a lantern',
  'a nimble robot climber in a violet jacket with a crested helmet and a long walking staff',
];
const PROMPTS = [
  'Character lineup sheet of six original robot mountaineers standing side by side, full body, three-quarter front view, all at the same scale with equal spacing, each clearly distinct in silhouette: ' +
    CAST.map((c, i) => '(' + (i + 1) + ') ' + c).join('; ') + '. Consistent proportions, same lighting from the upper left. ' + STYLE + ' ' + RULES,
  'Model sheet of six original clockwork climbing robots in a row, full body, same scale, same viewing angle, friendly and characterful, each with a distinct helmet shape and jacket colour: ' +
    CAST.join('; ') + '. ' + STYLE + ' ' + RULES,
];
const N_PER_PROMPT = 3; // 2 prompts x 3 images = 6 images, about $0.48

let spent = 0;
const log = [];

function* findImages(obj, trail) {
  trail = trail || '';
  if (obj == null) return;
  if (typeof obj === 'string') {
    if (obj.startsWith('<svg') || obj.startsWith('<?xml')) yield { kind: 'svg', data: obj };
    else if (obj.startsWith('data:')) yield { kind: 'dataurl', data: obj };
    else if (obj.startsWith('https://') && /image|svg|png|webp/i.test(trail + obj)) yield { kind: 'url', data: obj };
    else if (/b64|base64/i.test(trail) && obj.length > 200) yield { kind: 'b64', data: obj };
    return;
  }
  if (Array.isArray(obj)) { for (let i = 0; i < obj.length; i++) yield* findImages(obj[i], trail + '[' + i + ']'); return; }
  if (typeof obj === 'object') for (const k of Object.keys(obj)) yield* findImages(obj[k], trail + '.' + k);
}

async function save(img, name) {
  let buf;
  let ext = 'svg';
  if (img.kind === 'svg') buf = Buffer.from(img.data);
  else if (img.kind === 'dataurl') {
    const comma = img.data.indexOf(',');
    const head = img.data.slice(5, comma);
    const payload = img.data.slice(comma + 1);
    ext = head.includes('svg') ? 'svg' : head.includes('png') ? 'png' : 'bin';
    buf = head.includes('base64') ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload));
  } else if (img.kind === 'b64') {
    buf = Buffer.from(img.data, 'base64');
    ext = buf.slice(0, 1).toString() === '<' ? 'svg' : 'png';
  } else {
    const r = await fetch(img.data);
    const ct = r.headers.get('content-type') || '';
    ext = ct.includes('svg') ? 'svg' : ct.includes('png') ? 'png' : 'bin';
    buf = Buffer.from(await r.arrayBuffer());
  }
  const file = path.join(OUT, name + '.' + ext);
  fs.writeFileSync(file, buf);
  return file;
}

(async () => {
  for (let p = 0; p < PROMPTS.length; p++) {
    const est = EST_PER_IMAGE * N_PER_PROMPT;
    if (spent + est > CAP_USD) { console.log('Stopping: next call could pass the cap (spent $' + spent.toFixed(3) + ')'); break; }
    const body = { model: MODEL, prompt: PROMPTS[p], aspect_ratio: '16:9', output_format: 'svg', n: N_PER_PROMPT };
    const r = await fetch('https://openrouter.ai/api/v1/images', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-Title': 'AgentLeaderboards art' },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch (e) { j = null; }
    if (!r.ok || !j) {
      console.error('Call ' + (p + 1) + ' failed: HTTP ' + r.status + ' ' + text.slice(0, 500));
      log.push({ prompt: p + 1, status: r.status, error: text.slice(0, 500) });
      break;
    }
    const cost = Number((j.usage && j.usage.cost) != null ? j.usage.cost : est);
    spent += cost;
    const files = [];
    let i = 0;
    for (const img of findImages(j)) files.push(path.basename(await save(img, 'lineup-p' + (p + 1) + '-' + (++i))));
    log.push({ prompt: p + 1, status: r.status, cost: cost, files: files, usage: j.usage || null });
    console.log('Call ' + (p + 1) + ': ' + files.length + ' images, cost $' + cost.toFixed(3) + ', total $' + spent.toFixed(3));
    if (!files.length) {
      const shape = JSON.stringify(j, (k, v) => (typeof v === 'string' && v.length > 120 ? v.slice(0, 120) + '...' : v)).slice(0, 1500);
      console.error('No images found in the response. Shape: ' + shape);
      break;
    }
  }
  fs.writeFileSync(path.join(OUT, 'run-log.json'), JSON.stringify({ model: MODEL, cap_usd: CAP_USD, spent_usd: Number(spent.toFixed(4)), prompts: PROMPTS, calls: log, ran_at: new Date().toISOString() }, null, 2));
  console.log('Done. Total spend $' + spent.toFixed(3) + ' of $' + CAP_USD + ' cap. Output: ' + OUT);
})().catch(e => { console.error(e); process.exit(1); });
