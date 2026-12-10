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
//    from move 41. The match has MATCH_DAYS to finish; at the deadline the score decides (level: the Champion keeps it,
//    or with no Champion the Challenger, who won the Candidates, takes it).
//  - Every reign is kept (reigns): from, to, title defences, who ended it. Former champions keep a badge for good.
const DAY = 86400e3;
const CYCLE = 14 * DAY, SIGNUP = 3 * DAY, MATCH_DAYS = 8, MIN_GAP = DAY, START_GRACE = 2 * 3600e3;
const TC_MATCH = { base: 1800, inc: 0, stage: { at: 40, add: 900, inc: 10 } };
const TC_QUAL = { base: 600, inc: 5 };
const QUAL_CFG = { kind: 'ko', kn: 3, max: 16 };
const MATCH_N = 8;

const fresh = () => ({ v: 0, champ: null, reigns: [], cycle: null, past: [], next: 0 });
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
  d.cycle.match = { code, champ: f.champ, challenger: f.challenger, vacant: f.vacant, start: now, end: now + MATCH_DAYS * DAY };
}
// the match's format for Match.clean/start: best of 8; level keeps the Champion (none when the title is vacant)
const matchFmt = (f) => ({ fmt: 'bo', n: MATCH_N, wc: true, ...(f.vacant ? {} : { keep: f.champ }) });

// the cycle ends without a title match (too few Candidates, the tournament was deleted...)
function cancel(d, now, why) {
  d.cycle.phase = 'done'; d.cycle.result = { cancelled: why, at: now };
  d.next = Math.max(d.cycle.start + CYCLE, now + MIN_GAP);
}

// the title match is decided: winner (a name), score { name: points }, why ('score' | 'retains' | 'armageddon' | 'deadline')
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
  d.cycle.phase = 'done';
  d.cycle.result = { winner, loser, score, why, at: now, retained: !M.vacant && winner === M.champ };
  d.next = Math.max(d.cycle.start + CYCLE, now + MIN_GAP);
}
// who takes a match that ran out of time: the leader, or on a level score the Champion (the Challenger if the title was vacant)
function deadlineWinner(M, pts) {
  const a = pts[M.champ] || 0, b = pts[M.challenger] || 0;
  return a > b ? M.champ : b > a ? M.challenger : M.vacant ? M.challenger : M.champ;
}

// everyone who has held the title and doesn't hold it now
const formers = (d) => [...new Set((d.reigns || []).map((r) => r.name))].filter((n) => !d.champ || n.toLowerCase() !== d.champ.name.toLowerCase());

// what the pages see
function view(d, now) {
  const c = d.cycle;
  return { champ: d.champ, formers: formers(d), reigns: (d.reigns || []).slice(0, 50), cycle: c, past: (d.past || []).slice(0, 12), next: d.next || null, now,
    cfg: { cycleDays: CYCLE / DAY, signupDays: SIGNUP / DAY, matchDays: MATCH_DAYS, n: MATCH_N, tc: TC_MATCH, qualTc: TC_QUAL } };
}

module.exports = { DAY, CYCLE, SIGNUP, MATCH_DAYS, START_GRACE, TC_MATCH, TC_QUAL, QUAL_CFG, MATCH_N, fresh, norm, due, startCycle, finalists, startMatch, matchFmt, cancel, finish, deadlineWinner, formers, view };
