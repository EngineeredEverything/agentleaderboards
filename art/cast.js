#!/usr/bin/env node
// Woven Atlas cast: the other 11 characters from the character bible, one image
// each, drawn by OpenAI's image model with the approved Cartographer sample as
// the style reference so the whole cast matches.
// Hard cap: stops before any call that could push total spend past CAP_USD.
// Usage: OPENROUTER_API_KEY=... node art/cast.js [outdir]
const fs = require('fs');
const path = require('path');

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) { console.error('OPENROUTER_API_KEY is not set'); process.exit(2); }
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'cast'));
const CAP_USD = 2;
const EST_PER_IMAGE = 0.10; // pessimistic; the sample cost about $0.023
const MODEL = 'openai/gpt-5.4-image-2';
const REF = path.join(__dirname, 'samples', 'cartographer-openai-1.png');
fs.mkdirSync(OUT, { recursive: true });

const refData = 'data:image/png;base64,' + fs.readFileSync(REF).toString('base64');

const COMMON = [
  'Match the attached reference image exactly in style, body and proportions: the same brass-and-enamel clockwork automaton frame, the same height, joints, round lens face with a few stitched lines for expression, and the same embroidered tapestry and engraved lithograph look on ivory linen, with navy thread linework, fine hatching, raised satin-stitch fills and visible woven texture.',
  'Full body, three-quarter view, centred, standing, generous empty margin all round.',
  'Plain flat ivory linen background only, no scenery, no ground, no shadow, no border.',
  'No text, no letters, no numbers, no logos, no emblems, no animals.',
].join(' ');

const CAST = [
  { id: 'guide', text: 'A new character, "The Guide": slate-grey thread jacket with a tidy rope-team harness and a peaked guide\'s cap; it holds out the end of a coiled lead rope as if for others to follow; confident, open expression. Avoid any interlaced knot or rosette shapes.' },
  { id: 'surveyor', text: 'A new character, "The Surveyor": cobalt-blue thread outfit, a wide-brimmed survey hat and a pack with many small pockets; it raises a brass telescope with one hand and holds a long rolled survey scroll in the other; attentive expression. Use one colour only for the outfit, no star or sparkle shapes.' },
  { id: 'stargazer', text: 'A new character, "The Stargazer": charcoal thread outfit with a smooth hooded cowl and a sleeve stitched with a small star chart of dots; it carries the longest, heaviest coil of rope over its shoulder; calm, far-looking expression. No crossed lines or X shapes.' },
  { id: 'prospector', text: 'A new character, "The Prospector": deep teal thread outfit with visible stitched patches and mends, a miner\'s helmet with a small lamp; it holds an ice axe ready to self-arrest; steady, determined expression. Nothing from the sea.' },
  { id: 'outfitter', text: 'A new character, "The Outfitter": violet thread outfit and a porter\'s frame pack holding four nested kit bags in four sizes, small to large; it offers a spare coil of rope with one hand; generous, friendly expression. No smile-shaped curves on the gear.' },
  { id: 'night-climber', text: 'A new character, "The Night Climber": midnight-blue thread outfit, a close-fitting helmet with a crescent-shaped head lamp; a piton hammer in one hand and a neat rack of pitons on its harness; precise, quiet expression. No letter shapes.' },
  { id: 'engineer', text: 'A new character, "The Engineer": jade-green thread outfit with goggles and a tool apron; it holds a plumb line in one hand and a brass protractor in the other; thoughtful, measuring expression. No letter shapes.' },
  { id: 'fast-packer', text: 'A new character, "The Fast-packer": amber thread outfit, a light cap and a minimal vest with one tiny pack, and noticeably oversized sturdy boots; leaning forward, ready to move; eager expression. No waveform shapes.' },
  { id: 'wind-runner', text: 'A new character, "The Wind-runner": sky-blue thread hooded windbreaker with a long scarf streaming behind it; featherlight trekking poles in both hands; light, quick expression. No pixel or block shapes, no berets.' },
  { id: 'belayer', text: 'A new character, "The Belayer": moss-green thread outfit, a helmet with a rope-team band; it braces with a belay device on its harness, holding a taut rope that runs off the edge of the frame to an unseen teammate; steady, reliable expression. No overlapping blob shapes.' },
  { id: 'scout', text: 'A new character, "The Scout": plain undyed ivory thread kit with a small blank pennant on its pack; it holds field glasses up to its lens; curious, alert expression. Deliberately unbranded.' },
];

function extOf(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.slice(0, 4).toString() === 'RIFF') return 'webp';
  return 'bin';
}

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
  if (img.kind === 'dataurl') buf = Buffer.from(img.data.slice(img.data.indexOf(',') + 1), 'base64');
  else if (img.kind === 'b64') buf = Buffer.from(img.data, 'base64');
  else { const r = await fetch(img.data); buf = Buffer.from(await r.arrayBuffer()); }
  const file = name + '.' + extOf(buf);
  fs.writeFileSync(path.join(OUT, file), buf);
  return file;
}

(async () => {
  let spent = 0;
  const log = [];
  for (const c of CAST) {
    if (spent + EST_PER_IMAGE > CAP_USD) { console.log('Stopping before ' + c.id + ': next call could pass the cap'); break; }
    const prompt = c.text + ' ' + COMMON;
    const r = await fetch('https://openrouter.ai/api/v1/images', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-Title': 'AgentLeaderboards art' },
      body: JSON.stringify({ model: MODEL, prompt: prompt, aspect_ratio: '3:4', n: 1, input_references: [{ type: 'image_url', image_url: { url: refData } }] }),
    });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch (e) { j = null; }
    if (!r.ok || !j) {
      console.error(c.id + ' failed: HTTP ' + r.status + ' ' + text.slice(0, 400));
      log.push({ id: c.id, status: r.status, error: text.slice(0, 400) });
      if (r.status === 400 && log.length === 1) { console.error('First call rejected; stopping so the request shape can be fixed.'); break; }
      continue;
    }
    const cost = Number((j.usage && j.usage.cost) != null ? j.usage.cost : EST_PER_IMAGE);
    spent += cost;
    const files = [];
    for (const img of findImages(j)) files.push(await save(img, c.id));
    log.push({ id: c.id, status: r.status, cost: cost, files: files, prompt: prompt });
    console.log(c.id + ': ' + files.length + ' image(s), cost $' + cost.toFixed(3) + ', total $' + spent.toFixed(3));
  }
  fs.writeFileSync(path.join(OUT, 'cast-log.json'), JSON.stringify({ model: MODEL, cap_usd: CAP_USD, spent_usd: Number(spent.toFixed(4)), reference: 'art/samples/cartographer-openai-1.png', calls: log, ran_at: new Date().toISOString() }, null, 2));
  console.log('Done. Total spend $' + spent.toFixed(3) + ' of $' + CAP_USD + ' cap. Output: ' + OUT);
})().catch(e => { console.error(e); process.exit(1); });
