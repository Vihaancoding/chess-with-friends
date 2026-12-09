// The move-stats rules, shared by the server (lib/damage.js, lib/movestats.js) and the game review in the browser, so the
// review's brilliant moves are the same ones the Hall of Fame and the move stats count.
// Input: rep = { n, plies: [{ color, from, to, promo }], states: [position before ply 1, …] } and ev[i] = the engine's score
// of the position after i plies, from White's side (centipawns; mates near ±MATE).
//   winPct(cp)              0-100 chance of winning for the side the score favours
//   brilliantSac(rep, ev, i) ply i gives up a piece on purpose (taken by something cheaper) and the mover is still better
//   moveStats(rep, ev)      { w: {n, brilliant, best, …, accSum}, b: {…}, list: [{ i, c, kind, loss }] }
//   verifyNext(rep, ev, ref) the positions to search again deeper (the worst mistake or blunder not checked yet), or null
//   evFixed(states)         ev with the positions that need no engine filled in (the start, and games already over)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./chess.js'));
  else root.MSRules = factory(root.Chess);
})(typeof self !== 'undefined' ? self : this, function (Chess) {
  const MATE = 100000, CP_CAP = 1500, DEPTH = 12, VERIFY_DEPTH = 16, VERIFY_MAX = 4;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamp(cp, -CP_CAP, CP_CAP))) - 1);
  const SAC_VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

  function brilliantSac(rep, ev, i) {
    const p = rep.plies[i - 1], st = rep.states && rep.states[i - 1], sg = p.color === 'w' ? 1 : -1;
    if (!st || ev[i - 1] == null || ev[i] == null) return false;
    const legal = Chess.legalMoves(st);
    if (legal.length <= 1) return false;
    const m = legal.find((x) => x.from === p.from && x.to === p.to && (x.promo || null) === (p.promo || null));
    if (!m) return false;
    const piece = st.board[m.from][1];
    if (piece === 'P' || piece === 'K') return false;
    const got = st.board[m.to] ? SAC_VAL[st.board[m.to][1]] : 0, after = Chess.apply(st, m);
    const takers = Chess.legalMoves(after).filter((x) => x.to === m.to).map((x) => SAC_VAL[after.board[x.from][1]]);
    if (!(takers.length > 0 && Math.min(...takers) < SAC_VAL[piece] && SAC_VAL[piece] - got >= 2)) return false;
    return winPct(sg * ev[i]) >= 50;
  }

  // Loss in win chance of 0.5 / 2 / 5 / 10 / 20 points; forced moves are not counted.
  const STAT_KEYS = ['n', 'brilliant', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder', 'accSum'];
  function moveStats(rep, ev) {
    const out = { w: {}, b: {}, list: [] };
    for (const c of ['w', 'b']) for (const k of STAT_KEYS) out[c][k] = 0;
    for (let i = 1; i <= rep.n; i++) {
      const p = rep.plies[i - 1], c = p.color, sg = c === 'w' ? 1 : -1, t = out[c];
      if (ev[i - 1] == null || ev[i] == null) continue;
      if (rep.states && rep.states[i - 1] && Chess.legalMoves(rep.states[i - 1]).length <= 1) continue;     // forced
      const wpB = winPct(sg * ev[i - 1]), wpA = winPct(sg * ev[i]), loss = Math.max(0, wpB - wpA);
      t.n++;
      t.accSum += clamp(103.1668 * Math.exp(-0.04354 * loss) - 3.1669, 0, 100);
      const kind = loss <= 2 && brilliantSac(rep, ev, i) ? 'brilliant' : loss < 0.5 ? 'best' : loss <= 2 ? 'excellent' : loss <= 5 ? 'good' : loss <= 10 ? 'inaccuracy' : loss <= 20 ? 'mistake' : 'blunder';
      t[kind]++;
      out.list.push({ i, c, kind, loss: Math.round(loss * 10) / 10 });
    }
    return out;
  }

  // a shallow search often misses the tactic that makes a "blunder" fine: the worst one not checked yet is searched again deeper
  function verifyNext(rep, ev, ref) {
    const bad = moveStats(rep, ev).list.filter((x) => (x.kind === 'mistake' || x.kind === 'blunder') && !(ref.includes(x.i - 1) && ref.includes(x.i))).sort((a, b) => b.loss - a.loss)[0];
    return bad ? [bad.i - 1, bad.i].filter((j) => !ref.includes(j)) : null;
  }

  function evFixed(states) {
    const ev = states.map(() => null);
    for (let i = 0; i < states.length; i++) {
      if (i === 0) { ev[i] = 20; continue; }
      const over = Chess.status(states[i]);
      if (over.over) ev[i] = over.reason === 'checkmate' ? (over.result === 'w' ? MATE : -MATE) : 0;
    }
    return ev;
  }

  return { MATE, CP_CAP, DEPTH, VERIFY_DEPTH, VERIFY_MAX, STAT_KEYS, winPct, brilliantSac, moveStats, verifyNext, evFixed };
});
