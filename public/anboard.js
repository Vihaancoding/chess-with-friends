// Analysis board: a free board with variations, comments, PGN/FEN, live Stockfish lines and a Game Review that labels
// every move and says why. Everything runs in the browser: Stockfish 19 lite (WebAssembly) in two Web Workers (one for
// live analysis, one for the review), the rules in public/analysis.js, studies saved in localStorage. The server is not
// used. Engines pause while the tab is hidden and while you are playing a live game (in any tab), so a game in time
// trouble never shares the device with an analysis. Loaded the first time someone opens Analysis.
// Uses the page's globals: $, esc, setHTML, show, view, gameCode, stopLobby, stopGame, stopAdmin, pieceHTML, Chess, Opening, Analysis.
(function () {
  const A = window.Analysis;
  const ENGINE_URL = '/stockfish/stockfish-19-lite-single.js', ENGINE_NAME = 'Stockfish 19 lite · 1 thread';
  const CLS = {
    brilliant: { label: 'Brilliant', sym: '!!', c: '#1baca6' }, great: { label: 'Great', sym: '!', c: '#5c8bb0' },
    best: { label: 'Best', sym: '★', c: '#81b64c' }, excellent: { label: 'Excellent', sym: '✓', c: '#96bc4b' },
    good: { label: 'Good', sym: '✓', c: '#7f9b6b' }, book: { label: 'Book', sym: '📖', c: '#a88865' },
    inaccuracy: { label: 'Inaccuracy', sym: '?!', c: '#f0b50f' }, mistake: { label: 'Mistake', sym: '?', c: '#ff8c3a' },
    miss: { label: 'Miss', sym: '×', c: '#ee6b55' }, blunder: { label: 'Blunder', sym: '??', c: '#fa412d' },
    forced: { label: 'Forced', sym: '□', c: '#8b8987' },
  };
  const ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const SET = Object.assign({ on: true, lines: 3, depth: 22, hash: 32, rdepth: 16 }, load('chess:anset', {}));

  // ---------- engine: Stockfish in a Web Worker, speaking UCI; one search at a time, the newest request wins ----------
  class Eng {
    constructor() {
      this.w = new Worker(ENGINE_URL); this.cur = null; this.next = null; this.dead = false; this.boot = null;
      this.w.onmessage = (e) => this.onLine(String(e.data));
      this.w.onerror = (e) => { e.preventDefault(); this.dead = true; const j = this.cur; this.cur = null; if (j) j.resolve(null); };
      this.ready = new Promise((ok) => { this.boot = ok; });
      this.w.postMessage('uci');
    }
    onLine(s) {
      if (s === 'uciok') { this.w.postMessage('setoption name Hash value ' + SET.hash); this.w.postMessage('isready'); return; }
      if (s === 'readyok') { if (this.boot) { const b = this.boot; this.boot = null; b(); } return; }
      const j = this.cur; if (!j) return;
      if (s.startsWith('bestmove')) {
        this.cur = null; clearTimeout(j.t); j.emit(true);
        j.resolve({ lines: j.list(), depth: j.depth });
        if (this.next) { const n = this.next; this.next = null; this.start(n); }
        return;
      }
      const x = A.parseInfo(s); if (!x) return;
      j.lines[x.multipv] = { uci: x.pv[0], score: x.score, pv: x.pv, depth: x.depth }; j.depth = Math.max(j.depth, x.depth); j.nodes = x.nodes;
      if (!j.t) j.t = setTimeout(() => { j.t = null; j.emit(false); }, 100);                     // about 10 updates a second
    }
    // analyse a position: onInfo({ lines, depth, done }) as it deepens; resolves with the final lines (null if replaced)
    run(fen, { depth, multipv }, onInfo) {
      return new Promise((resolve) => {
        const j = { fen, depth: 0, lines: {}, t: null, resolve, list() { return Object.keys(this.lines).sort((a, b) => a - b).map((k) => this.lines[k]); },
          emit(done) { if (onInfo) onInfo({ lines: this.list(), depth: this.depth, done }); }, opts: { depth, multipv } };
        if (this.next) this.next.resolve(null);
        if (this.cur) { this.next = j; this.w.postMessage('stop'); } else this.start(j);
      });
    }
    async start(j) {
      await this.ready; if (this.dead) return j.resolve(null);
      if (this.cur) { this.next = j; return; }
      this.cur = j;
      this.w.postMessage('setoption name MultiPV value ' + j.opts.multipv);
      this.w.postMessage('position fen ' + j.fen);
      this.w.postMessage('go depth ' + j.opts.depth);
    }
    stop() { if (this.next) { this.next.resolve(null); this.next = null; } if (this.cur) this.w.postMessage('stop'); }
    kill() { this.dead = true; this.stop(); this.w.terminate(); }
  }

  // ---------- state ----------
  const AB = window.AnBoard = { tree: null, cur: null, flip: false, sel: null, drag: null, live: null, rev: null, info: null, reviewing: null, res: new Map(), sum: null, temp: null, paused: '', promo: null, openMap: null };
  const el = () => $('#analysis');
  const busyElsewhere = () => { const p = load('chess:playing', null); return !!(p && Date.now() - p.at < 8000); };   // your live game, in any tab
  function pausedWhy() { if (document.hidden) return 'hidden'; if (busyElsewhere()) return 'playing'; return ''; }

  AB.enter = function (opts = {}) {
    stopLobby(); stopGame(); stopAdmin(); if (typeof stopTour === 'function') stopTour(); if (window.Lounge) Lounge.stop();
    view = 'analysis'; gameCode = null; history.replaceState(null, '', '/?analysis'); show('analysis');
    document.title = 'Analysis · Chess';
    if (!$('#anBoard')) build();
    if (opts.pgn) loadPGN(opts.pgn); else if (!AB.tree) { const last = load('chess:anwork', null); if (last) { try { loadPGN(last); } catch { newTree(); } } else newTree(); }
    if (!AB.openMap && self.OPENINGS_TSV) AB.openMap = Opening.index(self.OPENINGS_TSV);
    if (!self.OPENINGS_TSV) loadScript('openings.js').then(() => { AB.openMap = Opening.index(self.OPENINGS_TSV); paintInfo(); }).catch(() => {});
    paintAll(); think();
  };
  AB.leave = function () { if (AB.live) AB.live.stop(); };
  function newTree(fen) { AB.tree = A.createTree(fen); AB.cur = AB.tree.root; AB.sum = null; AB.temp = null; }
  function loadPGN(text) { const t = A.parsePGN(text); AB.tree = t; AB.cur = t.root; AB.sum = null; AB.temp = null; }
  const work = () => save('chess:anwork', A.toPGN(AB.tree));

  // ---------- layout ----------
  function build() {
    el().innerHTML = `
    <div class="anpage"><h1 class="ptitle">Analysis</h1><span class="muted">Runs on your device: Stockfish in your browser, nothing sent to the server.</span></div>
    <div class="anwrap">
      <div class="ancol">
        <div class="boardrow"><div id="anEval" class="anevalbar" title="Evaluation (White's side)"><div class="anfill"></div><span class="antxt"></span></div>
          <div class="anboardwrap"><div id="anBoard"></div><svg id="anArrows" viewBox="0 0 8 8" aria-hidden="true"></svg><div id="anPromo" class="hidden"></div></div></div>
        <div class="annav">
          <button class="small" data-nav="first" title="Start (Home)">⏮</button><button class="small" data-nav="prev" title="Back (←)">◀</button>
          <button class="small" data-nav="next" title="Forward (→)">▶</button><button class="small" data-nav="last" title="End (End)">⏭</button>
          <button class="small" id="anFlip" title="Flip the board">⇅ Flip</button>
        </div>
        <div id="anGraph" class="angraph hidden" title="Evaluation over the game: click to jump"></div>
      </div>
      <div class="anside">
        <div class="panel anpanel">
          <div class="anhead"><label class="antog"><input type="checkbox" id="anOn"> <b>Engine</b></label><span class="muted" id="anEngInfo"></span><button class="small" id="anSetBtn" title="Engine settings">⚙</button></div>
          <div id="anSet" class="hidden anset"></div>
          <div id="anPause" class="anpause hidden"></div>
          <div id="anOpening" class="anopening muted"></div>
          <div id="anLines"></div>
        </div>
        <div class="panel anpanel">
          <div class="anhead"><b>Moves</b><span class="anvar"><button class="small" id="anPromote" title="Move this variation one step up">Promote</button><button class="small" id="anMain" title="Make this the main line">Main line</button><button class="small" id="anDel" title="Delete this move and everything after it">Delete from here</button></span></div>
          <div id="anMoves" class="anmoves" tabindex="0"></div>
          <textarea id="anComment" rows="2" placeholder="Note on this move (saved in the PGN)"></textarea>
        </div>
        <div class="panel anpanel" id="anRevCard">
          <div class="anhead"><b>Game Review</b><span><button class="small primary" id="anReview">Review</button><button class="small hidden" id="anCancel">Cancel</button></span></div>
          <div id="anProg" class="anprog hidden"><i></i></div>
          <div id="anExplain"></div>
          <div id="anSummary"></div>
        </div>
        <div class="panel anpanel">
          <div class="anhead"><b>Game</b><span><button class="small" id="anNew">New</button><button class="small" id="anSave">Save</button></span></div>
          <div class="anhdr">${['White', 'Black', 'Event', 'Date', 'Result'].map((k) => `<label>${k}<input data-h="${k}" autocomplete="off"></label>`).join('')}</div>
          <div class="anio">
            <textarea id="anPgn" rows="3" placeholder="Paste a PGN to load it, or press Export"></textarea>
            <div class="row"><button class="small" id="anImport">Load PGN</button><button class="small" id="anExport">Export PGN</button><button class="small" id="anDownload">Download</button></div>
            <div class="row"><input id="anFen" placeholder="Set up a position: paste a FEN" autocomplete="off"><button class="small" id="anSetFen">Set FEN</button></div>
            <div id="anErr" class="anerr" role="alert"></div>
            <div id="anSaved"></div>
          </div>
        </div>
      </div>
    </div>`;
    const bd = $('#anBoard');
    for (let i = 0; i < 64; i++) { const q = document.createElement('div'); q.className = 'sq'; q.dataset.i = i; bd.appendChild(q); }
    wire();
  }

  // ---------- board ----------
  const sqAt = (i) => (AB.flip ? 63 - i : i);
  function paintBoard() {
    const st = AB.cur.st, last = AB.cur.m, kids = $('#anBoard').children;
    const legal = AB.sel != null ? Chess.legalMoves(st).filter((m) => m.from === AB.sel) : [];
    const targets = new Set(legal.map((m) => m.to));
    const chk = Chess.inCheck(st, st.turn) ? st.board.indexOf(st.turn + 'K') : -1;
    for (let i = 0; i < 64; i++) {
      const sq = sqAt(i), q = kids[i], p = st.board[sq] || '', r = sq >> 3, c = sq & 7;
      let cl = 'sq ' + ((r + c) % 2 ? 'd' : 'l');
      if (last && (sq === last.from || sq === last.to)) cl += ' last';
      if (sq === AB.sel) cl += ' sel';
      if (targets.has(sq)) cl += ' hint' + (p ? ' cap' : '');
      if (sq === chk) cl += ' check';
      if (p && p[0] === st.turn) cl += ' mine';
      if (AB.drag && AB.drag.from === sq && AB.drag.moved) cl += ' dragging';
      if (q.className !== cl) q.className = cl;
      if (q._p !== p) { q.innerHTML = (p ? pieceHTML(p) : '') + (i % 8 === 0 ? `<span class="coord r">${8 - (sqAt(i) >> 3)}</span>` : '') + (i >= 56 ? `<span class="coord f">${'abcdefgh'[sqAt(i) & 7]}</span>` : ''); q._p = p; }
      else if (q._flip !== AB.flip) q.innerHTML = (p ? pieceHTML(p) : '') + (i % 8 === 0 ? `<span class="coord r">${8 - (sqAt(i) >> 3)}</span>` : '') + (i >= 56 ? `<span class="coord f">${'abcdefgh'[sqAt(i) & 7]}</span>` : '');
      q._flip = AB.flip;
    }
    paintArrows();
  }
  const xy = (sq) => { const i = AB.flip ? 63 - sq : sq; return [(i & 7) + 0.5, (i >> 3) + 0.5]; };
  function arrow(from, to, color, op = 0.8) {
    const [x1, y1] = xy(from), [x2, y2] = xy(to), d = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / d, uy = (y2 - y1) / d;
    const tx = x2 - ux * 0.12, ty = y2 - uy * 0.12, bx = tx - ux * 0.36, by = ty - uy * 0.36, hw = 0.22;
    return `<g opacity="${op}"><line x1="${x1 + ux * 0.15}" y1="${y1 + uy * 0.15}" x2="${bx}" y2="${by}" stroke="${color}" stroke-width=".17" stroke-linecap="round"/><polygon points="${tx},${ty} ${bx - uy * hw},${by + ux * hw} ${bx + uy * hw},${by - ux * hw}" fill="${color}"/></g>`;
  }
  function paintArrows() {
    let h = '';
    const n = AB.cur;
    if (n.parent && n.cls && n.bestUci && n.bestUci !== n.uci && ['inaccuracy', 'mistake', 'miss', 'blunder', 'good', 'excellent'].includes(n.cls)) {
      const b = A.moveOfUci(n.parent.st, n.bestUci); if (b) h += arrow(b.from, b.to, '#5fb030', 0.85);
      h += arrow(n.m.from, n.m.to, CLS[n.cls].c, 0.7);
    } else if (SET.on && !AB.paused && AB.info && AB.info.fen === A.toFEN(n.st) && AB.info.lines[0]) {
      const b = A.moveOfUci(n.st, AB.info.lines[0].uci); if (b) h += arrow(b.from, b.to, '#5fb030', 0.75);
    }
    const svg = $('#anArrows'); if (svg._h !== h) { svg._h = h; svg.innerHTML = h; }
  }
  function tryMove(from, to) {
    const st = AB.cur.st, ms = Chess.legalMoves(st).filter((m) => m.from === from && m.to === to);
    if (!ms.length) return false;
    if (ms.length > 1 && ms[0].promo) { askPromo(ms); return true; }
    playMove(ms[0]); return true;
  }
  function askPromo(ms) {
    const c = AB.cur.st.turn, box = $('#anPromo');
    box.innerHTML = ['Q', 'R', 'B', 'N'].map((p) => `<button data-pp="${p}" title="${{ Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' }[p]}">${pieceHTML(c + p)}</button>`).join('') + '<button data-pp="" class="small">✕</button>';
    box.classList.remove('hidden'); AB.promo = ms;
  }
  function playMove(m) {
    const was = AB.cur.children.length;
    AB.cur = A.play(AB.cur, m); AB.sel = null;
    if (AB.temp && within(AB.cur, AB.temp) && AB.cur.children.length === 0 && AB.cur.parent.children.length > 0 && was < AB.cur.parent.children.length) clearTempFlag();   // you played on in the shown line: keep it
    if (AB.sum && AB.cur.parent.children.length > was && A.isMainline(AB.cur)) { AB.sum = null; clearReview(); }   // the main line grew: the old review is out of date
    work(); go();
  }
  const within = (n, top) => { for (let c = n; c; c = c.parent) if (c === top) return true; return false; };
  function clearTempFlag() { AB.temp = null; }
  function dropTemp() { if (AB.temp && !within(AB.cur, AB.temp)) { A.deleteFrom(AB.temp); AB.temp = null; } }
  function clearReview() { for (const n of A.mainline(AB.tree.root)) { n.cls = null; n.expl = ''; } }

  // ---------- navigation ----------
  function go(n) { if (n) AB.cur = n; dropTemp(); paintAll(); think(); }
  function nav(k) {
    const c = AB.cur;
    if (k === 'prev' && c.parent) go(c.parent);
    else if (k === 'next' && c.children[0]) go(c.children[0]);
    else if (k === 'first') go(AB.tree.root);
    else if (k === 'last') { let n = c; while (n.children[0]) n = n.children[0]; go(n); }
  }

  // ---------- live analysis ----------
  function think() {
    paintPause();
    if (!SET.on || AB.paused) { if (AB.live) AB.live.stop(); paintInfo(); return; }
    const st = AB.cur.st, stt = Chess.status(st), fen = A.toFEN(st);
    if (stt.over) { if (AB.live) AB.live.stop(); AB.info = { fen, lines: [], depth: 0, over: stt }; paintInfo(); paintEval(); return; }
    if (!window.Worker || typeof WebAssembly !== 'object') { AB.info = { fen, lines: [], depth: 0, err: 'Your browser cannot run Stockfish.' }; paintInfo(); return; }
    if (!AB.live || AB.live.dead) AB.live = new Eng();
    AB.info = { fen, lines: [], depth: 0 };
    AB.live.run(fen, { depth: SET.depth, multipv: SET.lines }, (r) => {
      if (A.toFEN(AB.cur.st) !== fen) return;
      AB.info = { fen, lines: r.lines, depth: r.depth, done: r.done };
      paintInfo(); paintEval(); paintArrows();
    });
  }
  function paintPause() {
    const why = pausedWhy(); AB.paused = why;
    const p = $('#anPause'); if (!p) return;
    p.classList.toggle('hidden', !why || !SET.on);
    p.textContent = why === 'playing' ? "Paused while you play a game, so your clock gets all of your device. It picks up again when the game ends." : why === 'hidden' ? 'Paused while this tab is hidden.' : '';
  }
  function scoreWhite(sc, st) { return A.white(sc, st.turn); }
  function paintEval() {
    const n = AB.cur, i = AB.info, bar = $('#anEval'); if (!bar) return;
    let s = null;
    if (i && i.over) s = i.over.reason === 'checkmate' ? { over: n.st.turn } : { cp: 0 };
    else if (i && i.lines[0] && i.fen === A.toFEN(n.st)) s = scoreWhite(i.lines[0].score, n.st);
    else if (n.evalAfter) s = n.evalAfter;
    const fill = bar.querySelector('.anfill'), txt = bar.querySelector('.antxt');
    if (!s) { fill.style.height = '50%'; txt.textContent = ''; return; }
    let pct, label;
    if (s.over) { pct = s.over === 'w' ? 0 : 100; label = s.over === 'w' ? '0-1' : '1-0'; }
    else if (s.mate != null) { pct = s.mate > 0 ? 100 : 0; label = 'M' + Math.abs(s.mate); }
    else { pct = A.winPct(s); label = (Math.abs(s.cp) / 100).toFixed(1); }
    fill.style.height = pct + '%'; bar.classList.toggle('flip', AB.flip);
    txt.textContent = label; txt.className = 'antxt ' + (pct >= 50 ? 'w' : 'b');
  }
  function paintInfo() {
    const box = $('#anLines'); if (!box) return;
    $('#anOn').checked = SET.on;
    const i = AB.info, st = AB.cur.st;
    $('#anEngInfo').textContent = SET.on ? `${ENGINE_NAME}${i && i.depth ? ' · depth ' + i.depth + (i.done ? '' : '…') : ''}` : 'off';
    const op = opening(); $('#anOpening').textContent = op ? `${op.eco} · ${op.name}` : '';
    if (!SET.on || AB.paused) { setHTML(box, ''); return; }
    if (i && i.err) { setHTML(box, `<div class="muted">${esc(i.err)}</div>`); return; }
    if (i && i.over) { setHTML(box, `<div class="muted">${i.over.reason === 'checkmate' ? 'Checkmate.' : 'Draw: ' + esc(i.over.reason) + '.'}</div>`); return; }
    if (!i || !i.lines.length) { setHTML(box, '<div class="muted">Thinking…</div>'); return; }
    setHTML(box, i.lines.map((l, k) => {
      const sans = A.lineSan(st, l.pv, 24).map((x) => x.san), w = scoreWhite(l.score, st);
      const txt = A.numbered(st, sans), short = A.numbered(st, sans.slice(0, 8));
      return `<div class="anline"><span class="anev ${w.mate != null ? (w.mate > 0 ? 'w' : 'b') : w.cp >= 0 ? 'w' : 'b'}">${A.fmtEval(w)}</span>
        <button class="anpv" data-pv="${k}" title="Play ${esc(sans[0] || '')}">${esc(short)}${sans.length > 8 ? '…' : ''}</button>${sans.length > 8 ? `<button class="small anmore" data-more="${k}" title="Show the whole line">+</button><div class="anfull hidden" id="anFull${k}">${esc(txt)}</div>` : ''}</div>`;
    }).join(''));
  }
  function opening() {
    if (!AB.openMap) return null;
    for (let n = AB.cur; n && n.parent; n = n.parent) { const o = AB.openMap.get(Opening.key(n.st)); if (o) return o; }
    return null;
  }

  // ---------- move list ----------
  function moveHTML(n, forceNum) {
    const st = n.parent.st, num = st.full || 1;
    const lab = (st.turn === 'w' ? `${num}. ` : forceNum ? `${num}… ` : '');
    const k = n.cls && CLS[n.cls];
    return `<span class="anmv${n === AB.cur ? ' cur' : ''}${n === AB.temp || (AB.temp && within(n, AB.temp)) ? ' temp' : ''}" data-id="${n.id}"${k ? ` style="--symc:${k.c}" data-sym="${esc(k.sym)}" title="${k.label}"` : ''}>${lab}${esc(n.san)}${n.nags.map((x) => A.NAG_SYM[x] || '').join('')}</span>${n.comment ? `<span class="ancm">${esc(n.comment)}</span>` : ''}`;
  }
  function linesHTML(n, force) {
    let out = '';
    while (n.children.length) {
      const [main, ...alts] = n.children;
      out += moveHTML(main, force) + ' ';
      force = !!main.comment;
      if (alts.length) { out += alts.map((a) => `<div class="anvarline">(${(moveHTML(a, true) + ' ' + linesHTML(a, !!a.comment)).trim()})</div>`).join(''); force = true; }
      n = main;
    }
    return out;
  }
  function paintMoves() {
    const box = $('#anMoves'), root = AB.tree.root;
    setHTML(box, (root.comment ? `<span class="ancm">${esc(root.comment)}</span>` : '') + (root.children.length ? linesHTML(root, true) : '<span class="muted">Make a move on the board, or load a PGN.</span>'));
    const cur = box.querySelector('.anmv.cur'); if (cur) { const b = box.getBoundingClientRect(), r = cur.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - b.height / 2; }
    const ta = $('#anComment'); if (document.activeElement !== ta) ta.value = AB.cur.comment || '';
    ta.disabled = false;
    const isVar = !!AB.cur.parent && !A.isMainline(AB.cur);
    $('#anPromote').disabled = !isVar; $('#anMain').disabled = !isVar; $('#anDel').disabled = !AB.cur.parent;
    for (const k of ['White', 'Black', 'Event', 'Date', 'Result']) { const inp = el().querySelector(`[data-h="${k}"]`); if (document.activeElement !== inp) inp.value = AB.tree.headers[k] || ''; }
  }

  // ---------- review ----------
  async function review() {
    if (AB.reviewing) return;
    const moves = A.mainline(AB.tree.root); if (!moves.length) { $('#anErr').textContent = 'Play or load some moves first.'; return; }
    if (!AB.rev || AB.rev.dead) AB.rev = new Eng();
    const job = AB.reviewing = { cancel: false };
    const pos = [AB.tree.root.st, ...moves.map((n) => n.st)].filter((st) => !Chess.status(st).over);
    $('#anReview').classList.add('hidden'); $('#anCancel').classList.remove('hidden'); $('#anProg').classList.remove('hidden');
    let i = 0;
    for (const st of pos) {
      if (job.cancel) break;
      while (pausedWhy() === 'playing' && !job.cancel) { setProg(i / pos.length, 'Paused while you play'); await new Promise((r) => setTimeout(r, 1500)); }
      const fen = A.toFEN(st);
      if (!AB.res.has(fen)) { const r = await AB.rev.run(fen, { depth: SET.rdepth, multipv: 2 }); if (!r) { if (job.cancel) break; continue; } AB.res.set(fen, r); }
      setProg(++i / pos.length);
    }
    AB.reviewing = null;
    $('#anReview').classList.remove('hidden'); $('#anCancel').classList.add('hidden'); $('#anProg').classList.add('hidden');
    if (job.cancel) return;
    AB.sum = A.reviewLine(moves, AB.res, (st) => !!(AB.openMap && AB.openMap.get(Opening.key(st))));
    work(); paintAll();
  }
  function setProg(f, note) { const p = $('#anProg'); p.firstChild.style.width = Math.round(f * 100) + '%'; p.title = note || Math.round(f * 100) + '%'; }
  function paintReview() {
    const n = AB.cur, ex = $('#anExplain');
    if (n.parent && n.cls) {
      const k = CLS[n.cls];
      setHTML(ex, `<div class="anexp" style="--c:${k.c}"><div class="anexph"><span class="ansym">${esc(k.sym)}</span><b>${esc(n.san)} · ${k.label}</b></div>
        <div>${esc(n.expl || '')}</div>${n.bestPv && n.bestUci !== n.uci ? '<button class="small" id="anShowBest">Show best line</button>' : ''}</div>`);
    } else setHTML(ex, AB.sum ? '<div class="muted">Pick a move in the main line to see why it got its label.</div>' : '<div class="muted">Review labels every move of the main line (Brilliant … Blunder) and explains why. It runs on your device.</div>');
    const s = AB.sum, sm = $('#anSummary');
    if (!s) { setHTML(sm, ''); $('#anGraph').classList.add('hidden'); return; }
    const hd = AB.tree.headers, nm = (c) => esc(hd[c === 'w' ? 'White' : 'Black'] || (c === 'w' ? 'White' : 'Black'));
    const cell = (v) => `<span>${v}</span>`;
    setHTML(sm, `<div class="ansum"><span></span>${cell(nm('w'))}${cell(nm('b'))}
      <span class="anlab acc">Accuracy</span><span class="acc">${s.w.accuracy == null ? '–' : s.w.accuracy.toFixed(1)}</span><span class="acc">${s.b.accuracy == null ? '–' : s.b.accuracy.toFixed(1)}</span>
      ${ORDER.map((c) => `<span class="anlab"><span class="ansym" style="--c:${CLS[c].c}">${esc(CLS[c].sym)}</span>${CLS[c].label}</span>${cell(s.w.counts[c] || 0)}${cell(s.b.counts[c] || 0)}`).join('')}</div>`);
    paintGraph();
  }
  function paintGraph() {
    const moves = A.mainline(AB.tree.root), g = $('#anGraph'); if (!moves.length) return;
    const pts = [0.5, ...moves.map((n) => { const e = n.evalAfter; return e ? (e.mate != null ? (e.mate > 0 ? 1 : 0) : A.winPct(e) / 100) : 0.5; })];
    const W = 100, H = 30, x = (i) => (i / Math.max(1, pts.length - 1)) * W, y = (v) => H - v * H;
    const path = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join('');
    const cur = moves.indexOf(AB.cur) + 1;
    const dots = moves.map((n, i) => (n.cls && ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(n.cls) ? `<circle cx="${x(i + 1)}" cy="${y(pts[i + 1])}" r="1.3" fill="${CLS[n.cls].c}"/>` : '')).join('');
    g.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${path}L${W},${H}L0,${H}Z" fill="#f1f1f1"/><line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#888" stroke-width=".3"/>${cur > 0 ? `<line x1="${x(cur)}" y1="0" x2="${x(cur)}" y2="${H}" stroke="#5fb030" stroke-width=".6"/>` : ''}${dots}</svg>`;
    g.classList.remove('hidden'); g._n = pts.length;
  }
  function showBest() {
    const n = AB.cur; if (!n.bestPv) return;
    let c = n.parent; const first = A.moveOfUci(c.st, n.bestPv[0]); if (!first) return;
    if (AB.temp) { A.deleteFrom(AB.temp); AB.temp = null; }
    const had = c.children.find((x) => x.uci === n.bestPv[0]);
    for (const u of n.bestPv.slice(0, 10)) { const m = A.moveOfUci(c.st, u); if (!m) break; c = A.play(c, m); }
    if (!had) AB.temp = n.parent.children.find((x) => x.uci === n.bestPv[0]);
    AB.cur = n.parent.children.find((x) => x.uci === n.bestPv[0]);
    paintAll(); think();
  }

  // ---------- settings, saving ----------
  function paintSettings() {
    setHTML($('#anSet'), `<label>Lines <select data-s="lines">${[1, 2, 3, 4, 5].map((v) => `<option${SET.lines === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Depth limit <select data-s="depth">${[12, 16, 18, 20, 22, 26, 30].map((v) => `<option${SET.depth === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Review depth <select data-s="rdepth">${[10, 12, 14, 16, 18, 20].map((v) => `<option${SET.rdepth === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Hash (MB) <select data-s="hash">${[16, 32, 64, 128].map((v) => `<option${SET.hash === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="muted anhint">Engine: ${ENGINE_NAME}, running in your browser (threads: 1). The multi-threaded 94 MB build is not used: it needs page-wide security headers that would break sign-in pop-ups.</div>`);
  }
  function paintSaved() {
    const list = load('chess:studies', []);
    setHTML($('#anSaved'), list.length ? `<div class="label">Saved on this device</div>${list.map((s) => `<div class="ansaved"><button class="anload" data-load="${s.id}">${esc(s.name)}</button><span class="muted">${new Date(s.at).toLocaleDateString()}</span><button class="small" data-unsave="${s.id}" title="Delete">✕</button></div>`).join('')}` : '');
  }
  function saveStudy() {
    const h = AB.tree.headers, list = load('chess:studies', []);
    const name = (h.White || h.Black ? `${h.White || '?'} vs ${h.Black || '?'}` : h.Event && h.Event !== 'Analysis' ? h.Event : 'Analysis') + ` · ${A.mainline(AB.tree.root).length} plies`;
    const id = AB.tree.sid || (AB.tree.sid = Date.now().toString(36));
    save('chess:studies', [{ id, name, at: Date.now(), pgn: A.toPGN(AB.tree) }, ...list.filter((x) => x.id !== id)].slice(0, 30));
    paintSaved(); $('#anErr').textContent = 'Saved on this device.';
  }

  function paintAll() { if (!$('#anBoard')) return; paintBoard(); paintMoves(); paintInfo(); paintEval(); paintReview(); paintSaved(); }

  // ---------- events ----------
  function wire() {
    const bd = $('#anBoard');
    const sqOfEvent = (e) => { const q = e.target.closest && e.target.closest('#anBoard .sq'); return q ? sqAt(+q.dataset.i) : null; };
    bd.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const sq = sqOfEvent(e); if (sq == null) return;
      const st = AB.cur.st, p = st.board[sq];
      if (AB.sel != null && AB.sel !== sq && tryMove(AB.sel, sq)) return;
      if (p && p[0] === st.turn) { AB.sel = sq; AB.drag = { from: sq, x: e.clientX, y: e.clientY, moved: false }; bd.setPointerCapture(e.pointerId); paintBoard(); }
      else { AB.sel = null; paintBoard(); }
    });
    bd.addEventListener('pointermove', (e) => {
      const d = AB.drag; if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) { d.moved = true; const img = bd.children[AB.flip ? 63 - d.from : d.from].querySelector('.piece,.glyph'); if (img) { d.ghost = img.cloneNode(true); d.ghost.className += ' anghost'; d.ghost.style.width = bd.children[0].offsetWidth + 'px'; document.body.appendChild(d.ghost); } paintBoard(); }
      if (d.ghost) { const w = d.ghost.offsetWidth / 2; d.ghost.style.transform = `translate(${e.clientX - w}px, ${e.clientY - w}px)`; }
    });
    const end = (e) => {
      const d = AB.drag; AB.drag = null; if (!d) return;
      if (d.ghost) d.ghost.remove();
      if (d.moved) { const n = document.elementFromPoint(e.clientX, e.clientY), q = n && n.closest('#anBoard .sq'); if (!(q && tryMove(d.from, sqAt(+q.dataset.i)))) { paintBoard(); } }
    };
    bd.addEventListener('pointerup', end); bd.addEventListener('pointercancel', end);
    $('#anPromo').addEventListener('click', (e) => { const b = e.target.closest('[data-pp]'); if (!b) return; const ms = AB.promo; AB.promo = null; $('#anPromo').classList.add('hidden'); if (b.dataset.pp && ms) playMove(ms.find((m) => m.promo === b.dataset.pp)); else { AB.sel = null; paintBoard(); } });
    el().querySelector('.annav').addEventListener('click', (e) => { const b = e.target.closest('[data-nav]'); if (b) nav(b.dataset.nav); });
    $('#anFlip').onclick = () => { AB.flip = !AB.flip; paintBoard(); paintEval(); };
    $('#anMoves').addEventListener('click', (e) => { const m = e.target.closest('.anmv'); if (m) go(A.find(AB.tree.root, +m.dataset.id)); });
    $('#anLines').addEventListener('click', (e) => {
      const p = e.target.closest('[data-pv]'); if (p && AB.info && AB.info.lines[+p.dataset.pv]) { const m = A.moveOfUci(AB.cur.st, AB.info.lines[+p.dataset.pv].uci); if (m) playMove(m); return; }
      const mo = e.target.closest('[data-more]'); if (mo) { const f = $('#anFull' + mo.dataset.more); if (f) f.classList.toggle('hidden'); }
    });
    $('#anOn').onchange = (e) => { SET.on = e.target.checked; save('chess:anset', SET); think(); paintArrows(); };
    $('#anSetBtn').onclick = () => { paintSettings(); $('#anSet').classList.toggle('hidden'); };
    $('#anSet').addEventListener('change', (e) => { const k = e.target.dataset.s; if (!k) return; SET[k] = +e.target.value; save('chess:anset', SET); if (k === 'hash' && AB.live) { AB.live.kill(); AB.live = null; } think(); });
    $('#anComment').addEventListener('input', (e) => { AB.cur.comment = e.target.value.replace(/[{}]/g, ''); work(); });
    $('#anComment').addEventListener('change', () => paintMoves());
    $('#anPromote').onclick = () => { A.promote(AB.cur); AB.temp = null; work(); paintAll(); };
    $('#anMain').onclick = () => { A.makeMain(AB.cur); AB.temp = null; AB.sum = null; clearReview(); work(); paintAll(); };
    $('#anDel').onclick = () => { const wasMain = A.isMainline(AB.cur); const p = A.deleteFrom(AB.cur); if (p) { if (AB.temp && !AB.temp.parent.children.includes(AB.temp)) AB.temp = null; if (wasMain) { AB.sum = null; clearReview(); } go(p); work(); } };
    $('#anReview').onclick = () => { $('#anErr').textContent = ''; review(); };
    $('#anCancel').onclick = () => { if (AB.reviewing) { AB.reviewing.cancel = true; if (AB.rev) AB.rev.stop(); } };
    $('#anExplain').addEventListener('click', (e) => { if (e.target.id === 'anShowBest') showBest(); });
    $('#anGraph').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(), n = e.currentTarget._n || 1, i = Math.round(((e.clientX - r.left) / r.width) * (n - 1)); const ms = A.mainline(AB.tree.root); go(i ? ms[i - 1] : AB.tree.root); });
    el().querySelector('.anhdr').addEventListener('input', (e) => { const k = e.target.dataset.h; if (k) { AB.tree.headers[k] = e.target.value; work(); if (AB.sum) paintReview(); } });
    $('#anNew').onclick = () => { newTree(); AB.res.clear(); work(); paintAll(); think(); };
    $('#anSave').onclick = saveStudy;
    $('#anImport').onclick = () => { const t = $('#anPgn').value.trim(); $('#anErr').textContent = ''; if (!t) { $('#anErr').textContent = 'Paste a PGN first.'; return; } try { loadPGN(t); work(); paintAll(); think(); $('#anErr').textContent = 'Loaded.'; } catch (e) { $('#anErr').textContent = e.message; } };
    $('#anExport').onclick = () => { $('#anPgn').value = A.toPGN(AB.tree); $('#anPgn').select(); try { navigator.clipboard.writeText($('#anPgn').value).then(() => { $('#anErr').textContent = 'Copied to the clipboard.'; }, () => {}); } catch {} };
    $('#anDownload').onclick = () => { const b = new Blob([A.toPGN(AB.tree)], { type: 'application/x-chess-pgn' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'analysis.pgn'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
    $('#anSetFen').onclick = () => { $('#anErr').textContent = ''; try { const f = $('#anFen').value.trim(); A.fromFEN(f); newTree(f); work(); paintAll(); think(); } catch (e) { $('#anErr').textContent = e.message; } };
    $('#anSaved').addEventListener('click', (e) => {
      const l = e.target.closest('[data-load]'), u = e.target.closest('[data-unsave]'), list = load('chess:studies', []);
      if (l) { const s = list.find((x) => x.id === l.dataset.load); if (s) { loadPGN(s.pgn); AB.tree.sid = s.id; work(); paintAll(); think(); } }
      if (u) { save('chess:studies', list.filter((x) => x.id !== u.dataset.unsave)); paintSaved(); }
    });
    document.addEventListener('keydown', (e) => {
      if (view !== 'analysis' || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) return;
      const k = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last' }[e.key];
      if (k) { e.preventDefault(); nav(k); }
      if (e.key === 'Escape' && AB.sel != null) { AB.sel = null; paintBoard(); }
    });
    // pause and resume: tab hidden, or your live game in another tab
    const recheck = () => { if (view !== 'analysis') return; const was = AB.paused; paintPause(); if (was !== AB.paused) { if (AB.paused) { if (AB.live) AB.live.stop(); paintInfo(); paintArrows(); } else think(); } };
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('storage', (e) => { if (e.key === 'chess:playing') recheck(); });
    setInterval(recheck, 3000);
  }
})();
