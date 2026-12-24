'use strict';
// Walk-cycle sprite sheets: 6 frames of a slow uphill walk, side by side, one
// sheet per character. The character's own climbing sprite is the reference,
// so the machine stays the same machine, at the same scale and under the same
// light. Output is cut to transparent frames by art/build_walk.py.
//
//   OPENROUTER_API_KEY=... node art/walk.js art/walk            families, then cast if budget allows
//   OPENROUTER_API_KEY=... node art/walk.js art/walk families   the three machines only
//   OPENROUTER_API_KEY=... node art/walk.js art/walk alidade    one named sheet (redraw)
const fs = require('fs');
const path = require('path');

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) { console.error('OPENROUTER_API_KEY is not set'); process.exit(2); }
const ROOT = path.resolve(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'walk'));
const ARGS = process.argv.slice(3);

const CAP_USD = 2.50;        // hard cap for this run, across every call
const CAST_GATE_USD = 1.50;  // only start the cast sheets if spend is under this
const EST_PER_IMAGE = 0.15;  // worst case per call; a call is not made if it could pass the cap
const TRIES_PER_SHEET = 3;
const MAX_FAILURES = 6;
const FRAMES = 6;
const MODEL = 'openai/gpt-5.4-image-2';
const API = 'https://openrouter.ai/api/v1/images';
const LOG = path.join(OUT, 'walk-log.json');
fs.mkdirSync(OUT, { recursive: true });

// ---- prompt, carried over from the machine run so the look does not drift ----
const STYLE = [
  'Style: exactly the embroidered tapestry and engraved lithograph look of the attached reference image:',
  'plain ivory linen ground with visible woven texture, navy thread outlines, fine engraved hatching and raised satin-stitch fills,',
  'in a restrained palette of ivory, navy, indigo, cornflower blue, pale glacier blue, muted copper and small touches of brass gold.',
  'Metal is shown as couched metallic thread and satin stitch with engraved hatching, never as glossy 3D rendering.',
].join(' ');
const LIGHT = [
  'Lighting: one single soft key light from the upper left, identical in every frame.',
  'Highlights sit on the upper and left-facing edges; lower and right-facing sides are shaded with denser hatching.',
  'No cast shadow, no glow, no rim light, no second light.',
].join(' ');
const GROUND = [
  'Every frame sits on plain, flat, empty ivory linen: no ground, floor, slope, rock, scenery, pedestal or base,',
  'no drop shadow, no halo, no sticker border, no panel, no frame, no border lines and no dividers between the frames.',
  'Each figure is enclosed by one continuous thin dark navy outline stitch with no gaps.',
].join(' ');
const RULES = [
  'No logos, brand marks, emblems, badges, insignia, monograms or symbols anywhere, no letters, no text, no numbers, no numerals, no signature.',
  'No human or animal features: no human face, eyes, mouth, nose, hair or skin; no animal or bird; no wings.',
  'No flags and no national motifs.',
].join(' ');
const SHEET = (what) => [
  `One single image containing exactly ${FRAMES} frames in one horizontal row, evenly spaced, left to right, all the same size.`,
  `The ${FRAMES} frames are consecutive stages of one slow, heavy walk cycle of ${what}, trudging steadily uphill.`,
  'Read as a loop: frame 1 contact with the leading foot just planted, frame 2 the body low over that foot, frame 3 push off with the rear foot lifting,',
  'frame 4 the opposite contact, frame 5 the body low over that foot, frame 6 push off again, so that frame 6 leads back into frame 1.',
  'The gait is slow and effortful: short steps, a small rise and fall of the body, the legs clearly in different positions in every frame.',
  'In every frame the figure is the same machine at exactly the same size, drawn in strict side view facing right,',
  'standing on the same invisible level ground line at about 86 percent of the frame height, centred left to right within its frame,',
  'with the same standing height, the same parts, the same palette and the same light in all six frames. Only the pose of the legs, arms and body changes.',
  'Generous empty linen margin above and below; nothing touches the top or bottom edge.',
  'The six frames are completely separate: nothing in one frame may touch, cross or overlap another.',
  'Every part of the figure, including a staff, cane, rope, pole or tool, stays inside its own frame,',
  'with a clear band of empty linen between one frame and the next.',
].join(' ');

const dataUrl = (f) => {
  const b = fs.readFileSync(f);
  const ext = path.extname(f).slice(1).toLowerCase();
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${b.toString('base64')}`;
};

// ---- jobs -------------------------------------------------------------------
const FAMILIES = [
  { id: 'alidade',   what: 'the Alidade, a tall narrow copper surveying machine with a sighting-telescope head, telescoping tripod legs, a folded tripod leg strapped upright on its back and a small plumb bob hanging beneath its body' },
  { id: 'epicycle',  what: 'the Epicycle, a slender ivory machine with a planetary gear train turning in its chest and a jointed probe staff' },
  { id: 'refractor', what: 'the Refractor, a broad indigo machine built from prism modules, with a faceted crystal head and a hand-held prism' },
];
const castManifest = (() => {
  const p = path.join(ROOT, 'art', 'climbers', 'manifest.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
})();
const CAST = [...new Set(Object.keys(castManifest).filter(k => k !== '_' && /-climbing$/.test(k)).map(k => k.replace(/-climbing$/, '')))];

const refFor = (id, kind) => {
  const dir = kind === 'family' ? 'machines' : 'climbers';
  for (const f of [`${id}-climbing@2x.webp`, `${id}-climbing.webp`]) {
    const p = path.join(ROOT, 'art', dir, f);
    if (fs.existsSync(p)) return p;
  }
  return null;
};

const JOBS = [
  ...FAMILIES.map(f => ({ id: f.id, kind: 'family', what: f.what })),
  ...CAST.map(c => ({ id: c, kind: 'cast', what: `the ${c.replace(/-/g, ' ')} climber exactly as drawn in the attached reference` })),
];

// ---- run --------------------------------------------------------------------
(async () => {
  const prev = fs.existsSync(LOG) ? JSON.parse(fs.readFileSync(LOG, 'utf8')) : { calls: [], spent_usd: 0 };
  let spent = Number(prev.spent_usd || 0);
  const log = prev.calls || [];
  const have = (id) => fs.existsSync(path.join(OUT, `${id}-sheet.png`));

  let todo;
  const named = ARGS.filter(a => a !== 'families' && a !== 'cast');
  if (named.length) {
    const unknown = named.filter(n => !JOBS.some(j => j.id === n));
    if (unknown.length) { console.error('Unknown id(s): ' + unknown.join(', ')); process.exit(2); }
    todo = JOBS.filter(j => named.includes(j.id));
  } else {
    todo = JOBS.filter(j => !have(j.id));
    if (ARGS.includes('families')) todo = todo.filter(j => j.kind === 'family');
    if (ARGS.includes('cast')) todo = todo.filter(j => j.kind === 'cast');
  }

  console.log(`cap $${CAP_USD.toFixed(2)} | already spent $${spent.toFixed(4)} | ${todo.length} sheet(s) queued`);
  let failures = 0;
  const badAspects = new Set();

  for (const j of todo) {
    if (j.kind === 'cast' && spent >= CAST_GATE_USD) { console.log(`stopping before the cast: $${spent.toFixed(4)} is at or over the $${CAST_GATE_USD.toFixed(2)} gate`); break; }
    if (failures >= MAX_FAILURES) { console.error(`${MAX_FAILURES} failures; stopping.`); break; }
    const ref = refFor(j.id, j.kind);
    if (!ref) { console.error(`${j.id}: no climbing reference on disk; skipped`); continue; }

    const prompt = [SHEET(j.what), STYLE, LIGHT, GROUND, RULES,
      'Use the attached image as the exact reference for the character, its parts, its proportions, its palette, its stitching and its light; keep it the same machine.'].join(' ');

    let ok = false;
    for (let attempt = 1; attempt <= TRIES_PER_SHEET && !ok; attempt++) {
      for (const aspect of ['21:9', '16:9'].filter(a => !badAspects.has(a))) {
        if (spent + EST_PER_IMAGE > CAP_USD) {
          console.error(`STOP: $${spent.toFixed(4)} spent; one more call could pass the $${CAP_USD.toFixed(2)} cap.`);
          fs.writeFileSync(LOG, JSON.stringify({ model: MODEL, cap_usd: CAP_USD, cast_gate_usd: CAST_GATE_USD, frames: FRAMES, spent_usd: Number(spent.toFixed(4)), prompt_parts: { sheet: SHEET('<character>'), style: STYLE, light: LIGHT, ground: GROUND, rules: RULES }, calls: log, ran_at: new Date().toISOString() }, null, 2));
          process.exit(0);
        }
        const r = await fetch(API, {
          method: 'POST',
          headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: MODEL, prompt, aspect_ratio: aspect, n: 1, input_references: [{ type: 'image_url', image_url: { url: dataUrl(ref) } }] }),
        });
        const text = await r.text();
        if (!r.ok) {
          console.error(`${j.id} try ${attempt} (${aspect}): HTTP ${r.status} ${text.slice(0, 200)}`);
          log.push({ id: j.id, attempt, aspect, status: r.status, error: text.slice(0, 300) });
          if (r.status === 400) { badAspects.add(aspect); continue; }
          break;
        }
        const body = JSON.parse(text);
        const cost = Number(body.usage && body.usage.cost != null ? body.usage.cost : EST_PER_IMAGE);
        spent += cost;
        const imgs = (body.data || []).map(d => d.b64_json || (d.image_url && d.image_url.url) || '').filter(Boolean);
        const files = [];
        imgs.forEach((d, k) => {
          const b64 = d.startsWith('data:') ? d.slice(d.indexOf(',') + 1) : d;
          const name = `${j.id}-sheet${k ? '-' + k : ''}.png`;
          fs.writeFileSync(path.join(OUT, name), Buffer.from(b64, 'base64'));
          files.push(name);
        });
        log.push({ id: j.id, kind: j.kind, attempt, aspect, status: r.status, cost: Number(cost.toFixed(4)), files, ref: path.relative(ROOT, ref), usage: body.usage || null });
        console.log(`${j.id} try ${attempt} (${aspect}): ${files.join(', ') || 'no image'}  $${cost.toFixed(4)}  total $${spent.toFixed(4)}`);
        if (files.length) ok = true; else failures++;
        break;
      }
    }
    if (!ok) failures++;
    fs.writeFileSync(LOG, JSON.stringify({ model: MODEL, cap_usd: CAP_USD, cast_gate_usd: CAST_GATE_USD, frames: FRAMES, spent_usd: Number(spent.toFixed(4)), prompt_parts: { sheet: SHEET('<character>'), style: STYLE, light: LIGHT, ground: GROUND, rules: RULES }, calls: log, ran_at: new Date().toISOString() }, null, 2));
  }
  console.log(`\ndone: $${spent.toFixed(4)} of the $${CAP_USD.toFixed(2)} cap, ${log.filter(c => c.files && c.files.length).length} sheet image(s) written to ${OUT}`);
})();
