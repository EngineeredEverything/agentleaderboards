#!/usr/bin/env node
// Woven Atlas scene: the layers of "The Ascent" hero drawn in the same
// embroidered-tapestry style as the climbers, so the whole hero matches the cast.
// Layers only: hero.js positions them from the data (see art-direction.md), so
// no climber, number or label is ever baked into a picture.
//
// Each call sends the approved Cartographer sample as the style reference and,
// for scenery layers, art/scene-ref.png too if it exists (a figure-free crop of
// the owner's chosen Woven Atlas reference; see art-direction.md for the crop).
//
// Hard cap: stops before any call that could push total spend past CAP_USD.
// Spend and call count carry over between runs through scene-log.json in the
// output folder, so retries count against the same cap.
//
// Usage (from the repo root, with art/samples/ present as on the art branch):
//   OPENROUTER_API_KEY=... node art/scene.js art/scene            all layers not yet drawn
//   OPENROUTER_API_KEY=... node art/scene.js art/scene mountain   redraw one layer (a retry)
const fs = require('fs');
const path = require('path');

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) { console.error('OPENROUTER_API_KEY is not set'); process.exit(2); }
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'scene'));
const ONLY = process.argv.slice(3);
const CAP_USD = 1.5;
const EST_PER_IMAGE = 0.07; // the cast and poses runs cost $0.018 to $0.062 per image
const MAX_CALLS = 12; // 7 layers + 5 retries, across all runs into this folder
const MODEL = 'openai/gpt-5.4-image-2';
const STYLE_REF = path.join(__dirname, 'samples', 'cartographer-openai-1.png');
const SCENE_REF = path.join(__dirname, 'scene-ref.png');
const LOG = path.join(OUT, 'scene-log.json');
fs.mkdirSync(OUT, { recursive: true });

if (!fs.existsSync(STYLE_REF)) { console.error('Missing style reference ' + STYLE_REF + ' (run on the art branch, or copy art/samples/ in first)'); process.exit(2); }
const dataUrl = f => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
const styleRef = dataUrl(STYLE_REF);
const sceneRef = fs.existsSync(SCENE_REF) ? dataUrl(SCENE_REF) : null;
if (!sceneRef) console.log('No art/scene-ref.png: scenery layers use the Cartographer sample alone as the style reference.');

const STYLE = [
  'Style: exactly the embroidered tapestry and engraved lithograph look of the attached reference images: plain ivory linen ground with visible woven texture,',
  'navy and indigo thread linework, fine engraved hatching, raised satin-stitch fills and a restrained palette of ivory, navy, indigo, cornflower blue and pale glacier blue,',
  'with only small touches of brass gold.',
].join(' ');

const RULES = [
  'Use the attached images only as a reference for style, thread, stitching, palette and linen.',
  'Do not draw any character, person, figure, robot, automaton, animal or bird, and no rope, flag or tool unless this prompt asks for one.',
  'No text, no letters, no numbers, no logos, no emblems, no symbols, no border, no frame, no signature.',
].join(' ');

const CUTOUT = 'Plain flat ivory linen background all round with a generous empty margin on every side, nothing touching the edges of the image, no shadow.';

// Seven layers. "scene" layers also get art/scene-ref.png when it exists.
const LAYERS = [
  {
    id: 'linen', aspect: '1:1', fallback: '1:1', refs: 'style', kind: 'opaque tile',
    text: 'A flat, evenly lit, straight-on close-up swatch of plain undyed ivory linen cloth filling the entire image edge to edge, matching the linen background of the reference character image: a fine, even plain weave with gentle natural slubs and very subtle tonal variation in warm ivory. Completely uniform from edge to edge with no folds, no creases, no vignette, no lighting gradient, no stitching, no pattern and no objects.',
  },
  {
    id: 'far-ranges', aspect: '16:9', fallback: '3:2', refs: 'scene', kind: 'cutout',
    text: 'A wide, low band of distant mountain ranges for the far background of a scene, floating across the middle of the image from the left edge of the margin to the right edge of the margin. Two or three overlapping layers of ridges recede into the distance, embroidered in pale glacier-blue and cornflower-blue thread with light engraved hatching, the furthest layer palest. Every ridge silhouette is edged with a continuous fine navy outline stitch. A few small snowy peaks are picked out in pale blue-white satin stitch, each outlined in navy. Three or four long, thin wisps of cloud in pale blue running stitch drift between the layers. The ranges are lower at the left and right ends and highest just right of the middle. The base of the band is a soft, gently uneven line where the lowest layer fades into pale blue valley mist. Empty ivory linen above and below the band.',
  },
  {
    id: 'mountain', aspect: '16:9', fallback: '3:2', refs: 'scene', kind: 'opaque texture',
    text: 'A rectangular close-up of a steep rocky mountain face that fills the entire image edge to edge, with no sky, no outline and no margin. Ivory linen ground worked with dense, flowing navy and indigo thread lines that follow the shapes of the rock like engraved hatching, broken by jagged rock buttresses and crags filled in deep indigo satin stitch with fine engraved highlights, and a few small patches of snow in pale blue-white satin stitch. Overall a mid tone, roughly half navy and indigo thread and half ivory linen, clearly darker than pale distant mountains. Light falls from the upper left. The tone and detail are even across the whole image with no focal point, no horizon, no summit and no edge, so that it can be cropped anywhere. The flowing lines curve and run diagonally along the rock; never straight, level horizontal bands.',
  },
  {
    id: 'summit', aspect: '4:3', fallback: '1:1', refs: 'scene', kind: 'cutout',
    text: 'A single snow-capped mountain summit seen from the side, as an isolated cutout. At the very top, just right of centre, is a small flat rocky platform, level and wide enough for one climber to stand on. Below it the rock falls away to the lower left at about 35 degrees and more steeply to the lower right. The top third is heavy snow and ice in pale blue-white satin stitch with pale glacier-blue shading, all of it outlined with fine navy outline stitch; below the snow is deep indigo rock with engraved hatching. The lower part of the summit ends in a ragged, irregular edge as if the embroidery simply stops. No sky, no clouds, no flag, no figures. ' + CUTOUT,
  },
  {
    id: 'flag', aspect: '3:4', fallback: '1:1', refs: 'style', kind: 'cutout',
    text: 'A single summit pennant on a slim wooden pole, as an isolated cutout. A straight vertical pole worked in brown and navy thread stands centred-left in the image, with a small brass-gold ball finial on top and a plain pointed foot at the bottom. From the top of the pole a long triangular pennant flies to the right in a light wind with one soft ripple: raised vermilion-red satin stitch with a fine navy outline and a thin brass-gold edge stitch. The pennant is completely plain, with no device, stripe, star, symbol or pattern of any kind. No ground, no figures. ' + CUTOUT,
  },
  {
    id: 'ledges', aspect: '16:9', fallback: '3:2', refs: 'scene', kind: 'cutout sheet (split into 4)',
    text: 'Four separate small rock ledges in a single horizontal row, evenly spaced with wide empty ivory linen gaps between them, each a different shape. Each is a rocky step jutting from a mountainside, seen from the side, about three times as wide as it is tall, with a level, flat top surface lightly dusted with pale blue-white satin-stitch snow; below the top is deep indigo and navy rock in engraved hatching, the whole ledge outlined with fine navy outline stitch, and its lower edge is ragged as if the embroidery simply stops. Nothing touches anything else. No figures, no ground line. ' + CUTOUT,
  },
  {
    id: 'foreground', aspect: '16:9', fallback: '3:2', refs: 'scene', kind: 'cutout',
    text: 'A long, low foreground band running across the full width of the image inside the margin, filling about the lower third of it: rounded boulders, scree, small stones and tufts of alpine grass and low shrubs, embroidered in deep navy, indigo, moss green and muted ochre thread with engraved hatching and satin-stitch highlights, everything outlined with fine navy outline stitch. Its top edge is an irregular, gently rolling line of rocks and grass tufts; its bottom edge is ragged as if the embroidery simply stops. No flowers, no path, no figures. ' + CUTOUT,
  },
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

// First free name: linen, linen-2, linen-3 ... so a retry never overwrites a take.
function freeName(id) {
  const taken = n => fs.readdirSync(OUT).some(f => f.replace(/\.[a-z]+$/, '') === n);
  if (!taken(id)) return id;
  for (let k = 2; ; k++) if (!taken(id + '-' + k)) return id + '-' + k;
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

function loadLog() {
  try { return JSON.parse(fs.readFileSync(LOG, 'utf8')); } catch (e) { return null; }
}

(async () => {
  const prev = loadLog();
  let spent = prev ? Number(prev.spent_usd) || 0 : 0;
  const log = prev && Array.isArray(prev.calls) ? prev.calls : [];
  let calls = log.filter(x => x.status === 200).length;
  const writeLog = () => fs.writeFileSync(LOG, JSON.stringify({
    model: MODEL, cap_usd: CAP_USD, max_calls: MAX_CALLS, spent_usd: Number(spent.toFixed(4)),
    style: STYLE, rules: RULES, cutout: CUTOUT, scene_ref: sceneRef ? 'art/scene-ref.png' : null,
    layers: LAYERS.map(l => ({ id: l.id, aspect: l.aspect, kind: l.kind, refs: l.refs })),
    calls: log, ran_at: new Date().toISOString(),
  }, null, 2));

  const unknown = ONLY.filter(id => !LAYERS.some(l => l.id === id));
  if (unknown.length) { console.error('Unknown layer(s): ' + unknown.join(', ') + '. Layers: ' + LAYERS.map(l => l.id).join(', ')); process.exit(2); }
  const have = id => fs.readdirSync(OUT).some(f => f.replace(/\.[a-z]+$/, '') === id);
  const todo = ONLY.length ? LAYERS.filter(l => ONLY.includes(l.id)) : LAYERS.filter(l => !have(l.id));
  if (!todo.length) console.log('Nothing to draw: every layer already has a take in ' + OUT + '. Name a layer to redraw it.');

  let failures = 0;
  for (const l of todo) {
    if (failures >= 3) { console.error('Three failures; stopping.'); break; }
    const prompt = l.text + ' ' + STYLE + ' ' + RULES;
    const refs = [{ type: 'image_url', image_url: { url: styleRef } }];
    if (l.refs === 'scene' && sceneRef) refs.push({ type: 'image_url', image_url: { url: sceneRef } });
    let done = false;
    for (const aspect of [l.aspect, l.fallback]) {
      if (done) break;
      if (spent + EST_PER_IMAGE > CAP_USD) { console.log('Stopping before ' + l.id + ': next call could pass the $' + CAP_USD + ' cap (spent $' + spent.toFixed(3) + ')'); writeLog(); return finish(); }
      if (calls >= MAX_CALLS) { console.log('Stopping before ' + l.id + ': ' + MAX_CALLS + ' images already drawn into this folder'); writeLog(); return finish(); }
      const r = await fetch('https://openrouter.ai/api/v1/images', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-Title': 'AgentLeaderboards art' },
        body: JSON.stringify({ model: MODEL, prompt: prompt, aspect_ratio: aspect, n: 1, input_references: refs }),
      });
      const text = await r.text();
      let j = null;
      try { j = JSON.parse(text); } catch (e) { j = null; }
      if (!r.ok || !j) {
        console.error(l.id + ' (' + aspect + ') failed: HTTP ' + r.status + ' ' + text.slice(0, 400));
        log.push({ id: l.id, aspect: aspect, status: r.status, error: text.slice(0, 400) });
        failures++;
        writeLog();
        // A 400 may be the aspect ratio: try the fallback once. Anything else: next layer.
        if (r.status === 400 && aspect !== l.fallback) continue;
        break;
      }
      const cost = Number((j.usage && j.usage.cost) != null ? j.usage.cost : EST_PER_IMAGE);
      spent += cost;
      calls++;
      const name = freeName(l.id);
      const files = [];
      for (const img of findImages(j)) files.push(await save(img, files.length ? name + '-x' + files.length : name));
      if (!files.length) console.error(l.id + ': paid call returned no image; it will be drawn again on the next run. Response: ' + text.slice(0, 300));
      log.push({ id: l.id, aspect: aspect, kind: l.kind, status: r.status, cost: cost, files: files, prompt: prompt, usage: j.usage || null });
      writeLog();
      console.log(l.id + ' (' + aspect + '): ' + files.length + ' image(s) ' + files.join(', ') + ', cost $' + cost.toFixed(3) + ', total $' + spent.toFixed(3));
      done = true;
    }
  }
  writeLog();
  finish();

  function finish() {
    console.log('Done. Total spend $' + spent.toFixed(3) + ' of $' + CAP_USD + ' cap, ' + calls + ' of ' + MAX_CALLS + ' images. Output: ' + OUT);
  }
})().catch(e => { console.error(e); process.exit(1); });
