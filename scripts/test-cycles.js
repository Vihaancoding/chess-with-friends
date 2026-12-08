// Competitive cycles, the pure rules (lib/cycles.js): pairing, opening/closing, recording results, pause/resume.
// Run: node scripts/test-cycles.js
const C = require('../lib/cycles');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const H = 3600e3;
const count = (fx) => { const m = {}; for (const f of fx) { m[f.a] = (m[f.a] || 0) + 1; m[f.b] = (m[f.b] || 0) + 1; } return m; };
const ents = (rs) => rs.map((r, i) => ({ name: 'p' + i, r }));

console.log('pairing');
{
  const e = ents([1200, 1210, 1230, 1250, 1260, 1280, 1300, 1320]), fx = C.pair(e), c = count(fx);
  ok('8 close players: everyone gets exactly 3 games', Object.values(c).length === 8 && Object.values(c).every((n) => n === 3), c);
  ok('no pair twice', new Set(fx.map((f) => C.pairKey(f.a, f.b))).size === fx.length);
  const r = Object.fromEntries(e.map((x) => [x.name, x.r]));
  ok('all within ±100', fx.every((f) => Math.abs(r[f.a] - r[f.b]) <= 100), fx.map((f) => Math.abs(r[f.a] - r[f.b])));
  const w = {}; for (const f of fx) w[f.w] = (w[f.w] || 0) + 1;
  ok('colours are 1 or 2 Whites each', e.every((x) => (w[x.name] || 0) >= 1 && (w[x.name] || 0) <= 2), w);
  ok('deterministic', JSON.stringify(C.pair(e)) === JSON.stringify(fx));
  ok('the order the list arrives in does not matter', JSON.stringify(C.pair(e.slice().reverse())) === JSON.stringify(fx));
}
{
  const fx = C.pair(ents([1200, 1220, 1240, 1260, 1280])), c = count(fx), tot = Object.values(c).reduce((a, b) => a + b, 0);
  ok('5 players (odd): 7 games, one player gets 2', fx.length === 7 && tot === 14 && Object.values(c).filter((n) => n === 2).length === 1, c);
}
{
  const e = [...ents([1000, 1020, 1040, 1060]), { name: 'far', r: 1500 }, { name: 'far2', r: 1520 }, { name: 'far3', r: 1540 }, { name: 'far4', r: 1560 }];
  const fx = C.pair(e), r = Object.fromEntries(e.map((x) => [x.name, x.r]));
  ok('two rating groups 450 apart are never mixed (band stops at 300)', fx.every((f) => Math.abs(r[f.a] - r[f.b]) <= 300), fx);
  ok('…and each group still plays its 3 each', Object.values(count(fx)).every((n) => n === 3));
}
{
  const e = ents([1200, 1300, 1400, 1500]), fx = C.pair(e), r = Object.fromEntries(e.map((x) => [x.name, x.r]));
  ok('spread-out players: the band widens to fit (max 300)', fx.length >= 4 && fx.every((f) => Math.abs(r[f.a] - r[f.b]) <= 300), fx.map((f) => [f.a, f.b]));
}
{
  const e = ents([1200, 1210, 1220, 1230, 1240, 1250]), first = C.pair(e), avoid = new Set(first.map((f) => C.pairKey(f.a, f.b)));
  const second = C.pair(e, avoid), rep = second.filter((f) => avoid.has(C.pairKey(f.a, f.b))).length;
  ok("last cycle's pairs are avoided when possible (6 players: 6 of 15 pairs can be new)", rep < first.length && rep <= 3, { rep, n: second.length });
  ok('4 players: everyone plays everyone (3 each)', Object.values(count(C.pair(ents([1200, 1210, 1220, 1230])))).every((n) => n === 3));
  ok('a lone player far away gets nothing', !count(C.pair([...ents([1200, 1210, 1220, 1230]), { name: 'gm', r: 2400 }])).gm);
}

console.log('lifecycle');
{
  const d = C.empty(), t0 = 1e12;
  d.entered = ['p0', 'p1', 'p2'];
  ok('fewer than 4 entered: nothing opens', C.due(d, t0) === null);
  d.entered.push('p3');
  ok('4 entered: a cycle is due', C.due(d, t0) === 'open');
  const c = C.open(d, ents([1200, 1210, 1220, 1230]), t0);
  ok('it lasts 48 hours and has 6 games', c.endAt - c.openAt === 48 * H && c.fx.length === 6 && d.next === t0 + 48 * H);
  ok('nothing to do mid-cycle', C.due(d, t0 + 10 * H) === null);
  const f = c.fx[0]; f.room = 'ABCDE';
  ok('an unrated end frees the fixture', C.record(d, f.id, 'ABCDE', null, {}, t0) && f.room === null && !f.res);
  f.room = 'FGHIJ';
  ok('a result from another room is ignored', !C.record(d, f.id, 'ZZZZZ', 'w'));
  ok('a rated result is recorded once', C.record(d, f.id, 'FGHIJ', 'w', { game: 'g1' }, t0) && f.res === 'w' && !C.record(d, f.id, 'FGHIJ', 'b'));
  const v = C.view(d, f.w, t0 + H);
  ok('the player sees the win, their colour and opponent', v.cur.fx.find((x) => x.id === f.id).res === 'win' && v.cur.fx.length === 3 && v.cur.left === 47 * H, v.cur);
  const live = c.fx[1]; live.room = 'LIVE1';
  ok('at 48 h the cycle closes', C.due(d, t0 + 48 * H) === 'close');
  C.close(d, t0 + 48 * H, (x) => x.id === live.id);
  const closed = d.hist[0];
  ok('unstarted fixtures become unplayed; a game in progress stays open', closed.fx.filter((x) => x.res === 'unplayed').length === 4 && !live.res && closed.fx[0].res === 'w');
  ok('the game in progress is recorded when it ends, after the close', C.record(d, live.id, 'LIVE1', 'draw') && live.res === 'draw');
  ok('the next cycle opens straight away', C.due(d, t0 + 48 * H) === 'open');
  const c2 = C.open(d, ents([1200, 1210, 1220, 1230]), t0 + 48 * H);
  ok('cycle numbers count up', c2.n === 2 && c2.fx[0].id === '2-1');
}

console.log('pause / resume');
{
  const d = C.empty(), t0 = 2e12;
  d.entered = ['p0', 'p1', 'p2', 'p3'];
  C.open(d, ents([1200, 1210, 1220, 1230]), t0);
  ok('pause is recorded with who and when', C.pause(d, 'admin', t0 + 10 * H) && d.paused.by === 'admin' && d.log[0].act === 'pause' && d.log[0].at === t0 + 10 * H);
  ok('pausing twice does nothing', !C.pause(d, 'admin2', t0 + 11 * H) && d.paused.by === 'admin');
  ok('while paused nothing closes, even past the deadline', C.due(d, t0 + 100 * H) === null);
  ok('while paused the time left is frozen', C.view(d, 'p0', t0 + 30 * H).cur.left === 38 * H && C.view(d, 'p0', t0 + 30 * H).paused);
  ok('resume is recorded', C.resume(d, 'boss', t0 + 30 * H) && !d.paused && d.log[0].act === 'resume' && d.log[0].by === 'boss' && d.log[0].ms === 20 * H);
  ok('the remaining time is intact (38 h left after resuming)', d.cur.endAt === t0 + 68 * H && C.view(d, 'p0', t0 + 30 * H).cur.left === 38 * H);
  ok('the next cycle moves too', d.next === t0 + 68 * H);
  ok('resuming when not paused does nothing', !C.resume(d, 'boss', t0 + 31 * H));
  const e = C.empty(); e.entered = ['a', 'b', 'c', 'd']; C.pause(e, 'admin', 0);
  ok('while paused no new cycle opens', C.due(e, 1e12) === null);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
