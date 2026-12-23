#!/usr/bin/env node
// Woven Atlas machine explorers: three original machines that replace the
// repeated human hikers in "The Ascent" hero. Design notes for each machine:
// hero-preview/scene-work/machine-explorers.md in the channel's shared files.
//
// Per machine: 1 master model sheet (side view facing right + front view), then
// 4 poses drawn with that master as the reference so it stays the same machine:
// standing, climbing, scrambling, summit. 3 masters + 12 poses = 15 images,
// plus up to 3 retries. Model versions are NOT drawn: hero.js shows them as a
// stitched band on the family's sprite, so no per-model image is ever needed.
//
// Hard cap: stops before any call that could push total spend past CAP_USD.
// Spend and call count carry over between runs through machines-log.json in the
// output folder, so retries and resumed runs count against the same cap.
//
// References (all figure-free, from the art branch): art/scene/summit.png (an
// approved cutout with a navy outline on plain linen) and art/scene-ref.png (the
// stitched-rock crop of the owner's Woven Atlas reference). Poses send the
// machine's master first, then art/scene-ref.png for style.
//
// Which master the poses use: <out>/approved.json if it names one, for example
//   { "alidade": "alidade-master-2.png" }
// otherwise the first take, <out>/<id>-master.<ext>. A machine with no master
// yet gets no poses (they are drawn on a later run).
//
// Usage (from the repo root, on branch art/batch1-lineup):
//   OPENROUTER_API_KEY=... node art/machines.js art/machines              every image not yet drawn
//   OPENROUTER_API_KEY=... node art/machines.js art/machines masters      the 3 masters only (review them first)
//   OPENROUTER_API_KEY=... node art/machines.js art/machines poses        poses only
//   OPENROUTER_API_KEY=... node art/machines.js art/machines refractor-summit
//                                                                         redraw named images (a retry, saved as -2, -3 ...)
//   NOTE="Make the plumb bob larger." ... node art/machines.js art/machines alidade-standing
//                                                                         a retry with a correction added to the prompt
// Ids: <machine>-master, <machine>-standing, -climbing, -scrambling, -summit,
// machines: alidade, epicycle, refractor.
const fs = require('fs');
const path = require('path');

const KEY = process.env.OPENROUTER_API_KEY;
if (!KEY) { console.error('OPENROUTER_API_KEY is not set'); process.exit(2); }
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'machines'));
const ARGS = process.argv.slice(3);
const NOTE = (process.env.NOTE || '').trim();
const CAP_USD = 1.2;
const EST_PER_IMAGE = 0.08; // earlier runs with this model cost $0.018 to $0.062 per image; set above that so one call cannot pass the cap
const MAX_CALLS = 18; // 15 images + 3 retries, across all runs into this folder
const MAX_FAILURES = 3; // per run
const MODEL = 'openai/gpt-5.4-image-2';
const API = 'https://openrouter.ai/api/v1/images';
const SUMMIT_REF = path.join(__dirname, 'scene', 'summit.png');
const SCENE_REF = path.join(__dirname, 'scene-ref.png');
const LOG = path.join(OUT, 'machines-log.json');
const APPROVED = path.join(OUT, 'approved.json');
fs.mkdirSync(OUT, { recursive: true });

for (const f of [SUMMIT_REF, SCENE_REF]) {
  if (!fs.existsSync(f)) { console.error('Missing style reference ' + f + ' (run from the repo root on branch art/batch1-lineup)'); process.exit(2); }
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

const STYLE = [
  'Style: exactly the embroidered tapestry and engraved lithograph look of the attached style reference images:',
  'plain ivory linen ground with visible woven texture, navy thread outlines, fine engraved hatching and raised satin-stitch fills,',
  'in a restrained palette of ivory, navy, indigo, cornflower blue, pale glacier blue, muted copper and small touches of brass gold.',
  'Metal is shown as couched metallic thread and satin stitch with engraved hatching, never as glossy 3D rendering.',
  'Precise, clean and exact, like a plate from a scientific atlas: a collectible editorial artwork.',
].join(' ');

const LIGHT = [
  'Lighting: one single soft key light from the upper left.',
  'Highlights sit on the upper and left-facing edges, and the lower and right-facing sides are shaded with denser hatching,',
  'the same way on every part of the machine. No cast shadow, no glow, no rim light, no second light.',
].join(' ');

const OUTLINE = [
  'The whole machine is enclosed by one continuous thin dark navy outline stitch with no gaps.',
  'Outside that outline there is only plain, flat, empty ivory linen: no white or pale edge, halo, sticker border, appliqué edge or glow around the figure,',
  'no drop shadow, no ground, no floor, no pedestal, no base, no plinth, no rock, no scenery.',
  'Generous empty margin on every side; nothing touches the edges of the image.',
].join(' ');

const RULES = [
  'This is a wholly original machine. No logos, brand marks, emblems, badges, insignia, monograms, mascots or symbols anywhere,',
  'no letters, no text, no numbers, no numerals on any dial or scale, no signature.',
  'No human or animal features: no human face, eyes, mouth, nose, hair or skin; no animal, insect, crab, lobster or bird; no wings.',
  'No flags, no national motifs, no clothing.',
].join(' ');

const STYLE_ONLY = 'Use the attached images only as a reference for style, thread, stitching, palette, outline and linen; do not copy anything drawn in them.';

// Feet, scale and view for the poses. Code anchors each sprite at its feet and
// scales every pose of a machine by one factor, so these numbers matter.
const ANCHOR = [
  'Strict side view, facing right, as if moving up a slope that rises to the right.',
  'Both feet rest flat on the same invisible level ground line at about 86 percent of the image height:',
  'both soles exactly level with each other on that line, no foot raised, nothing at all below that line.',
  'Standing height (from the soles to the top of the machine, not counting raised arms, staffs or instruments) about 62 percent of the image height in every pose.',
  'One figure only, centred left to right over its feet.',
].join(' ');

const MACHINES = [
  {
    id: 'alidade',
    direction: 'Anthropic',
    short: 'the Alidade: a tall, narrow copper surveying machine with a sighting-telescope head, telescoping tripod legs, a tall folded tripod-leg staff strapped to its back and a small plumb bob hanging beneath its body',
    body: [
      'The machine is the Alidade, a copper surveying machine with precise instruments.',
      'Silhouette: tall, narrow and upright, clearly slimmer than a person, with a long staff rising above it behind its back.',
      'Construction: riveted plates of muted, slightly worn copper with engraved hatching, turned copper tubing, small brass clamp collars and screws, and a little verdigris-green patina only in thin lines along the seams.',
      'Its body is a slim upright copper cylinder like a surveyor\'s instrument case, banded by three plain riveted rings, with a small round bubble level set into its top.',
      'It has no head: on a short turntable at the top of the body sits a horizontal brass-and-copper sighting telescope, its round glass objective lens pointing forward, with a small knurled focus knob on its side. There is no face of any kind.',
      'Its two long legs are telescoping surveyor\'s tripod legs, each with a brass clamp collar at the knee joint, ending in broad, flat, rectangular copper feet with ribbed soles.',
      'On its back, a folded third tripod leg is strapped upright like a tall staff, rising well above the telescope.',
      'A small pointed brass plumb bob hangs straight down on a fine navy thread from the underside of its body.',
      'Two slender jointed copper arms end in neat three-fingered precision grippers.',
      'Palette: muted copper shaded with dark copper brown, thin verdigris seams, brass gold fittings, navy outlines.',
    ].join(' '),
    avoid: 'Keep it clearly original: no starburst, asterisk, sunburst or radiating-line shapes anywhere; no letter shapes, and its legs are never joined by a crossbar; the copper is a worn metallic copper with brown shading and patina, never a flat orange, salmon or terracotta colour.',
    poses: {
      standing: 'Pose: standing at rest, upright and still, feet side by side, the telescope level and sighting straight ahead to the right, one gripper resting on the focus knob, the staff on its back, the plumb bob hanging straight.',
      climbing: 'Pose: climbing steadily, one measured, deliberate stride forward to the right with the leading foot planted flat ahead and the rear foot flat behind, body upright with only a slight forward lean, the tall staff taken from its back and planted ahead like a walking pole, the telescope level.',
      scrambling: 'Pose: scrambling fast, knees deeply bent and body low and angled forward in a wide stance, both soles still flat, one gripper reaching far ahead, the staff strapped tight on its back, the telescope held level, the plumb bob swinging back on its thread.',
      summit: 'Pose: at the summit, standing tall with feet side by side, holding the tall staff raised high overhead in one gripper like a survey mark, the telescope tilted up toward the sky, the plumb bob hanging straight.',
    },
  },
  {
    id: 'epicycle',
    direction: 'OpenAI',
    short: 'the Epicycle: a slender, long-limbed ivory enamel machine with a smooth egg-shaped domed head with one visor slit, brass ball joints, a planetary-gear core behind a round chest window, and a slim jointed brass probe staff',
    body: [
      'The machine is the Epicycle, an ivory articulated explorer with an interlocking circular core.',
      'Silhouette: slender, lithe and long-limbed, with a small smooth domed head, a narrow waist and long thin arms and legs.',
      'Construction: smooth curved plates of ivory enamel like glazed porcelain armour, a slightly cooler and brighter ivory than the linen, overlapping in neat segments along the arms, legs and spine;',
      'every plate is edged with fine navy outline stitch and shaded on its lower and right-facing sides with warm linen-grey and pale indigo hatching, so the ivory machine stands out clearly from the ivory linen.',
      'Small brass ball joints at the shoulders, elbows, wrists, hips, knees and ankles.',
      'Its head is a smooth ivory egg-shaped dome with one narrow horizontal indigo visor slit at the front; there is no face of any kind.',
      'In the centre of its chest, behind a round glass window rimmed in brass, is its core: a brass planetary gear train, one central sun gear meshed with exactly three smaller planet gears, all inside an outer toothed ring gear, with cornflower-blue enamel in the spaces between.',
      'The wheels interlock only by their teeth; they are solid toothed gear wheels.',
      'Long, flat, oval ivory feet with brass toe plates. It carries a slim jointed brass probe staff with a small plain hook at its tip.',
      'Palette: ivory enamel, warm linen-grey shading, pale indigo shadow, brass gold joints and gears, cornflower blue accents, navy outlines.',
    ].join(' '),
    avoid: 'Keep it clearly original: no knot, no woven or interlaced loops, no overlapping rings, ribbons or chain links, no hexagonal rosette or blossom shape and no six-fold pattern anywhere, the core is only toothed gear wheels; no black-and-white colour scheme and no green or teal.',
    poses: {
      standing: 'Pose: standing at rest, relaxed and balanced, feet side by side, long arms loose, the probe staff resting upright beside it in one hand, the chest core clearly visible.',
      climbing: 'Pose: climbing with a long, smooth, easy stride to the right, the leading foot flat ahead and the rear foot flat behind, arms swinging in counterbalance, the probe staff angled forward.',
      scrambling: 'Pose: scrambling fast in a deep, low lunge with both soles flat, torso leaning far forward, one long arm reaching far ahead with the probe staff hooked forward, the other arm swept back for balance.',
      summit: 'Pose: at the summit, standing tall on straight legs with feet side by side, both arms raised, the probe staff held high overhead in one hand, the brass gears of its core bright.',
    },
  },
  {
    id: 'refractor',
    direction: 'Google',
    short: 'the Refractor: a broad, sturdy, low modular machine built from identical deep indigo prism and cube modules with brass edges, a large faceted glacier-blue crystal lens for a head, five matching faceted plates on its back, and a small hand-held prism',
    body: [
      'The machine is the Refractor, a prismatic modular explorer with coordinated moving components.',
      'Silhouette: broad, sturdy and low, wide at the shoulders on short legs, with long heavy forearms and a short row of plates standing up behind its shoulders.',
      'Construction: it is assembled from many identical small modules, chunky triangular prisms and cubes of deep indigo and navy enamel with brass edges and corner screws, stacked and linked to form its chest, short thick legs and long forearms; every module is the same size, so it clearly reads as modular.',
      'Its head is a single large faceted crystal lens cut like a gemstone with many flat facets, set in a brass collar; the crystal is clear pale glacier blue, and where light passes through it a narrow band of refracted colour shows on its lower facets in cornflower blue, glacier blue, ivory, brass gold and muted copper only. There is no face of any kind.',
      'On its back, a row of five identical small faceted plates on short brass arms all angle the same way at once, like the vanes of one mechanism moving together.',
      'Wide, flat, square module feet. It carries a small hand-held faceted prism on a short brass handle.',
      'Palette: deep indigo and navy modules, brass gold edges, clear glacier-blue crystal, the narrow refraction band in cornflower, ivory, brass and muted copper, navy outlines.',
    ].join(' '),
    avoid: 'Keep it clearly original: never a red, yellow, green and blue colour scheme, no rainbow, no green at all, no four-pointed star or sparkle shape, no starburst, no letter shapes, no antennae and no rounded toy-robot head.',
    poses: {
      standing: 'Pose: standing at rest in a wide, planted stance with feet flat, forearms hanging, the five back plates folded down flat together, the prism held low at its side.',
      climbing: 'Pose: climbing with a sturdy, powerful stride to the right, the leading foot flat ahead and the rear foot flat behind, heavy forearms swinging, the five back plates all tilted up at the same angle together.',
      scrambling: 'Pose: scrambling fast, low and wide with knees bent deep and both soles flat, one heavy forearm reaching far ahead, the five back plates folded flat back together for speed.',
      summit: 'Pose: at the summit, standing upright with feet flat, the prism raised high overhead in one hand catching the light, a narrow band of refracted thread colour in cornflower, ivory, brass and copper falling from it to one side only, the five back plates fanned open in unison.',
    },
  },
];

const POSE_IDS = ['standing', 'climbing', 'scrambling', 'summit'];

const MASTER_SHEET = [
  'A character model sheet of one original machine explorer for an illustrated mountaineering tapestry:',
  'two views of the same machine side by side on one sheet, with a wide empty gap of linen between them,',
  'both standing at rest at exactly the same size, both feet flat on the same invisible level ground line at about 85 percent of the image height.',
  'On the left, a strict side view facing right; on the right, a straight front view.',
  'In both views the machine stands upright with its arms held slightly away from its body so its construction is clear.',
  'Standing height about 70 percent of the image height.',
].join(' ');

function masterPrompt(m) {
  return [MASTER_SHEET, m.body, m.avoid, STYLE, LIGHT, OUTLINE, RULES, STYLE_ONLY].join(' ');
}

function posePrompt(m, pose) {
  return [
    'Draw exactly the same machine as the first attached image, which is its approved model sheet. It is ' + m.short + '.',
    'Keep the same construction, proportions, parts, colours and instrument, in the same embroidered tapestry and engraved lithograph style on ivory linen.',
    'Draw it once only, in the side view facing right as on the left of the sheet; only the pose changes.',
    'The second attached image is a style reference only; do not copy anything drawn in it.',
    m.poses[pose],
    ANCHOR, m.avoid, LIGHT, OUTLINE, RULES,
  ].join(' ');
}

// Every image this script can draw, masters first.
const JOBS = [];
for (const m of MACHINES) JOBS.push({ id: m.id + '-master', machine: m, kind: 'master', aspect: '3:2', fallback: '4:3' });
for (const m of MACHINES) for (const p of POSE_IDS) JOBS.push({ id: m.id + '-' + p, machine: m, kind: 'pose', pose: p, aspect: '3:4', fallback: '2:3' });

// ---------------------------------------------------------------------------
// Helpers (same as cast.js / poses.js / scene.js)
// ---------------------------------------------------------------------------

function extOf(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.slice(0, 4).toString() === 'RIFF') return 'webp';
  return 'bin';
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
function dataUrl(f) {
  const buf = fs.readFileSync(f);
  return 'data:' + (MIME[extOf(buf)] || 'image/png') + ';base64,' + buf.toString('base64');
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

const base = f => f.replace(/\.[a-z]+$/, '');
const have = id => fs.readdirSync(OUT).some(f => base(f) === id);

// First free name: id, id-2, id-3 ... so a retry never overwrites a take.
function freeName(id) {
  if (!have(id)) return id;
  for (let k = 2; ; k++) if (!have(id + '-' + k)) return id + '-' + k;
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

function loadJson(f) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; }
}

// The master a machine's poses are drawn from: approved.json, else the first take.
function masterFile(m) {
  const approved = loadJson(APPROVED) || {};
  if (approved[m.id]) {
    const f = path.join(OUT, approved[m.id]);
    if (fs.existsSync(f)) return f;
    console.error('approved.json names ' + approved[m.id] + ' for ' + m.id + ', but that file is not in ' + OUT);
    return null;
  }
  const f = fs.readdirSync(OUT).find(x => base(x) === m.id + '-master' && /\.(png|jpg|webp)$/.test(x));
  return f ? path.join(OUT, f) : null;
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

(async () => {
  const prev = loadJson(LOG);
  let spent = prev ? Number(prev.spent_usd) || 0 : 0;
  const log = prev && Array.isArray(prev.calls) ? prev.calls : [];
  let calls = log.filter(x => x.status === 200).length;
  const writeLog = () => fs.writeFileSync(LOG, JSON.stringify({
    model: MODEL, cap_usd: CAP_USD, max_calls: MAX_CALLS, est_per_image: EST_PER_IMAGE, spent_usd: Number(spent.toFixed(4)),
    style: STYLE, light: LIGHT, outline: OUTLINE, rules: RULES, anchor: ANCHOR, master_sheet: MASTER_SHEET,
    refs: { master: ['art/scene/summit.png', 'art/scene-ref.png'], pose: ['<machine master>', 'art/scene-ref.png'] },
    machines: MACHINES.map(m => ({ id: m.id, direction: m.direction, master: (masterFile(m) ? path.basename(masterFile(m)) : null) })),
    calls: log, ran_at: new Date().toISOString(),
  }, null, 2));

  let todo;
  const named = ARGS.filter(a => a !== 'masters' && a !== 'poses');
  const unknown = named.filter(id => !JOBS.some(j => j.id === id));
  if (unknown.length) { console.error('Unknown image id(s): ' + unknown.join(', ') + '. Ids: ' + JOBS.map(j => j.id).join(', ')); process.exit(2); }
  if (named.length) todo = JOBS.filter(j => named.includes(j.id)); // redraw, even if a take exists
  else {
    todo = JOBS.filter(j => !have(j.id));
    if (ARGS.includes('masters') && !ARGS.includes('poses')) todo = todo.filter(j => j.kind === 'master');
    if (ARGS.includes('poses') && !ARGS.includes('masters')) todo = todo.filter(j => j.kind === 'pose');
  }
  if (NOTE && !named.length) { console.error('NOTE is only used when redrawing named images.'); process.exit(2); }
  if (!todo.length) console.log('Nothing to draw: every image asked for already has a take in ' + OUT + '. Name an image to redraw it.');

  const sceneRef = dataUrl(SCENE_REF);
  const summitRef = dataUrl(SUMMIT_REF);
  let failures = 0; // images that ended this run without a take
  const badAspects = new Set(); // aspect ratios the API rejected with HTTP 400 in this run

  for (const j of todo) {
    if (failures >= MAX_FAILURES) { console.error(MAX_FAILURES + ' failures; stopping.'); break; }
    let refs, refNames;
    if (j.kind === 'master') {
      refs = [summitRef, sceneRef];
      refNames = ['art/scene/summit.png', 'art/scene-ref.png'];
    } else {
      const mf = masterFile(j.machine); // read now, so a master drawn earlier in this run is used
      if (!mf) { console.log('Skipping ' + j.id + ': no master for ' + j.machine.id + ' yet (draw or approve it first).'); continue; }
      refs = [dataUrl(mf), sceneRef];
      refNames = [path.relative(process.cwd(), mf), 'art/scene-ref.png'];
    }
    let prompt = j.kind === 'master' ? masterPrompt(j.machine) : posePrompt(j.machine, j.pose);
    if (NOTE) prompt += ' Correction for this take: ' + NOTE;

    let done = false;
    const aspects = [j.aspect, j.fallback].filter(a => !badAspects.has(a));
    for (const aspect of aspects) {
      if (done) break;
      if (spent + EST_PER_IMAGE > CAP_USD) { console.log('Stopping before ' + j.id + ': next call could pass the $' + CAP_USD + ' cap (spent $' + spent.toFixed(3) + ')'); writeLog(); return finish(); }
      if (calls >= MAX_CALLS) { console.log('Stopping before ' + j.id + ': ' + MAX_CALLS + ' images already drawn into this folder'); writeLog(); return finish(); }
      const r = await fetch(API, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-Title': 'AgentLeaderboards art' },
        body: JSON.stringify({
          model: MODEL, prompt: prompt, aspect_ratio: aspect, n: 1,
          input_references: refs.map(u => ({ type: 'image_url', image_url: { url: u } })),
        }),
      });
      const text = await r.text();
      let body = null;
      try { body = JSON.parse(text); } catch (e) { body = null; }
      if (!r.ok || !body) {
        console.error(j.id + ' (' + aspect + ') failed: HTTP ' + r.status + ' ' + text.slice(0, 400));
        log.push({ id: j.id, aspect: aspect, status: r.status, error: text.slice(0, 400) });
        writeLog();
        // A 400 may be the aspect ratio: try the fallback once (and use it straight
        // away for later images of this run). Anything else: next image.
        if (r.status === 400 && aspect !== j.fallback) { badAspects.add(aspect); continue; }
        break;
      }
      const cost = Number((body.usage && body.usage.cost) != null ? body.usage.cost : EST_PER_IMAGE);
      spent += cost;
      calls++;
      const name = freeName(j.id);
      const files = [];
      for (const img of findImages(body)) files.push(await save(img, files.length ? name + '-x' + files.length : name));
      if (!files.length) console.error(j.id + ': paid call returned no image; it will be drawn again on the next run. Response: ' + text.slice(0, 300));
      log.push({ id: j.id, kind: j.kind, aspect: aspect, status: r.status, cost: cost, files: files, refs: refNames, note: NOTE || undefined, prompt: prompt, usage: body.usage || null });
      writeLog();
      console.log(j.id + ' (' + aspect + '): ' + files.length + ' image(s) ' + files.join(', ') + ', cost $' + cost.toFixed(3) + ', total $' + spent.toFixed(3));
      done = true;
    }
    if (!done) failures++;
  }
  writeLog();
  finish();

  function finish() {
    console.log('Done. Total spend $' + spent.toFixed(3) + ' of $' + CAP_USD + ' cap, ' + calls + ' of ' + MAX_CALLS + ' images. Output: ' + OUT);
  }
})().catch(e => { console.error(e); process.exit(1); });
