// The puzzle page (/p12, the link in a reel's caption; /puzzle opens the newest): the puzzle from a cliffhanger reel, solved with no account, then straight into
// a game with a friend (guest play). Loaded on demand by main.js. Uses the page's globals: $, api, esc, show, Chess, BoardKit, Guest, guestJs.
// The puzzles and the counts are in lib/reelpuz.js; the server checks every try, so the answer is never in the page.
(function () {
  const Z = (window.ReelPuzzle = { open });
  let P = null, st = null, last = null, tries = 0, over = false, busy = false, hint = -1, wrong = -1, K = null, saved = null;
  const done = () => { try { return JSON.parse(localStorage.getItem('chess:reelpz') || '[]'); } catch { return []; } };
  const side = () => (P.st.turn === 'w' ? 'White' : 'Black');
  const goal = () => (P.kind === 'mate' ? 'Checkmate in one move.' : P.kind === 'punish' ? `Win the ${P.piece || 'piece'}.` : 'Find the best move.');
  const url = (n) => `${location.origin}/p${n}`;

  async function open(n, account) {
    saved = account;
    const r = await api('reel_puzzle', { n });
    document.title = 'Puzzle · Chess With Friends';
    show('guest'); const box = $('#guest'); box.classList.add('rpwide');
    if (!r.ok || r.none) {
      box.innerHTML = `<div class="gpanel"><h1 class="gh">${r.none ? 'No puzzles yet' : 'Could not load the puzzle'}</h1><p class="muted">${r.none ? 'The first one is on its way. You can still play a friend.' : 'Check your connection, then reload the page.'}</p><div class="grow"><a class="gbtn" href="/">Play a friend</a></div></div>`;
      return;
    }
    P = r; st = P.st; last = P.last; tries = 0; over = busy = false; hint = wrong = -1;
    history.replaceState(null, '', `/p${P.n}`);
    box.innerHTML = `<div class="rp"><div class="rpboard" id="rpBoard" aria-label="Puzzle board"></div><div class="rpside" id="rpSide"></div></div>`;
    if (K) K.destroy();
    K = BoardKit.mount($('#rpBoard'), { state: () => st, last: () => last, flip: () => P.st.turn === 'b', movable: (p) => !over && !busy && p[0] === P.st.turn, onMove: tryMove, marks: (sq) => (sq === hint ? 'pzhintsq' : '') + (sq === wrong ? ' pzwrong' : '') });
    K.paint(); ask();
  }
  function ask(msg) {
    const gone = P.asked && P.asked !== P.n ? `<p class="rpnote">Puzzle #${P.asked} is not here any more, so this is #${P.n}.</p>` : '';
    $('#rpSide').innerHTML = `<div class="gtop">Puzzle #${P.n} · from a real game</div><h1 class="gh">${side()} to move.</h1><p class="rpgoal">${esc(goal())}</p>${gone}
      <div class="rpmsg${msg ? ' bad' : ''}" role="status">${esc(msg || 'Tap a piece, then tap where it goes.')}</div>
      <div class="rprow">${tries >= 1 ? '<button id="rpHint">Hint</button>' : ''}${tries >= 2 ? '<button id="rpShow">Show the answer</button>' : ''}</div>${others()}`;
    if ($('#rpHint')) $('#rpHint').onclick = async () => { const r = await api('reel_puzzle_show', { n: P.n, hint: true }); if (r.ok && !over) { hint = r.from; K.paint(); } };
    if ($('#rpShow')) $('#rpShow').onclick = async () => { if (busy) return; busy = true; const r = await api('reel_puzzle_show', { n: P.n }); busy = false; if (r.ok) finish(r, false); };
    wire();
  }
  const others = () => (P.others.length ? `<div class="rpothers"><span class="muted">From another video?</span>${P.others.map((n) => `<button class="small" data-rpn="${n}">#${n}</button>`).join('')}</div>` : '');
  const wire = () => $('#rpSide').querySelectorAll('[data-rpn]').forEach((b) => { b.onclick = () => open(+b.dataset.rpn, saved); });

  async function tryMove(moves) {
    if (over || busy) return;
    const m = moves.find((x) => !x.promo || x.promo === 'Q') || moves[0], before = st, was = last;
    busy = true; st = Chess.apply(before, m); last = { from: m.from, to: m.to }; hint = -1; K.reset(); K.sound(before, m);
    const r = await api('reel_puzzle_try', { n: P.n, from: m.from, to: m.to, first: tries === 0 && !done().includes(P.n) });
    if (r.ok) tries++;
    if (r.ok && r.right) { st = before; last = was; busy = false; return finish(r, true); }
    wrong = r.ok ? m.to : -1; K.paint();
    await new Promise((ok) => setTimeout(ok, r.ok ? 650 : 0));
    st = before; last = was; wrong = -1; busy = false; K.reset();
    ask(r.ok ? ['Not that one. Look again.', 'Still no. Check every check first.', 'Close, but no.'][Math.min(tries - 1, 2)] : r.error || 'Could not check that. Try again.');
  }
  // solved (or shown): the answer on the board, then the way into a game with a friend
  function finish(r, solved) {
    over = true; hint = -1;
    const m = Chess.legalMoves(P.st).find((x) => x.from === r.move.from && x.to === r.move.to && (x.promo || null) === (r.move.promo || null));
    if (m) { st = Chess.apply(P.st, m); last = { from: m.from, to: m.to }; K.reset(); if (!solved) { K.slide(m.from, m.to); K.sound(P.st, m); } }
    localStorage.setItem('chess:reelpz', JSON.stringify([...new Set([P.n, ...done()])].slice(0, 200)));
    const next = P.others.find((n) => !done().includes(n)), member = saved && saved.token;
    const pct = solved && r.pct != null ? ` ${r.pct}% of people get it first try.` : '';
    const cta = member ? `<p>${saved.guest ? 'Your game is still open.' : 'Send it to someone who would have missed it, or go and play them.'}</p><a class="gbtn rpgo" href="/">${saved.guest ? 'Back to your game' : 'Play a friend'}</a>`
      : P.guest ? `<p>Pick a name and you get a link. Send it to a friend, they tap it, and you are playing. No account, no app, free.</p>
        <form id="rpForm" novalidate><label class="gsr" for="rpName">Your name</label><input id="rpName" maxlength="16" placeholder="Your name" autocomplete="nickname" spellcheck="false"><button class="primary big" type="submit">Play a friend now</button><div class="gerr" id="rpErr" role="alert"></div></form>
        <ul class="rpwhy"><li>It keeps the score between you two</li><li>Keep the rivalry and you get a Damage Report on your last game</li></ul>`
        : '<p>Make a free account and play your friends.</p><a class="gbtn rpgo" href="/">Sign up</a>';
    $('#rpSide').innerHTML = `<div class="gtop">Puzzle #${P.n}</div><h1 class="gh">${solved ? (tries === 1 ? 'First try. <b>Nice.</b>' : '<b>You got it.</b>') : 'Now you know.'}</h1>
      <p class="rpgoal">${esc(r.san)}${r.kind === 'mate' ? ', checkmate' : r.kind === 'punish' ? ` wins the ${esc(r.piece || 'piece')}` : ''}.${pct}</p>
      <div class="rpcta"><h2>${solved ? 'Would your friend have seen it?' : 'Think your friend would have seen it?'}</h2>${cta}</div>
      <div class="rprow"><button id="rpShare">Send this puzzle to a friend</button>${next ? `<button data-rpn="${next}">Next puzzle</button>` : ''}</div>`;
    wire();
    $('#rpShare').onclick = async (e) => {
      const b = e.currentTarget, text = `${solved ? (tries === 1 ? 'I got this chess puzzle first try.' : `This chess puzzle took me ${tries} tries.`) : 'I could not solve this chess puzzle.'} Can you? ${url(P.n)}`;
      if (navigator.share) { try { await navigator.share({ text }); return; } catch (x) { if (x && x.name === 'AbortError') return; } }
      navigator.clipboard.writeText(text).then(() => { b.textContent = 'Copied! Paste it to your friend'; }).catch(() => prompt('Copy this:', text));
    };
    if ($('#rpForm')) $('#rpForm').onsubmit = async (e) => {
      e.preventDefault(); const b = $('#rpForm button'), n = P.n; if (b.disabled) return; b.disabled = true;
      try { await guestJs(); if (await Guest.start($('#rpName').value, $('#rpErr'))) { $('#guest').classList.remove('rpwide'); history.replaceState(null, '', '/'); api('reel_puzzle_play', { n }); return; } } catch { if ($('#rpErr')) $('#rpErr').textContent = 'Could not load. Check your connection.'; }
      b.disabled = false;
    };
    if (innerWidth <= 820) $('#rpSide').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
})();
