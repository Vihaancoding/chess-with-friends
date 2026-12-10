// WORLD CHAMPIONSHIP: one title per server, contested every two weeks. Pure functions on the state document ("wc");
// lib/app.js stores it (compare-and-swap), creates the qualifier tournament and the match room, and announces.
//
//  - A cycle starts every CYCLE (counted from the last cycle's start; never sooner than a day after the last one ended).
//  - Qualifier: the Candidates, an ordinary knockout tournament (best-of-3 fixtures) that opens for sign-ups for SIGNUP
//    and then starts by itself. The reigning Champion can't enter. Its winner is the Challenger.
//  - Title match: Champion vs Challenger, best of 8 (first past 4 points). Level at 4-4: the Champion keeps the title.
//    With no Champion yet (the first cycle, or a vacated title) the Candidates final's two players play for it, and a
//    level match goes to an Armageddon decider like any other best-of.
//  - World-championship-style clock, scaled down: 30 minutes for the first 40 moves, then 15 more, with 10 seconds a move
//    from move 41. There is no time limit while games are being played; only when STALL passes with no game started
//    or finished does the score decide (level: the Champion keeps it,
//    or with no Champion the Challenger, who won the Candidates, takes it).
//  - Every reign is kept (reigns): from, to, title defences, who ended it. Former champions keep a badge for good.
//  - Perks: the Champion names and colours their own board and designs their own king (perks[name]: board, king: a
//    crest (crown or cross) and an optional monogram (2 letters or digits) on the board's own king in the site's
//    gold; the browser draws it). Both are used in the Champion's
//    games, for both players and everyone watching. Coronation: for CORON after a new Champion is crowned (CORON_DEF
//    after a defence) the Champion's king is on every game on the server.
//  - Championship points: CAND_WIN for each Candidates match won, CAND_FINAL for reaching the final. Kept apart from
//    ratings. Beating the reigning Champion in a rated game counts on beats[name] (the "Beat the Champion" badge).
const DAY = 86400e3;
const CYCLE = 14 * DAY, SIGNUP = 3 * DAY, STALL = 3 * DAY, MIN_GAP = DAY, START_GRACE = 2 * 3600e3;
const TC_MATCH = { base: 1800, inc: 0, stage: { at: 40, add: 900, inc: 10 } };
const TC_QUAL = { base: 600, inc: 5 };
const QUAL_CFG = { kind: 'ko', kn: 3, max: 16 };
const MATCH_N = 8;
const CORON = 3 * DAY, CORON_DEF = DAY, CAND_WIN = 5, CAND_FINAL = 10;
const lc = (n) => String(n || '').toLowerCase();
const KING_FINISH = ['gold'], KING_CREST = ['crown', 'cross'];
const KING_DEFAULT = { finish: 'gold', crest: 'crown' };
// a king design from a request: null if it isn't one
function cleanKing(k) {
  if (!k || typeof k !== 'object' || !KING_CREST.includes(k.crest) || (k.finish != null && !KING_FINISH.includes(k.finish))) return null;
  const mono = k.mono == null ? '' : String(k.mono).toUpperCase().trim();
  if (!/^[A-Z0-9]{0,2}$/.test(mono)) return null;
  return { finish: 'gold', crest: k.crest, ...(mono ? { mono } : {}) };
}

const fresh = () => ({ v: 0, champ: null, reigns: [], cycle: null, past: [], next: 0, perks: {}, coron: null, points: {}, beats: {}, beatLog: [] });
const norm = (d) => ({ ...fresh(), ...(d || {}) });

// a new cycle is due: none yet, or the last one is over and its two weeks are up
const due = (d, now) => !d.cycle || (d.cycle.phase === 'done' && now >= (d.next || 0));

function startCycle(d, now, tourId) {
  const no = ((d.cycle && d.cycle.no) || 0) + 1;
  if (d.cycle) d.past = [summary(d.cycle), ...(d.past || [])].slice(0, 24);
  d.cycle = { no, phase: 'qualify', start: now, tour: tourId, signupEnd: now + SIGNUP, champ: d.champ ? d.champ.name : null, match: null, result: null };
  return d.cycle;
}
const summary = (c) => ({ no: c.no, start: c.start, tour: c.tour, champ: c.champ, match: c.match, result: c.result });

// the Candidates are over: who plays the title match. t is the tournament (lib/../public/tournament.js shape).
function finalists(d, t) {
  const challenger = t && t.champion;
  if (!challenger) return null;
  if (d.champ) return { champ: d.champ.name, challenger, vacant: false };
  const R = t.ko && t.ko.rounds, fin = R && R[R.length - 1] && R[R.length - 1][0];
  const runner = fin ? (fin.a === challenger ? fin.b : fin.a) : null;
  return runner ? { champ: runner, challenger, vacant: true } : null;
}
// the title match begins (code: its room)
function startMatch(d, f, code, now) {
  d.cycle.phase = 'match';
  d.cycle.match = { code, champ: f.champ, challenger: f.challenger, vacant: f.vacant, start: now };
}
// the match's format for Match.clean/start: best of 8; level keeps the Champion (none when the title is vacant)
const matchFmt = (f) => ({ fmt: 'bo', n: MATCH_N, wc: true, ...(f.vacant ? {} : { keep: f.champ }) });

// the cycle ends without a title match (too few Candidates, the tournament was deleted...)
function cancel(d, now, why) {
  d.cycle.phase = 'done'; d.cycle.result = { cancelled: why, at: now };
  d.next = Math.max(d.cycle.start + CYCLE, now + MIN_GAP);
}

// the title match is decided: winner (a name), score { name: points }, why ('score' | 'retains' | 'armageddon' | 'deadline':
// STALL with no game)
function finish(d, winner, score, why, now, game) {
  const M = d.cycle.match, loser = winner === M.champ ? M.challenger : M.champ;
  const reign = d.champ && d.reigns.find((r) => r.name === d.champ.name && !r.to);
  if (d.champ && d.champ.name === winner) {                                   // a successful defence
    if (reign) reign.defences = (reign.defences || 0) + 1;
    d.champ = { ...d.champ, defences: (d.champ.defences || 0) + 1 };
  } else {
    if (reign) { reign.to = now; reign.lostTo = winner; }
    d.champ = { name: winner, since: now, defences: 0 };
    d.reigns = [{ name: winner, from: now, to: null, defences: 0, beat: loser, vacant: !!M.vacant, game: game || null, no: d.cycle.no }, ...(d.reigns || [])].slice(0, 100);
  }
  const kept = !M.vacant && winner === M.champ, ms = kept ? CORON_DEF : CORON;
  d.coron = { name: winner, ms, until: now + ms, defence: kept };
  d.cycle.phase = 'done';
  d.cycle.result = { winner, loser, score, why, at: now, retained: kept };
  d.next = Math.max(d.cycle.start + CYCLE, now + MIN_GAP);
}
// who takes a match that ran out of time: the leader, or on a level score the Champion (the Challenger if the title was vacant)
// when an idle title match is decided: STALL after its last game started or ended (or after it began)
const stallAt = (M, lastAt) => Math.max(M.start || 0, lastAt || 0) + STALL;
function deadlineWinner(M, pts) {
  const a = pts[M.champ] || 0, b = pts[M.challenger] || 0;
  return a > b ? M.champ : b > a ? M.challenger : M.vacant ? M.challenger : M.champ;
}

// perks of a player (by name, any case)
const perkOf = (d, name) => { const k = Object.keys(d.perks || {}).find((x) => lc(x) === lc(name)); return (k && d.perks[k]) || {}; };
function setPerk(d, name, patch) { const k = Object.keys(d.perks || {}).find((x) => lc(x) === lc(name)) || name; d.perks = { ...(d.perks || {}), [k]: { ...(d.perks[k] || {}), ...patch } }; }
// a player's king design (the classic gold king until they choose)
const kingOf = (d, name) => cleanKing(perkOf(d, name).king) || { ...KING_DEFAULT };
// the coronation now on, if any
const coronNow = (d, now) => (d.coron && d.coron.until > now ? { name: d.coron.name, until: d.coron.until, defence: !!d.coron.defence, king: kingOf(d, d.coron.name) } : null);

// Championship points from a finished Candidates knockout, once per cycle: CAND_WIN a match won, CAND_FINAL each finalist
function candPoints(t) {
  const R = (t && t.ko && t.ko.rounds) || [], out = {};
  const add = (n, x) => { if (n) out[n] = (out[n] || 0) + x; };
  for (const round of R) for (const f of round) if (f && f.by !== 'bye' && (f.res === 'a' || f.res === 'b')) add(f.res === 'a' ? f.a : f.b, CAND_WIN);
  const fin = R.length && R[R.length - 1][0];
  if (fin) { add(fin.a, CAND_FINAL); add(fin.b, CAND_FINAL); }
  return out;
}
function awardPoints(d, t) {
  if (!d.cycle || d.cycle.pts) return;
  const pts = candPoints(t); d.cycle.pts = pts;
  d.points = { ...(d.points || {}) };
  for (const [n, x] of Object.entries(pts)) d.points[n] = (d.points[n] || 0) + x;
}
// someone beat the reigning Champion in a rated game
function beat(d, name, now, game) {
  if (!d.champ) return false;
  d.beats = { ...(d.beats || {}), [name]: ((d.beats || {})[name] || 0) + 1 };
  d.beatLog = [{ name, champ: d.champ.name, at: now, game: game || null }, ...(d.beatLog || [])].slice(0, 30);
  return true;
}
const top = (m, n) => Object.entries(m || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, x]) => ({ name, n: x }));

// records of the title: most titles, longest reign, most defences, most wins over a reigning Champion
function records(d, now) {
  const by = {};
  for (const r of d.reigns || []) {
    const b = (by[r.name] = by[r.name] || { name: r.name, titles: 0, days: 0, best: 0, defences: 0 });
    const len = ((r.to || now) - r.from);
    b.titles++; b.best = Math.max(b.best, len); b.defences += r.defences || 0;
  }
  const L = Object.values(by), pick = (k) => L.filter((x) => x[k] > 0).sort((a, b) => b[k] - a[k])[0] || null;
  const t = pick('titles'), g = pick('best'), f = pick('defences'), k = top(d.beats, 1)[0] || null;
  return {
    titles: t && { name: t.name, n: t.titles },
    reign: g && { name: g.name, ms: g.best },
    defences: f && { name: f.name, n: f.defences },
    beats: k && { name: k.name, n: k.n },
  };
}

// everyone who has held the title and doesn't hold it now
const formers = (d) => [...new Set((d.reigns || []).map((r) => r.name))].filter((n) => !d.champ || n.toLowerCase() !== d.champ.name.toLowerCase());

// what the pages see
function view(d, now) {
  const c = d.cycle;
  return { champ: d.champ, perks: d.perks || {}, coron: coronNow(d, now), points: top(d.points, 50), beats: top(d.beats, 50), beatLog: (d.beatLog || []).slice(0, 10), records: records(d, now), formers: formers(d), reigns: (d.reigns || []).slice(0, 50), cycle: c, past: (d.past || []).slice(0, 12), next: d.next || null, now,
    cfg: { cycleDays: CYCLE / DAY, signupDays: SIGNUP / DAY, stallDays: STALL / DAY, n: MATCH_N, tc: TC_MATCH, qualTc: TC_QUAL, coronDays: CORON / DAY, coronDefDays: CORON_DEF / DAY, candWin: CAND_WIN, candFinal: CAND_FINAL } };
}

module.exports = { CORON, CORON_DEF, CAND_WIN, CAND_FINAL, KING_FINISH, KING_CREST, cleanKing, kingOf, perkOf, setPerk, coronNow, candPoints, awardPoints, beat, records, DAY, CYCLE, SIGNUP, STALL, stallAt, START_GRACE, TC_MATCH, TC_QUAL, QUAL_CFG, MATCH_N, fresh, norm, due, startCycle, finalists, startMatch, matchFmt, cancel, finish, deadlineWinner, formers, view };
