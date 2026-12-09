// ANONYMOUS MATCHMAKING: the page where you pick a time control and search (loaded on demand by index.html).
// The server pairs players and keeps every name and rating to itself until the game is over; this page only ever learns
// "searching" or "matched, here is your game". Uses the page's globals: $, api, esc, setHTML, show, view, stopLobby, stopGame,
// stopAdmin, enterGame, tcLabel.
(function () {
  const Z = (window.Anon = { st: null, tc: null, tcs: null, poll: null, tick: null, t0: 0, err: '', waitN: {}, room: null });
  const NAMES = { '60+0': 'Bullet', '180+0': 'Blitz', '180+2': 'Blitz', '300+0': 'Blitz', '600+0': 'Rapid', '900+10': 'Rapid' };
  const key = (tc) => `${tc.base}+${tc.inc}`;
  const label = (tc) => (typeof tcLabel === 'function' ? tcLabel(tc) : `${tc.base / 60}+${tc.inc}`);
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const remember = (tc) => { try { localStorage.setItem('chess:anontc', key(tc)); } catch {} };
  const saved = () => { try { return localStorage.getItem('chess:anontc'); } catch { return null; } };

  Z.enter = async function () {
    stopLobby(); stopGame(); stopAdmin(); if (typeof stopTour === 'function') stopTour(); if (typeof stopRivals === 'function') stopRivals(); if (window.Lounge) Lounge.stop();
    view = 'mm'; gameCode = null; history.replaceState(null, '', '/?anon'); show('mm');
    document.title = 'Anonymous · Chess';
    { const r = await api('mm_get'); if (r.ok) { Z.tcs = r.tcs; Z.waitN = r.waiting || {}; } else if (!Z.tcs) Z.tcs = []; }
    Z.watch();
    if (!Z.tc) Z.tc = Z.tcs.find((t) => key(t) === saved()) || Z.tcs.find((t) => key(t) === '300+0') || Z.tcs[0];
    if (!Z.st) { const r = await api('mm_poll'); if (r.ok) Z.st = r; }
    if (Z.st && Z.st.state === 'searching') Z.loop();
    if (Z.st && Z.st.state === 'matched' && Z.st.code) return Z.go(Z.st.code);
    Z.paint(); window.scrollTo(0, 0);
  };
  Z.paint = function () {
    const el = $('#mm'); if (!el || view !== 'mm') return;
    const st = Z.st || { state: 'idle' }, searching = st.state === 'searching';
    if (searching) {
      if (!$('#mmSearch')) el.innerHTML = `<div class="mmwrap" id="mmSearch"><div class="mmradar" aria-hidden="true"><i></i><i></i><i></i><img src="/piece/cburnett/wN.svg" alt=""></div>
        <h1 class="ptitle">Looking for an opponent</h1><div class="mmtc" id="mmTc"></div><div class="mmtime" id="mmTime" role="timer" aria-live="off"></div>
        <div class="muted mmhint" id="mmHint"></div><button id="mmCancel" type="button">Cancel</button></div>`;
      setHTML($('#mmTc'), `${esc(NAMES[key(st.tc)] || '')} · ${esc(label(st.tc))}`);
      Z.clock();
      setHTML($('#mmHint'), `${st.searching > 1 ? `${st.searching} players are searching at this time control. ` : ''}${st.widening ? 'The longer you wait, the wider the search.' : 'Searching as widely as fairness allows.'} Keep this tab open.`);
      return;
    }
    el.innerHTML = `<div class="mmwrap mmhome"><h1 class="ptitle">Anonymous</h1>
      <p class="mmsub">Play someone near your rating with no names, ratings or profiles. Just the board. You find out who it was when the game ends.</p>
      ${Z.err ? `<div class="mmerr" role="alert">${esc(Z.err)}</div>` : ''}
      <div class="mmtcs" role="radiogroup" aria-label="Time control">${Z.tcs.map((t) => `<button role="radio" aria-checked="${key(t) === key(Z.tc)}" class="${key(t) === key(Z.tc) ? 'on' : ''}" data-mmtc="${key(t)}"><b>${esc(label(t))}</b><span>${esc(NAMES[key(t)] || '')}</span>${Z.waitN[key(t)] ? `<em class="mmwait">${Z.waitN[key(t)]} waiting</em>` : ''}</button>`).join('')}</div>
      <button class="primary big" id="mmGo" type="button">Find an opponent</button>
      <ul class="mmrules"><li><b>Nothing but the board.</b> Both of you see White and Black: no names, ratings, pictures or profiles.</li><li><b>No chat or camera</b> until the game is over.</li><li><b>Rated as usual.</b> Your rating change shows at the reveal.</li></ul></div>`;
  };
  // the waiting room: how many are searching at each time control, refreshed while this page is open and idle
  Z.watch = function () {
    if (Z.room) return;
    Z.room = setInterval(async () => {
      if (view !== 'mm') { clearInterval(Z.room); Z.room = null; return; }
      if (Z.st && Z.st.state === 'searching') return;
      const r = await api('mm_get'); if (!r.ok || view !== 'mm') return;
      const was = JSON.stringify(Z.waitN); Z.waitN = r.waiting || {};
      if (was !== JSON.stringify(Z.waitN)) Z.paint();
    }, 5000);
  };
  // the lobby's "someone is waiting" (from index.html's onMmWait)
  Z.wait = function (d) { const k = key(d.tc); Z.waitN[k] = Math.max(Z.waitN[k] || 0, d.n || 1); if (view === 'mm' && !(Z.st && Z.st.state === 'searching')) Z.paint(); };
  // Join from the announcement: straight into the search at that time control
  Z.joinTc = async function (k) {
    await Z.enter();
    if (Z.st && Z.st.state !== 'idle') return;
    const t = (Z.tcs || []).find((x) => key(x) === k); if (!t) return;
    Z.tc = t; return Z.search();
  };
  Z.clock = function () { const t = $('#mmTime'); if (t && Z.st && Z.st.state === 'searching') t.textContent = mmss(Date.now() - Z.t0); };
  Z.search = async function () {
    Z.err = ''; remember(Z.tc);
    const b = $('#mmGo'); if (b) b.disabled = true;
    const r = await api('mm_join', { tc: Z.tc });
    if (!r.ok) { Z.err = r.error || 'Could not start searching.'; Z.paint(); return; }
    Z.st = r; Z.t0 = Date.now() - (r.waited || 0);
    if (r.state === 'matched') return Z.go(r.code);
    Z.paint(); Z.loop();
  };
  Z.loop = function () {
    if (Z.poll) return;
    if (Z.st && Z.st.waited != null && !Z.t0) Z.t0 = Date.now() - Z.st.waited;
    Z.tick = setInterval(Z.clock, 1000);
    const step = async () => {
      if (!Z.poll) return;
      const r = await api('mm_poll');
      if (!Z.poll) return;
      if (r.ok) {
        Z.st = r;
        if (r.state === 'matched') return Z.go(r.code);
        if (r.state === 'idle') { Z.stop(); Z.err = 'The search stopped (the tab was in the background too long). Start again when you are ready.'; Z.paint(); return; }
        Z.paint();
      }
      Z.poll = setTimeout(step, 2000);
    };
    Z.poll = setTimeout(step, 2000);
  };
  Z.stop = function () { clearTimeout(Z.poll); clearInterval(Z.tick); Z.poll = null; Z.tick = null; Z.t0 = 0; };
  Z.cancel = async function () {
    Z.stop();
    const r = await api('mm_cancel');
    if (r.ok && r.state === 'matched') return Z.go(r.code);           // too late: the game was already made
    Z.st = r.ok ? r : { state: 'idle' }; Z.paint();
  };
  Z.go = function (code) { Z.stop(); Z.st = null; if (typeof sfx === 'function') sfx('challenge'); enterGame(code); };
  // the server's "your game is ready" (sent to this player's private channel)
  Z.matched = function (code) { if (Z.poll || (Z.st && Z.st.state === 'searching')) Z.go(code); };
  document.addEventListener('click', (e) => {
    const t = e.target.closest('#mm [data-mmtc]'); if (t) { Z.tc = Z.tcs.find((x) => key(x) === t.dataset.mmtc); Z.paint(); return; }
    if (e.target.closest('#mmGo')) return Z.search();
    if (e.target.closest('#mmCancel')) return Z.cancel();
  });
  if (Z.pending) { const c = Z.pending; Z.pending = null; Z.matched(c); }
})();
