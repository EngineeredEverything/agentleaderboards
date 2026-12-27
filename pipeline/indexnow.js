#!/usr/bin/env node
// Tell Bing (and the other IndexNow engines: Yandex, Seznam, Naver) which URLs
// changed after each daily build. ChatGPT search draws most of its citations
// from Bing's index, so fast Bing indexing matters for AI-assistant visibility.
//
// Key: INDEXNOW_KEY if set, else config.indexNowKey (8-128 chars, a-z A-Z 0-9 -). The key is not a
// secret: IndexNow proves site ownership by fetching /<key>.txt, which build.js
// writes when the variable is set. Failures are logged, never fatal.

const fs = require('fs');
const path = require('path');
const https = require('https');

const KEY = process.env.INDEXNOW_KEY ?? require('./config').indexNowKey ?? '';
const HOST = 'agentleaderboards.com';
const ROOT = path.join(__dirname, '..');

if (!KEY) { console.log('IndexNow: no key set, skipping'); process.exit(0); }
if (!/^[A-Za-z0-9-]{8,128}$/.test(KEY)) { console.log('IndexNow: INDEXNOW_KEY has an invalid format, skipping'); process.exit(0); }

const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).filter(u => u.startsWith(`https://${HOST}/`)).slice(0, 10000);
const body = JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList });

const req = https.request('https://api.indexnow.org/indexnow', {
  method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) }, timeout: 20000,
}, res => { console.log(`IndexNow: submitted ${urlList.length} URLs, HTTP ${res.statusCode}`); res.resume(); });
req.on('timeout', () => { console.log('IndexNow: timed out'); req.destroy(); });
req.on('error', e => console.log(`IndexNow: ${e.message}`));
req.end(body);
