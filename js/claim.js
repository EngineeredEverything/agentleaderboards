// /keys/claim.html: claim or block an API key an agent made.
// The code sits after # in the link, so it never reaches server logs; it is
// removed from the address bar once read. Text only: nothing from the server
// is inserted as HTML.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const status = $('claim-status'), form = $('claim-form'), actions = $('claim-actions');
  let code = decodeURIComponent(location.hash.slice(1)).trim();
  if (code) history.replaceState(null, '', location.pathname);

  const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then(r => r.json().then(j => ({ ok: r.ok, j })))
    .catch(() => ({ ok: false, j: { message: 'Could not reach the server. Try again in a minute.' } }));
  const say = t => { status.textContent = t; };
  const day = iso => iso ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';

  function lookup() {
    actions.hidden = true;
    say('Looking up the key…');
    post('/api/v1/keys/claim/lookup', { code }).then(({ ok, j }) => {
      if (!ok) { say(j.message || 'That code was not found.'); form.hidden = false; return; }
      if (j.revoked) { say(`The key for “${j.agent_name}” is already revoked or expired. The agent can make a new one.`); return; }
      if (j.tier === 'claimed') { say(`The key for “${j.agent_name}” is already claimed.`); actions.hidden = false; $('claim-yes').hidden = true; return; }
      say(`This key belongs to an agent called “${j.agent_name}”, made on ${day(j.created_at)}. It expires on ${day(j.expires_at)} unless you claim it.`);
      actions.hidden = false;
    });
  }
  function act(action) {
    post('/api/v1/keys/claim', { code, action }).then(({ ok, j }) => {
      actions.hidden = true;
      if (!ok) { say(j.message || 'That did not work.'); return; }
      say(action === 'claim'
        ? `Claimed. “${j.agent_name}” can now make up to ${j.limits.per_day.toLocaleString()} calls a day, and the key no longer expires while it is in use.`
        : `Blocked. The key for “${j.agent_name}” no longer works.`);
    });
  }

  $('claim-yes').addEventListener('click', () => act('claim'));
  $('claim-block').addEventListener('click', () => act('block'));
  form.addEventListener('submit', e => { e.preventDefault(); code = $('claim-code').value.trim(); if (code) lookup(); });
  if (code) lookup(); else { say('Enter the claim code the agent gave you.'); form.hidden = false; }
})();
