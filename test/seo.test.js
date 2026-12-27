// Search basics: the spaced brand name people type ("agent leaderboards") in the
// homepage title, H1 and JSON-LD, and search console tags only when configured.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓ ' + name); };
const ROOT = path.join(__dirname, '..');

t('verification tags appear only when set, and only with safe values', () => {
  const config = require('../pipeline/config');
  config.googleSiteVerification = 'abcDEF123_-xyz789';
  config.bingSiteVerification = '"><script>';
  delete require.cache[require.resolve('../pipeline/templates')];
  const { layout } = require('../pipeline/templates');
  const html = layout('T', 'D', '', '<p>x</p>', { counts: {}, sources: {}, generated_at: '2026-12-27T00:00:00Z' }, 'x.html');
  assert.ok(html.includes('<meta name="google-site-verification" content="abcDEF123_-xyz789">'));
  assert.ok(!html.includes('msvalidate.01'), 'unsafe value is dropped');
  assert.ok(html.includes('<meta property="og:site_name" content="Agent Leaderboards">'));
});

const home = path.join(ROOT, 'index.html');
if (fs.existsSync(home)) {
  const h = fs.readFileSync(home, 'utf8');
  t('homepage title, H1 and JSON-LD lead with "Agent Leaderboards"', () => {
    assert.ok(/<title>Agent Leaderboards[^<]*<\/title>/.test(h));
    assert.ok(/<h1>Agent Leaderboards/.test(h));
    assert.ok(h.includes('"@type":"WebSite"') && h.includes('"name":"Agent Leaderboards"'));
  });
  t('robots.txt allows everyone and names the sitemap', () => {
    const r = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
    assert.ok(/User-agent: \*\n[^]*?Allow: \//.test(r));
    assert.ok(!/User-agent: \*\nDisallow: \/\n/.test(r));
    assert.ok(r.includes('Sitemap: https://agentleaderboards.com/sitemap.xml'));
  });
}
const wk = path.join(ROOT, '.well-known', 'skills', 'index.json');
if (fs.existsSync(wk)) {
  t('the skill index lists choose-ai-model and its SKILL.md is served beside it', () => {
    const idx = JSON.parse(fs.readFileSync(wk, 'utf8'));
    const s = idx.skills.find(x => x.name === 'choose-ai-model');
    assert.ok(s && s.description.length > 50 && s.files.includes('SKILL.md'));
    const md = fs.readFileSync(path.join(ROOT, '.well-known', 'skills', 'choose-ai-model', 'SKILL.md'), 'utf8');
    assert.ok(/^---\nname: choose-ai-model\n/.test(md));
  });
}
for (const f of ['integrations/agent-plugin/plugin.json', 'integrations/agent-plugin/mcp.json', 'integrations/claude-plugin/.claude-plugin/plugin.json', 'integrations/claude-plugin/.mcp.json', '.claude-plugin/marketplace.json']) {
  t(`${f} is valid JSON naming agentleaderboards`, () => assert.ok(JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'))).includes('agentleaderboards')));
}
console.log(`${n} search checks passed`);
