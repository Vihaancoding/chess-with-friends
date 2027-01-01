// "Continue with Google" on the sign-up and log-in forms. The button goes to Google and comes back to this page with a signed note (an ID token) after
// the #; the server checks it (lib/google.js). Someone new then picks a username; someone whose email already has an account confirms it is theirs.
// Loaded only where Google sign-in is set up. Uses main.js's globals: $, api, esc, track, setMode, authMode, finishAuth, showRecovery, start, reqOpen.
window.Goo = (function () {
  const KEY = 'chess:goo', LOGO = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  // Google refuses to sign anyone in inside the browser of another app ("disallowed_useragent"); there the button would lead to an error page
  const inApp = /Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|BytedanceWebview|Snapchat|; wv\)/i.test(navigator.userAgent);
  const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), rnd = () => b64(crypto.getRandomValues(new Uint8Array(24)));
  let G = null, id = '';                                                       // G: the sign-in being finished { token, nonce, ...answer }
  function mount(clientId) {
    id = clientId; if (!id || $('#gooBtn') || $('#gooApp') || !(window.crypto && crypto.subtle)) return;
    $('#authForm').insertAdjacentHTML('beforebegin', `<div id="gooRow">${inApp ? '<p class="muted" id="gooApp">To use your Google account, open this page in your normal browser (the ⋯ menu, then "Open in browser").</p>' : `<button type="button" id="gooBtn">${LOGO}<span>Continue with Google</span></button>`}<div class="gooor"><span>or</span></div></div>`);
    if ($('#gooBtn')) $('#gooBtn').onclick = go;
    visible();
  }
  const visible = () => { const r = $('#gooRow'); if (r) r.classList.toggle('hidden', !/^(up|in)$/.test(authMode) || $('#authForm').classList.contains('hidden')); };
  async function go() {
    const nonce = rnd(), state = rnd(), hash = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce)));
    try { sessionStorage.setItem(KEY, JSON.stringify({ nonce, state, back: '/' + (reelPath() === null && lessonPath() === null ? location.search : ''), srv: $('#srvIn').value.trim(), name: $('#nameIn').value.trim() })); } catch { $('#werr').textContent = 'Your browser blocks storage for this site, so Google sign-in cannot work here.'; return; }
    $('#gooBtn').disabled = true;
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: id, redirect_uri: location.origin + '/', response_type: 'id_token', scope: 'openid email profile', nonce: hash, state, prompt: 'select_account' }));
  }
  addEventListener('pageshow', () => { if ($('#gooBtn')) $('#gooBtn').disabled = false; });   // back from Google with the Back button
  // the page came back from Google: q is what stood after the #. -> true: signed in
  async function back(q) {
    let was = null; try { was = JSON.parse(sessionStorage.getItem(KEY)); sessionStorage.removeItem(KEY); } catch {}
    history.replaceState(null, '', was && /^\/(?!\/)/.test(was.back || '') ? was.back : '/');     // the token goes out of the address bar, and the page they wanted comes back
    if (!was || !was.state || q.get('state') !== was.state) return false;                       // not a sign-in this tab asked for
    const say = (t) => { $('#authPanel').classList.remove('hidden'); setMode('in'); $('#werr').textContent = t; };
    if (!q.get('id_token')) { say(q.get('error') === 'access_denied' ? '' : 'Google sign-in did not work. Try again.'); return false; }
    const r = await api('google_in', { token: q.get('id_token'), nonce: was.nonce });
    if (!r.ok) { say(r.error || 'Google sign-in did not work. Try again.'); return false; }
    if (r.token) { track('login'); finishAuth(r); return true; }
    G = { token: q.get('id_token'), nonce: was.nonce, srv: was.srv, ...r, idea: was.name || r.idea }; return false;
  }
  // what is still missing, in place of the form
  function finish() {
    if (!G) return; $('#authPanel').classList.remove('hidden'); box(); $('#gooBox').scrollIntoView({ block: 'center' }); const i = $('#gooBox input'); i.focus({ preventScroll: true }); if (i.id === 'gooName') i.select();
  }
  const shut = (on) => { for (const s of ['#authForm', '#authTabs']) $(s).classList.toggle('hidden', on); visible(); };
  function box(reset) {
    const name = G.need === 'name', old = $('#gooBox'); if (old) old.remove(); shut(true);
    $('#authPanel').insertAdjacentHTML('afterbegin', `<form id="gooBox" novalidate><h2 class="ph">${name ? 'Almost done' : reset ? 'Set a new password' : 'You already have an account'}</h2>
      <div class="muted gooin">${name ? `Signed in with Google as <b>${esc(G.email)}</b>. Pick the name other players see.` : reset ? `For the account with <b>${esc(G.email)}</b>. Every other device is signed out.` : `<b>${esc(G.email)}</b> already has an account here. Type its password once to connect Google. After that, Google is all you need.`}</div>
      ${name ? `<label class="label" for="gooName">Username</label><input id="gooName" maxlength="16" autocomplete="username" value="${esc(G.idea || '')}">${G.code ? `<label class="label" for="gooSrv">Server code</label><input id="gooSrv" maxlength="12" placeholder="The code you were given" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(G.srv || '')}">` : ''}`
    : `<label class="label" for="gooPw">${reset ? 'New password' : 'Password'}</label><input id="gooPw" type="password" autocomplete="${reset ? 'new' : 'current'}-password" ${reset ? 'placeholder="At least 8 characters"' : ''}>`}
      <div id="gooErr" role="alert"></div><button class="primary big" type="submit">${name ? 'Create account' : reset ? 'Set password and log in' : 'Connect and log in'}</button>
      <div class="goolinks">${name && G.code ? '<button type="button" class="link" data-goo="ask">No code? Request access</button>' : ''}${!name && !reset && G.canReset ? '<button type="button" class="link" data-goo="reset">Forgot the password?</button>' : ''}<button type="button" class="link" data-goo="back">Back</button></div></form>`);
    const f = $('#gooBox');
    f.onclick = (e) => { const b = e.target.closest('[data-goo]'); if (!b) return; if (b.dataset.goo === 'reset') { box(true); return $('#gooPw').focus(); } if (b.dataset.goo === 'back' && reset) return box(); const mail = G.email; f.remove(); shut(false); if (b.dataset.goo === 'ask') { reqOpen('join'); visible(); $('#reqEmail').value = mail; } };
    f.onsubmit = async (e) => {
      e.preventDefault(); const b = f.querySelector('[type=submit]'), err = (t) => { $('#gooErr').textContent = t; }; err(''); b.disabled = true;
      const r = await (name ? api('google_up', { token: G.token, nonce: G.nonce, username: $('#gooName').value.trim(), server: G.code ? $('#gooSrv').value : '' }) : api('google_link', { token: G.token, nonce: G.nonce, password: $('#gooPw').value, reset: !!reset })); b.disabled = false;
      if (!r.ok) return err(r.error || 'That did not work. Try again.');
      track(name ? 'signup' : 'login'); G = null; f.remove(); shut(false); finishAuth(r);
      if (r.recovery) { showRecovery(r.recovery); return visible(); }
      start();
    };
  }
  return { mount, back, finish, visible };
})();
