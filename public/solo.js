// An account made after a few reel puzzles, with only a name (public/reelpuzzle.js): it opens in this browser only until an email is added.
// localStorage chess:solo = { n: the name, ask: when to ask for the email }, removed once it has one. The first ask is the next day; "Not now" waits two days.
// Uses the page's globals: $, api, esc, user, finishAuth, soloMe, DailyPz.
(function () {
  const day = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d.getTime(); };
  const save = (s) => localStorage.setItem('chess:solo', JSON.stringify(s));
  const RISK = '<b>You can lose your progress.</b> This account only works in this browser until you add an email.';
  const S = (window.Solo = { RISK });

  S.create = async function (name) {
    const r = await api('signup_name', { username: name });
    if (r.ok) { finishAuth(r); save({ n: r.name, ask: day(1) }); }
    return r;
  };
  // the form, inside box. skip: also a "Not now" button
  S.form = function (box, title, skip) {
    box.innerHTML = `<section class="pzcard rpcta solo"><h2>${esc(title)}</h2><p>${RISK}</p>
      <form novalidate><label class="gsr" for="soEm">Email</label><input id="soEm" type="email" placeholder="Email" autocomplete="email"><label class="gsr" for="soPw">Password</label><input id="soPw" type="password" placeholder="Password (8 or more)" autocomplete="new-password">
      <div class="pzmsg bad" role="alert"></div><button class="primary" type="submit">Keep my progress safe</button></form>${skip ? '<button type="button" data-soskip>Not now</button>' : ''}</section>`;
    const f = box.querySelector('form'), err = box.querySelector('[role=alert]');
    if (skip) box.querySelector('[data-soskip]').onclick = () => { save({ ...soloMe(), ask: day(2) }); box.innerHTML = ''; };
    f.onsubmit = async (e) => {
      e.preventDefault(); const b = f.querySelector('button'); if (b.disabled) return; b.disabled = true; err.textContent = '';
      const r = await api('signup_email', { email: $('#soEm').value.trim(), password: $('#soPw').value });
      if (!r.ok) { err.textContent = r.error || 'Could not save it. Try again.'; b.disabled = false; return; }
      localStorage.removeItem('chess:solo'); done(box, r);
    };
  };
  function done(box, r) {
    try { sessionStorage.setItem('chess:newrec', JSON.stringify([user.name, r.recovery])); } catch {}       // a refresh shows the code again (showRecovery in main.js)
    box.innerHTML = `<section class="pzcard rpcta solo"><h2>Saved. You can log in anywhere now.</h2>
      <p>Your recovery code: <b><code>${esc(r.recovery)}</code></b><br>It is shown only now. If you forget your password, this code and your email set a new one.</p>
      <button type="button" data-socopy>Copy the code</button><button type="button" class="primary" data-sook>I saved it</button></section>`;
    box.querySelector('[data-socopy]').onclick = (e) => { const b = e.currentTarget; navigator.clipboard.writeText(r.recovery).then(() => { b.textContent = 'Copied ✓'; }).catch(() => prompt('Copy this:', r.recovery)); };
    box.querySelector('[data-sook]').onclick = () => { try { sessionStorage.removeItem('chess:newrec'); } catch {} box.innerHTML = ''; };
  }
  // their server and the link that brings friends to it. text: what the card says
  S.server = function (box, text) {
    box.innerHTML = `<section class="pzcard rpcta solo"><h2>Play with friends</h2><p>${esc(text)}</p><div class="pzmsg bad" role="alert"></div><button type="button" data-solink>Get my server link</button></section>`;
    box.querySelector('[data-solink]').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; const r = await api('signup_server'); b.disabled = false;
      if (!r.ok) { box.querySelector('[role=alert]').textContent = r.error || 'Could not make it. Try again.'; return; }
      const s = soloMe(); if (s) save({ ...s, srv: 1 });
      const link = `${location.origin}/?join=${r.code}`;
      box.innerHTML = `<section class="pzcard rpcta solo"><h2>${esc(r.name)} is ready</h2><p>Send this link to your friends. They sign up, then you can play.</p><p><code>${esc(link)}</code></p><button type="button" class="primary" data-socl>Copy the link</button></section>`;
      box.querySelector('[data-socl]').onclick = (x) => { const c = x.currentTarget; navigator.clipboard.writeText(link).then(() => { c.textContent = 'Copied ✓'; }).catch(() => prompt('Copy this:', link)); };
    };
  };
  // asks for the email when it is time, unless the box is already in use; on the home page (home) offers the server until they have it
  S.paint = function (box, home) {
    const s = soloMe(); if (!box || box.firstChild || !s) return;
    if (Date.now() < s.ask) { if (home && !s.srv) S.server(box, 'You get a free private server. Send your friends one link and play them.'); return; }
    const cur = window.DailyPz && DailyPz.data && DailyPz.data.cur;
    S.form(box, cur ? `🔥 ${cur} day streak. Don't lose it` : `Welcome back, ${user.name}`, true);
  };
})();
