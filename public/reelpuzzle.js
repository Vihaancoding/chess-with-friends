// The puzzle from a reel (/p12, the link in its caption; /puzzle opens the newest) on the site's own puzzle page: same board, panel and review
// as any other puzzle (public/puzzles.js), plus what comes after it. Works with no account: the menu is there too, and its other tabs say they need a server (public/gate.js).
// Loaded by Puzzles.enter({ reel }). The puzzles and the counts are in lib/reelpuz.js; the server checks every move, so the answer is never in the page.
// Uses the page's globals: $, api, esc, show, showAuth, user, view, loadScript, Guest, guestJs, DailyPz.
(function () {
  const Z = window.Puzzles;
  let open = null, guest = false;                                               // the open puzzle's answer from reel_puzzle; an unfinished guest game in this browser
  const done = () => { try { return JSON.parse(localStorage.getItem('chess:reelpz') || '[]'); } catch { return []; } };
  const goal = (r) => (r.mateIn ? `Checkmate in ${r.mateIn}` : r.piece ? `Win the ${r.piece}` : 'Find the best move');

  // back from one of the menu's other tabs: the puzzle as it was left
  function resume() { if (!Z.P || !open || !Z.P.meta.reel) return Z.reel(open ? open.n : 0); view = 'puzzles'; show('puzzles'); history.replaceState(null, '', `/p${open.n}`); }

  // ---------- opening one ----------
  Z.reel = async function (n, hasGame) {
    if (hasGame !== undefined) guest = !!hasGame;
    if (!user) { if (!window.Gate) await loadScript('/gate.js'); Gate.close(); Gate.puzzle = resume; }
    stopLobby(); stopGame(); stopAdmin(); view = 'puzzles'; gameCode = null; show('puzzles'); document.title = 'Puzzle · Chess With Friends'; if (!user) Gate.shell();
    if (!$('#pzHome')) $('#puzzles').innerHTML = '<div id="pzHome" class="hidden"></div><div id="pzPlay"></div>';
    Z.run = { mode: 'reel', filter: null, adaptive: false }; Z.session = { solved: 0, tried: 0, streak: 0, ids: [] };
    Z.buildPlay(); $('#pzSession').innerHTML = ''; const back = $('#pzPlay [data-pzback]'); if (user) back.textContent = '← All puzzles'; else back.classList.add('hidden');
    const epoch = ++Z.epoch; Z.paintLoading();
    const r = await api('reel_puzzle', { n });
    if (Z.epoch !== epoch || view !== 'puzzles') return;
    if (!r.ok || r.none) { $('#pzPrompt').innerHTML = `<div class="pzmsg${r.none ? '' : ' bad'}"><b>${r.none ? 'No puzzles yet.' : 'Could not load the puzzle.'}</b> ${r.none ? 'The first one is on its way.' : 'Check your connection, then reload the page.'}</div>`; $('#pzBtns').innerHTML = user ? '<button data-pzback>All puzzles</button>' : '<button data-vjoin="up">Go to the site</button>'; return; }
    open = r; history.replaceState(null, '', `/p${r.n}`);
    Z.begin(r.puzzle, { reel: r, described: [`Puzzle #${r.n}`, goal(r), r.puzzle.rating ? `Rated ${r.puzzle.rating}` : ''].filter(Boolean), last: nextOf() == null && !user });
    if (r.asked && r.asked !== r.n) $('#pzPrompt').insertAdjacentHTML('afterend', `<div class="pzmsg muted" id="rpGone">Puzzle #${r.asked} is not here any more, so this is #${r.n}.</div>`);
  };
  const nextOf = () => { const d = done(); return open && open.others.find((n) => n !== open.n && !d.includes(n)) || null; };
  // "Next puzzle": a member goes on with the trainer's puzzles, a visitor with the other reels' ones
  Z.reelNext = function () {
    if (user) { Z.run = { mode: 'mixed', filter: { relative: Z.mixRel }, adaptive: false }; history.replaceState(null, '', '/?puzzles'); Z.paintSession(); return Z.next(); }
    const n = nextOf(); return n ? Z.reel(n) : enterLearn();
  };
  Z.reelMove = (P, step, move) => api('reel_puzzle_try', { n: P.meta.reel.n, step, move, fresh: !P.wrongs && !P.usedHelp && !P.seen && !done().includes(P.meta.reel.n) });

  // ---------- after it ----------
  Z.reelDone = function (r, P, solved) {
    const n = P.meta.reel.n; P.seen = true;
    localStorage.setItem('chess:reelpz', JSON.stringify([n, ...done().filter((x) => x !== n)].slice(0, 200)));
    const share = '<button type="button" id="rpShare">Send this puzzle to a friend</button>';
    const cta = user ? `<p>Send it to them and find out${DailyPz.data && !DailyPz.data.off && !DailyPz.data.done ? ', then do today\'s puzzle and keep your streak going' : ''}.</p>${share}${DailyPz.data && !DailyPz.data.off && !DailyPz.data.done ? '<button type="button" class="primary" data-dly="go">Solve today\'s puzzle</button>' : ''}`
      : guest ? `<p>Your game with your friend is still open.</p><a class="gbtn rpgo" href="/">Back to your game</a>${share}`
      : `${P.meta.reel.guest ? `<p>Pick a name and you get a link. Send it to a friend, they tap it, and you are playing. No account needed.</p>
        <form id="rpForm" novalidate><label class="gsr" for="rpName">Your name</label><input id="rpName" maxlength="16" placeholder="Your name" autocomplete="nickname" spellcheck="false"><button class="primary" type="submit">Play a friend</button><div id="rpErr" class="pzmsg bad" role="alert"></div></form>` : ''}
        ${share}<div class="rpjoin"><b>🔥 A new puzzle every day.</b> Join a server with your friends and keep a streak. <button type="button" class="pzlink" data-vjoin="up">Sign up</button></div>`;
    $('#pzResult').innerHTML = `<section class="pzcard rpcta"><h2>${solved ? 'Would your friend have seen it?' : 'Think your friend would have seen it?'}</h2>${solved && r.pct != null ? `<p>${r.pct}% of people solve it without a mistake.</p>` : ''}${cta}</section>
      <section class="pzcard pzresult"><div id="pzReview"></div></section>`;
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
