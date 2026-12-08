// Analysis board core (public/analysis.js): win chance, classification thresholds, the hanging-piece detector, SAN,
// FEN checks, the PGN round trip, and two reviews judged by the real Stockfish (the wasm build in public/stockfish/).
// Run: node scripts/test-analysis.js
const path = require('path');
const A = require('../public/analysis.js');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const near = (a, b, e = 0.05) => Math.abs(a - b) <= e;

// ---------- Stockfish, as the browser runs it, but in Node: positions by FEN, MultiPV with full lines ----------
let eng = null, lines = [], waiter = null;
function boot() {
  const realFetch = globalThis.fetch;
  if (realFetch) Object.defineProperty(globalThis, 'fetch', { get: () => realFetch, set: () => {}, configurable: true });
  eng = require(path.join(__dirname, '..', 'public', 'stockfish', 'stockfish-19-lite-single.js'))();
  eng.listener = (l) => { l = String(l); lines.push(l); if (waiter && waiter.re.test(l)) { const w = waiter; waiter = null; w.done(lines.slice()); } };
  return cmd('uci', /^uciok/).then(() => cmd('isready', /^readyok/));
}
const cmd = (c, re) => new Promise((done) => { lines = []; waiter = { re, done }; eng.processCommand(c); });
async function analyse(fen, depth = 14, multipv = 2) {
  eng.processCommand('setoption name MultiPV value ' + multipv);
  eng.processCommand('position fen ' + fen);
  const out = await cmd('go depth ' + depth, /^bestmove/);
  const by = {};
  for (const l of out) { const x = A.parseInfo(l); if (x) by[x.multipv] = { uci: x.pv[0], score: x.score, pv: x.pv, depth: x.depth }; }
  return { lines: Object.keys(by).sort((a, b) => a - b).map((k) => by[k]) };
}
async function review(tree) {
  const moves = A.mainline(tree.root), res = new Map();
  for (const st of [tree.root.st, ...moves.map((n) => n.st)]) { const f = A.toFEN(st); if (!res.has(f) && !require('../public/chess.js').status(st).over) res.set(f, await analyse(f)); }
  return A.reviewLine(moves, res, () => false);
}
const line = (fen, sans) => { const t = A.createTree(fen); let n = t.root; for (const s of sans) { const m = A.parseSan(n.st, s); if (!m) throw new Error('bad move ' + s); n = A.play(n, m); } return t; };

(async () => {
  console.log('win chance and accuracy');
  ok('winPct: 0 = 50%, +300 ≈ 75%, mate for = 100, mated = 0', A.winPct({ cp: 0 }) === 50 && near(A.winPct({ cp: 300 }), 75.12, 0.1) && A.winPct({ mate: 3 }) === 100 && A.winPct({ mate: -2 }) === 0);
  ok('winPct is symmetric: -300 ≈ 25%', near(A.winPct({ cp: -300 }), 24.88, 0.1));
  ok('accuracy: no loss ≈ 100, average loss 10 ≈ 63.6, clamped at 0', near(A.accuracy(0), 100, 0.01) && near(A.accuracy(10), 63.6, 0.2) && A.accuracy(500) === 0);
  ok('evals print like +1.20, −0.80, M3, −M2', A.fmtEval({ cp: 120 }) === '+1.20' && A.fmtEval({ cp: -80 }) === '−0.80' && A.fmtEval({ mate: 3 }) === 'M3' && A.fmtEval({ mate: -2 }) === '−M2');

  console.log('classification thresholds (made-up engine results)');
  const t0 = A.createTree(), st = t0.root.st, e4 = A.parseSan(st, 'e4'), d4 = A.parseSan(st, 'd4');
  const cls = (bestCp, playedCp, second = null, extra = {}) => A.classify({ st, m: e4, ply: 1, best: { uci: extra.bestUci || 'd2d4', score: { cp: bestCp }, pv: ['d2d4'] }, second: second == null ? null : { cp: second }, after: { score: { cp: -playedCp }, pv: [] }, book: false, prev: null, ...extra }).cls;
  ok('engine top move = Best', A.classify({ st, m: d4, ply: 1, best: { uci: 'd2d4', score: { cp: 30 }, pv: ['d2d4'] }, second: { cp: 25 }, after: { score: { cp: -30 }, pv: [] } }).cls === 'best');
  ok('loss < 0.5 = Best, < 2 = Excellent, < 5 = Good', cls(30, 29) === 'best' && cls(30, 15) === 'excellent' && cls(30, -10) === 'good');
  ok('loss 5–10 = Inaccuracy, 10–20 = Mistake, ≥ 20 = Blunder', cls(30, -50) === 'inaccuracy' && cls(30, -100) === 'mistake' && cls(30, -300) === 'blunder');
  ok('winning → losing is a Blunder even below 20', cls(500, -250) === 'blunder');
  ok('allowing a forced mate is a Blunder', A.classify({ st, m: e4, ply: 1, best: { uci: 'd2d4', score: { cp: 0 }, pv: ['d2d4'] }, second: null, after: { score: { mate: 2 }, pv: [] } }).cls === 'blunder');
  ok('only good move (second best loses ≥ 10) = Great', A.classify({ st, m: d4, ply: 1, best: { uci: 'd2d4', score: { cp: 0 }, pv: ['d2d4'] }, second: { cp: -200 }, after: { score: { cp: 0 }, pv: [] } }).cls === 'great');
  ok('Book in the opening when the position is known', A.classify({ st, m: e4, ply: 1, best: { uci: 'd2d4', score: { cp: 30 }, pv: [] }, second: null, after: { score: { cp: -25 }, pv: [] }, book: true }).cls === 'book');
  ok('Miss: after the opponent’s mistake, letting a ≥ 10 gain slip (not a blunder)', A.classify({ st, m: e4, ply: 1, best: { uci: 'd2d4', score: { cp: 300 }, pv: [] }, second: null, after: { score: { cp: -60 }, pv: [] }, prev: { cls: 'mistake', wpBefore: 50 } }).cls === 'miss');

  console.log('hanging pieces, forks, SAN, FEN');
  const hang = A.fromFEN('rnb1kbnr/pppp1ppp/8/4p1q1/4P3/3P4/PPP2PPP/RNBQKBNR w KQkq - 0 1');
  const after = A.next(hang, A.parseSan(hang, 'Bxg5'));
  ok('detector: a queen on g5 taken by a bishop is hanging', A.hanging(hang, 'b').some((h) => h.piece === 'Q' && A.sqName(h.sq) === 'g5'), A.hanging(hang, 'b'));
  ok('detector: nothing hangs once it is gone', A.hanging(after, 'w').length === 0, A.hanging(after, 'w'));
  const fk = A.fromFEN('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1'), fm = A.parseSan(fk, 'Nc7+'), fkA = A.next(fk, fm);
  ok('fork: Nc7+ hits king and rook', (() => { const f = A.fork(fkA, fm.to); return f && f.targets.includes('K') && f.targets.includes('R'); })());
  const two = A.fromFEN('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1'), one = A.fromFEN('4k3/8/8/8/8/8/8/1N2K1N1 w - - 0 1');
  ok('SAN tells two knights apart (Nbd2 / Nfd2), and reads an over-specified Ngf3 as Nf3', A.san(two, A.parseSan(two, 'Nbd2')) === 'Nbd2' && A.san(two, A.parseSan(two, 'Nfd2')) === 'Nfd2' && A.san(one, A.parseSan(one, 'Ngf3')) === 'Nf3' && A.parseSan(two, 'Nd2') === null);
  const promo = A.fromFEN('8/4P1k1/8/8/8/8/8/4K3 w - - 0 1');
  ok('SAN promotions: e8=Q, also read as e8Q', A.san(promo, A.parseSan(promo, 'e8Q')) === 'e8=Q');
  ok('FEN: round trip of the start position', A.toFEN(A.fromFEN(A.START_FEN)) === A.START_FEN);
  const bad = (f) => { try { A.fromFEN(f); return false; } catch { return true; } };
  ok('FEN: bad input is refused (no king, pawn on rank 8, garbage)', bad('8/8/8/8/8/8/8/8 w - - 0 1') && bad('P3k3/8/8/8/8/8/8/4K3 w - - 0 1') && bad('hello'));

  console.log('PGN round trip');
  const game = line(null, ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5', 'Nb3', 'Be6', 'f3', 'Be7', 'Qd2', 'O-O', 'O-O-O', 'Nbd7',
    'g4', 'b5', 'g5', 'b4', 'Ne2', 'Ne8', 'f4', 'a5', 'f5', 'a4', 'Nbd4', 'exd4', 'Nxd4', 'b3', 'Kb1', 'bxc2+', 'Nxc2', 'Bb3', 'axb3', 'axb3']);
  const ml = A.mainline(game.root);
  let v = A.play(ml[9], A.parseSan(ml[9].st, 'Be2')); v = A.play(v, A.parseSan(v.st, 'e5')); v.comment = 'the quiet line';
  ml[0].comment = 'Best by test'; ml[1].nags.push(5); ml[7].cls = 'best'; ml[11].nags.push(1); game.headers.White = 'Ann "the rook"'; game.headers.Black = 'Bob'; game.headers.Result = '1/2-1/2';
  const pgn = A.toPGN(game), back = A.parsePGN(pgn);
  ok('a 20-move game with a variation, comments, NAGs and a label exports and re-imports identically', A.toPGN(back) === pgn && A.mainline(back.root).length === 40, pgn);
  ok('…and the variation, comment and label survive', (() => { const m = A.mainline(back.root); return m[9].children.length === 2 && m[9].children[1].children[0].comment === 'the quiet line' && m[7].cls === 'best' && m[0].comment === 'Best by test' && back.headers.White === 'Ann "the rook"'; })());
  const sym = A.parsePGN('1. e4!? e5?! 2. Qh5?? Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
  ok('PGN: !? ?! ?? suffixes become NAGs; a game from a FEN keeps its start', A.mainline(sym.root)[0].nags[0] === 5 && A.mainline(sym.root)[2].nags[0] === 4 && A.mainline(A.parsePGN(A.toPGN(line('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1', ['Kd7', 'e4']))).root).length === 2);
  ok('PGN: an illegal move is reported', (() => { try { A.parsePGN('1. e4 e5 2. Ke3 Nc6'); return false; } catch (e) { return /Illegal move/.test(e.message); } })());
  ok('tree: playing an existing move reuses it; a new one makes a variation; promote and delete', (() => {
    const t = line(null, ['e4', 'e5']), r = t.root, e4n = r.children[0];
    const same = A.play(r, A.parseSan(r.st, 'e4')), alt = A.play(r, A.parseSan(r.st, 'd4'));
    const p1 = same === e4n && r.children.length === 2 && r.children[1] === alt;
    A.promote(alt); const p2 = r.children[0] === alt;
    A.deleteFrom(alt); return p1 && p2 && r.children.length === 1 && r.children[0] === e4n;
  })());

  console.log('reviews by Stockfish');
  await boot();
  const hung = line(null, ['e4', 'e5', 'Qh5', 'Nc6', 'Qxf7+', 'Kxf7']);
  await review(hung);
  const q = A.mainline(hung.root)[4];
  ok('a hung queen (3. Qxf7+??) is a Blunder', q.cls === 'blunder', { cls: q.cls, expl: q.expl });
  ok('…and the explanation names the hanging queen', /queen on f7/.test(q.expl) && /Kxf7/.test(q.expl) && /Eval: .+ → .+\. Best was /.test(q.expl), q.expl);
  console.log('     ' + q.expl);
  const sac = line('5r1k/4Nppp/8/8/8/3QR3/5PP1/6K1 w - - 0 1', ['Qxh7+', 'Kxh7', 'Rh3#']);
  await review(sac);
  const s1 = A.mainline(sac.root)[0];
  ok('a sound queen sacrifice that forces mate (Qxh7+!!) is Brilliant', s1.cls === 'brilliant', { cls: s1.cls, expl: s1.expl });
  ok('…explained: names the queen and shows the line', /gives up the queen/.test(s1.expl) && /Kxh7/.test(s1.expl), s1.expl);
  console.log('     ' + s1.expl);
  const sum = await review(line(null, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5', 'Nxf7', 'Qxg2', 'Rf1', 'Qxe4+', 'Be2', 'Nf3#']));
  ok('summary: accuracy for each side and counts per label', sum.w.accuracy != null && sum.b.accuracy != null && Object.values(sum.w.counts).reduce((a, b) => a + b, 0) === 7, sum);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
