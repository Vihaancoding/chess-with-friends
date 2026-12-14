// A tournament match of several games keeps its score when its room expires between games (it used to restart at 0-0).
// Run: node scripts/test-tour-resume.js
process.env.TOUR_KEEP_AWAY = '1';   // players here are never "on the site" (startTour in lib/app.js)
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; process.env.ADMIN_KEY = 'k';
const handler = require('../lib/app'), store = require('../lib/store'), Match = require('../public/match.js');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(b) { let j = {}; try { j = JSON.parse(b || '{}'); } catch {} resolve({ status: this.code, ...j }); } }));
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const MATE = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const P = {}; for (const n of ['ann', 'bob', 'cat', 'dan']) P[n] = await su(n);
  await call('admin_claim', { key: 'k' }, P.ann);
  let r = await call('tour_create', { name: 'Bo3 Cup', tc: { base: 300, inc: 0 }, cfg: { kind: 'gko', size: 4, adv: 2, gn: 3, kn: 3, max: 8 } }, P.ann);
  const id = r.tour.id;
  for (const n of ['bob', 'cat', 'dan']) await call('tour_join', { id }, P[n]);
  r = await call('tour_start', { id }, P.ann);
  const f = r.tour.groups[0].fixtures[0];
  const a = await call('tour_play', { id, fx: f.id }, P[f.a]); await call('tour_play', { id, fx: f.id }, P[f.b]);
  let room = await call('room', { code: a.code }, P[f.a]);
  const white1 = room.players.w.name;
  for (const [i, u] of MATE.entries()) await call('move', { code: a.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, P[i % 2 ? room.players.b.name : white1]);
  await sleep(200);
  room = await call('room', { code: a.code }, P[f.a]);
  const pts1 = Match.score(room.match).pts;
  ok('best of 3: game 1 won, 1-0', room.match.games.length === 1 && pts1[white1] === 1, room.match);
  r = await call('tour_get', { id }, P.ann);
  const fx = r.tour.groups.flatMap((g) => g.fixtures).find((x) => x.id === f.id);
  ok('the score so far is kept with the tournament', fx.mp && fx.mp.games.length === 1 && !fx.res, fx.mp);
  // the room expires between games (it used to: after 3 idle hours)
  await store.del('room:' + a.code);
  const again = await call('tour_play', { id, fx: f.id }, P[f.b]);
  room = await call('room', { code: again.code }, P[f.b]);
  const pts2 = Match.score(room.match).pts;
  ok('reopened after the room expired: still 1-0, not 0-0', room.match.games.length === 1 && pts2[white1] === 1, room.match);
  ok('and colours alternate: game 1\'s Black is White now', room.players.w.name !== white1, room.players);
  // game 2 then decides it as usual
  const white2 = room.players.w.name;
  for (const [i, u] of MATE.entries()) await call('move', { code: again.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, P[i % 2 ? room.players.b.name : white2]);
  await sleep(200);
  room = await call('room', { code: again.code }, P[f.b]);
  ok('game 2 counts on top: 1-1', room.match.games.length === 2 && Match.score(room.match).pts[white1] === 1 && Match.score(room.match).pts[white2] === 1, room.match);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
