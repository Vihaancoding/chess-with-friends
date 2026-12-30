// Engine work done in players' browsers instead of on the server (LITE hosts run no engine): the fair-play analysis of a finished
// game and the Damage Report's evaluations. Pure functions: what a game needs, checking what a browser sent, comparing a second
// browser's re-check, and turning accepted results into exactly the data the server's own engine would have produced.
// lib/app.js keeps the queue, the leases and the strikes (engine_job / engine_submit). Nothing here trusts the browser:
// every index, move and score is checked against the game the server replays itself.
const Chess = require('../public/chess.js');
const Sf = require('./sfserver');                    // only rowOf and the settings: no engine is started by this module
const Fair = require('./fairplay');

const FAIR_DEPTH = Sf.ANALYSIS_DEPTH, FAIR_MULTIPV = Sf.MULTIPV;   // the same search the server's detector uses (depth 12, 3 lines)
const DMG_DEPTH = require('./damageeng').DEPTH;                     // the Damage Report's engine depth (public/engine.js)
const MAX_POS = 400;                                                // no game needs more positions than this in one submission
const CP_MAX = 30000, MATE = 100000, MATE_MIN = MATE - 1000;        // Stockfish centipawns stay well under 30000; mates use 100000 - plies
const TOL = 30, TOL_REL = 0.05, CLAMP = 1500;                      // re-check tolerance: 30 cp plus 5% (both sides searched the same way)
const uciOf = Sf.uciOf;

// the positions of a game: states[i] before move i, legal moves there, the played move (null after the last move)
function walk(hist) {
  const out = []; let st = Chess.initial();
  for (let i = 0; i <= hist.length; i++) {
    const legal = Chess.legalMoves(st), h = hist[i];
    const m = h ? legal.find((x) => x.from === h.from && x.to === h.to && (x.promo || null) === (h.promo || null)) : null;
    out.push({ st, legal, m });
    if (!h || !m) break;                                            // a bad record: what came before still counts (as the server does)
    st = Chess.apply(st, m);
  }
  return out;
}
// fair play: every position from the 10th ply on, both sides, with more than one legal move (as lib/sfserver.js analyseGame)
function fairNeed(hist) {
  const W = walk(hist), need = [];
  for (let i = Fair.SKIP_PLIES; i < W.length; i++) if (W[i].m && W[i].legal.length > 1) need.push(i);
  return { W, need };
}
// the Damage Report: every position of the game, final one included, except where the game is over (the server knows those)
function dmgNeed(hist) {
  const W = walk(hist), need = [];
  if (W.length !== hist.length + 1) return { W, need: null };     // the Damage Report needs a readable game
  for (let i = 0; i < W.length; i++) if (W[i].legal.length) need.push(i);
  return { W, need };
}
const needOf = (kind, hist) => (kind === 'fair' ? fairNeed(hist) : dmgNeed(hist));

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const scoreOk = (s) => Number.isInteger(s) && (Math.abs(s) <= CP_MAX || (Math.abs(s) >= MATE_MIN && Math.abs(s) <= MATE));
// a browser score (side to move, mates as 100000 - plies like public/sfengine.js) on the server engine's scale (mates as 10000 - moves)
const toCp = (s) => { if (Math.abs(s) < MATE_MIN) return s; const plies = MATE - Math.abs(s); return s > 0 ? 10000 - Math.round((plies + 1) / 2) : -(10000 - Math.round(plies / 2)); };
const bad = (why) => { const e = new Error(why); e.bad = true; throw e; };

// Check one submission against the positions asked for. Returns { [i]: entry } (normalised) or throws an error with .bad.
// fair entry: { i, l: [[uci, s], ...] (the engine's top lines, as many as min(3, legal moves)), p: the played move's score when it is not among them }
// dmg entry:  { i, s (side to move), b: best move (uci) }
function validate(kind, plan, res, want) {
  if (!Array.isArray(res) || !res.length) bad('nothing sent');
  if (res.length > Math.min(MAX_POS, want.length)) bad('too many positions');
  const allow = new Set(want), out = {};
  for (const x of res) {
    if (!x || typeof x !== 'object') bad('not a position');
    const i = x.i;
    if (!Number.isInteger(i) || !allow.has(i)) bad('a position that was not asked for');
    if (out[i]) bad('the same position twice');
    const P = plan.W[i], legal = new Set(P.legal.map(uciOf));
    if (kind === 'fair') {
      const l = x.l, n = Math.min(FAIR_MULTIPV, P.legal.length);
      if (!Array.isArray(l) || l.length !== n) bad('wrong number of lines');
      const seen = new Set(), lines = [];
      for (const y of l) {
        if (!Array.isArray(y) || y.length !== 2 || typeof y[0] !== 'string' || !legal.has(y[0]) || seen.has(y[0]) || !scoreOk(y[1])) bad('a bad line');
        seen.add(y[0]); lines.push([y[0], y[1]]);
      }
      lines.sort((a, b) => b[1] - a[1]);                             // Stockfish lists its lines best first; keep that order whatever arrived
      const played = uciOf(P.m), hit = lines.find((y) => y[0] === played);
      if (!hit && !scoreOk(x.p)) bad('the played move needs a score');
      out[i] = { i, l: lines, p: hit ? hit[1] : x.p };
    } else {
      if (!scoreOk(x.s) || typeof x.b !== 'string' || !legal.has(x.b)) bad('a bad evaluation');
      out[i] = { i, s: x.s, b: x.b };
    }
  }
  return out;
}

// the positions a second browser re-checks: a random sample (rnd(n) -> 0..n-1)
function sample(need, rnd) {
  const k = Math.min(need.length, Math.max(4, Math.min(10, Math.ceil(need.length * 0.15)))), pool = need.slice(), out = [];
  while (out.length < k) out.push(pool.splice(rnd(pool.length), 1)[0]);
  return out.sort((a, b) => a - b);
}
const clamp = (s) => Math.max(-CLAMP, Math.min(CLAMP, Math.abs(s) >= MATE_MIN ? Math.sign(s) * CLAMP : s));
const near = (a, b) => { const x = clamp(a), y = clamp(b); return Math.abs(x - y) <= TOL + TOL_REL * Math.max(Math.abs(x), Math.abs(y)); };
// do the first browser's results and the re-check agree? Returns the positions that disagree (empty = agreed).
function disagree(kind, first, check) {
  const out = [];
  for (const k of Object.keys(check)) {
    const a = first[k], b = check[k];
    if (!a) { out.push(+k); continue; }
    const ok = kind === 'fair' ? near(a.l[0][1], b.l[0][1]) && near(a.p, b.p) : near(a.s, b.s);
    if (!ok) out.push(+k);
  }
  return out;
}

// accepted fair-play results -> the detector's rows, exactly as lib/sfserver.js analyseGame builds them (mt: move times)
function fairRows(plan, part, mt) {
  const rows = [];
  for (const i of plan.need) {
    const e = part[i]; if (!e) continue;
    const P = plan.W[i], lines = e.l.map(([move, s]) => ({ move, cp: toCp(s) })), played = uciOf(P.m), idx = lines.findIndex((y) => y.move === played);
    const row = Sf.rowOf(P.st, P.legal, P.m, i, { lines, rank: idx + 1, playedCp: idx >= 0 ? lines[idx].cp : toCp(e.p) }, FAIR_DEPTH);
    rows.push({ ...row, t: mt && mt[i] > 0 ? mt[i] : null });
  }
  return rows;
}
// accepted Damage Report results -> { ev (White's side), best } for every position, as lib/damageeng.js analyseSlice gives them
function dmgEval(plan, part) {
  const ev = [], best = [];
  for (let i = 0; i < plan.W.length; i++) {
    const P = plan.W[i], side = P.st.turn === 'w' ? 1 : -1;
    if (!P.legal.length) { ev.push((Chess.inCheck(P.st, P.st.turn) ? -MATE : 0) * side); best.push(''); continue; }
    const e = part[i]; ev.push(e.s * side); best.push(e.b);
  }
  return { ev, best };
}

module.exports = { clamp, needOf, fairNeed, dmgNeed, validate, sample, disagree, fairRows, dmgEval, toCp, FAIR_DEPTH, FAIR_MULTIPV, DMG_DEPTH, MAX_POS, TOL };
