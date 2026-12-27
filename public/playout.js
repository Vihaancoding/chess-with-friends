// "Play it out" on the puzzle page: once a puzzle is over, its last position goes on as a game against the computer, to the real end
// (mate or a draw). Same board and panel (public/puzzles.js calls Z.playMove and Z.playPaint while P.play is set). Stockfish runs in this
// browser, nothing goes to the server, and nothing is rated. Loaded on the first press.
// Uses the page's globals: $, esc, Chess, loadScript.
(function () {
  const Z = window.Puzzles;
  const LEVELS = { easy: ['Easy', 220, 250], medium: ['Medium', 80, 500], strong: ['Strong', 0, 900] };   // name, how much worse than its best move it may play (centipawns), thinking time
  const level = () => { try { const l = localStorage.getItem('chess:pzlevel'); return LEVELS[l] ? l : 'medium'; } catch { return 'medium'; } };
  const top = (s) => Math.max(-3000, Math.min(3000, s));
  const key = (st) => [st.board.map((p) => p || '-').join(''), st.turn, JSON.stringify(st.castle), st.ep].join('|');
  const now = (G) => G.states[G.states.length - 1];
  const live = (P, G) => Z.P === P && P.play === G;

  // how the game stands; the same position for the third time is a draw too
  function overOf(G) {
    const st = now(G).st, s = Chess.status(st); if (s.over) return s;
    return G.states.filter((x) => key(x.st) === key(st)).length >= 3 ? { over: true, result: 'draw', reason: 'the same position three times' } : null;
  }
  function put(P, G, st, m) {
    G.states.push({ st, last: { from: m.from, to: m.to } }); G.over = overOf(G);
    P.st = st; P.last = now(G).last; P.busy = !G.over && st.turn !== P.side;
    Z.paintBoard({ animate: [m.from, m.to] }); Z.playPaint();
  }

  Z.playOut = function () {
    const P = Z.P; if (!P || !P.finished || P.showing) return;
    const from = P.play ? P.play.states[0] : { st: P.st, last: P.last };          // "Play it again": from where the puzzle ended
    const G = P.play = { states: [from], over: null, error: false };
    P.st = from.st; P.last = from.last; P.hintSq = []; P.busy = P.st.turn !== P.side;
    Z.paintBoard(); Z.playPaint(); if (P.busy) reply(P, G);
  };
  Z.playMove = function (m) {
    const P = Z.P, G = P.play; if (G.over || P.busy) return;
    put(P, G, Chess.apply(P.st, m), m); if (!G.over) reply(P, G);
  };
  async function reply(P, G) {
    const st = P.st, seq = G.seq = (G.seq || 0) + 1, [, gap, ms] = LEVELS[level()], t0 = Date.now();
    G.error = false; P.busy = true; Z.playPaint();
    let m = null;
    try {
      const A = await Z.analyse(st, ms), legal = Chess.legalMoves(st), of = (x) => legal.find((y) => y.from === x.from && y.to === x.to && (y.promo || '') === (x.promo || ''));
      const list = (A.scores || []).slice().sort((a, b) => b.s - a.s), ok = list.filter((x) => gap && top(list[0].s) - top(x.s) <= gap);
      m = of(ok.length ? ok[Math.floor(Math.random() * ok.length)] : A.best || list[0]);
    } catch { /* no engine: said below */ }
    await new Promise((r) => setTimeout(r, Math.max(0, 450 - (Date.now() - t0))));
    if (!live(P, G) || G.seq !== seq) return;                                    // taken back, restarted or gone
    if (!m) { G.error = true; return Z.playPaint(); }
    put(P, G, Chess.apply(st, m), m);
  }
  // back to your last turn: your move and the computer's answer both go
  const backTo = (P, G) => { for (let i = G.states.length - 2; i >= 0; i--) if (G.states[i].st.turn === P.side) return i; return -1; };
  Z.playBack = function () {
    const P = Z.P, G = P && P.play, i = G ? backTo(P, G) : -1; if (i < 0 || (P.busy && !G.over && !G.error)) return;
    G.seq++; G.states.length = i + 1; G.over = null; G.error = false; P.st = now(G).st; P.last = now(G).last; P.busy = false; Z.paintBoard(); Z.playPaint();
  };
  Z.playRetry = function () { const P = Z.P, G = P && P.play; if (G && G.error) reply(P, G); };

  Z.playPaint = function () {
    const P = Z.P, G = P.play, o = G.over, won = o && o.result === P.side, box = $('#pzPrompt'); if (!box) return;
    const say = o ? (o.result === 'draw' ? `<div class="pzmsg"><b>A draw.</b> ${esc(o.reason[0].toUpperCase() + o.reason.slice(1))}.</div>`
        : `<div class="pzmsg ${won ? 'good' : 'bad'}"><b>${won ? 'Checkmate. You won it!' : 'Checkmate. The computer won.'}</b> ${won ? 'You finished what the puzzle started.' : 'Take a move back, or play it again.'}</div>`)
      : G.error ? '<div class="pzmsg bad" role="alert"><b>The computer could not move.</b> Check your connection and try again.</div>'
      : P.busy ? '<div class="pzmsg"><b>The computer is thinking…</b></div>'
      : `<div class="pzmsg"><b>Your move.</b> <span class="muted">${Chess.status(P.st).check ? 'You are in check.' : 'Play it to the end.'}</span></div>`;
    box.innerHTML = `<div class="pzprompt-top"><span class="pzpc ${P.side}"></span><span class="pzwho">Playing it out</span><span class="pzpill">Not rated</span></div>${say}
      <label class="pzlvl"><span class="muted">Computer</span> <select id="pzLevel">${Object.entries(LEVELS).map(([k, l]) => `<option value="${k}"${k === level() ? ' selected' : ''}>${l[0]}</option>`).join('')}</select></label>`;
    $('#pzLevel').onchange = (e) => { try { localStorage.setItem('chess:pzlevel', e.target.value); } catch {} };      // from its next move
    const back = `<button data-pzundo ${backTo(P, G) < 0 || (P.busy && !o && !G.error) ? 'disabled' : ''}>Take back</button>`;
    $('#pzBtns').innerHTML = o ? `<button class="primary" data-pznext>Next puzzle</button><button data-pzplay>Play it again</button>${back}`
      : `${G.error ? '<button data-pzplayretry>Try again</button>' : back}<button data-pzplay ${G.states.length < 3 ? 'disabled' : ''}>Start over</button><button data-pznext>Next puzzle</button>`;
    $('#pzTop').querySelectorAll('.muted').forEach((x) => { x.textContent = 'computer'; });
  };
})();
