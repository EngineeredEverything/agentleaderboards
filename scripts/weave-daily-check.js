#!/usr/bin/env node
// Daily tapestry check: today's export must keep every day it shares with
// yesterday's export exactly as it was. Compares each overlapping day's date,
// status, methodology, source and models (ids, ranks, scores, intervals).
// Usage: node scripts/weave-daily-check.js <yesterday-dir> <today-dir>
// Exit 0 = every overlapping day identical (or nothing to compare), 1 = a day changed.
const fs = require('fs');
const path = require('path');
const W = require('../pipeline/weave-data');

const [prevDir, nextDir] = process.argv.slice(2);
if (!prevDir || !nextDir) { console.error('usage: weave-daily-check.js <yesterday-dir> <today-dir>'); process.exit(2); }

const keyOf = (d) => JSON.stringify({ date: d.date, status: d.status, methodology_version: d.methodology_version, source: d.source, models: d.models });
let changed = 0, compared = 0, files = 0;
for (const f of fs.readdirSync(nextDir).filter(n => /-observations\.json$/.test(n) && !n.startsWith('demo-'))) {
  const prevFile = path.join(prevDir, f);
  if (!fs.existsSync(prevFile)) continue;
  files++;
  // Compare methodology versions the way the renderer reads them, so an export
  // made with older hashing (scale wording) doesn't read as a changed day.
  const prev = W.canonicalMethods(JSON.parse(fs.readFileSync(prevFile, 'utf8')));
  const next = W.canonicalMethods(JSON.parse(fs.readFileSync(path.join(nextDir, f), 'utf8')));
  const byDate = new Map((prev.days || []).map(d => [d.date, d]));
  for (const d of next.days || []) {
    const old = byDate.get(d.date);
    if (!old) continue;
    compared++;
    if (keyOf(old) !== keyOf(d)) { changed++; console.error(`CHANGED ${f} ${d.date}`); }
  }
  const added = (next.days || []).filter(d => !byDate.has(d.date)).map(d => d.date);
  if (added.length) console.log(`${f}: added ${added.join(', ')}`);
}
console.log(`weave daily check: ${files} boards, ${compared} overlapping days compared, ${changed} changed`);
process.exit(changed ? 1 : 0);
