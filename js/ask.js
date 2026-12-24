// Ask box on /ask.html. Loads the ask index once, answers in the browser with
// ALBAsk (js/ask-engine.js) and draws with ALBAsk.renderAnswer, which uses
// createElement and textContent only, so nothing typed or loaded can become
// markup.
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
  function ask(q) {
    q = String(q || '').trim().slice(0, 400);
    if (!q) return;
    input.value = q;
    // Fragment, not query string: never sent to the server or written to a log.
    history.replaceState(null, '', '#q=' + encodeURIComponent(q));
    out.textContent = 'Looking it up…';
    loadIndex().then(function (idx) {
      out.textContent = '';
      out.appendChild(window.ALBAsk.renderAnswer(window.ALBAsk.answer(q, idx), document));
    }).catch(function () { out.textContent = 'The data didn’t load. The same answers are on the Which model? page.'; });
  }
  form.addEventListener('submit', function (e) { e.preventDefault(); ask(input.value); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#ask-out button[data-q], .chips button[data-q]');
    if (b) ask(b.getAttribute('data-q'));
  });
  var m = /[#&]q=([^&]*)/.exec(location.hash);
  if (m) { try { ask(decodeURIComponent(m[1])); } catch (err) { /* bad fragment */ } }
})();
