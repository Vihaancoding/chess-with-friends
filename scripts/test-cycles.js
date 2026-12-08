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
  for (const x of c.fx) if (!x.res && x !== live) x.ready = { [x.a]: [t0, t0 + 3 * H], [x.b]: [t0, t0 + 3 * H] };   // both ready, never together: nobody is blamed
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
console.log('provisional players, preferred hours, colours across cycles, eligibility');
{
  const far = [{ name: 'a', r: 1500 }, { name: 'b', r: 1880 }];
  ok('settled players 380 apart are never paired', C.pair(far, new Set(), { games: 1 }).length === 0);
  ok('a provisional player gets a wider band (±400)', C.pair([far[0], { ...far[1], prov: true }], new Set(), { games: 1 }).length === 1);
  const h = [{ name: 'm', r: 1500, hours: [18, 22] }, { name: 'x', r: 1550, hours: [2, 6] }, { name: 'y', r: 1450, hours: [19, 23] }];
  ok('equal rating gaps: the opponent with overlapping hours is preferred', C.pair(h, new Set(), { games: 1 }).some((f) => [f.a, f.b].sort().join() === 'm,y'));
  ok('hours overlap wraps past midnight', C.overlap([22, 2], [0, 4]) === 2);
  // two 2-White players from last cycle meet: the colours flip toward even
  const prev = { p: 1, q: 1 }, fx = C.pair([{ name: 'p', r: 1500 }, { name: 'q', r: 1510 }], new Set(), { games: 1, prev });
  ok('colours are balanced across cycles where possible', fx.length === 1 && prev[fx[0].w] === 1 && fx.length === 1);
  const many = ents([1200, 1210, 1220, 1230, 1240, 1250]), p1 = C.pair(many), bal = {};
  for (const f of p1) { const b = f.w === f.a ? f.b : f.a; bal[f.w] = (bal[f.w] || 0) + 1; bal[b] = (bal[b] || 0) - 1; }
  const p2 = C.pair(many, new Set(), { prev: bal }), tot = { ...bal };
  for (const f of p2) { const b = f.w === f.a ? f.b : f.a; tot[f.w] = (tot[f.w] || 0) + 1; tot[b] = (tot[b] || 0) - 1; }
  ok('over two cycles nobody is more than one colour ahead', Object.values(tot).every((x) => Math.abs(x) <= 1), tot);
  ok('and each cycle still gives 1 or 2 Whites', Object.keys(bal).every((n) => { const w = p2.filter((f) => f.w === n).length; return w >= 1 && w <= 2; }));
  const gl = [{ name: 'hi', r: 1600, lock: 50 }, { name: 'lo', r: 1520 }, { name: 'ok', r: 1570 }];
  ok('a player under the rating-gap lock is not paired with anyone more than 50 below', C.pair(gl, new Set(), { games: 2 }).every((f) => !(f.a === 'hi' && f.b === 'lo') && !(f.a === 'lo' && f.b === 'hi')));
  const d = C.empty(); for (const n of ['a', 'b', 'c', 'd', 'e']) C.enter(d, n, true, 0);
  d.next = 10 * H; d.eat.e = 9.5 * H; d.rel.c = { sit: 1 };
  ok('not eligible: sitting out, or entered less than an hour before the start', C.eligible(d, 10 * H).join() === 'a,b,d');
  ok('fewer than 4 eligible at a scheduled start: skipped', C.due(d, 10 * H) === 'skip');
  d.next = null;
  ok('then the cutoff no longer applies (opens as soon as enough are eligible)', C.eligible(d, 10 * H).join() === 'a,b,d,e');
}
console.log('missed games: a warning, then rating drops that grow, reset by a clean cycle');
{
  const D = 24 * H, d = C.empty(); let t = 1e12, n = 0;
  // one cycle where 'x' plays fixtures against y and z: miss = how many of x's games x no-shows (the rest are played)
  const cycle = (miss, games = 2) => {
    n++; const fx = [];
    for (let i = 0; i < games; i++) fx.push({ id: n + '-' + i, a: 'x', b: 'o' + i, w: 'x', res: i < miss ? 'unplayed' : 'w', why: i < miss ? 'ns' : undefined, ns: i < miss ? ['x'] : undefined, ready: {}, aborts: {} });
    d.cur = { n, openAt: t, endAt: t + 48 * H, tc: C.TC, players: ['x'], fx, rem: [] }; d.n = n;
    const out = C.close(d, t + 48 * H); t += 2 * D;
    return out;
  };
  let o = cycle(1);
  ok('the first missed game is a warning only (no strike, no drop)', o.warns.includes('x') && !o.pens.length && !o.strikes.length);
  ok('the card then says the next one costs −5', C.record30(d, 'x', t).nextDrop === 5);
  o = cycle(1);
  ok('the next missed game: −5 and a strike', o.pens[0].pts === 5 && o.strikes.includes('x'));
  ok('…and the next one will cost more (−10)', C.record30(d, 'x', t).nextDrop === 10);
  d.rel.x.st = 0;                                                    // (keep x out of the sit-out for this check)
  o = cycle(2);
  ok('two missed games in one cycle: −10 then −15 (= −25)', o.pens[0].pts === 25);
  d.rel.x.st = 0;
  o = cycle(0);
  ok('a cycle with every game played resets the growth (back to −5)', C.record30(d, 'x', t).nextDrop === 5 && !o.pens.length);
  for (let i = 0; i < 12; i++) { d.rel.x.esc = i; }
  ok('one missed game never costs more than −50', C.record30(d, 'x', t).nextDrop === 50);
  const far = C.empty(); far.rel.y = { owed: 3, played: 2, ns: [t - 73 * H], st: 0, sit: 0, esc: 0 };
  ok('no missed game in the last 1.5 cycles (72 h): the next one is a warning again', C.record30(far, 'y', t).nextDrop === 0 && C.record30(far, 'y', t - 2 * H).nextDrop === 5);
  d.set.penalty = false;
  ok('with penalties off the next missed game costs nothing', C.record30(d, 'x', t).nextDrop === 0);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
