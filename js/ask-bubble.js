// Ask bubble: a small "Ask" button in the corner of every page that opens a
// chat panel. Answers come from the same engine as /ask.html (js/ask-engine.js
// and /api/v1/ask-index.json), loaded only the first time the panel opens, so
// pages that never use it pay for this one small file and nothing else.
//
// Privacy: questions are answered in the browser. Nothing is sent to a server,
// nothing is saved in the browser either; closing the tab forgets it.
//
// Manners: the button steps aside while it would sit on top of the homepage
// hero, never opens by itself, closes with Escape, gives focus back to the
// button, and keeps still for people who ask for reduced motion.
(function () {
  'use strict';
  if (window.__albBubble) return;
  window.__albBubble = true;
  var doc = document;
  var EXAMPLES = ['Best model for coding?', 'Cheapest good model for agents', 'Best open-weight model for coding', 'Which model reads screenshots under $2?'];

  var CSS = [
    '.alb-bub{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:60;display:inline-flex;align-items:center;gap:8px;height:48px;padding:0 18px 0 14px;border-radius:24px;border:1px solid var(--accent,#e2925a);background:var(--accent,#e2925a);color:var(--bg,#0e1729);font:600 .95rem/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.28);transition:opacity .2s,transform .2s}',
    '.alb-bub svg{width:22px;height:22px;flex:none}',
    '.alb-bub:focus-visible{outline:3px solid var(--accent2,#9cbcec);outline-offset:3px}',
    '.alb-bub.alb-away{opacity:0;transform:translateY(12px);pointer-events:none}',
    '.alb-bub[aria-expanded="true"]{opacity:0;pointer-events:none}',
    '.alb-pan{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:61;width:min(400px,calc(100vw - 32px));height:min(620px,calc(100vh - 96px));display:flex;flex-direction:column;background:var(--panel,#152038);color:var(--text,#f2e8d5);border:1px solid var(--border,#2e3d5e);border-top:3px solid var(--accent,#e2925a);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.35);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
    '.alb-pan[hidden]{display:none}',
    '.alb-head{display:flex;align-items:flex-start;gap:10px;padding:12px 14px 8px;border-bottom:1px solid var(--border,#2e3d5e)}',
    '.alb-head h2{font-size:1.02rem;margin:0;line-height:1.3}',
    '.alb-head p{margin:2px 0 0;color:var(--muted,#b7b1a3);font-size:.8rem}',
    '.alb-x{margin-left:auto;flex:none;width:34px;height:34px;border-radius:8px;border:1px solid var(--border,#2e3d5e);background:transparent;color:var(--text,#f2e8d5);font-size:1.2rem;line-height:1;cursor:pointer}',
    '.alb-x:focus-visible,.alb-send:focus-visible,.alb-in:focus{outline:2px solid var(--accent2,#9cbcec);outline-offset:1px}',
    '.alb-log{flex:1;overflow-y:auto;padding:10px 14px;overscroll-behavior:contain}',
    '.alb-log p{margin:0 0 8px}',
    '.alb-q{margin:10px 0 6px auto;max-width:85%;width:fit-content;padding:7px 11px;border-radius:12px 12px 2px 12px;background:var(--panel2,#1c2944);border:1px solid var(--border,#2e3d5e)}',
    '.alb-a{padding:2px 0 6px;border-bottom:1px dashed var(--border,#2e3d5e)}',
    '.alb-a:last-child{border-bottom:none}',
    '.alb-readas{color:var(--muted,#b7b1a3);font-size:.8rem}',
    '.alb-guess{color:var(--accent,#e2925a)}',
    '.alb-sources{color:var(--muted,#b7b1a3);font-size:.8rem;margin:4px 0 8px}',
    '.alb-sources li{margin:3px 0 0 16px}',
    '.alb-chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 8px}',
    '.alb-chips button{border:1px solid var(--border,#2e3d5e);background:var(--panel2,#1c2944);color:var(--text,#f2e8d5);border-radius:14px;padding:3px 10px;font-size:.82rem;cursor:pointer;text-align:left}',
    '.alb-chips button:hover{border-color:var(--accent2,#9cbcec)}',
    '.alb-form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--border,#2e3d5e)}',
    '.alb-in{flex:1;min-width:0;padding:9px 11px;border-radius:8px;border:1px solid var(--border,#2e3d5e);background:var(--bg,#0e1729);color:var(--text,#f2e8d5);font:inherit;font-size:16px}',
    '.alb-send{padding:0 14px;border-radius:8px;border:1px solid var(--accent,#e2925a);background:var(--accent,#e2925a);color:var(--bg,#0e1729);font:inherit;font-weight:700;cursor:pointer}',
    '.alb-foot{padding:0 14px 10px;color:var(--muted,#b7b1a3);font-size:.75rem}',
    '.alb-sr{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}',
    '@media (max-width:600px){body{padding-bottom:72px}.alb-bub{right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));width:48px;padding:0;justify-content:center}.alb-bub .alb-lbl{position:absolute;left:-9999px}',
    '.alb-pan{right:0;left:0;bottom:0;width:100%;height:calc(100% - 48px);max-height:none;border-radius:14px 14px 0 0;padding-bottom:env(safe-area-inset-bottom,0px)}}',
    '@media (prefers-reduced-motion:reduce){.alb-bub{transition:none}}',
    '@media print{.alb-bub,.alb-pan{display:none!important}}',
  ].join('\n');

  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function icon() {
    var ns = 'http://www.w3.org/2000/svg';
    var s = doc.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    var p = doc.createElementNS(ns, 'path');
    p.setAttribute('d', 'M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.6 3.7c-.5.4-1.4.1-1.4-.6V16h-.5A2.5 2.5 0 0 1 2 13.5v-8z');
    p.setAttribute('fill', 'currentColor');
    s.appendChild(p);
    return s;
  }

  var style = el('style'); style.textContent = CSS; doc.head.appendChild(style);

  var btn = el('button', 'alb-bub');
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', 'alb-pan');
  btn.appendChild(icon());
  btn.appendChild(el('span', 'alb-lbl', 'Ask which model'));
  btn.setAttribute('aria-label', 'Ask which model to use');

  var pan = el('section', 'alb-pan');
  pan.id = 'alb-pan';
  pan.hidden = true;
  pan.setAttribute('role', 'dialog');
  pan.setAttribute('aria-modal', 'false');
  pan.setAttribute('aria-labelledby', 'alb-title');
  var head = el('div', 'alb-head');
  var ht = el('div');
  var h2 = el('h2', null, 'Ask which model to use'); h2.id = 'alb-title';
  ht.appendChild(h2);
  ht.appendChild(el('p', null, 'Answers come only from our boards. What you type stays in your browser.'));
  head.appendChild(ht);
  var x = el('button', 'alb-x', '\u00d7'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
  head.appendChild(x);
  var log = el('div', 'alb-log');
  log.setAttribute('aria-live', 'polite');
  var intro = el('div', 'alb-a');
  intro.appendChild(el('p', null, 'Ask in plain words, for example:'));
  var chips = el('div', 'alb-chips');
  EXAMPLES.forEach(function (q) { var b = el('button', null, q); b.type = 'button'; b.setAttribute('data-q', q); chips.appendChild(b); });
  intro.appendChild(chips);
  log.appendChild(intro);
  var form = el('form', 'alb-form'); form.setAttribute('autocomplete', 'off');
  var lab = el('label', 'alb-sr', 'Your question'); lab.htmlFor = 'alb-in';
  var input = el('input', 'alb-in'); input.id = 'alb-in'; input.type = 'text'; input.maxLength = 400; input.placeholder = 'e.g. best model for coding under $5';
  var send = el('button', 'alb-send', 'Ask'); send.type = 'submit';
  form.appendChild(lab); form.appendChild(input); form.appendChild(send);
  var foot = el('p', 'alb-foot');
  var full = el('a', null, 'Open the full Ask page'); full.href = '/ask.html';
  foot.appendChild(full);
  pan.appendChild(head); pan.appendChild(log); pan.appendChild(form); pan.appendChild(foot);
  doc.body.appendChild(pan);
  doc.body.appendChild(btn);

  // ---------- load the engine and today's index on first use ----------
  var ready = null;
  function load() {
    if (ready) return ready;
    var eng = window.ALBAsk ? Promise.resolve() : new Promise(function (res, rej) {
      var s = el('script'); s.src = '/js/ask-engine.js'; s.async = true;
      s.onload = res; s.onerror = rej; doc.head.appendChild(s);
    });
    var idx = fetch('/api/v1/ask-index.json', { credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    ready = Promise.all([eng, idx]).then(function (v) { return v[1]; });
    ready.catch(function () { ready = null; });
    return ready;
  }

  function ask(q) {
    q = String(q || '').trim().slice(0, 400);
    if (!q) return;
    input.value = '';
    log.appendChild(el('p', 'alb-q', q));
    var a = el('div', 'alb-a'); a.appendChild(el('p', 'alb-readas', 'Looking it up\u2026'));
    log.appendChild(a);
    load().then(function (idx) {
      a.textContent = '';
      a.appendChild(window.ALBAsk.renderAnswer(window.ALBAsk.answer(q, idx), doc));
      full.href = '/ask.html#q=' + encodeURIComponent(q);
      a.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }).catch(function () {
      a.textContent = '';
      a.appendChild(el('p', null, 'Today\u2019s data didn\u2019t load. Try again, or use the Which model? page.'));
    });
  }

  function open() {
    pan.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    load();
    input.focus();
  }
  function close() {
    pan.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    btn.focus();
  }
  btn.addEventListener('click', function () { if (pan.hidden) open(); else close(); });
  x.addEventListener('click', close);
  pan.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  form.addEventListener('submit', function (e) { e.preventDefault(); ask(input.value); });
  log.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button[data-q]');
    if (b) ask(b.getAttribute('data-q'));
  });

  // ---------- step aside while the button would cover the homepage hero ----------
  var hero = doc.querySelector('.climb-fig');
  if (hero) {
    var tick = false;
    var check = function () {
      tick = false;
      var h = hero.getBoundingClientRect();
      var vw = window.innerWidth, vh = window.innerHeight;
      // The button's corner box, whether or not it is currently shown.
      var bx = vw - 16 - 200, by = vh - 16 - 48;
      var overlaps = h.right > bx && h.bottom > by && h.top < vh;
      btn.classList.toggle('alb-away', overlaps && pan.hidden);
    };
    var onScroll = function () { if (!tick) { tick = true; requestAnimationFrame(check); } };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    check();
  }
})();
