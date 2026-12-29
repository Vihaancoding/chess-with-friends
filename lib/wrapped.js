// Your year, wrapped (public/wrapped.js shows it): opens by itself the first time a player is on the home page in 2027, once.
// Pure: rows are the player's archive rows ("games:<name>"), recs the saved games ({ hist, mt, ck } by row id). Every
// number is counted from the moves the server recorded; nothing here is an estimate, and a stat without enough games
// behind it is left out (null), so its slide does not appear.
const YEAR = 2026, MIN_GAMES = 3, SQUARE_M = 0.057;                 // a square on a tournament board is 57 mm
const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 }, BACK = 'RNBQKBNR';
const NOT_PLAYED = ['ended by an admin', 'expired after a day', 'fair play forfeit'];

function zone(tz) { try { return new Intl.DateTimeFormat('en-US', { timeZone: String(tz || 'UTC').slice(0, 60) }).resolvedOptions().timeZone; } catch { return 'UTC'; } }
// the player's own calendar: { y, mo (1-12), d, h }
function clock(tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone(tz), year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });
  return (t) => { const p = {}; for (const x of f.formatToParts(t)) p[x.type] = +x.value; return { y: p.year, mo: p.month, d: p.day, h: p.hour }; };
}
const due = (tz, now = Date.now()) => clock(tz)(now).y === YEAR + 1;
const pick = (rows, tz) => { const at = clock(tz); return rows.filter((x) => x && x.at && at(x.at).y === YEAR && !NOT_PLAYED.includes(x.reason) && x.moves >= 2); };

// a piece by where it starts, the same for both colours: "N6" the kingside knight, "P4" the e-pawn
const role = (sq) => { const f = sq & 7, r = sq >> 3; return (r === 1 || r === 6 ? 'P' : BACK[f]) + f; };
const top = (m, min = 1) => { let k = null; for (const x of Object.keys(m)) if (m[x] >= min && (k === null || m[x] > m[k])) k = x; return k; };
const start = () => { const b = new Array(64).fill(null); for (let c = 0; c < 8; c++) { b[c] = 'b' + BACK[c]; b[8 + c] = 'bP'; b[48 + c] = 'wP'; b[56 + c] = 'w' + BACK[c]; } return b; };

// plays one saved game through and adds the player's side of it to the totals
function walk(T, row, g) {
  const me = row.color, hist = g.hist, mt = row.tc && Array.isArray(g.mt) && g.mt.length === hist.length ? g.mt : null, ck = Array.isArray(g.ck) && g.ck.length === hist.length ? g.ck : null;   // thinking time: games with a clock only
  const b = start(), id = b.map((p, i) => (p ? i : -1)), moved = new Set(), bal = [0];
  let bl = 0, dead = false, steps = 0;
  const go = (from, to) => { b[to] = b[from]; id[to] = id[from]; b[from] = null; id[from] = -1; moved.add(id[to]); };
  const far = (from, to) => Math.hypot((from >> 3) - (to >> 3), (from & 7) - (to & 7)) * SQUARE_M;
  T.walked++;
  for (let i = 0; i < hist.length; i++) {
    const { from, to, promo } = hist[i], p = b[from], mine = (i % 2 ? 'b' : 'w') === me;
    if (!p) return;                                                  // a damaged record: count what came before it
    const type = p[1], ep = type === 'P' && (from & 7) !== (to & 7) && !b[to] ? to + (p[0] === 'w' ? 8 : -8) : -1, castle = type === 'K' && Math.abs(from - to) === 2;
    const hit = ep >= 0 ? ep : to, won = b[hit];
    if (mine) {
      const r = role(id[from]), m = far(from, to), ms = mt ? mt[i] : 0;
      T.moves++; T.land[to]++; T.dist[type] += m;
      if (castle) T.castle[to > from ? 'K' : 'Q']++; else if (type === 'K') steps++;
      if (won) { T.kills[r] = (T.kills[r] || 0) + 1; T.took++; }
      if (ep >= 0) T.ep++;
      if (promo) { T.promo++; if (promo.toUpperCase() !== 'Q') T.under++; }
      if (mt) {
        T.timed++; T.think += ms; if (ms < 1000) T.quick++;
        if (!T.long || ms > T.long.ms) T.long = { ms, board: b.slice(), from, to, piece: p, took: won ? won[1] : null, no: (i >> 1) + 1, opp: row.opp, result: row.result, color: me };
      }
      if (ck && row.result === 'win' && (!T.shave || ck[i] < T.shave.ms)) T.shave = { ms: ck[i], opp: row.opp };
    } else if (won) {
      const r = role(id[hit]);
      if (!dead) { dead = true; T.first[r] = (T.first[r] || 0) + 1; T.firstN++; }
    }
    if (won) { bl += (mine ? 1 : -1) * VAL[won[1]]; b[hit] = null; id[hit] = -1; }
    go(from, to);
    if (castle) { const k = to > from; go(k ? to + 1 : to - 2, k ? to - 1 : to + 1); if (mine) T.dist.R += far(k ? to + 1 : to - 2, k ? to - 1 : to + 1); }
    if (promo) { b[to] = p[0] + promo.toUpperCase(); bl += (mine ? 1 : -1) * (VAL[promo.toUpperCase()] - 1); }
    bal.push(bl);
  }
  // how far behind in material, for real: a deficit counts only if it was still there two moves later (not halfway through a trade)
  let worst = 0; for (let i = 0; i + 2 < bal.length; i++) worst = Math.min(worst, Math.max(bal[i], bal[i + 1], bal[i + 2]));
  if (row.result === 'win' && worst <= -3) { T.backs++; if (!T.back || -worst > T.back.down) T.back = { down: -worst, opp: row.opp }; }
  if (!T.stroll || steps > T.stroll.steps) T.stroll = { steps, opp: row.opp, result: row.result };
  for (const s0 of (me === 'w' ? [56, 57, 58, 61, 62, 63] : [0, 1, 2, 5, 6, 7])) if (!moved.has(s0) && hist.length >= 30) T.home[role(s0)] = (T.home[role(s0)] || 0) + 1;   // a rook, knight or bishop that never moved in a real game
  if (hist.length >= 30) T.homeN++;
}

function build(all, recs, opts = {}) {
  const rows = pick(all, opts.tz).sort((a, b) => a.at - b.at), n = rows.length;
  if (n < MIN_GAMES) return null;
  const at = clock(opts.tz), T = { walked: 0, moves: 0, land: new Array(64).fill(0), dist: { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 }, kills: {}, took: 0, ep: 0, promo: 0, under: 0, castle: { K: 0, Q: 0 }, timed: 0, think: 0, quick: 0, first: {}, firstN: 0, home: {}, homeN: 0, backs: 0 };
  for (const r of rows) { const g = r.id && recs[r.id]; if (g && Array.isArray(g.hist) && g.hist.length) walk(T, r, g); }
  const res = { win: 0, draw: 0, loss: 0 }, hours = Array.from({ length: 24 }, () => ({ n: 0, p: 0 })), days = {}, opps = {};
  let night = 0, back = 0, backW = 0, losses = 0, quickWin = null;
  rows.forEach((r, i) => {
    const t = at(r.at), h = hours[t.h], o = opps[String(r.opp).toLowerCase()] || (opps[String(r.opp).toLowerCase()] = { name: r.opp, n: 0, ms: 0, w: 0, l: 0, d: 0 }), day = `${t.mo}-${t.d}`;
    res[r.result]++; h.n++; h.p += r.result === 'win' ? 1 : r.result === 'draw' ? 0.5 : 0; if (t.h < 5) night++; days[day] = (days[day] || 0) + 1;
    o.name = r.opp; o.n++; o.ms += r.tc ? r.dur || 0 : 0; o[r.result[0]]++;                // hours together: games with a clock only (one without can stay open all day)
    if (r.result === 'win' && r.reason === 'checkmate' && (!quickWin || r.moves < quickWin.plies)) quickWin = { plies: r.moves, opp: r.opp };
    const nx = rows[i + 1]; if (r.result === 'loss' && nx) { losses++; if (nx.at - (nx.dur || 0) - r.at < 10 * 60e3) { back++; if (nx.result === 'win') backW++; } }
  });
  const rate = (h) => h.p / h.n, busy = hours.map((h, i) => ({ h: i, n: h.n, rate: h.n ? Math.round(rate(h) * 100) : 0 })), sure = busy.filter((x) => x.n >= 4).sort((a, b) => b.rate - a.rate || b.n - a.n);
  const best = sure[0], bad = sure[sure.length - 1], peak = busy.reduce((a, x) => (x.n > a.n ? x : a));
  const list = Object.values(opps), pal = list.slice().sort((a, b) => b.ms - a.ms)[0], bigDay = top(days, 4);
  const fav = T.land.indexOf(Math.max(...T.land)), low = Math.min(...T.land), cold = T.land.map((x, i) => (x === low ? i : -1)).filter((i) => i >= 0);
  const metres = Object.values(T.dist).reduce((a, x) => a + x, 0), mvp = top(T.kills, 2), vic = top(T.first, 2), idle = T.homeN >= 3 ? top(T.home, 2) : null;
  const out = {
    year: YEAR, name: opts.name || '', games: n, res, players: list.length, moves: T.moves, more: all.length >= (opts.cap || Infinity),
    walk: T.moves ? { m: Math.round(metres), by: Object.fromEntries(Object.entries(T.dist).map(([k, v]) => [k, Math.round(v * 10) / 10])) } : null,
    square: T.moves >= 40 ? { land: T.land, fav, n: T.land[fav], cold: cold.length, coldSq: cold[0], coldN: low } : null,
    mvp: mvp ? { role: mvp, n: T.kills[mvp], of: T.took, idle: idle && idle !== mvp ? { role: idle, n: T.home[idle], of: T.homeN } : null } : null,
    first: vic ? { role: vic, n: T.first[vic], of: T.firstN, others: Object.entries(T.first).filter(([k]) => k !== vic).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([role, n]) => ({ role, n })) } : null,
    long: T.long && T.long.ms >= 15e3 ? { ...T.long, avg: Math.round(T.think / T.timed) } : null,
    think: T.timed ? { ms: T.think, quick: T.quick, of: T.timed } : null,
    pal: pal && pal.ms >= 10 * 60e3 && pal.n >= 2 ? pal : null,
    clock: n >= 8 ? { hours: busy, peak, best: best && bad && best.rate - bad.rate >= 15 ? best : null, bad: best && bad && best.rate - bad.rate >= 15 ? bad : null, night } : null,
    escape: T.back || (T.shave && T.shave.ms < 10e3) ? { back: T.back || null, backs: T.backs, shave: T.shave && T.shave.ms < 10e3 ? T.shave : null } : null,
    again: losses >= 4 && back >= 2 ? { n: back, of: losses, won: backW } : null,
    odd: { ep: T.ep, under: T.under, promo: T.promo, castleK: T.castle.K, castleQ: T.castle.Q, stroll: T.stroll && T.stroll.steps >= 8 ? T.stroll : null, quickWin, day: bigDay ? { mo: +bigDay.split('-')[0], d: +bigDay.split('-')[1], n: days[bigDay] } : null },
  };
  out.type = typeOf(out, T);
  return out;
}

// Who you are at the board: the habit furthest from what is normal, with its proof. HABIT = [a typical player, one in ten].
// Measured on 220 casual players (rated under 1600, up to 25 games each) of the Lichess archive of January 2013; sprinter,
// thinker and owl are our own guesses, as that archive has no clocks or time zones.
const HABIT = { escape: [0.18, 0.43], boomerang: [0.27, 0.67], peace: [0, 0.08], queen: [0.18, 0.24], knight: [0.17, 0.216], pawn: [0.25, 0.32], sprinter: [0.15, 0.4], thinker: [6, 14], owl: [0.04, 0.2] };
function typeOf(o, T) {
  const pc = (a, b) => (b ? a / b : 0), share = (t) => pc(Object.entries(T.kills).filter(([k]) => k[0] === t).reduce((a, x) => a + x[1], 0), T.took), P = (x) => Math.round(x * 100), out = [];
  const add = (key, x, why) => { const [mid, rare] = HABIT[key], s = (x - mid) / (rare - mid); if (s >= 0.8) out.push({ key, why, s }); };
  if (T.timed >= 40) { add('sprinter', pc(T.quick, T.timed), `${P(pc(T.quick, T.timed))}% of your moves took under a second`); add('thinker', T.think / T.timed / 1000, `${Math.round(T.think / T.timed / 1000)} seconds on an average move`); }
  if (T.backs >= 2 && o.res.win >= 5) add('escape', pc(T.backs, o.res.win), `${T.backs} of your ${o.res.win} wins came from a piece or more behind`);
  if (o.clock) add('owl', pc(o.clock.night, o.games), `${o.clock.night} games finished between midnight and 5am`);
  if (o.again) add('boomerang', pc(o.again.n, o.again.of), `back at the board within 10 minutes of ${o.again.n} losses out of ${o.again.of}`);
  if (o.games >= 8 && o.res.draw >= 2) add('peace', pc(o.res.draw, o.games), `${o.res.draw} draws in ${o.games} games`);
  if (T.took >= 60) for (const [key, t, n] of [['queen', 'Q', 'queen'], ['knight', 'N', 'knights'], ['pawn', 'P', 'pawns']]) add(key, share(t), `your ${n} made ${P(share(t))}% of your captures, and ${P(HABIT[key][0])}% is normal`);   // under 60 captures the shares are mostly luck
  out.sort((a, b) => b.s - a.s);
  return out[0] ? { key: out[0].key, why: out[0].why } : { key: 'all', why: 'no single habit ran your year' };
}
module.exports = { YEAR, MIN_GAMES, due, pick, build, role };
