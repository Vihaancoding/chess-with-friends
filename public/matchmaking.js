// ANONYMOUS MATCHMAKING: the page where you search for an anonymous opponent (loaded on demand by index.html).
// The server pairs players and keeps every name and rating to itself until the game is over; this page only ever learns
// "searching", "paired: pick a time control" or "here is your game". There is no time control to choose up front: once
// paired, both pick one (same pick = that one, different = a coin flip). Anonymous games are rated ×1.5 (both ways).
// You can accept any rating gap (useful on a small server), and keep using the rest of the site while you wait: a pill at the
// bottom shows the search and brings you back to pick. The lobby's "up for the challenge?" pop-up lives in main.js (onMmWait).
// Uses the page's globals: $, api, esc, setHTML, show, view, snap, gameCode, isBot, isArchive, stopLobby, stopGame, stopAdmin,
// enterGame, enterLobby, tcLabel.
(function () {
  const Z = (window.Anon = { st: null, any: false, tcs: null, poll: null, tick: null, t0: 0, err: '', n: 0, boost: 1.5, duty: null, room: null });
  const NAMES = { '60+0': 'Bullet', '180+0': 'Blitz', '180+2': 'Blitz', '300+0': 'Blitz', '600+0': 'Rapid', '900+10': 'Rapid' };
  const key = (tc) => `${tc.base}+${tc.inc}`;
  const label = (tc) => (typeof tcLabel === 'function' ? tcLabel(tc) : `${tc.base / 60}+${tc.inc}`);
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const remember = () => { try { localStorage.setItem('chess:anonany', Z.any ? '1' : ''); } catch {} };
  const savedAny = () => { try { return localStorage.getItem('chess:anonany') === '1'; } catch { return false; } };
  const boostTxt = () => `×${Z.boost}`;

  Z.enter = async function () {
    stopLobby(); stopGame(); stopAdmin(); if (typeof stopTour === 'function') stopTour(); if (typeof stopRivals === 'function') stopRivals(); if (window.Lounge) Lounge.stop();
    view = 'mm'; gameCode = null; setUrl('/?anon'); show('mm'); Z.pill();
    document.title = 'Anonymous · Chess';
    await Z.info();
    Z.watch();
    Z.any = Z.any || savedAny();
    if (!Z.st || Z.st.state === 'idle') { const r = await api('mm_poll'); if (r.ok) Z.st = r; }
    if (Z.st && (Z.st.state === 'searching' || Z.st.state === 'picking')) Z.loop();
    if (Z.st && Z.st.state === 'matched' && Z.st.code) return Z.go(Z.st.code);
    Z.paint(); window.scrollTo(0, 0);
  };
  Z.info = async function () { const r = await api('mm_get'); if (r.ok) { Z.tcs = r.tcs; Z.n = r.searching || 0; Z.boost = r.boost || Z.boost; Z.duty = r.duty || null; } else if (!Z.tcs) Z.tcs = []; };
  Z.paint = function () {
    const el = $('#mm'); if (!el || view !== 'mm') return;
    const st = Z.st || { state: 'idle' };
    document.title = st.state === 'picking' ? '● Opponent found · Chess' : st.state === 'searching' ? 'Searching… · Chess' : 'Anonymous · Chess';   // seen from another tab
    if (st.state === 'picking') {
      // paired: both pick a time control
      if (!$('#mmPickW')) el.innerHTML = `<div class="mmwrap" id="mmPickW"><div class="mmfound" aria-hidden="true">♞</div><h1 class="ptitle">Opponent found</h1>
        <div class="mmsub">Pick a time control. If you both pick the same one, that's the game; if not, a coin flip decides between your two picks.</div>
        <div class="mmboost">Rated ${boostTxt()} · wins and losses count ${Z.boost} times</div>
        <div class="mmtcs" role="group" aria-label="Time control" id="mmPick"></div><div class="mmtime" id="mmPickT" role="timer" aria-live="off"></div><div class="muted mmhint" id="mmPickH"></div></div>`;
      setHTML($('#mmPick'), (st.opts || []).map((t) => `<button aria-pressed="${st.mine === key(t)}" class="${st.mine === key(t) ? 'on' : ''}" data-mmtc="${key(t)}"><b>${esc(label(t))}</b><span>${esc(NAMES[key(t)] || '')}</span></button>`).join(''));
      Z.pickClock();
      setHTML($('#mmPickH'), st.mine ? 'Waiting for your opponent to pick…' : 'No pick in time: your opponent\'s pick, or 5 + 0 if neither of you picks.');
      return;
    }
    if (st.state === 'searching') {
      if (!$('#mmSearch')) el.innerHTML = `<div class="mmwrap" id="mmSearch"><div class="mmradar" aria-hidden="true"><i></i><i></i><i></i><img src="/piece/cburnett/wN.svg" alt=""></div>
        <h1 class="ptitle">Looking for an opponent</h1><div class="mmtc" id="mmTc"></div><div class="mmtime" id="mmTime" role="timer" aria-live="off"></div>
        <div class="muted mmhint" id="mmHint"></div><div class="mmacts" id="mmActs"></div></div>`;
      const tcs = st.tcs || [st.tc], any = !Z.tcs || tcs.length >= Z.tcs.length;
      setHTML($('#mmTc'), `${any ? 'Any time control · you pick it together once paired' : tcs.map((t) => esc(label(t))).join(', ')} · <span class="mmboostin">rated ${boostTxt()}</span>`);
      Z.clock();
      const others = (st.searching || 1) - 1;
      setHTML($('#mmHint'), `${others ? `${others} other player${others > 1 ? 's are' : ' is'} searching. ` : 'Everyone online has been asked if they are up for the challenge. '}${st.any ? 'Open to any rating.' : st.widening ? 'The longer you wait, the wider the rating range.' : 'Searching as widely as fairness allows.'} Keep this tab open; you can use the rest of the site meanwhile.`);
      setHTML($('#mmActs'), `${!st.any && !st.widening ? '<button id="mmAny" type="button">Play anyone, any rating</button>' : ''}<button id="mmBrowse" type="button">Browse while you wait</button><button id="mmCancel" type="button">Cancel</button>`);
      return;
    }
    const d = Z.duty;
    el.innerHTML = `<div class="mmwrap mmhome"><h1 class="ptitle">Anonymous</h1>
      <div class="mmboost big">Rated ${boostTxt()} · every win and loss counts ${Z.boost} times</div>
      <p class="mmsub">Play someone near your rating with no names, ratings or profiles. Just the board. Once you're paired you both pick the time control, and you find out who it was when the game ends.</p>
      ${d && d.on ? `<div class="mmduty" role="status"><b>Your turn to play one.</b> You said Not now to ${d.of} calls this week, so your next rated game has to be an anonymous one.</div>` : ''}
      ${Z.err ? `<div class="mmerr" role="alert">${esc(Z.err)}${/Finish the game/.test(Z.err) ? ' <button class="small primary" id="mmMine" type="button">Go to it</button>' : ''}</div>` : ''}
      <label class="mmanyl"><input type="checkbox" id="mmAnyBox" ${Z.any ? 'checked' : ''}> Any rating <span class="muted">(match even if ratings are far apart)</span></label>
      <button class="primary big" id="mmGo" type="button">Find an opponent</button>
      <div class="muted mmnow">${Z.n ? `${Z.n} searching right now` : 'Everyone online is asked if they are up for the challenge.'}</div>
      <ul class="mmrules"><li><b>Rated ${boostTxt()}.</b> Rating changes are ${Z.boost} times the usual, up and down. Not for games under 10 moves each, or after 2 anonymous games against the same player in a week.</li><li><b>Nothing but the board.</b> Both of you see White and Black: no names, ratings, pictures or profiles.</li><li><b>No chat or camera</b> until the game is over.</li><li><b>Everyone plays sometimes.</b> When someone is waiting, players online are asked. Say Not now ${d ? d.of : 3} times in a week and your next rated game has to be an anonymous one.</li></ul></div>`;
  };
  // the waiting room: how many are searching, refreshed while this page is open and idle
  Z.watch = function () {
    if (Z.room) return;
    Z.room = setInterval(async () => {
      if (view !== 'mm') { clearInterval(Z.room); Z.room = null; return; }
      if (Z.st && Z.st.state !== 'idle') return;
      const was = JSON.stringify([Z.n, Z.duty]); await Z.info();
      if (view === 'mm' && was !== JSON.stringify([Z.n, Z.duty])) Z.paint();
    }, 5000);
  };
  // the lobby's call ("someone is waiting"): count it here too
  Z.wait = function (d) { Z.n = Math.max(Z.n, d.n || 1); if (view === 'mm' && !(Z.st && Z.st.state !== 'idle')) Z.paint(); };
  // Play from the call pop-up: straight into the search
  Z.joinCall = async function () {
    await Z.enter();
    if (Z.st && Z.st.state !== 'idle') return;
    return Z.search();
  };
  Z.joinTc = Z.joinCall;                                            // (older announcement buttons)
  Z.clock = function () { const t = $('#mmTime'); if (t && Z.st && Z.st.state === 'searching') t.textContent = mmss(Date.now() - Z.t0); };
  Z.pickClock = function () { const t = $('#mmPickT'); if (t && Z.st && Z.st.state === 'picking') t.textContent = `${Math.max(0, Math.ceil((Z.pickEnd - Date.now()) / 1000))}s`; };
  Z.search = async function () {
    Z.err = ''; remember();
    const b = $('#mmGo'); if (b) b.disabled = true;
    const r = await api('mm_join', { any: Z.any });
    if (!r.ok) { Z.err = r.error || 'Could not start searching.'; Z.paint(); return; }
    Z.set(r); Z.t0 = Date.now() - (r.waited || 0);
    if (r.state === 'matched') return Z.go(r.code);
    Z.paint(); Z.loop();
  };
  Z.set = function (r) { if (r.state === 'picking' && !(Z.st && Z.st.state === 'picking')) { Z.pickEnd = Date.now() + (r.left || 15000); if (typeof sfx === 'function') sfx('challenge'); } Z.st = r; };
  Z.loop = function () {
    if (Z.poll) return;
    if (Z.st && Z.st.waited != null && !Z.t0) Z.t0 = Date.now() - Z.st.waited;
    if (Z.st && Z.st.state === 'picking' && !Z.pickEnd) Z.pickEnd = Date.now() + (Z.st.left || 15000);
    Z.tick = setInterval(() => { Z.clock(); Z.pickClock(); Z.pill(); }, 1000);
    const step = async () => {
      if (!Z.poll) return;
      const r = await api('mm_poll');
      if (!Z.poll) return;
      // you sat down in another rated game (a challenge, a tournament) while searching: stop the search (a bot game doesn't)
      if (Z.st && Z.st.state === 'searching' && view === 'game' && gameCode && !isBot() && !isArchive() && snap && snap.code === gameCode && snap.status && !snap.status.over && (snap.you === 'w' || snap.you === 'b')) { Z.cancel(); return; }
      if (r.ok) {
        Z.set(r);
        if (r.state === 'matched') return Z.go(r.code);
        if (r.state === 'idle') { Z.stop(); Z.err = 'The search stopped (the tab was in the background too long). Start again when you are ready.'; Z.paint(); return; }
        if (r.state === 'picking' && view !== 'mm') { clearInterval(Z.tick); Z.poll = null; Z.tick = null; return Z.enter(); }   // paired while browsing: come back and pick (enter restarts the loop)
        Z.paint();
      }
      Z.poll = setTimeout(step, Z.st && Z.st.state === 'picking' ? 1000 : 2000);
    };
    Z.poll = setTimeout(step, 1000);
  };
  Z.stop = function () { clearTimeout(Z.poll); clearInterval(Z.tick); Z.poll = null; Z.tick = null; Z.t0 = 0; Z.pickEnd = 0; Z.pill(); };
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
    if (r.ok && r.state === 'picking') { Z.set(r); Z.paint(); return Z.loop(); }   // already paired: pick the time control
    Z.st = r.ok ? r : { state: 'idle' }; Z.paint();
  };
  Z.go = function (code) { Z.stop(); Z.st = null; if (typeof sfx === 'function') sfx('challenge'); enterGame(code); };
  // the server's "your game is ready" (sent to this player's private channel)
  Z.matched = function (code) { if (Z.poll || (Z.st && Z.st.state !== 'idle')) Z.go(code); };
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('#mmPick [data-mmtc]');
    if (t) {
      document.querySelectorAll('#mmPick [data-mmtc]').forEach((b) => { b.classList.toggle('on', b === t); b.setAttribute('aria-pressed', b === t); });   // at once: the answer follows
      const r = await api('mm_pick', { tc: t.dataset.mmtc });
      if (!r.ok) { if (Z.st && Z.st.state === 'picking') { Z.paint(); if ($('#mmPickH')) $('#mmPickH').textContent = r.error || 'That did not reach the server. Pick again.'; } return; }
      if (r.ok) { Z.set(r); if (r.state === 'matched') return Z.go(r.code); Z.paint(); } return; }
    if (e.target.closest('#mmGo')) return Z.search();
    if (e.target.closest('#mmMine')) return myGames.length ? enterGame(myGames[0].code) : enterLobby();
    if (e.target.closest('#mmCancel')) return Z.cancel();
    if (e.target.closest('#mmBrowse')) { enterLobby(); Z.pill(); return; }
    if (e.target.closest('#mmAny')) return api('mm_join', { tcs: Z.st && Z.st.tcs, any: true }).then((r) => { if (r.ok) { Z.set(r); if (r.state === 'matched') return Z.go(r.code); Z.paint(); } });
    if (e.target.closest('#mmPill .mmpopen')) return Z.enter();
    if (e.target.closest('#mmPill .mmpx')) return Z.cancel();
  });
  document.addEventListener('change', (e) => { if (e.target.id === 'mmAnyBox') { Z.any = e.target.checked; remember(); } });
  if (Z.pending) { const c = Z.pending; Z.pending = null; Z.matched(c); }
})();
