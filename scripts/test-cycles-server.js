// Competitive cycles through the real server: opt in, a cycle opens, fixtures become ordinary rated games settled by the normal
// rating code, unrated ends free the fixture, rematches are blocked, the deadline closes the cycle, and an admin can pause and
// resume with the remaining time intact. Run: node scripts/test-cycles-server.js
process.env.PORT = String(4660 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const H = 3600e3;
const until = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(100); } return null; };

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const activate = async (who, r) => { const k = 'user:' + who.name.toLowerCase(), x = await store.get(k), rec = { r, rd: 60, vol: 0.06, n: 40, last: Date.now() }; await store.set(k, { ...x, ratings: { blitz: rec } }); const lb = (await store.get('lb')) || {}; lb[x.name] = { ratings: { blitz: { r, prov: false, n: 40 } }, w: 0, l: 0, d: 0 }; await store.set('lb', lb); };
  const setR = async (who, r) => { const k = 'user:' + who.name.toLowerCase(), x = await store.get(k); await store.set(k, { ...x, ratings: { blitz: { r, rd: 60, vol: 0.06, n: 40 } } }); };
  const P = [await su('ana'), await su('ben'), await su('cat'), await su('dov')], X = await su('xena'), ADM = await su('root');
  for (const [i, p] of P.entries()) await setR(p, 1500 + i * 20);
  await api('admin_claim', { key: 'k' }, ADM);

  let v = await api('cycle_get', {}, P[0]);
  ok('no active rated players: no cycle, needs 4', v.status === 200 && !v.cur && !v.entered && v.min === 4, v);
  ok('cycles are mandatory: no opting in or out', (await api('cycle_enter', { on: false }, P[0])).status === 400);
  for (const [i, p] of P.slice(0, 3).entries()) await activate(p, 1500 + i * 20);
  await api('admin_cycles', {}, ADM);
  ok('3 active players: not enough yet', !(await store.get('cycles')).cur);
  await activate(P[3], 1560); await api('admin_cycles', {}, ADM);
  v = await api('cycle_get', {}, P[3]);
  ok('a 4th player with a recent rated game: everyone active is in automatically and cycle 1 opens', v.entered && v.cur && v.cur.n === 1 && v.cur.fx.length === 3 && v.cur.count === 6, v.cur);
  ok('it runs 48 hours', Math.abs(v.cur.left - 48 * H) < 5000);
  ok('fixtures show the opponent with their Normal rating and a colour', v.cur.fx.every((f) => f.opp && f.oppElo >= 1500 && /^[wb]$/.test(f.color)));
  const vx = await api('cycle_get', {}, X);
  ok('someone who did not enter sees the cycle but has no games', vx.cur && !vx.cur.inIt && vx.cur.fx.length === 0);

  // play a fixture: both players land in the same room; it is an ordinary rated game
  const f = v.cur.fx[0], me = P[3], opp = P.find((p) => p.name === f.opp);
  const ra = await api('cycle_play', { fx: f.id }, me), rb = await api('cycle_play', { fx: f.id }, opp);
  ok('both players get the same room', ra.code && ra.code === rb.code, [ra, rb]);
  ok('only the two players may open it', (await api('cycle_play', { fx: f.id }, X)).status === 403);
  const room = await api('room', { code: ra.code }, me);
  const white = room.players.w.name === me.name ? me : opp, black = white === me ? opp : me;
  ok('colours as assigned, 5+3, rated category blitz', room.players.w.name === (f.color === 'w' ? me.name : opp.name) && room.tc.base === 300 && room.tc.inc === 3, room.tc);
  const before = (await store.get('user:' + white.name.toLowerCase())).ratings.blitz.r;
  const m1 = await api('move', { code: ra.code, from: sq('e2'), to: sq('e4') }, white), m2 = await api('move', { code: ra.code, from: sq('e7'), to: sq('e5') }, black);
  await api('resign', { code: ra.code }, black);
  const rec = await until(async () => { const x = await api('cycle_get', {}, white); const g = x.cur.fx.find((y) => y.id === f.id); return g && g.res ? x : null; });
  ok('the result reaches the fixture', rec && rec.cur.fx.find((y) => y.id === f.id).res === 'win' && rec.cur.played === 1, rec && rec.cur);
  const after = (await store.get('user:' + white.name.toLowerCase())).ratings.blitz;
  ok('the winner\'s blitz rating went up through the normal settlement', after.r > before && after.n === 41, { before, after: after.r });
  const fxDoc = (await store.get('cycles')).cur.fx.find((y) => y.id === f.id);
  ok('the fixture keeps the game id and rating changes', fxDoc.game && fxDoc.dw !== undefined && fxDoc.db !== undefined, fxDoc);
  const arch = await api('games', { name: white.name }, white);
  ok('the game is in the archive as a rated game', arch.games[0] && arch.games[0].rated && arch.games[0].delta > 0);
  ok('no rematch in a cycle room', (await api('rematch', { code: ra.code }, white)).status === 400);
  ok('a decided fixture cannot be played again', (await api('cycle_play', { fx: f.id }, me)).status === 400);

  // an unrated end (no moves) frees the fixture; the next try gets a new room
  const g2 = v.cur.fx[1], o2 = P.find((p) => p.name === g2.opp);
  const r1 = await api('cycle_play', { fx: g2.id }, me);
  await api('resign', { code: r1.code }, me);
  const freed = await until(async () => { const d = await store.get('cycles'); const x = d.cur.fx.find((y) => y.id === g2.id); return !x.room && !x.res ? x : null; });
  ok('a game resigned before 2 moves is unrated and frees the fixture', !!freed);
  const r2 = await api('cycle_play', { fx: g2.id }, o2);
  ok('…and it can be played again in a new room', r2.code && r2.code !== r1.code);

  // admin pause / resume
  const A0 = await api('admin_cycles', {}, ADM);
  ok('admin status: cycle 1 running, not paused', A0.status === 200 && A0.cur.n === 1 && !A0.paused);
  ok('players cannot pause', (await api('admin_cycle_pause', {}, me)).status === 403);
  const A1 = await api('admin_cycle_pause', {}, ADM);
  ok('pause records who and when', A1.paused && A1.paused.by === 'root' && A1.log[0].act === 'pause' && A1.log[0].by === 'root');
  const g3 = v.cur.fx[2];
  ok('while paused no new fixture game can be started', (await api('cycle_play', { fx: g3.id }, me)).status === 400);
  ok('a game already open still works (opening its room again is fine)', (await api('cycle_play', { fx: g2.id }, me)).code === r2.code);
  // pretend 50 hours went by while paused: nothing closes
  const d1 = await store.get('cycles'); for (const o of [d1.paused, d1.log[0], d1.cur]) for (const k of ['at', 'openAt', 'endAt']) if (o[k]) o[k] -= 50 * H; d1.next -= 50 * H; await store.set('cycles', d1);
  const A2 = await api('admin_cycles', {}, ADM);
  ok('past the original deadline, a paused cycle stays open with its time frozen', A2.cur && A2.cur.n === 1 && A2.cur.endAt < Date.now() && A2.cur.left > 40 * H && A2.cur.left <= 48 * H, A2.cur);
  const leftAtPause = A2.cur.left;
  const A3 = await api('admin_cycle_resume', {}, ADM);
  ok('resume records who and when, and how long it was paused', !A3.paused && A3.log[0].act === 'resume' && A3.log[0].by === 'root' && A3.log[0].ms >= 50 * H);
  ok('the remaining time is intact after resuming', Math.abs(A3.cur.left - leftAtPause) < 5000 && (await store.get('cycles')).cur.endAt > Date.now() + 40 * H, [A3.cur.left, leftAtPause]);
  ok('play works again after resuming', !!(await api('cycle_play', { fx: g3.id }, me)).code);

  // the deadline: start a game on one fixture (so it is in progress), then move the deadline into the past
  const lw = (await api('room', { code: r2.code }, o2)).players, lW = P.find((p) => p.name === lw.w.name), lB = P.find((p) => p.name === lw.b.name);
  await api('move', { code: r2.code, from: sq('d2'), to: sq('d4') }, lW); await api('move', { code: r2.code, from: sq('d7'), to: sq('d5') }, lB);
  const d2 = await store.get('cycles'); d2.cur.endAt = Date.now() - 1000; d2.next = d2.cur.endAt; for (const x of d2.cur.fx) if (!x.res && !x.room) x.ready = { [x.a]: [1, 1 + 3 * H], [x.b]: [1, 1 + 3 * H] }; for (const n of Object.keys(d2.eat || {})) d2.eat[n] = 0; await store.set('cycles', d2);
  const A4 = await api('admin_cycles', {}, ADM);
  ok('at the deadline cycle 1 closes and cycle 2 opens', A4.cur && A4.cur.n === 2, A4.cur);
  const old = (await store.get('cycles')).hist[0];
  ok('fixtures never started are unplayed; the game in progress is still open', old.n === 1 && old.fx.filter((x) => x.res === 'unplayed').length >= 3 && !old.fx.find((x) => x.id === g2.id).res, old.fx.map((x) => x.res));
  await api('resign', { code: r2.code }, lB);
  const late = await until(async () => { const d = await store.get('cycles'); const x = d.hist[0].fx.find((y) => y.id === g2.id); return x.res ? x : null; });
  ok('that game is recorded for cycle 1 when it ends', late && late.res === (lw.w.name === lW.name ? 'w' : 'b'), late);
  const v2 = await api('cycle_get', {}, me);
  ok('cycle 2 avoids last cycle\'s pairings where it can (4 players: not possible, so repeats are allowed)', v2.cur.fx.length === 3 && v2.last && v2.last.n === 1, v2);
  const away = await api('cycle_away', { days: 7 }, me);
  ok('going Away keeps this cycle\'s games (it applies from the next cycle)', away.cur.fx.length === 3 && away.away && !away.eligible);
  ok('a player with no recent rated game is not in', !(await api('cycle_get', {}, X)).entered);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
