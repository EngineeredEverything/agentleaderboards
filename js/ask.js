// Ask box on /ask.html. Loads the ask index once, answers in the browser with
// ALBAsk (js/ask-engine.js), and draws the answer with createElement and
// textContent only, so nothing typed or loaded can become markup. Links stay on
// this site's own paths or https sources copied from the index.
(function () {
  'use strict';
  var form = document.getElementById('ask-form');
  var input = document.getElementById('ask-q');
  var out = document.getElementById('ask-out');
  if (!form || !window.ALBAsk) return;
  var indexP = null;
  function loadIndex() {
    if (!indexP) indexP = fetch('/api/v1/ask-index.json', { credentials: 'omit' }).then(function (r) {
      if (!r.ok) throw new Error('index ' + r.status);
      return r.json();
    });
    return indexP;
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function safeHref(h) { return typeof h === 'string' && (/^\/[^/]/.test(h) || /^https:\/\//.test(h)) ? h : null; }
  function seg(s) {
    if (typeof s === 'string') return document.createTextNode(s);
    if (s.b) return el('b', null, s.b);
    var h = safeHref(s.href);
    if (!h) return document.createTextNode(s.text || '');
    var a = el('a', null, s.text); a.href = h;
    if (/^https:/.test(h)) a.rel = 'noopener';
    return a;
  }
  function draw(ans) {
    out.textContent = '';
    var ra = el('p', 'readas');
    ra.appendChild(document.createTextNode('I read this as: '));
    ra.appendChild(el('b', null, ans.read_as));
    if (ans.confidence === 'low') ra.appendChild(el('span', 'conf-low', ' (a guess; add the task for a sharper answer)'));
    out.appendChild(ra);
    ans.blocks.forEach(function (b) { var p = el('p'); b.forEach(function (s) { p.appendChild(seg(s)); }); out.appendChild(p); });
    if (ans.sources.length) {
      var d = el('details'); d.appendChild(el('summary', null, 'Sources and data date (built ' + String(ans.data_as_of.built).slice(0, 10) + ')'));
      var ul = el('ul'); ans.sources.forEach(function (s) { var li = el('li'); li.appendChild(seg({ text: s.text, href: s.href })); ul.appendChild(li); });
      d.appendChild(ul); out.appendChild(d);
    }
    if (ans.followups && ans.followups.length) {
      var c = el('div', 'chips'); c.setAttribute('aria-label', 'Related questions');
      ans.followups.forEach(function (q) { var b = el('button', null, q); b.type = 'button'; b.setAttribute('data-q', q); c.appendChild(b); });
      out.appendChild(c);
    }
  }
  function ask(q) {
    q = String(q || '').trim().slice(0, 400);
    if (!q) return;
    input.value = q;
    // Fragment, not query string: never sent to the server or written to a log.
    history.replaceState(null, '', '#q=' + encodeURIComponent(q));
    out.textContent = 'Looking it up…';
    loadIndex().then(function (idx) { draw(window.ALBAsk.answer(q, idx)); })
      .catch(function () { out.textContent = 'The data didn’t load. The same answers are on the Which model? page.'; });
  }
  form.addEventListener('submit', function (e) { e.preventDefault(); ask(input.value); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button[data-q]');
    if (b) ask(b.getAttribute('data-q'));
  });
  var m = /[#&]q=([^&]*)/.exec(location.hash);
  if (m) { try { ask(decodeURIComponent(m[1])); } catch (err) { /* bad fragment */ } }
})();
