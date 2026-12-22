// Tournament deadlines and strikes (tourDeadlines in lib/app.js): a day per match; "I'll play" or opening the match
// keeps a player safe; at the deadline the safe player wins and the other gets a strike, neither: both get a strike
// and nobody wins it automatically: the match waits for the organizer (or is played late); a game on the board is left alone; 3 strikes in 30
// days keep a player out of new tournaments for a week. Run: node scripts/test-tour-deadline.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; process.env.ADMIN_KEY = 'k';
const handler = require('../lib/app'), store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(s) { let j = {}; try { j = JSON.parse(s); } catch {} resolve({ status: this.code || 200, ...j }); } }));
const tc = { base: 300, inc: 0 }, sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
(async () => {
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const O = await su('owner'), U = {}; for (const n of ['aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'gg', 'hh']) U[n] = await su(n);
  await call('admin_claim', { key: 'k' }, O);
  const get = async (id) => (await call('tour_get', { id }, O)).tour;
  const all = (t) => [...(t.groups || []).flatMap((g) => g.fixtures), ...((t.ko && t.ko.rounds) || []).flat()];
  const mk = async (name, kind, players) => { const c = await call('tour_create', { name, tc, cfg: { kind }, join: false }, O); for (const p of players) await call('tour_join', { id: c.tour.id }, U[p]); await call('tour_start', { id: c.tour.id }, O); return c.tour.id; };
  const age = async (id, fn) => { const k = 'tour:' + id, t = await store.get(k); fn(t); t.v = (t.v || 0) + 1; await store.set(k, t); };
  const sweep = () => handler.tourDeadlines(true);

  console.log('knockout');
  let id = await mk('Deadline cup', 'ko', ['aa', 'bb', 'cc', 'dd']);
  await sweep();
  let t = await get(id), ms = all(t).filter((f) => f.a && f.b && !f.res);
  ok('every open match gets a deadline about a day away', ms.length === 2 && ms.every((f) => Math.abs(f.due - Date.now() - 86400e3) < 60e3), ms.map((f) => f.due));
  const [m1, m2] = ms;
  const me1 = (await call('me', {}, U[m1.a]));
  ok('the lobby shows the deadline, and that they are not safe yet', (me1.tourNext || []).some((x) => x.fx === m1.id && x.due && x.safe === false), me1.tourNext);
  ok("only the match's players can say I'll play", (await call('tour_ok', { id, fx: m1.id }, U[m2.a])).status === 403, null);
  await call('tour_ok', { id, fx: m1.id }, U[m1.a]);
  ok("I'll play makes them safe", ((await call('me', {}, U[m1.a])).tourNext || []).some((x) => x.fx === m1.id && x.safe), null);
  await sweep();
  ok('nothing happens before the deadline', all(await get(id)).filter((f) => f.res && f.by === 'noshow').length === 0, null);
  await age(id, (t) => all(t).forEach((f) => { if (f.due) f.due = Date.now() - 1000; }));
  await sweep();
  t = await get(id);
  const r1 = all(t).find((f) => f.id === m1.id), r2 = all(t).find((f) => f.id === m2.id);
  ok('the safe player wins, by the deadline', r1.res === 'a' && r1.by === 'noshow', r1);
  ok('neither safe: nobody wins it automatically, it waits for the organizer', !r2.res && !!r2.held, r2);
  const strikes = async (n) => ((await store.get('user:' + n)).strikes || []).length;
  ok('the player who never came gets a strike, the safe one none', (await strikes(m1.b)) === 1 && (await strikes(m1.a)) === 0, null);
  ok('neither came: both get a strike', (await strikes(m2.a)) === 1 && (await strikes(m2.b)) === 1, null);
  ok('the chat says what happened', /didn't play by the deadline/.test((await call('tour_get', { id }, O)).chat.map((x) => x.t).join(' ')), null);
  await sweep();
  ok('a held match is not struck again on the next check', (await strikes(m2.a)) === 1 && (await strikes(m2.b)) === 1, null);
  ok('the chat says nobody wins it automatically', /Nobody wins it automatically/.test((await call('tour_get', { id }, O)).chat.map((x) => x.t).join(' ')), null);
  ok('the lobby drops the overdue deadline for a held match', !((await call('me', {}, U[m2.a])).tourNext || []).some((x) => x.fx === m2.id && x.due), null);
  await call('tour_award', { id, fx: m2.id, res: 'a' }, O); await sweep(); t = await get(id);
  const fin = all(t).find((f) => f.a && f.b && !f.res);
  ok('the final opens with its own fresh day', fin && fin.due > Date.now() + 86000e3, fin);

  console.log('a game on the board is left alone');
  id = await mk('Live cup', 'ko', ['ee', 'ff']);
  await sweep(); t = await get(id);
  const lf = all(t).find((f) => f.a && f.b && !f.res);
  const code = (await call('tour_play', { id, fx: lf.id }, U[lf.a])).code; await call('tour_play', { id, fx: lf.id }, U[lf.b]);
  const room = await store.get('room:' + code) || {};
  const w = room.players && room.players.w ? room.players.w.name : null, wb = w === lf.a ? U[lf.a] : U[lf.b], bb = w === lf.a ? U[lf.b] : U[lf.a];
  await call('move', { code, from: sq('e2'), to: sq('e4') }, wb); await call('move', { code, from: sq('e7'), to: sq('e5') }, bb);
  await age(id, (t) => all(t).forEach((f) => { if (f.due) f.due = Date.now() - 1000; }));
  await sweep();
  ok('still open while they play', !all(await get(id)).find((f) => f.id === lf.id).res, null);

  console.log('groups');
  id = await mk('Group deadline', 'rr', ['gg', 'hh', 'aa']);
  await sweep(); t = await get(id);
  ok('group matches: a day per two rounds', all(t).every((f) => !f.res || f.by === 'bye'), null);
  await age(id, (t) => { t.started = Date.now() - 10 * 86400e3; });
  await sweep(); t = await get(id);
  ok('overdue group matches nobody played are held, not decided', all(t).filter((f) => f.a && f.b).every((f) => !f.res && f.held), all(t));
  const nn = all(t).find((f) => (f.a === 'gg' && f.b === 'hh') || (f.a === 'hh' && f.b === 'gg'));
  ok('nobody came: no automatic draw', !nn.res, nn);

  console.log('strikes');
  ok('aa has 2 strikes now', (await strikes('aa')) >= 2, await strikes('aa'));
  const u = await store.get('user:bb'); u.strikes = [1, 2, 3].map((i) => ({ ts: Date.now() - i * 1000, tour: 'x', fx: 'k' })); await store.set('user:bb', u);
  const c2 = await call('tour_create', { name: 'Next cup', tc, cfg: { kind: 'ko' }, join: false }, O);
  const j = await call('tour_join', { id: c2.tour.id }, U.bb);
  ok('3 strikes: cannot join a tournament', j.status === 403 && /can't join tournaments until/.test(j.error), j);
  ok('the lobby tells them', (await call('me', {}, U.bb)).banUntil > Date.now(), null);
  u.strikes = [1, 2, 3].map((i) => ({ ts: Date.now() - 31 * 86400e3 - i, tour: 'x', fx: 'k' })); await store.set('user:bb', u);
  ok('strikes clear after 30 days', (await call('tour_join', { id: c2.tour.id }, U.bb)).status === 200, null);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
