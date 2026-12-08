// Study chat: ask about openings, endgames and positions, then play the suggested lines on a board. The answer comes from one
// short AI call on the server (study_ask, lib/studyai.js), which already dropped any illegal move; everything else runs here,
// in the browser: the board, Stockfish 19 lite checking each line, and the built-in coach (coachask.js) when the AI is off or
// you have asked a lot today. The engine pauses while this tab is hidden and while you are playing a live game (in any tab),
// so your clock gets all of your device.
// Uses the page's globals: $, esc, setHTML, show, view, gameCode, stopLobby, stopGame, stopAdmin, pieceHTML, api, loadScript,
// Chess, Opening, CoachAsk, StudySan.
(function () {
  const ENGINE_URL = '/stockfish/stockfish-19-lite-single.js';
  const S = { log: [], busy: false, start: StudySan.START, moves: [], ply: 0, flip: false, sel: null, attach: false, label: '', check: null, eng: null };
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const playing = () => { const p = load('chess:playing', null); return !!(p && Date.now() - p.at < 8000); };
  const pausedWhy = () => (playing() ? 'playing' : document.hidden ? 'hidden' : '');

  // ---------- engine: one Stockfish worker, one search at a time; it is started only when needed and ended when you leave ----------
  class Eng {
    constructor() {
      this.w = new Worker(ENGINE_URL); this.q = Promise.resolve(); this.cur = null;
      this.ready = new Promise((ok) => { this.boot = ok; });
      this.w.onmessage = (e) => this.line(String(e.data));
      this.w.postMessage('uci');
    }
    line(s) {
      if (s === 'uciok') { this.w.postMessage('setoption name Hash value 16'); this.w.postMessage('isready'); return; }
      if (s === 'readyok') { if (this.boot) { this.boot(); this.boot = null; } return; }
      const c = this.cur; if (!c) return;
      if (s.startsWith('info ') && / pv /.test(s)) {
        const k = +((s.match(/ multipv (\d+)/) || [])[1] || 1), cp = s.match(/ score cp (-?\d+)/), mt = s.match(/ score mate (-?\d+)/);
        c.lines[k - 1] = { cp: cp ? +cp[1] : null, mate: mt ? +mt[1] : null, pv: s.split(' pv ')[1].trim().split(' ') };
      } else if (s.startsWith('bestmove')) { clearTimeout(c.t); this.cur = null; c.done(c.lines.filter(Boolean)); }
    }
    // fen -> [{cp|mate (side to move), pv:[uci]}]
    search(fen, depth = 12, multipv = 1, ms = 2500) {
      const job = () => new Promise((done) => {
        this.cur = { lines: [], done, t: setTimeout(() => this.w.postMessage('stop'), ms) };
        this.w.postMessage('setoption name MultiPV value ' + multipv);
        this.w.postMessage('position fen ' + fen);
        this.w.postMessage('go depth ' + depth);
      });
      return (this.q = this.q.then(() => this.ready).then(job, job));
    }
    kill() { try { this.w.terminate(); } catch (e) {} if (this.cur) { clearTimeout(this.cur.t); this.cur.done([]); this.cur = null; } }
  }
  const engine = () => S.eng || (S.eng = new Eng());
  // score for White in centipawns (mates as big numbers), from a side-to-move score
  const white = (l, turn) => { if (!l) return null; const v = l.mate != null ? (l.mate > 0 ? 1e5 - l.mate : -1e5 - l.mate) : l.cp; return turn === 'w' ? v : -v; };
  const fmt = (v) => (v == null ? '–' : Math.abs(v) > 9e4 ? (v > 0 ? '#' : '#-') + (1e5 - Math.abs(v)) : (v > 0 ? '+' : '') + (v / 100).toFixed(1));

  // ---------- position helpers ----------
  const uciOf = (m) => Chess.sqName(m.from) + Chess.sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
  function toFEN(st) {
    let out = '';
    for (let r = 0; r < 8; r++) {
      let e = 0;
      for (let c = 0; c < 8; c++) { const p = st.board[r * 8 + c]; if (!p) { e++; continue; } if (e) { out += e; e = 0; } out += p[0] === 'w' ? p[1] : p[1].toLowerCase(); }
      if (e) out += e; if (r < 7) out += '/';
    }
    const c = st.castle, cs = (c.wK ? 'K' : '') + (c.wQ ? 'Q' : '') + (c.bK ? 'k' : '') + (c.bQ ? 'q' : '');
    return `${out} ${st.turn} ${cs || '-'} ${st.ep == null ? '-' : Chess.sqName(st.ep)} ${st.half} ${st.full}`;
  }
  function states() {
    const out = [Chess.fromFEN(S.start)];
    for (const u of S.moves) { const m = Chess.findUci(out[out.length - 1], u.uci); if (!m) break; out.push(Chess.apply(out[out.length - 1], m)); }
    return out;
  }
  const cur = () => states()[S.ply];
  function pvSan(fen, pv) {
    let st = Chess.fromFEN(fen); const out = [];
    for (const u of pv.slice(0, 8)) { const m = Chess.findUci(st, u); if (!m) break; out.push(Chess.notate(st, m)); st = Chess.apply(st, m); }
    return out.join(' ');
  }
  function openingName() {
    try {
      if (!self.OPENINGS_TSV || !window.Opening || S.start !== StudySan.START) return '';
      Opening.index(self.OPENINGS_TSV); const o = Opening.at(states(), S.ply); return o ? o.name : '';
    } catch (e) { return ''; }
  }

  // ---------- page ----------
  function frame() {
    setHTML($('#study'), `<div class="stwrap">
      <div class="stchat">
        <div class="sthead"><h1>Study</h1><span class="muted">Ask about an opening, an endgame or the position on the board. Lines open on the board and Stockfish checks them on your device.</span></div>
        <div id="stLog" class="stlog"></div>
        <form id="stForm" class="stform"><input id="stQ" maxlength="300" autocomplete="off" placeholder="e.g. Teach me the Caro-Kann main ideas"><button class="primary" id="stSend">Ask</button></form>
        <label class="stattach"><input type="checkbox" id="stAttach"> Ask about the position on the board</label>
      </div>
      <div class="stside">
        <div class="stlabel" id="stLabel"></div>
        <div class="stboardwrap"><div id="stBoard" class="stboard"></div></div>
        <div class="stnav"><button class="small" data-nav="first" title="Start">⏮</button><button class="small" data-nav="prev" title="Back">◀</button><button class="small" data-nav="next" title="Forward">▶</button><button class="small" data-nav="last" title="End">⏭</button><button class="small" data-nav="flip" title="Flip board">⇅</button><button class="small minor" data-nav="reset" title="Back to the starting position">Reset</button></div>
        <div id="stMoves" class="stmoves"></div>
        <div id="stCheck" class="stcheck muted"></div>
      </div></div>`);
    $('#stForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#stQ').value; $('#stQ').value = ''; ask(q); });
    $('#stAttach').addEventListener('change', (e) => { S.attach = e.target.checked; });
    $('#stLog').addEventListener('click', onLog);
    $('#study').querySelector('.stnav').addEventListener('click', onNav);
    $('#stMoves').addEventListener('click', (e) => { const b = e.target.closest('[data-ply]'); if (b) { S.ply = +b.dataset.ply; S.sel = null; paint(); } });
    $('#stBoard').addEventListener('click', onBoard);
  }
  function paint() { paintBoard(); paintMoves(); }
  function paintBoard() {
    const st = cur(), last = S.ply ? S.moves[S.ply - 1].uci : '', hints = S.sel == null ? [] : Chess.legalMoves(st).filter((m) => m.from === S.sel);
    let h = '';
    for (let i = 0; i < 64; i++) {
      const sq = S.flip ? 63 - i : i, r = sq >> 3, c = sq & 7, p = st.board[sq], name = Chess.sqName(sq);
      let cls = 'sq ' + ((r + c) % 2 ? 'd' : 'l');
      if (last && (last.slice(0, 2) === name || last.slice(2, 4) === name)) cls += ' last';
      if (sq === S.sel) cls += ' sel';
      const hint = hints.find((m) => m.to === sq); if (hint) cls += ' hint' + (p ? ' cap' : '');
      if (p && p[0] === st.turn) cls += ' mine';
      if (p && p[1] === 'K' && p[0] === st.turn && Chess.inCheck(st, st.turn)) cls += ' check';
      h += `<div class="${cls}" data-sq="${sq}">${p ? pieceHTML(p) : ''}</div>`;
    }
    $('#stBoard').innerHTML = h;
    $('#stLabel').textContent = S.label || (S.start === StudySan.START ? 'Starting position' : 'Position');
  }
  function paintMoves() {
    const st0 = Chess.fromFEN(S.start), black = st0.turn === 'b';
    let h = '', n = st0.full;
    S.moves.forEach((m, i) => {
      const wm = (i + (black ? 1 : 0)) % 2 === 0;
      if (wm) h += `<span class="stno">${n}.</span>`; else if (i === 0) h += `<span class="stno">${n}…</span>`;
      if (!wm) n++;
      h += `<button class="stmv${S.ply === i + 1 ? ' on' : ''}" data-ply="${i + 1}">${esc(m.san)}</button>`;
    });
    $('#stMoves').innerHTML = h || '<span class="muted">Play moves on the board or open a line from an answer.</span>';
  }
  function onNav(e) {
    const b = e.target.closest('[data-nav]'); if (!b) return;
    const k = b.dataset.nav; S.sel = null;
    if (k === 'first') S.ply = 0; else if (k === 'prev') S.ply = Math.max(0, S.ply - 1); else if (k === 'next') S.ply = Math.min(S.moves.length, S.ply + 1);
    else if (k === 'last') S.ply = S.moves.length; else if (k === 'flip') S.flip = !S.flip;
    else if (k === 'reset') { S.start = StudySan.START; S.moves = []; S.ply = 0; S.label = ''; setCheck(''); }
    paint();
  }
  function onBoard(e) {
    const d = e.target.closest('[data-sq]'); if (!d) return;
    const sq = +d.dataset.sq, st = cur(), p = st.board[sq];
    if (S.sel != null) {
      const ms = Chess.legalMoves(st).filter((m) => m.from === S.sel && m.to === sq);
      if (ms.length) { const m = ms.find((x) => !x.promo || x.promo === 'Q'); play(st, m); return; }
    }
    S.sel = p && p[0] === st.turn && S.sel !== sq ? sq : null; paintBoard();
  }
  // a move on the board: continue the line if it is the next move, otherwise branch off here
  function play(st, m) {
    const u = uciOf(m), san = Chess.notate(st, m);
    if (S.moves[S.ply] && S.moves[S.ply].uci === u) S.ply++;
    else { S.moves = S.moves.slice(0, S.ply).concat({ san, uci: u }); S.ply++; if (S.label && !/\(your moves\)$/.test(S.label)) S.label += ' (your moves)'; }
    S.sel = null; paint();
  }

  // ---------- engine check of a line ----------
  function setCheck(html) { const el = $('#stCheck'); if (el) el.innerHTML = html; }
  async function checkLine(id) {
    const why = pausedWhy();
    if (why) { setCheck(why === 'playing' ? 'Engine check paused while you play a game, so your clock gets all of your device.' : 'Engine check paused while this tab is hidden.'); S.check = id; return; }
    S.check = null;
    const st = states(), a = st[0], b = st[st.length - 1];
    setCheck('Stockfish is checking this line…');
    try {
      const [ra, rb] = [await engine().search(toFEN(a), 12), await engine().search(toFEN(b), 13)];
      if (S.checkId !== id) return;
      const va = white(ra[0], a.turn), vb = Chess.status(b).over ? null : white(rb[0], b.turn);
      if (vb == null) { setCheck('The line ends the game.'); return; }
      const swing = va == null ? 0 : vb - va, bad = Math.abs(swing) >= 250 && Math.abs(vb) >= 150;
      setCheck(`<b class="${bad ? 'stwarn' : 'stok'}">${bad ? 'Stockfish disagrees' : 'Stockfish agrees'}</b> · ${fmt(vb)} at the end of the line${bad ? ` (${swing > 0 ? 'White' : 'Black'} is doing much better than the line suggests)` : ''}${rb[0] && rb[0].pv ? ` · best next: ${esc(pvSan(toFEN(b), rb[0].pv.slice(0, 1)))}` : ''}`);
    } catch (e) { setCheck(''); }
  }
  function openLine(t, j) {
    const l = t.a.lines[j]; if (!l) return;
    const base = t.base && l.fen.split(' ').slice(0, 4).join(' ') === t.base.fen.split(' ').slice(0, 4).join(' ') ? t.base : null;
    S.start = base ? base.start : l.fen; S.moves = (base ? base.moves : []).concat(l.moves); S.ply = S.moves.length; S.label = l.label; S.sel = null;
    S.checkId = (S.checkId || 0) + 1; paint(); checkLine(S.checkId);
  }

  // ---------- chat ----------
  async function ask(q) {
    q = String(q || '').trim().slice(0, 300);
    if (!q || S.busy) return;
    S.busy = true; S.log.push({ q }); paintLog();
    const body = { q, history: S.log.slice(0, -1).filter((t) => t.a && t.a.src === 'ai').slice(-4).map((t) => ({ q: t.q, a: t.a.answer })) };
    if (S.attach) {
      const st = cur(), fen = toFEN(st);
      S.log[S.log.length - 1].base = { start: S.start, moves: S.moves.slice(0, S.ply), fen };   // lines "from the position" continue these moves
      body.fen = fen; body.opening = openingName();
      if (!pausedWhy() && !Chess.status(st).over) {
        try { const ls = await engine().search(fen, 12, 2, 1800); body.engine = ls.map((l) => ({ eval: fmt(white(l, st.turn)), san: pvSan(fen, l.pv) })); } catch (e) {}
      }
    }
    let a = null;
    try { const r = await api('study_ask', body); if (r && !r.off) a = r; else a = await fallback(q, r && r.why); }
    catch (e) { a = await fallback(q, 'error'); }
    S.busy = false;
    S.log[S.log.length - 1].a = a;
    if (S.log.length > 30) S.log.splice(0, S.log.length - 30);
    paintLog();
    if (a.lines && a.lines.length) openLine(S.log[S.log.length - 1], 0);
  }
  // the built-in coach (no AI): lessons, opening trainers and short explanations
  async function fallback(q, why) {
    const note = why === 'limit' ? "You've asked a lot today, so this answer comes from the built-in coach." : why === 'off' ? '' : 'The study AI did not answer, so this comes from the built-in coach.';
    try {
      if (!window.COURSES) await loadScript('lessons.js');
      if (!self.OPENINGS_TSV) await loadScript('openings.js');
      CoachAsk.loadBook(self.OPENINGS_TSV);
      const c = CoachAsk.answer(q, { courses: window.COURSES || {}, done: {}, focus: [] });
      return { src: 'coach', html: c.html, actions: c.actions || [], follow: c.ask || [], lines: [], note };
    } catch (e) { return { src: 'coach', html: "I couldn't load my notes. Check your connection and ask again.", actions: [], follow: [], lines: [], note: '' }; }
  }
  const para = (s) => s.split(/\n+/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');
  function paintLog() {
    const box = $('#stLog'); if (!box) return;
    const last = S.log.length - 1;
    box.innerHTML = S.log.map((t, i) => `<div class="ask-q">${esc(t.q)}</div>` + (!t.a ? '<div class="ask-a muted">Thinking…</div>' : `<div class="ask-a">
      ${t.a.note ? `<div class="stnote muted">${esc(t.a.note)}</div>` : ''}
      ${t.a.src === 'ai' ? para(t.a.answer) : t.a.html}
      ${(t.a.lines || []).length ? `<div class="stlines">${t.a.lines.map((l, j) => `<button class="stline" data-line="${i}:${j}"><b>${esc(l.label)}</b><span>${esc(l.moves.map((m) => m.san).slice(0, 10).join(' '))}${l.moves.length > 10 ? ' …' : ''}</span>${l.cut ? '<em title="The rest of this line had a move that is not legal, so it was cut">cut short</em>' : ''}</button>`).join('')}</div>` : ''}
      ${t.a.dropped && !(t.a.lines || []).length ? '<div class="stnote muted">A suggested line had an illegal move, so it was left out.</div>' : ''}
      ${(t.a.actions || []).length ? `<div class="row">${t.a.actions.map((x, j) => `<button class="small ${j === 0 ? 'primary' : ''}" data-act="${i}:${j}">${esc(x.label)}</button>`).join('')}</div>` : ''}
      ${i === last && (t.a.follow || []).length ? `<div class="askchips">${t.a.follow.map((x) => `<button data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}</div>`)).join('');
    if (!S.log.length) box.innerHTML = `<div class="askchips">${['Teach me the Caro-Kann', 'How do I win the Lucena position?', 'What should Black aim for in the Sicilian Najdorf?', 'Rook endgames: key rules', 'A solid repertoire against 1.d4'].map((x) => `<button data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
    box.scrollTop = box.scrollHeight;
  }
  function onLog(e) {
    const c = e.target.closest('[data-ask]'); if (c) return ask(c.dataset.ask);
    const l = e.target.closest('[data-line]');
    if (l) { const [i, j] = l.dataset.line.split(':').map(Number); return openLine(S.log[i], j); }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const [i, j] = b.dataset.act.split(':').map(Number), t = S.log[i];
    if (t && t.a && t.a.actions[j] && typeof askAction === 'function') askAction(t.a.actions[j]);
  }
  function onWake() { if (S.check && !pausedWhy() && view === 'study') checkLine(S.check); }

  window.Study = {
    enter() {
      stopLobby(); stopGame(); stopAdmin(); if (typeof stopTour === 'function') stopTour(); if (window.Lounge) Lounge.stop();
      view = 'study'; gameCode = null; history.replaceState(null, '', '/?study'); show('study');
      document.title = 'Study · Chess';
      if (!$('#stLog')) frame();
      paint(); paintLog();
      if (!self.OPENINGS_TSV) loadScript('openings.js').catch(() => {});
      $('#stQ').focus();
    },
    // leaving the page ends the engine, so nothing keeps running in the background
    leave() { if (S.eng) { S.eng.kill(); S.eng = null; } },
    ask, _S: S,
  };
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('storage', (e) => { if (e.key === 'chess:playing' && S.eng && playing()) { S.eng.kill(); S.eng = null; } });
  setInterval(onWake, 3000);
})();
