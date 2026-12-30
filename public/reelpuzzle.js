// The puzzle from a reel (/p12, the link in its caption; /puzzle opens the newest) on the site's own puzzle page: same board, panel and review
// as any other puzzle (public/puzzles.js), plus what comes after it. Works with no account: the menu is there too, and its other tabs say they need a server (public/gate.js).
// Loaded by Puzzles.enter({ reel }). The puzzles and the counts are in lib/reelpuz.js; the server checks every move, so the answer is never in the page.
// Uses the page's globals: $, api, esc, show, showAuth, user, view, loadScript, Guest, guestJs, DailyPz.
(function () {
  const Z = window.Puzzles;
  let open = null, guest = false;                                               // the open puzzle's answer from reel_puzzle; an unfinished guest game in this browser
  const done = () => { try { return JSON.parse(localStorage.getItem('chess:reelpz') || '[]'); } catch { return []; } };
  const won = () => { try { return JSON.parse(localStorage.getItem('chess:reelwon') || '[]'); } catch { return []; } };   // the ones solved here, not given up on
  const ASK = 3;                                                                // solved puzzles before a visitor is asked for a name
  const goal = (r) => (r.mateIn ? `Checkmate in ${r.mateIn}` : r.piece ? `Win the ${r.piece}` : 'Find the best move');

  // back from one of the menu's other tabs: the puzzle as it was left
  function resume() { if (!Z.P || !open || !Z.P.meta.reel) return Z.reel(open ? open.n : 0); view = 'puzzles'; show('puzzles'); history.replaceState(null, '', `/p${open.n}`); }

  // ---------- opening one ----------
  Z.reel = async function (n, hasGame) {
    if (hasGame !== undefined) guest = !!hasGame;
    if (!user) { if (!window.Gate) await loadScript('/gate.js'); Gate.close(); Gate.puzzle = resume; }
    stopLobby(); stopGame(); stopAdmin(); view = 'puzzles'; gameCode = null; show('puzzles'); if (user) document.title = 'Puzzle · Chess With Friends'; else Gate.shell();
    if (!$('#pzHome')) $('#puzzles').innerHTML = '<div id="pzHome" class="hidden"></div><div id="pzPlay"></div>';
    Z.run = { mode: 'reel', filter: null, adaptive: false }; Z.session = { solved: 0, tried: 0, streak: 0, ids: [] };
    Z.buildPlay(); $('#pzSession').innerHTML = ''; const back = $('#pzPlay [data-pzback]'); if (user) back.textContent = '← All puzzles'; else back.classList.add('hidden');
    const epoch = ++Z.epoch; Z.paintLoading();
    const soon = window.reelSoon; window.reelSoon = null;                          // asked for with the page itself (lib/cdn.js puzzleHead)
    const early = soon && soon.n === n && await Promise.race([soon.p, new Promise((no) => setTimeout(no, 5000))]), r = early ? { ok: true, ...early } : await api('reel_puzzle', { n });
    if (Z.epoch !== epoch || view !== 'puzzles') return;
    if (!r.ok || r.none) { $('#pzPrompt').innerHTML = `<div class="pzmsg${r.none ? '' : ' bad'}"><b>${r.none ? 'No puzzles yet.' : 'Could not load the puzzle.'}</b> ${r.none ? 'The first one is on its way.' : 'Check your connection, then reload the page.'}</div>`; $('#pzBtns').innerHTML = user ? '<button data-pzback>All puzzles</button>' : '<button data-vjoin="up">Go to the site</button>'; return; }
    open = r; history.replaceState(null, '', `/p${r.n}`);
    Z.begin(r.puzzle, { reel: r, described: [`Puzzle #${r.n}`, goal(r), r.puzzle.rating ? `Rated ${r.puzzle.rating}` : ''].filter(Boolean), last: nextOf() == null && !user });
  };
  const nextOf = () => { const d = done(); return open && open.others.find((n) => n !== open.n && !d.includes(n)) || null; };
  // "Next puzzle": a member goes on with the trainer's puzzles, a visitor with the other reels' ones
  Z.reelNext = function () {
    if (user) { Z.run = { mode: 'mixed', filter: { relative: Z.mixRel }, adaptive: false }; history.replaceState(null, '', '/?puzzles'); Z.paintSession(); return Z.next(); }
    const n = nextOf(); return n ? Z.reel(n) : enterLearn();
  };
  Z.reelMove = (P, step, move) => api('reel_puzzle_try', { n: P.meta.reel.n, step, move, fresh: !P.wrongs && !P.usedHelp && !P.seen && !done().includes(P.meta.reel.n) });

  // ---------- after it ----------
  const nameCard = (title) => `<section class="pzcard rpcta" id="rpUp"><h2>${title}</h2><p>Pick a name to start your daily streak. No email needed.</p>
    <form id="rpJoin" novalidate><label class="gsr" for="rjName">Your name</label><input id="rjName" maxlength="16" placeholder="Pick a name" autocomplete="nickname" spellcheck="false"><div id="rjErr" class="pzmsg bad" role="alert"></div><button class="primary" type="submit">Start my streak</button></form></section>`;
  // the menu's "Sign up" beside a puzzle: the same name box, not the form that wants a server code (public/gate.js). false: that form after all
  Z.reelName = function () {
    if (user || guest || view !== 'puzzles' || !open || !open.guest || !$('#pzResult')) return false;
    if (!$('#rpJoin')) { $('#pzResult').insertAdjacentHTML('afterbegin', nameCard('Make a free account')); $('#rpJoin').onsubmit = join; }
    if (!$('#rpCode')) $('#rpUp').insertAdjacentHTML('beforeend', '<div class="rpjoin">Got a server code? <button type="button" class="pzlink" id="rpCode" data-vjoin="code">Use it here</button></div>');
    $('#rjName').focus(); return true;
  };
  async function join(e) {
    e.preventDefault(); const b = $('#rpJoin button'), err = $('#rjErr'); if (b.disabled) return; b.disabled = true; err.textContent = '';
    let r; try { await loadScript('/solo.js'); r = await Solo.create($('#rjName').value.trim()); } catch { r = { error: 'Could not save it. Check your connection and try again.' }; }
    if (!r.ok) { err.textContent = r.error || 'Could not save it. Try again.'; b.disabled = false; return; }
    $('#pzBtns').innerHTML = '';                                                 // one thing to do next
    $('#pzResult').innerHTML = `<section class="pzcard rpcta" id="rpNew"><h2>You're in, ${esc(r.name)}</h2><p>Solve today's puzzle to start your streak.</p><button type="button" class="primary" data-dly="go">Solve today's puzzle</button>
      <div class="rpjoin">${Solo.RISK} <button type="button" class="pzlink" id="rnMail">Add an email</button></div></section><div id="rnSrv"></div>`;
    Solo.server($('#rnSrv'), 'You get a free private server. Send your friends one link and play them.');
    $('#rnMail').onclick = () => Solo.form($('#pzResult'), 'Keep your progress safe', false);
    dailyJs().then(() => DailyPz.load(true)).catch(() => {});
  }
  Z.reelDone = function (r, P, solved) {
    const n = P.meta.reel.n; P.seen = true;
    localStorage.setItem('chess:reelpz', JSON.stringify([n, ...done().filter((x) => x !== n)].slice(0, 200)));
    const share = '<button type="button" id="rpShare">Send this puzzle to a friend</button>';
    if (solved) { track('pzwin'); localStorage.setItem('chess:reelwon', JSON.stringify([n, ...won().filter((x) => x !== n)].slice(0, 200))); }
    const w = won().length, ask = !user && !guest && P.meta.reel.guest && w >= ASK, due = window.DailyPz && DailyPz.data && !DailyPz.data.off && !DailyPz.data.done;
    // nothing is asked of a visitor until they have solved ASK puzzles; then only a name
    const top = ask ? nameCard(`🔥 You've solved ${w} puzzles`)
      : !user && w ? `<section class="pzcard rpcta"><h2>🔥 ${w} solved</h2>${solved && r.pct != null ? `<p>${r.pct}% of people solve this one without a mistake.</p>` : ''}</section>` : '';
    const friend = user ? `<h2>${solved ? 'Would your friend have seen it?' : 'Think your friend would have seen it?'}</h2>${solved && r.pct != null ? `<p>${r.pct}% of people solve it without a mistake.</p>` : ''}<p>Send it to them and find out${due ? ', then do today\'s puzzle and keep your streak going' : ''}.</p>${share}${due ? '<button type="button" class="primary" data-dly="go">Solve today\'s puzzle</button>' : ''}`
      : guest ? `<p>Your game with your friend is still open.</p><a class="gbtn rpgo" href="/">Back to your game</a>${share}`
      : `${share}${P.meta.reel.guest ? `<button type="button" id="rpPlay" aria-expanded="false">Play a friend</button>
        <form id="rpForm" class="hidden" novalidate><p>Pick a name and you get a link. Send it to a friend, they tap it, and you are playing. No account needed.</p><label class="gsr" for="rpName">Your name</label><input id="rpName" maxlength="16" placeholder="Your name" autocomplete="nickname" spellcheck="false"><button class="primary" type="submit">Get the link</button><div id="rpErr" class="pzmsg bad" role="alert"></div></form>` : ''}`;
    $('#pzResult').innerHTML = `<div id="soloPz"></div>${top}<section class="pzcard rpcta">${friend}</section>
      <section class="pzcard pzresult"><div id="pzReview"></div></section>`;
    if (ask) {
      $('#rpJoin').onsubmit = join;
      new IntersectionObserver((e, o) => { if (e.some((x) => x.isIntersecting)) { o.disconnect(); track('pzask'); } }, { threshold: 0.9 }).observe($('#rpJoin'));   // counted once it is really on the screen
      // every third one: the box takes the place of "Next puzzle", or a phone never shows it (it would be below the screen)
      if (solved && w % ASK === 0) {
        $('#pzBtns').innerHTML = ''; $('#rpUp').insertAdjacentHTML('beforeend', '<button type="button" data-pznext>Skip, next puzzle</button>');
        setTimeout(() => { const c = $('#rpUp'), y = c ? c.getBoundingClientRect().bottom + 12 - innerHeight : 0; if (y > 0) scrollBy({ top: y, behavior: 'smooth' }); }, 350);
      }
    }
    if ($('#rpPlay')) $('#rpPlay').onclick = (e) => { e.currentTarget.classList.add('hidden'); $('#rpForm').classList.remove('hidden'); $('#rpName').focus(); };
    if (user && soloMe()) loadScript('/solo.js').then(() => Solo.paint($('#soloPz'))).catch(() => {});
    if (r.facts) { P.words = r.text; Z.review(P, r.facts); if (!user && $('#pzEngine')) $('#pzEngine').remove(); }      // the engine is a big download: not for someone just passing by
    else $('#pzReview').innerHTML = `<div class="pzsect"><div class="pzsect-h"><span>The solution</span></div><div class="pzline"><span class="you">${esc(r.san)}</span></div></div>`;
    $('#rpShare').onclick = async (e) => {
      const b = e.currentTarget, text = `${solved ? (P.wrongs || P.usedHelp ? 'I solved this chess puzzle.' : 'I solved this chess puzzle without a mistake.') : 'I could not solve this chess puzzle.'} Can you? ${location.origin}/p${n}`;
      if (navigator.share) { try { await navigator.share({ text }); return; } catch (x) { if (x && x.name === 'AbortError') return; } }
      navigator.clipboard.writeText(text).then(() => { b.textContent = 'Copied! Paste it to your friend'; }).catch(() => prompt('Copy this:', text));
    };
    if ($('#rpForm')) $('#rpForm').onsubmit = async (e) => {
      e.preventDefault(); const b = $('#rpForm button'); if (b.disabled) return; b.disabled = true;
      try { await guestJs(); if (await Guest.start($('#rpName').value, $('#rpErr'))) { Z.P = null; document.body.classList.remove('visitor'); history.replaceState(null, '', '/'); api('reel_puzzle_play', { n }); return; } } catch { if ($('#rpErr')) $('#rpErr').textContent = 'Could not start. Check your connection and try again.'; }
      b.disabled = false;
    };
  };
})();
