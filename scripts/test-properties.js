// Property-based tests: rules that must hold for every position, game and PGN, checked on thousands of random ones.
// Move names, legal moves, FEN, time running out, PGN saving and loading, and the clocks of real games through the server.
// Run: node scripts/test-properties.js [seed]   (~20 s; a failure prints the seed and the case, so it can be run again)
process.env.PORT = String(4980 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const Chess = require('../public/chess.js'), A = require('../public/analysis.js');
const SEED = +(process.argv[2] || Math.floor(Math.random() * 1e9)), PORT = process.env.PORT;
let s0 = SEED;
const rnd = () => { s0 = (s0 + 0x6D2B79F5) | 0; let t = Math.imul(s0 ^ (s0 >>> 15), 1 | s0); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (n) => Math.floor(rnd() * n), pick = (a) => a[int(a.length)], chance = (p) => rnd() < p;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
// prop: run a check n times; the check returns nothing when all is well, or what went wrong
async function prop(name, n, check) {
  for (let i = 0; i < n; i++) {
    let bad; try { bad = await check(i); } catch (e) { bad = e.stack || String(e); }
    if (bad) { failed++; console.log(`  ✗ ${name}\n      case ${i + 1} of ${n}, seed ${SEED}:`, typeof bad === 'string' ? bad : JSON.stringify(bad)); return; }
  }
  console.log(`  ✓ ${name} (${n} cases)`);
}
const other = (c) => (c === 'w' ? 'b' : 'w');
// a position from a random game, or random pieces on the board (many of a kind, so names have to tell them apart)
function fromGame() { let st = A.fromFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'); for (let k = int(120); k > 0; k--) { const ms = Chess.legalMoves(st); if (!ms.length) break; const nx = Chess.apply(st, pick(ms)); if (Chess.status(nx).over) break; st = nx; } return st; }
function scattered() {
  for (;;) {
    const b = Array(64).fill(null), put = (p) => { let q; do q = int(64); while (b[q] || (p[1] === 'P' && (q < 8 || q > 55))); b[q] = p; };
    put('wK'); put('bK'); const kind = pick('QRBN'); for (let k = 2 + int(5); k > 0; k--) put(pick('wb') + (chance(0.7) ? kind : pick('QRBNP')));
    const st = { ...A.fromFEN('k7/8/8/8/8/8/8/K7 w - - 0 1'), board: b, turn: pick('wb') };
    if (!Chess.inCheck(st, other(st.turn))) return st;
  }
}
const position = () => (chance(0.5) ? fromGame() : scattered());

(async () => {
  console.log(`seed ${SEED}`);
  await prop('every legal move has its own name, and the name reads back as that move', 1500, () => {
    const st = position(), seen = new Map();
    for (const m of Chess.legalMoves(st)) {
      const n = Chess.notate(st, m), was = seen.get(n); if (was) return { fen: A.toFEN(st), name: n, moves: [was, A.uciOf(m)] };
      seen.set(n, A.uciOf(m)); const back = A.parseSan(st, n); if (!back || A.uciOf(back) !== A.uciOf(m)) return { fen: A.toFEN(st), name: n, move: A.uciOf(m), back: back && A.uciOf(back) };
    }
  });
  await prop('a name says no more than it has to', 1500, () => {
    const st = position(), ms = Chess.legalMoves(st);
    for (const m of ms) {
      const p = st.board[m.from][1]; if (p === 'P' || m.castle) continue;
      const rivals = ms.filter((x) => x.to === m.to && x.from !== m.from && st.board[x.from][1] === p), extra = Chess.notate(st, m).replace(/[+#x]/g, '').length - 3;
      const need = !rivals.length ? 0 : rivals.some((x) => (x.from & 7) === (m.from & 7)) && rivals.some((x) => (x.from >> 3) === (m.from >> 3)) ? 2 : 1;
      if (extra !== need) return { fen: A.toFEN(st), name: Chess.notate(st, m), need };
    }
  });
  await prop('no legal move leaves your own king in check, or takes a king', 1500, () => {
    const st = position();
    for (const m of Chess.legalMoves(st)) { const nx = Chess.apply(st, m); if (Chess.inCheck(nx, st.turn) || nx.board.filter((p) => p && p[1] === 'K').length !== 2) return { fen: A.toFEN(st), move: A.uciOf(m) }; }
  });
  await prop('a position survives being written as FEN and read back', 1500, () => {
    const st = position(), f = A.toFEN(st), g = A.toFEN(A.fromFEN(f)); if (f !== g) return [f, g];
  });
  await prop('time out: a draw exactly when the other side has only a king', 1500, () => {
    const st = position(), loser = pick('wb'), left = A.toFEN(st).split(' ')[0].replace(/[\d/]/g, '').split('').filter((c) => (c === c.toUpperCase()) === (loser === 'b'));
    const r = Chess.flagged(st, loser), want = left.length === 1 ? 'draw' : other(loser); if (r.result !== want) return { fen: A.toFEN(st), loser, got: r, want };
  });

  // a game tree with side lines, notes, labels, symbols and other programs' commands
  const WORDS = ['good', 'the point', '50% sure', 'wins (at least) a pawn', 'e4 is weak', '1-0?', '$5 bet', '; hm', 'a "quote"', 'x'.repeat(90), '[note]'];
  const CMDS = ['[%clk 0:05:00]', '[%eval 0.31]', '[%eval #-3]', '[%csl Gd4,Re5]', '[%cal Gd1h5]', '[%emt 0:00:02]'];
  const dress = (n) => { if (chance(0.25)) n.comment = pick(WORDS); if (chance(0.2)) n.cmds = [pick(CMDS), pick(CMDS)].slice(int(2)).join(' '); if (n.parent && chance(0.15)) n.cls = pick(['best', 'blunder', 'book']); if (n.parent && chance(0.15)) n.nags.push(1 + int(6)); };
  const tree = () => { const t = A.createTree(chance(0.4) ? A.toFEN(position()) : null); t.headers.White = pick(['Ann', 'O"Neil', 'Back\\slash', '']); let all = [t.root]; dress(t.root);
    for (let k = int(60); k > 0; k--) { const n = chance(0.75) ? all[all.length - 1] : pick(all), ms = Chess.legalMoves(n.st); if (!ms.length) continue; const had = n.children.length, c = A.play(n, pick(ms)); if (n.children.length > had) { dress(c); all.push(c); } } return t; };
  const flat = (n) => [n.uci, (n.comment || '').trim(), n.cmds || '', n.cls || '', n.nags.join(), n.children.map(flat)];
  await prop('a game with side lines and notes is the same after saving and loading its PGN', 800, () => {
    const t = tree(), p = A.toPGN(t), b = A.parsePGN(p); if (JSON.stringify(flat(t.root)) !== JSON.stringify(flat(b.root))) return p;
    if (b.headers.White !== t.headers.White) return [t.headers.White, b.headers.White]; if (A.toPGN(b) !== p) return { p, again: A.toPGN(b) };
  });

  // ----- real games through the server: random moves, pauses, waits and endings -----
  const log = console.log; console.log = () => {}; require('../server.js'); await sleep(300); console.log = log;
  const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
  const P = {}; for (const [c, n] of [['w', 'ann'], ['b', 'bob']]) { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); P[c] = { name: r.name, token: r.token }; }
  await prop('clocks: only the side to move loses time, none is lost in a pause or after the end', 12, async () => {
    const inc = pick([0, 2]), g = await api('create', { color: 'w', tc: { base: 300, inc } }, P.w), code = g.code, did = []; await api('join', { code }, P.b);
    const look = () => api('room', { code }, P.w); let s = await look(), t = Date.now(), st = Chess.initial();
    const paused = () => s.paused;
    for (let k = 0; k < 14 && !s.status.over; k++) {
      const op = k < 4 ? 'move' : pick(['move', 'move', 'move', 'wait', 'pause', 'ask', 'end']), turn = st.turn; let added = 0; did.push(op);
      if (op === 'move' && !paused()) { const m = pick(Chess.legalMoves(st)), r = await api('move', { code, from: m.from, to: m.to, promo: m.promo }, P[turn]); if (!r.ok) return { did, error: r.error }; if (did.filter((x) => x === 'move').length > 2) added = inc * 1000; st = Chess.apply(st, m); }
      else if (op === 'wait' || op === 'move') await sleep(60 + int(120));
      else if (op === 'pause') { if (paused()) { await api('unpause', { code }, P.w); await api('unpause', { code }, P.b); } else { await api('pause_request', { code }, P.w); await api('pause_respond', { code, accept: true }, P.b); } }
      else if (op === 'ask') { const c = pick('wb'); if (!paused()) { await api('pause_request', { code }, P[c]); await api('pause_respond', { code, cancel: true }, P[c]); } }
      else if (op === 'end' && !paused()) await api('resign', { code }, P[pick('wb')]);
      const b = s, tb = t; s = await look(); t = Date.now(); const wall = t - tb + 40;
      if (op === 'ask' && s.pauseReq) return { did, why: 'a cancelled pause request is still there' };
      for (const c of ['w', 'b']) {
        const used = b.clock[c] + (c === turn ? added : 0) - s.clock[c];                 // what this side was charged
        if (s.clock[c] < 0 || used < -40 || used > wall) return { did, inc, c, used, wall, before: b.clock, after: s.clock };
        if (b.paused && s.paused && Math.abs(used) > 5) return { did, c, used, why: 'time ran in a pause' };
        if (op !== 'move' && c !== turn && used > 5) return { did, c, used, why: 'the waiting side lost time' };
      }
    }
    if (!s.status.over) { if (s.paused) { await api('unpause', { code }, P.w); await api('unpause', { code }, P.b); } await api('resign', { code }, P.w); s = await look(); }
    await sleep(150); const z = await look(); if (!z.status.over || z.clock.w !== s.clock.w || z.clock.b !== s.clock.b) return { did, why: 'a clock moved after the end', s: s.clock, z: z.clock };
  });
  console.log(failed ? `\n${failed} failed (seed ${SEED})` : '\nall held'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(1); });
