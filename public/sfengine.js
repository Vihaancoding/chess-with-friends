// Stockfish as an alternative analysis engine (Stockfish 19 lite, single-threaded WebAssembly, in public/stockfish/;
// GPLv3, see public/stockfish/COPYING.txt). StockfishWorker looks like a Worker running bot.js and answers the same
// { type: 'analyze' } messages with the same fields, so the game review, move badges, evaluation bar and coach can
// use either engine. Scores are in centipawns from the side to move's point of view, and mates use bot.js's scale
// (100000 minus the moves to mate, in plies).
(function (root) {
  const MATE = 100000;
  const FILES = 'abcdefgh';
  const sqName = (i) => FILES[i & 7] + (8 - (i >> 3));
  const uciOf = (m) => sqName(m.from) + sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');

  function fen(st) {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let row = '', empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = st.board[r * 8 + c];
        if (!p) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        row += p[0] === 'w' ? p[1] : p[1].toLowerCase();
      }
      rows.push(row + (empty || ''));
    }
    const c = st.castle || {};
    const cas = (c.wK ? 'K' : '') + (c.wQ ? 'Q' : '') + (c.bK ? 'k' : '') + (c.bQ ? 'q' : '') || '-';
    return `${rows.join('/')} ${st.turn} ${cas} ${st.ep != null ? sqName(st.ep) : '-'} ${st.half || 0} ${st.full || 1}`;
  }
  const scoreOf = (kind, v) => (kind === 'mate' ? (v > 0 ? MATE - (2 * v - 1) : -(MATE + 2 * v)) : v);

  // ---------- a Worker running Stockfish ----------
  // Its 1.8 MB WebAssembly comes from the CDN when the page has one (self.CDN, see lib/cdn.js), passed after '#' (the
  // worker script itself must be same-origin). The CDN copy is checked once per page first (a HEAD request: it must be
  // there and be served as wasm), since a worker whose wasm fails to load just goes quiet; otherwise this server's copy.
  const SF_JS = '/stockfish/stockfish-19-lite-single.js', WASM = 'stockfish/stockfish-19-lite-single.wasm';
  let wasmAt = null;
  const wasmUrl = () => wasmAt || (wasmAt = fetch(root.CDN + WASM, { method: 'HEAD' })
    .then((r) => (r.ok && /wasm/.test(r.headers.get('content-type') || '') ? root.CDN + WASM : ''), () => ''));
  // With the wasm on the CDN, the worker's script comes from there too: a tiny same-origin worker made in the page (a
  // blob) loads it with importScripts, falling back to this server's copy. The wasm URL rides after '#' as before
  // (the script reads it from its own location). So this server sends no Stockfish files at all.
  let shim;
  const shimUrl = () => {
    if (shim !== undefined) return shim;
    try {
      const src = `try{importScripts(${JSON.stringify(root.CDN + SF_JS.slice(1))})}catch(e){importScripts(${JSON.stringify(location.origin + SF_JS)})}`;
      shim = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })) + '#' + encodeURIComponent(root.CDN + WASM);
    } catch { shim = ''; }
    return shim;
  };
  class SFWorker {
    constructor() {
      this.onmessage = null; this.onerror = null; this.w = null; this.q = []; this.dead = false;
      if (!root.CDN) this.start('');                                  // no CDN: started right away, as before
      else wasmUrl().then((u) => { if (!this.dead) this.start(u); });   // messages wait in this.q meanwhile
    }
    start(wasm) {
      const w = this.w = new Worker((wasm && shimUrl()) || SF_JS + (wasm ? '#' + encodeURIComponent(wasm) : ''));
      w.onmessage = (e) => { if (this.onmessage) this.onmessage(e); };
      w.onerror = (e) => { if (this.onerror) this.onerror(e); };
      for (const m of this.q) w.postMessage(m);
      this.q = null;
    }
    postMessage(m) { if (this.w) this.w.postMessage(m); else this.q.push(m); }
    terminate() { this.dead = true; if (this.w) this.w.terminate(); }
  }

  // ---------- one engine: a Worker running Stockfish, one search at a time ----------
  class Engine {
    constructor() {
      this.w = new SFWorker();
      this.wait = null; this.lines = null; this.busy = false;
      this.w.onmessage = (e) => this.line(String(e.data));
      this.w.onerror = (e) => { e.preventDefault(); this.dead = true; if (this.wait) { const w = this.wait; this.wait = null; w.reject(new Error('Stockfish stopped')); } };
      this.ready = this.until('uci', 'uciok').then(() => this.until('isready', 'readyok'));
    }
    until(cmd, word) { return new Promise((resolve, reject) => { this.wait = { word, resolve, reject }; this.w.postMessage(cmd); }); }
    line(s) {
      if (this.lines && s.startsWith('info ') && / pv /.test(s)) {
        const t = s.split(' '), at = (k) => t.indexOf(k);
        const sc = at('score'), pv = at('pv');
        if (sc < 0 || t[sc + 3] === 'lowerbound' || t[sc + 3] === 'upperbound') return;
        const k = at('multipv') >= 0 ? +t[at('multipv') + 1] : 1;
        this.lines[k] = { uci: t[pv + 1], s: scoreOf(t[sc + 1], +t[sc + 2]), depth: +t[at('depth') + 1] };
        return;
      }
      const w = this.wait;
      if (w && s.split(' ')[0] === w.word) { this.wait = null; w.resolve(s); }
    }
    // position: { fen, moves: [uci] }; returns [{ uci, s, depth }] best first
    // depth: stop at that depth (the same on every device), with ms as a cap; without it, search for ms
    async search(pos, ms, multipv, only, depth) {
      await this.ready;
      this.lines = [];
      this.w.postMessage('setoption name MultiPV value ' + multipv);
      this.w.postMessage(`position fen ${pos.fen}${pos.moves.length ? ' moves ' + pos.moves.join(' ') : ''}`);
      await this.until(`go ${depth ? `depth ${depth} ` : ''}movetime ${Math.max(20, Math.round(ms))}${only ? ' searchmoves ' + only.join(' ') : ''}`, 'bestmove');
      const out = this.lines.filter(Boolean); this.lines = null;
      return out;
    }
    // forget everything searched before (the hash): with a fixed depth, the same position then gets the same score on every
    // device and in any order (the game review and the move stats rely on this)
    async fresh() { await this.ready; this.w.postMessage('ucinewgame'); await this.until('isready', 'readyok'); }
    stop() { if (this.wait && this.wait.word === 'bestmove') this.w.postMessage('stop'); }
  }
  // Engines are kept and reused: callers end a StockfishWorker whenever a search is no longer wanted (the evaluation
  // bar does on every move), and starting Stockfish again each time would cost its start-up.
  const free = [];
  const take = () => { while (free.length) { const e = free.pop(); if (!e.dead) return e; } return new Engine(); };
  const give = (e) => { if (!e.dead && free.length < 2) free.push(e); else e.w.terminate(); };

  // ---------- the bot.js look-alike ----------
  class StockfishWorker {
    constructor() { this.onmessage = null; this.onerror = null; this.q = Promise.resolve(); this.dead = false; this.eng = null; }
    postMessage(d) {
      this.q = this.q.then(() => (this.dead ? null : this.run(d))).catch((err) => {
        if (this.dead) return;
        if (this.onerror) this.onerror({ message: err.message, preventDefault() {} });
      });
    }
    terminate() {
      if (this.dead) return;
      this.dead = true;
      const e = this.eng; this.eng = null;
      if (e) { e.stop(); this.q.then(() => give(e), () => give(e)); }
    }
    send(data) { if (!this.dead && this.onmessage) this.onmessage({ data }); }
    async run(d) {
      if (d.type !== 'analyze') throw new Error('Stockfish only analyzes positions here');
      this.eng = this.eng || take();
      const { id, states, hist, ms } = d;
      const order = d.order || Array.from({ length: hist.length + (d.skipFinal ? 0 : 1) }, (_, i) => i);
      const start = fen(states[0]), moves = hist.map(uciOf);
      if (d.mode === 'fair') { await this.fair(d, order, start, moves); return; }
      for (const i of order) {
        if (this.dead) return;
        this.send({ id, i, n: hist.length, ...(await this.position(states[i], { fen: start, moves: moves.slice(0, i) }, hist[i], ms, !!d.scores, d.depth, !!d.fresh)) });
      }
      this.send({ id, done: true });
    }
    // The fair-play analysis for the server (engine_job): per position the engine's top lines (MultiPV, as many as the
    // server's detector uses) and, when the played move is not among them, its own score from a search of that move alone.
    // A fresh hash before each search and a fixed depth, so a second browser re-checking a position gets the same answer.
    async fair(d, order, start, moves) {
      const { id, states, hist, ms } = d;
      for (const i of order) {
        if (this.dead) return;
        const legal = root.Chess.legalMoves(states[i]), n = Math.min(d.multipv || 3, legal.length), pos = { fen: start, moves: moves.slice(0, i) }, u = uciOf(hist[i]);
        await this.eng.fresh();
        const lines = (await this.eng.search(pos, ms, n, null, d.depth)).slice(0, n);
        if (this.dead) return;
        const l = lines.map((x) => [x.uci, x.s]);
        let p = null;
        if (!l.some((x) => x[0] === u)) { await this.eng.fresh(); const r = await this.eng.search(pos, ms, 1, [u], d.depth); p = r[0] ? r[0].s : l.length ? l[l.length - 1][1] : 0; }
        this.send({ id, i, l, p, legal: legal.length });
      }
      this.send({ id, done: true });
    }
    // one position, answered like bot.js: best move and score, the second best, the played move's score, every
    // move's score when asked (the coach)
    async position(st, pos, h, ms, all, depth, fresh) {
      const legal = root.Chess.legalMoves(st);
      if (!legal.length) return { best: null, bestScore: root.Chess.inCheck(st, st.turn) ? -MATE : 0, second: null, played: null, legal: 0, depth: 0, terminal: true };
      const byUci = new Map(legal.map((m) => [uciOf(m), m]));
      const plain = (m) => (m.promo ? { from: m.from, to: m.to, promo: m.promo } : { from: m.from, to: m.to });
      if (fresh) await this.eng.fresh();
      const lines = await this.eng.search(pos, ms, all ? legal.length : Math.min(2, legal.length), null, depth);
      if (this.dead || !lines.length) return { best: null, bestScore: 0, second: null, played: null, legal: legal.length, depth: 0, terminal: false };
      let played = null;
      if (h) {
        const u = uciOf(h), hit = lines.find((x) => x.uci === u);
        if (hit) played = hit.s;
        else if (byUci.has(u)) { const r = await this.eng.search(pos, ms / 2, 1, [u], depth); played = r[0] ? Math.min(r[0].s, lines[0].s) : null; }
      }
      const best = byUci.get(lines[0].uci) || legal[0];
      return {
        best: plain(best), bestScore: lines[0].s, second: lines[1] ? lines[1].s : null, played, legal: legal.length, depth: lines[0].depth, terminal: false,
        scores: all ? lines.filter((x) => byUci.has(x.uci)).map((x) => ({ ...plain(byUci.get(x.uci)), s: x.s, d: x.depth })) : undefined,
      };
    }
  }
  root.StockfishWorker = StockfishWorker;
  root.Stockfish = { fen, available: typeof WebAssembly === 'object' && typeof Worker === 'function', worker: () => new SFWorker() };
})(typeof self !== 'undefined' ? self : this);
