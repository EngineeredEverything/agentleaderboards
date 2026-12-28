// Real <lastmod> dates for the sitemap.
//
// The problem this solves: the sitemap used to stamp every URL with the build
// date, so all ~470 URLs claimed to have changed today, every day. A sitemap
// that says "everything changed today" carries no information, and search
// engines that notice the pattern discount the dates altogether, which is worse
// than sending none. Google's own guidance is that lastmod is used only when it
// is consistently accurate.
//
// How it works: after the build has written the pages, each sitemap path is
// hashed and compared with the hash recorded when it last changed. Same hash,
// same date as before; different hash (or a page we have never seen), today.
// So lastmod is the day that page's visible content last actually moved -- for
// a model page, the day its prices, scores, rank or copy changed.
//
// State lives in data/sources/sitemap-seen.json, next to catalog-seen.json and
// events.json: data/sources/ is restored from the backup on every deploy, so
// the dates survive a `git reset --hard` and are not reset by a release.
//
// First run: with no state file every page is new, so every URL gets today and
// the sitemap looks much as it did before. The dates only start to diverge from
// the next change onward. That is a ramp-up, not a bug -- we would otherwise be
// inventing history we never observed.
//
// What is deliberately NOT part of the hash: wall-clock timestamps. A build
// that re-stamps "last update 01:27 UTC" or a JSON-LD dateModified has not
// changed the page for a reader, and a source re-fetch that returns identical
// values only moves a retrieved_at. Counting those would put every page back to
// "changed today" and reintroduce the original bug. Plain YYYY-MM-DD dates are
// left in the hash, because those are data dates: when one moves, the page
// really did change.
//
// Pure: no network calls.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STATE = 'sitemap-seen.json';
const VERSION = 1;

// Wall-clock stamps, blanked before hashing. Order matters: the longer
// "YYYY-MM-DD HH:MM UTC" form is replaced before the bare ISO form.
const VOLATILE = [
  /\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?\s?(UTC|Z)?/g,
];

/**
 * The file a sitemap path is served from. '' is the homepage, and a path ending
 * in '/' is a directory index: /compare/ and /tutorials/ are both real 200s
 * served from compare/index.html and tutorials/index.html.
 */
function fileFor(root, rel) {
  const r = rel === '' || rel.endsWith('/') ? `${rel}index.html` : rel;
  return path.join(root, r);
}

/** Content hash with wall-clock stamps blanked. Null when the file is missing. */
function hashOf(root, rel) {
  let body;
  try {
    body = fs.readFileSync(fileFor(root, rel), 'utf8');
  } catch {
    return null;              // not on disk (a page the build skipped): leave it to the caller
  }
  for (const re of VOLATILE) body = body.replace(re, '<ts>');
  return crypto.createHash('sha256').update(body).digest('hex').slice(0, 16);
}

function readState(srcDir) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(srcDir, STATE), 'utf8'));
    if (s && s.version === VERSION && s.pages && typeof s.pages === 'object') return s.pages;
  } catch { /* first run, or a half-written file: start again rather than crash the build */ }
  return {};
}

/**
 * Last-change date per sitemap path.
 *
 * @param {string} root    site root (where the built pages are)
 * @param {string} srcDir  data/sources (where the state file lives)
 * @param {string[]} paths sitemap paths, '' for the homepage
 * @param {string} today   YYYY-MM-DD for this build
 * @returns {{dates: Object<string,string>, changed: number, added: number, unchanged: number, missing: string[]}}
 */
function resolve(root, srcDir, paths, today) {
  const before = readState(srcDir);
  const pages = {};
  const dates = {};
  let changed = 0, added = 0, unchanged = 0;
  const missing = [];

  for (const rel of paths) {
    const hash = hashOf(root, rel);
    if (hash == null) {
      // The page is in the sitemap but not on disk. Keep whatever date we had so
      // a transient miss does not silently re-date the URL, and tell the caller.
      missing.push(rel);
      const prev = before[rel];
      dates[rel] = (prev && prev.lastmod) || today;
      if (prev) pages[rel] = prev;
      continue;
    }
    const prev = before[rel];
    if (!prev) { dates[rel] = today; pages[rel] = { hash, lastmod: today }; added++; }
    else if (prev.hash === hash) { dates[rel] = prev.lastmod; pages[rel] = prev; unchanged++; }
    else { dates[rel] = today; pages[rel] = { hash, lastmod: today }; changed++; }
  }

  // Paths not in this sitemap (retired models, renamed pages) are dropped, so the
  // state file stays the size of the site instead of growing for ever.
  try {
    fs.mkdirSync(srcDir, { recursive: true });
    const file = path.join(srcDir, STATE);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify({ version: VERSION, updated_at: new Date().toISOString(), pages }, null, 0)}\n`);
    fs.renameSync(tmp, file);            // same write-then-rename as build.js: readers never see half a file
  } catch (e) {
    // A sitemap with today's dates is better than no build at all.
    console.log(`  WARN: could not write ${STATE} (${e.code || e.message}); dates will reset next build`);
  }

  return { dates, changed, added, unchanged, missing };
}

module.exports = { resolve, hashOf, VOLATILE, STATE, VERSION };
