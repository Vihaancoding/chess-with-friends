// ANONYMOUS MATCHMAKING: the page where you pick a time control and search (loaded on demand by index.html).
// The server pairs players and keeps every name and rating to itself until the game is over; this page only ever learns
// "searching" or "matched, here is your game". You can search several time controls at once, accept any rating gap (useful on
// a small server), and keep using the rest of the site while you wait: a pill in the corner shows the search and takes you to
// your game. Uses the page's globals: $, api, esc, setHTML, show, view, snap, gameCode, isBot, isArchive, stopLobby, stopGame, stopAdmin,
// enterGame, enterLobby, tcLabel.
(function () {
  const Z = (window.Anon = { st: null, sel: null, any: false, tcs: null, poll: null, tick: null, t0: 0, err: '', waitN: {}, room: null });
  const NAMES = { '60+0': 'Bullet', '180+0': 'Blitz', '180+2': 'Blitz', '300+0': 'Blitz', '600+0': 'Rapid', '900+10': 'Rapid' };
  const key = (tc) => `${tc.base}+${tc.inc}`;
  const label = (tc) => (typeof tcLabel === 'function' ? tcLabel(tc) : `${tc.base / 60}+${tc.inc}`);
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const remember = () => { try { localStorage.setItem('chess:anontcs', JSON.stringify(Z.sel)); localStorage.setItem('chess:anonany', Z.any ? '1' : ''); } catch {} };
  const saved = () => { try { const j = JSON.parse(localStorage.getItem('chess:anontcs') || 'null'); if (Array.isArray(j)) return j; const one = localStorage.getItem('chess:anontc'); return one ? [one] : null; } catch { return null; } };
  const savedAny = () => { try { return localStorage.getItem('chess:anonany') === '1'; } catch { return false; } };
  const picked = () => Z.tcs.filter((t) => Z.sel.includes(key(t)));      // in the page's order (shortest first)
  const tcList = (tcs) => tcs.map((t) => esc(label(t))).join(', ');

  Z.enter = async function () {
    stopLobby(); stopGame(); stopAdmin(); if (typeof stopTour === 'function') stopTour(); if (typeof stopRivals === 'function') stopRivals(); if (window.Lounge) Lounge.stop();
    view = 'mm'; gameCode = null; history.replaceState(null, '', '/?anon'); show('mm'); Z.pill();
    document.title = 'Anonymous · Chess';
    { const r = await api('mm_get'); if (r.ok) { Z.tcs = r.tcs; Z.waitN = r.waiting || {}; } else if (!Z.tcs) Z.tcs = []; }
    Z.watch();
    if (!Z.sel) { const ks = Z.tcs.map(key); Z.sel = (saved() || []).filter((k) => ks.includes(k)); if (!Z.sel.length) Z.sel = [ks.includes('300+0') ? '300+0' : ks[0]]; Z.any = savedAny(); }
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
        <div class="muted mmhint" id="mmHint"></div><div class="mmacts" id="mmActs"></div></div>`;
      const tcs = st.tcs || [st.tc];
      setHTML($('#mmTc'), tcs.length > 1 ? tcList(tcs) : `${esc(NAMES[key(tcs[0])] || '')} · ${esc(label(tcs[0]))}`);
      Z.clock();
      const others = (st.searching || 1) - 1;
      setHTML($('#mmHint'), `${others ? `${others} other player${others > 1 ? 's are' : ' is'} searching ${tcs.length > 1 ? 'these time controls' : 'this time control'}. ` : 'Nobody else is searching yet. '}${st.any ? 'Open to any rating.' : st.widening ? 'The longer you wait, the wider the rating range.' : 'Searching as widely as fairness allows.'} Keep this tab open; you can use the rest of the site meanwhile.`);
      setHTML($('#mmActs'), `${!st.any && !st.widening ? '<button id="mmAny" type="button">Play anyone, any rating</button>' : ''}<button id="mmBrowse" type="button">Browse while you wait</button><button id="mmCancel" type="button">Cancel</button>`);
      return;
    }
    el.innerHTML = `<div class="mmwrap mmhome"><h1 class="ptitle">Anonymous</h1>
      <p class="mmsub">Play someone near your rating with no names, ratings or profiles. Just the board. You find out who it was when the game ends.</p>
      ${Z.err ? `<div class="mmerr" role="alert">${esc(Z.err)}</div>` : ''}
      <div class="mmpick muted">Pick one or more time controls. The more you pick, the sooner you get a game.</div>
      <div class="mmtcs" role="group" aria-label="Time controls">${Z.tcs.map((t) => { const on = Z.sel.includes(key(t)); return `<button aria-pressed="${on}" class="${on ? 'on' : ''}" data-mmtc="${key(t)}"><b>${esc(label(t))}</b><span>${esc(NAMES[key(t)] || '')}</span>${Z.waitN[key(t)] ? `<em class="mmwait">${Z.waitN[key(t)]} waiting</em>` : ''}</button>`; }).join('')}</div>
      <div class="mmquick"><button class="small" type="button" data-mmall="1">All time controls</button><label class="mmanyl"><input type="checkbox" id="mmAnyBox" ${Z.any ? 'checked' : ''}> Any rating <span class="muted">(match even if ratings are far apart)</span></label></div>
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
    Z.sel = [k]; return Z.search(true);
  };
  Z.clock = function () { const t = $('#mmTime'); if (t && Z.st && Z.st.state === 'searching') t.textContent = mmss(Date.now() - Z.t0); };
  Z.search = async function (once) {
    Z.err = ''; if (!once) remember();
    const b = $('#mmGo'); if (b) b.disabled = true;
    const r = await api('mm_join', { tcs: picked(), any: Z.any });
    if (!r.ok) { Z.err = r.error || 'Could not start searching.'; Z.paint(); return; }
    Z.st = r; Z.t0 = Date.now() - (r.waited || 0);
    if (r.state === 'matched') return Z.go(r.code);
    Z.paint(); Z.loop();
  };
  Z.loop = function () {
    if (Z.poll) return;
    if (Z.st && Z.st.waited != null && !Z.t0) Z.t0 = Date.now() - Z.st.waited;
    Z.tick = setInterval(() => { Z.clock(); Z.pill(); }, 1000);
    const step = async () => {
      if (!Z.poll) return;
      const r = await api('mm_poll');
      if (!Z.poll) return;
      // you sat down in another rated game (a challenge, a tournament) while searching: stop the search (a bot game doesn't)
      if (view === 'game' && gameCode && !isBot() && !isArchive() && snap && snap.code === gameCode && snap.status && !snap.status.over && (snap.you === 'w' || snap.you === 'b')) { Z.cancel(); return; }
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
  Z.stop = function () { clearTimeout(Z.poll); clearInterval(Z.tick); Z.poll = null; Z.tick = null; Z.t0 = 0; Z.pill(); };
  // the search, on every other page: time waited, back to the search, cancel
  Z.pill = function () {
    let el = $('#mmPill');
    const on = !!(Z.poll && Z.st && Z.st.state === 'searching' && view !== 'mm');
    if (!on) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'mmPill'; el.setAttribute('role', 'status');
      el.innerHTML = '<span class="mmpdot" aria-hidden="true"></span><button type="button" class="mmpopen">Searching for an anonymous game <b id="mmPillT"></b></button><button type="button" class="small mmpx" aria-label="Cancel the search">Cancel</button>';
      document.body.appendChild(el);
    }
    $('#mmPillT').textContent = mmss(Date.now() - Z.t0);
  };
  Z.cancel = async function () {
    Z.stop(); Z.pill();
    const r = await api('mm_cancel');
    if (r.ok && r.state === 'matched') return Z.go(r.code);           // too late: the game was already made
    Z.st = r.ok ? r : { state: 'idle' }; Z.paint();
  };
  Z.go = function (code) { Z.stop(); Z.st = null; if (typeof sfx === 'function') sfx('challenge'); enterGame(code); };
  // the server's "your game is ready" (sent to this player's private channel)
  Z.matched = function (code) { if (Z.poll || (Z.st && Z.st.state === 'searching')) Z.go(code); };
  document.addEventListener('click', (e) => {
    const t = e.target.closest('#mm [data-mmtc]');
    if (t) { const k = t.dataset.mmtc; Z.sel = Z.sel.includes(k) ? (Z.sel.length > 1 ? Z.sel.filter((x) => x !== k) : Z.sel) : [...Z.sel, k]; remember(); Z.paint(); return; }   // at least one stays picked
    if (e.target.closest('#mm [data-mmall]')) { Z.sel = Z.tcs.map(key); remember(); Z.paint(); return; }
    if (e.target.closest('#mmGo')) return Z.search();
    if (e.target.closest('#mmCancel')) return Z.cancel();
    if (e.target.closest('#mmBrowse')) { enterLobby(); Z.pill(); return; }
    if (e.target.closest('#mmAny')) return api('mm_join', { tcs: (Z.st && Z.st.tcs) || picked(), any: true }).then((r) => { if (r.ok) { Z.st = r; if (r.state === 'matched') return Z.go(r.code); Z.paint(); } });
    if (e.target.closest('#mmPill .mmpopen')) return Z.enter();
    if (e.target.closest('#mmPill .mmpx')) return Z.cancel();
  });
  document.addEventListener('change', (e) => { if (e.target.id === 'mmAnyBox') { Z.any = e.target.checked; remember(); } });
  if (Z.pending) { const c = Z.pending; Z.pending = null; Z.matched(c); }
})();
