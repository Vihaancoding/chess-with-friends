// The front page for people who aren't signed in: the board beside the form is a real puzzle to play at once (no account, no server), and
// below it what the site is, how it goes and the usual questions. Loaded by boot() in main.js. Every puzzle is a real Lichess one (CC0) with
// its own rating; names and scores in the pictures are examples. Uses the page's globals: $, esc, Chess, pieceHTML, BoardKit, sfx, track.
(function () {
  // [position before the opponent's last move, that move and the solution, rating]
  const P = [
    ['2r1r2k/1b1nq2R/p3pNp1/1p1pP1P1/2pP1P2/2P1B3/P1P3K1/3B3R b - - 0 32', 'e7h7 h1h7', 592],
    ['r4r2/pp4pp/2k5/1Np4b/P4p2/2P2P2/1P4PP/R2R2K1 b - - 0 22', 'a7a6 d1d6', 748],
    ['1rbq1r1k/p2n2pp/3p1p2/1ppBnP2/4PR1Q/2N5/PPPB2PP/R5K1 b - - 1 18', 'd8e7 h4h7 h8h7 f4h4', 926],
    ['r1bq1rnk/ppp1b1pp/8/4N2Q/2PnN3/8/PP3PPP/R1B1R1K1 b - - 1 15', 'c8e6 e5g6', 1224],
    ['2r4k/1b4p1/p1n1p3/1p6/3P4/P2Bq3/1PQ3PP/5R1K b - - 1 24', 'c6d4 c2c8 b7c8 f1f8', 1256],
    ['4k1r1/1p1q4/p2p3R/2pN4/P3n2N/3Q4/1PP3rP/4R1K1 w - - 0 30', 'g1h1 g2g1 e1g1 e4f2', 1415],
  ];
  const L = (window.Landing = { mount, P }), KEY = 'chess:lp'; let kit = null, Z = null, n = 0, solved = 0, turn = 0;
  const seen = () => { if (innerWidth <= 800) $('#lpFoot').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  const later = (ms, f) => { const t = turn; setTimeout(() => { if (t === turn && document.body.dataset.view === 'welcome') f(); }, ms); };
  const ply = (m) => { Z.st = Chess.apply(Z.st, m); Z.last = m; Z.k++; if (window.sfx) sfx(Chess.inCheck(Z.st, Z.st.turn) ? 'check' : 'move'); };

  function open(i) {
    turn++; n = i; const [fen, moves, rating] = P[i], list = moves.split(' '), st0 = Chess.fromFEN(fen), m = Chess.findUci(st0, list[0]);
    Z = { st: Chess.apply(st0, m), last: m, list, k: 1, rating, side: st0.turn === 'w' ? 'b' : 'w', hint: null, wrong: null, busy: false, done: false };
    say(`${Z.side === 'w' ? 'White' : 'Black'} to move. Checkmate in ${list.length / 2}.`); foot(); kit.paint();
  }
  const say = (t, cls = '') => { const e = $('#lpSay'); e.textContent = t; e.className = cls; };
  function foot() {
    const end = Z.done && n === P.length - 1;
    $('#lpFoot').innerHTML = `<span>Puzzle ${n + 1} of ${P.length} · rated ${Z.rating}</span><span class="lpbtns">${end ? '<a class="lpgo" href="/puzzle">More puzzles</a>' : Z.done ? '<button type="button" class="lpgo" id="lpNext">Next puzzle</button>' : `<button type="button" class="small" id="lpHint">Hint</button>${n < P.length - 1 ? '<button type="button" class="small" id="lpSkip">Skip</button>' : ''}`}</span>`;
    if ($('#lpNext')) $('#lpNext').onclick = () => open(n + 1);
    if ($('#lpSkip')) $('#lpSkip').onclick = () => open(n + 1);
    if ($('#lpHint')) $('#lpHint').onclick = () => { if (Z.busy) return; const m = Chess.findUci(Z.st, Z.list[Z.k]); Z.hint = m.from; say('It’s this piece. Where does it go?'); kit.paint(); };
  }
  function play(ms) {
    if (Z.busy || Z.done) return;
    const want = Z.list[Z.k], m = ms.find((x) => x.promo === (want[4] || 'q').toUpperCase()) || ms[0], next = Chess.apply(Z.st, m), right = Chess.findUci(Z.st, want);
    if (!Z.tried) { Z.tried = true; track('lp'); }
    if (Chess.status(next).reason === 'checkmate') {                                        // any checkmate counts
      ply(m); Z.done = true; Z.hint = null; solved++; track('lpw'); try { localStorage.setItem(KEY, String((n + 1) % P.length)); } catch {}
      say(n === P.length - 1 ? 'Checkmate. That was the last one here.' : ['Checkmate. Try a harder one?', 'Checkmate. Now show a friend.', 'Checkmate. Keep going?'][(solved - 1) % 3], 'good'); foot(); kit.paint(); seen(); return;
    }
    if (m.from !== right.from || m.to !== right.to) {                                        // shown for a moment, then taken back
      const was = [Z.st, Z.last]; Z.st = next; Z.last = m; Z.wrong = m.to; Z.busy = true; say(Chess.inCheck(next, next.turn) ? 'Check, but they get away. Try again.' : 'Not that one. Try again.', 'bad'); kit.paint();
      return later(750, () => { [Z.st, Z.last] = was; Z.wrong = null; Z.busy = false; kit.paint(); });
    }
    ply(m); Z.hint = null; Z.busy = true; say('Yes. Now finish it.', 'good'); kit.paint();
    later(550, () => { ply(Chess.findUci(Z.st, Z.list[Z.k])); Z.busy = false; kit.paint(); });
  }

  // ---------- below the board ----------
  const dot = (c) => `<i class="${c}"></i>`;
  const ROWS = [
    ['Every game between you counts', 'The site keeps the score with each friend, from the very first game. No more "I’m pretty sure I’m winning".',
      `<div class="lpm lpscore" aria-hidden="true"><div><b>Mia</b><strong>7</strong><em>–</em><strong>5</strong><b>Tom</b></div><p>${['l', 'w', 'w', 'l', 'w'].map(dot).join('')}<span>Last 5 games</span></p></div>`],
    ['Teacher walking over? Pause it', 'You each get one emergency pause a game. The pieces vanish and both clocks stop until you’re back, for up to 10 minutes.',
      `<div class="lpm lppause" aria-hidden="true"><div class="lpdark">${'<i></i>'.repeat(32)}</div><section><b>Game paused</b><span>Emergency pause. Clocks are stopped for up to 10 minutes.</span><u>I’m back</u></section></div>`],
    ['Your friends can watch. You can shut them up', 'They follow your game live and talk in the chat. When one of them won’t stop, there’s a button for that.',
      '<div class="lpm lpchat" aria-hidden="true"><p><b>Leo</b> <s>spectator</s> that was free</p><p><b>Leo</b> <s>spectator</s> how do you miss that</p><p><b>Mia</b> please</p><p class="su">🤐 Mia told Leo to SHUT UP.</p></div>'],
    ['Win five in a row and wear the crown', 'The longest win streak makes you King of the Server. Everybody sees it, and everybody wants to be the one who ends it.',
      '<div class="lpm lpking" aria-hidden="true"><span>👑</span><div><b>Tom</b><small>King of the Server · 6 wins in a row</small></div></div>'],
  ];
  const FAQ = [
    ['Do we both need an account?', 'No. Type a name, send your friend the link and play. You get up to three games together that way, and guest games are deleted after 7 days unless you keep them.'],
    ['What happens after three games?', 'You can turn them into your own private club. That takes an account, it’s free, and your score comes with you. Clubs also have tournaments, a leaderboard and a chat.'],
    ['Can strangers join our club?', 'Only people with your club’s code can sign up to it.'],
    ['Do I have to install anything?', 'No. It runs in the browser.'],
  ];
  function below() {
    const el = document.createElement('div'); el.id = 'lpMore';
    el.innerHTML = `<section class="lphow"><h2>How it goes</h2><ol><li><b>Send a link</b><span>Type your name and copy the link to a friend. They don’t need an account either.</span></li><li><b>Play</b><span>Up to three games. The score between you is counted from the first one.</span></li><li><b>Keep it going</b><span>Turn it into your own club, and bring in the rest of your friends.</span></li></ol></section>
      <section class="lprows"><h2>Made for playing people you know</h2>${ROWS.map(([h, t, pic]) => `<article><div><h3>${h}</h3><p>${t}</p></div>${pic}</article>`).join('')}<p class="lpnote">The names and scores here are examples. The score and the pause work in your first game; watching, the chat button and the crown come with a free club.</p></section>
      <section class="lpsolo"><h2>Nobody to play right now?</h2><p>These are open to everyone, no account needed.</p><div><a href="/7days"><b>Beat your friend in 7 days</b><span>One trick a day, then you play them</span></a><a href="/puzzle"><b>Puzzles</b><span>The ones from our reels, and what comes after them</span></a><a href="/?learn"><b>Learn</b><span>Short lessons on openings, tactics and endgames</span></a></div></section>
      <section class="lpfaq"><h2>Questions</h2>${FAQ.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</section>
      <section class="lpend"><h2>So who are you playing first?</h2><button type="button" class="primary big" id="lpTop">Play a friend now</button></section>`;
    $('#welcome').append(el);
    $('#lpTop').onclick = () => { const f = $('#gForm').classList.contains('hidden') ? null : $('#gName'); $('#gland').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); if (f) f.focus({ preventScroll: true }); };
  }
  function mount() {
    if (kit || !$('#gBoard')) return;
    const b = $('#gBoard'); b.removeAttribute('aria-hidden'); b.className = 'lpboard';
    const NAMES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
    let i = 0; try { i = +localStorage.getItem(KEY) || 0; } catch {} i = P[i] ? i : 0;
    Z = { st: Chess.initial(), last: null, side: 'w' };
    kit = BoardKit.mount(b, { state: () => Z.st, last: () => Z.last, flip: () => Z.side === 'b', movable: (p) => !Z.done && !Z.busy && p[0] === Z.side && Z.st.turn === Z.side, onMove: play,
      marks: (sq) => (Z.hint === sq ? 'pzhintsq' : '') + (Z.wrong === sq ? ' pzwrong' : ''), label: (sq, p) => esc(Chess.sqName(sq)) + (p ? ` ${p[0] === 'w' ? 'white' : 'black'} ${NAMES[p[1]]}` : '') });
    open(i); below();
    if (matchMedia('(pointer: fine)').matches && document.activeElement === document.body) $('#gName').focus({ preventScroll: true });   // not on a phone: the keyboard would cover the puzzle
  }
})();
