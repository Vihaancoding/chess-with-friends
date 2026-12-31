// The short reels of public/beats.js: every trap and example is played out on a real board, and what the reel says about it has to be true;
// the moves of the elo reel (lib/elobank.js) are what their labels say. No browser. Run: node scripts/test-beats.js
const Chess = require('../public/chess.js'), PZ = require('../lib/puzzles.js'); let passed = 0, failed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, '\n      got:', JSON.stringify(got)); } };
global.self = { Clips: {} }; global.Chess = Chess; require('../public/beats.js'); const B = self.Beats, mate = (at) => Chess.status(at.st).reason === 'checkmate';
(async () => {
  const free = (at) => !Chess.legalMoves(at.st).some((m) => m.to === at.last.to);
  for (const [i, T] of B.TRAPS.entries()) {
    const s = B.script({ kind: 'send', turn: i + 1 }), end = s.beats[s.beats.length - 1], u = T.line.split(' '), said = (/(?:in|move) (\d+)/.exec(T.end) || [])[1], secs = s.beats.reduce((a, b) => a + b.d, 0) + 2.6, ask = s.beats.find((b) => b.pick);
    const bad = ask.pick.find((p) => p[1] === u[T.ask]), safe = ask.pick.find((p) => p[1] === T.safe);
    ok(`${T.name}: legal, and it ends as it says`, /checkmate/.test(T.end) === mate(end.at) && end.at.st.turn !== T.by && (!said || +said === Math.ceil(u.length / 2)) && secs < 17, { mate: mate(end.at), secs });
    ok(`${T.name}: the friend chooses, both moves are legal, and the letters are told right`, ask.at.st.turn !== T.by && bad && safe && bad[0] !== safe[0] && !!Chess.findUci(ask.at.st, T.safe) && s.end.startsWith(safe[0]) && s.beats.some((b) => b.say === `picked ${bad[0]}? uh oh`), ask.pick);
  }
  const by = {}; B.ASKS.forEach((A, i) => { by[A.elo || A.q.split(' ')[0]] = B.script({ kind: 'ask', turn: i + 1 }).beats.slice(2).map((b) => b.at); });
  const elos = B.ASKS.map((A) => A.elo).filter(Boolean); ok(`a question for every elo from 300 to 1500 (${elos.length}), none twice`, [...elos].sort((a, b) => a - b).join() === Array.from({ length: 13 }, (_, i) => 300 + i * 100).join(), elos);
  ok('the one to move is the one it talks to', B.ASKS.every((A, i) => B.script({ kind: 'ask', turn: i + 1 }).beats[1].at.st.turn === A.by));
  ok('300 and the two others: mates where it says so', mate(by[300][1]) && mate(by.is[2]) && Chess.legalMoves(by.is[0].st).length === 1 && mate(by.fast[1]) && mate(by.fast[3]));
  ok('400 and 500: the bishop is free; the queen is lost for nothing and the other move saves it', free(by[400][3]) && free(by[500][1]) && !Chess.legalMoves(by[500][3].st).some((m) => by[500][3].st.board[m.to] === 'bQ'));
  ok('800 and 900: a check that also hits the knight; a check that also hits the queen', [[by[800][2], 'bN'], [by[900][1], 'bQ']].every(([at, x]) => { const s = at.st, o = { ...s, turn: 'w' }; return Chess.status(s).check && Chess.pseudoMoves(o).some((m) => m.from === at.last.to && s.board[m.to] === x); }));
  ok('1000: one move out of the check, giving up the queen', Chess.legalMoves(by[1000][3].st).length === 1);
  ok('1200: a stalemate', Chess.status(by[1200][4].st).reason === 'stalemate', Chess.status(by[1200][4].st));
  ok('1400 and 1500: the queen is gone; the queen cannot get away', !by[1400][3].st.board.includes('bQ') && !Chess.legalMoves(by[1500][3].st).some((m) => by[1500][3].st.board[m.from] === 'bQ' && !Chess.legalMoves(Chess.apply(by[1500][3].st, m)).some((r) => r.to === m.to)));
  await PZ.ready(); const bank = require('../lib/elobank'), bad = [];
  for (const [id, m1, takes, m2] of bank) {
    const r = PZ.load().byId.get(id), st = r && PZ.stateAfter(r, 1), go = (s, u) => Chess.apply(s, Chess.findUci(s, u)); if (!r) { bad.push([id, 'no such puzzle']); continue; }
    const a = go(st, m1), t = go(a, takes), queens = (x) => x.board.filter((q) => q === st.turn + 'Q').length;
    if (queens(t) !== queens(a) - 1 || Chess.legalMoves(t).some((m) => m.to === Chess.findUci(a, takes).to) || [m1, m2].includes(r.mv[1]) || m1 === m2 || Chess.legalMoves(go(st, m2)).some((m) => Chess.status(Chess.apply(go(st, m2), m)).reason === 'checkmate')) bad.push([id, m1, takes, m2]);
    B.script({ kind: 'elo', puzzle: { ...PZ.present(r), win: { u: r.mv[1], san: 'x' } }, elo: { bad: m1, takes, safe: m2 } });
  }
  ok(`elo: the 400 loses the queen for nothing, the 1000 is not mated, neither is the solution (${bank.length} positions)`, !bad.length && bank.length > 60 && new Set(bank.map((x) => x[0])).size === bank.length, bad.slice(0, 3));
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
