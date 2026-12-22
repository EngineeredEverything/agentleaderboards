#!/usr/bin/env node
// Woven Atlas poses: 3 poses (climbing, scrambling, celebrating) for each of the
// 12 characters, each drawn by OpenAI's image model with that character's own
// approved image as the reference so it stays the same character.
// Hard cap: stops before any call that could push total spend past CAP_USD.
// Usage: OPENROUTER_API_KEY=... node art/poses.js [outdir]
const fs = require('fs');
const path = require('path');

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) { console.error('OPENROUTER_API_KEY is not set'); process.exit(2); }
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'poses'));
const CAP_USD = 3;
const EST_PER_IMAGE = 0.07; // the cast run cost $0.023 to $0.062 per image
const MODEL = 'openai/gpt-5.4-image-2';
fs.mkdirSync(OUT, { recursive: true });

const CHARS = [
  { id: 'cartographer', ref: 'samples/cartographer-openai-1.png', tool: 'the folded route map' },
  { id: 'guide', ref: 'cast/guide.png', tool: 'the coiled lead rope' },
  { id: 'surveyor', ref: 'cast/surveyor.png', tool: 'the brass telescope' },
  { id: 'stargazer', ref: 'cast/stargazer.png', tool: 'the long rope coil' },
  { id: 'prospector', ref: 'cast/prospector.png', tool: 'the ice axe' },
  { id: 'outfitter', ref: 'cast/outfitter.png', tool: 'a spare coil of rope' },
  { id: 'night-climber', ref: 'cast/night-climber.png', tool: 'the piton hammer', fix: 'Make the crescent-shaped head lamp on the helmet clearly visible and a little larger.' },
  { id: 'engineer', ref: 'cast/engineer.png', tool: 'the brass protractor' },
  { id: 'fast-packer', ref: 'cast/fast-packer.png', tool: 'its fist', fix: 'Show one small, clearly visible pack on its back.' },
  { id: 'wind-runner', ref: 'cast/wind-runner.png', tool: 'a trekking pole' },
  { id: 'belayer', ref: 'cast/belayer.png', tool: 'the belay rope' },
  { id: 'scout', ref: 'cast/scout.png', tool: 'the field glasses' },
];

const POSES = [
  { id: 'climbing', text: 'Pose: climbing steadily up a slope that rises to the right, one foot raised as if on a higher step, body leaning gently forward, facing right. Calm, focused expression.' },
  { id: 'scrambling', text: 'Pose: scrambling fast up a steep slope that rises to the right, body low and leaning hard forward, one hand reaching ahead, facing right. Set, determined expression.' },
  { id: 'celebrating', text: 'Pose: celebrating, standing upright with TOOL raised high overhead in one hand, facing right. Bright, joyful expression.' },
];

const COMMON = [
  'Draw exactly the same character as the attached reference image: same body, proportions, outfit, colours, headgear, gear and face, in the same embroidered tapestry and engraved lithograph style on ivory linen.',
  'Only the pose changes. Full body, centred, generous empty margin all round.',
  'Plain flat ivory linen background only, no slope drawn, no scenery, no ground, no shadow, no border.',
  'No text, no letters, no numbers, no logos, no emblems, no animals.',
].join(' ');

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
  let stop = false;
  for (const c of CHARS) {
    if (stop) break;
    const refData = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, c.ref)).toString('base64');
    for (const p of POSES) {
      if (spent + EST_PER_IMAGE > CAP_USD) { console.log('Stopping before ' + c.id + '-' + p.id + ': next call could pass the cap'); stop = true; break; }
      const prompt = p.text.replace('TOOL', c.tool) + ' ' + (c.fix ? c.fix + ' ' : '') + COMMON;
      const r = await fetch('https://openrouter.ai/api/v1/images', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-Title': 'AgentLeaderboards art' },
        body: JSON.stringify({ model: MODEL, prompt: prompt, aspect_ratio: '3:4', n: 1, input_references: [{ type: 'image_url', image_url: { url: refData } }] }),
      });
      const text = await r.text();
      let j = null;
      try { j = JSON.parse(text); } catch (e) { j = null; }
      if (!r.ok || !j) {
        console.error(c.id + '-' + p.id + ' failed: HTTP ' + r.status + ' ' + text.slice(0, 400));
        log.push({ id: c.id, pose: p.id, status: r.status, error: text.slice(0, 400) });
        if (log.filter(x => x.error).length >= 3) { console.error('Three failures; stopping.'); stop = true; break; }
        continue;
      }
      const cost = Number((j.usage && j.usage.cost) != null ? j.usage.cost : EST_PER_IMAGE);
      spent += cost;
      const files = [];
      for (const img of findImages(j)) files.push(await save(img, c.id + '-' + p.id));
      log.push({ id: c.id, pose: p.id, status: r.status, cost: cost, files: files });
      console.log(c.id + '-' + p.id + ': ' + files.length + ' image(s), cost $' + cost.toFixed(3) + ', total $' + spent.toFixed(3));
    }
  }
  fs.writeFileSync(path.join(OUT, 'poses-log.json'), JSON.stringify({ model: MODEL, cap_usd: CAP_USD, spent_usd: Number(spent.toFixed(4)), common_prompt: COMMON, poses: POSES, calls: log, ran_at: new Date().toISOString() }, null, 2));
  console.log('Done. Total spend $' + spent.toFixed(3) + ' of $' + CAP_USD + ' cap. Output: ' + OUT);
})().catch(e => { console.error(e); process.exit(1); });
