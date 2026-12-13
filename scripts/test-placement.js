// Placement games for new players (lib/placement.js) and the farming damper. Through the API: candidates per slot, other
// rated games unrated until placed, one request to several players with the first to accept playing, the helper's perk, the
// rating after the third game; and repeat wins over a much weaker player counting less and less. Run: node scripts/test-placement.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; delete process.env.VERCEL; process.env.ADMIN_KEY = 'k';
const handler = require('../lib/app'), store = require('../lib/store'), R = require('../lib/rating'), P = require('../lib/placement');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ status: this.code, ...j }); } }));
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TC = { base: 300, inc: 0 };

(async () => {
  console.log('pure rules');
  ok('a fresh account is placing; one with rated games is not', P.active({ name: 'x' }) && !P.active({ name: 'y', ratings: { blitz: { n: 3 } } }), null);
  const pool = [1900, 1700, 1600, 1500, 1400, 1300, 1100].map((r, i) => ({ name: 'p' + i, r }));
  const cs = P.candidates({ name: 'x' }, pool);
  ok('candidates: top 3, the 3 nearest the middle, bottom 3', cs.top.join() === 'p0,p1,p2' && cs.mid[0] === 'p3' && cs.low.join() === 'p6,p5,p4', cs);

  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const U = {}; for (const n of ['top1', 'mid1', 'low1', 'nia', 'hi', 'lo']) U[n] = await su(n);
  // three established players (settled ratings) and the farming pair
  const est = { top1: 1800, mid1: 1500, low1: 1200, hi: 1900, lo: 1500 };
  for (const [n, r] of Object.entries(est)) { const u = await store.get('user:' + n); const rec = { r, rd: 60, vol: 0.06, n: 40, w: 20, l: 20, d: 0 }; await store.set('user:' + n, { ...u, ratings: Object.fromEntries(R.CATS.map((c) => [c, { ...rec }])), w: 20, l: 20 }); }
  const lb = (await store.get('lb')) || {};
  for (const [n, r] of Object.entries(est)) lb[n] = { ratings: Object.fromEntries(R.CATS.map((c) => [c, { r, prov: false, n: 40 }])), w: 20, l: 20, d: 0 };
  await store.set('lb', lb);

  const game = async (a, b) => { const g = await call('create', { color: 'w', tc: TC }, a); await call('join', { code: g.code }, b); return g.code; };
  const finish = async (code, w, b, loser) => { await call('move', { code, from: sq('e2'), to: sq('e4') }, w); await call('move', { code, from: sq('e7'), to: sq('e5') }, b); await call('resign', { code }, loser); for (let i = 0; i < 30; i++) { const r = await call('room', { code }, w); if (r.ratings || r.unrated) return r; await wait(50); } return call('room', { code }, w); };

  console.log('placing');
  let pg = await call('place_get', {}, U.nia);
  ok('nia is placing: 0 of 3, with candidates in every slot', pg.placing && pg.placing.n === 0 && pg.cands.top.includes('top1') && pg.cands.low.includes('low1'), pg);
  ok('anonymous matchmaking waits until placement is done', (await call('mm_join', { tc: TC }, U.nia)).status === 409, null);
  let code = await game(U.nia, U.top1), room = await finish(code, U.nia, U.top1, U.top1);
  const t1 = await store.get('user:top1');
  ok('an ordinary game with a placing player ends unrated for both', room.unrated && room.placeBlock === 'nia' && t1.ratings.blitz.r === 1800, room);

  let given = 0;
  for (let k = 1; k <= 3; k++) {
    const ask = await call('place_ask', { tc: TC }, U.nia);
    ok(`game ${k}: the request goes to every open slot's candidates at once`, ask.ok && ask.sent >= 2, ask);
    const inbox = (n) => store.get('inbox:' + n).then((x) => (x && x.list) || x || []);
    const cands = (await call('place_get', {}, U.nia)).cands, first = k === 1 ? 'top1' : k === 2 ? 'low1' : 'mid1';
    const ch = (await inbox(first)).find((c) => c.place);
    const otherName = ['top1', 'mid1', 'low1'].find((n) => n !== first && Object.values(cands).flat().includes(n));
    const otherCh = otherName && (await inbox(otherName)).find((c) => c.place);
    const acc = await call('accept', { id: ch.id }, U[first]);
    ok(`game ${k}: ${first} accepts first and gets the game`, !!acc.code, acc);
    if (otherCh) ok(`game ${k}: a second accept is too late, and the other copies are withdrawn`, (await call('accept', { id: otherCh.id }, U[otherName])).status >= 400 && !(await inbox(otherName)).some((c) => c.place), null);
    const before = (await store.get('user:' + first)).ratings.blitz.r;
    const nia = (await call('room', { code: acc.code }, U.nia)), niaW = nia.you === 'w';
    const W = niaW ? U.nia : U[first], B = niaW ? U[first] : U.nia;
    room = await finish(acc.code, W, B, k === 2 ? U.nia : U[first]);   // nia wins games 1 and 3, loses game 2
    const after = (await store.get('user:' + first));
    if (k !== 2) ok(`game ${k}: ${first} lost, and their rating didn't drop (the helper's perk)`, after.ratings.blitz.r === before && after.placeGiven === 1, [before, after.ratings.blitz.r, after.placeGiven]);
    else ok(`game ${k}: ${first} won, normal small gain, counted as given`, after.ratings.blitz.r > before && after.placeGiven === 1, [before, after.ratings.blitz.r]);
    given++;
  }
  const nia = await store.get('user:nia');
  ok('after 3 games nia is placed: one rating in every time control, settled', nia.place.done && R.CATS.every((c) => nia.ratings[c].r === nia.ratings.blitz.r) && !R.provisional(nia.ratings.blitz), nia.ratings.blitz);
  ok('beating 1800 and 1500... (won 2 of 3) places her well above the start', nia.place.r > 1400, nia.place.r);
  ok('no more placement', !(await call('place_get', {}, U.nia)).placing, null);

  console.log('farming');
  const deltas = [];
  for (let i = 0; i < 6; i++) { const c = await game(U.hi, U.lo); const r = await finish(c, U.hi, U.lo, U.lo); deltas.push([r.ratings.w.delta, r.farm]); }
  ok('the first 3 wins over a much weaker player count in full', deltas.slice(0, 3).every((d) => d[1] == null && d[0] > 0), deltas);
  ok('the 4th and 5th count half', deltas[3][1] === 0.5 && deltas[4][1] === 0.5, deltas);
  ok('the 6th a quarter', deltas[5][1] === 0.25, deltas);
  const lo = await store.get('user:lo');
  ok('the weaker player loses less too (the same scaling)', lo.ratings.blitz.r > 1500 - 6 * 12, lo.ratings.blitz.r);

  console.log('reporting farming');
  ok("you can't report yourself", (await call('farm_report', { name: 'hi' }, U.hi)).status === 400, null);
  const fresh = await su('fresh');
  ok('a player still placing cannot report', (await call('farm_report', { name: 'hi' }, fresh)).status === 403, null);
  let fr = await call('farm_report', { name: 'hi' }, U.nia);
  ok('a report counts once per player: 1 of 3', fr.votes === 1 && fr.need === 3 && !fr.replaced && (await call('farm_report', { name: 'hi' }, U.nia)).already, fr);
  const pf = await call('profile', { name: 'hi' }, U.nia);
  ok('the profile shows the reporter they reported (1 of 3)', pf.farmRep.mine && pf.farmRep.n === 1, pf.farmRep);
  await call('farm_report', { name: 'hi' }, U.top1);
  const hiBefore = (await store.get('user:hi')).ratings.blitz.r;
  fr = await call('farm_report', { name: 'hi' }, U.mid1);
  ok('the third report sends hi through placement again', fr.replaced && fr.votes === 3, fr);
  const hp = await call('place_get', {}, U.hi);
  ok('hi sees placement again, with the number of reports', hp.placing && hp.placing.n === 0 && hp.placing.again.votes === 3, hp);
  const lbr = (await call('me', {}, U.nia)).leaderboards.blitz.find((x) => x.name === 'hi');
  ok('on the leaderboard hi is no longer ranked (provisional section) until placed again', lbr && lbr.prov, lbr);
  ok('hi is not offered as a placement opponent while placing', !Object.values((await call('place_get', {}, fresh)).cands || {}).flat().includes('hi'), null);
  const hn = await store.get('user:hi');
  ok('...his old rating is kept until the games are played', hn.ratings.blitz.r === hiBefore, hn.ratings.blitz.r);
  const adm = await su('boss'); { const x = await store.get('user:boss'); await store.set('user:boss', { ...x, admin: true }); }
  const af = await call('admin_farm', {}, adm);
  ok('admins see the re-placement and who reported', af.log[0].name === 'hi' && af.log[0].votes.length === 3, af);
  ok('players cannot undo', (await call('admin_farm_undo', { name: 'hi' }, U.nia)).status === 403, null);
  const un = await call('admin_farm_undo', { name: 'hi' }, adm);
  ok('an admin undoes it: hi is placed again with his old rating', un.log[0].undone && !(await call('place_get', {}, U.hi)).placing && (await store.get('user:hi')).ratings.blitz.r === hiBefore, un.log[0]);
  ok('after placing again, a rating is set from the new games (pure rule)', (() => { const x = { name: 'z', ratings: { blitz: { r: 2200, rd: 60, n: 50 } }, place: { done: true, games: [] } }; P.again(x, ['a', 'b', 'c'], 1); for (const [i, r] of [[1, 1500], [2, 1500], [3, 1500]]) P.record(x, { id: 'g' + i, opp: 'o' + i, slot: 's', r, rd: 60, s: 0, cat: 'blitz' }, 2); return x.place.done && x.ratings.blitz.r < 1500 && x.ratings.blitz.n === 53; })(), null);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
