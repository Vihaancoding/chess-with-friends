// Inactive players (competitive cycles' mark) lose their tournament matches, but only once the opponent turns up
// (I'll play, or opens the room): nobody wins a match they never showed up for. A game on the board is left to finish;
// two inactive players: the organizer decides.
// Run: node scripts/test-tour-inactive.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; process.env.ADMIN_KEY = 'k';
const handler = require('../lib/app');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(s) { let j = {}; try { j = JSON.parse(s); } catch {} resolve({ status: this.code || 200, ...j }); } }));
const tc = { base: 300, inc: 0 }, sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
(async () => {
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const O = await su('owner'), U = {}; for (const n of ['aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'gg', 'hh', 'ii', 'jj']) U[n] = await su(n);
  await call('admin_claim', { key: 'k' }, O);
  const mark = (n, on = true) => call('admin_cycle_inactive', { name: n, on }, O);
  const get = async (id) => (await call('tour_get', { id }, O)).tour;
  const fxOf = (t, n) => [...(t.groups || []).flatMap((g) => g.fixtures), ...((t.ko && t.ko.rounds) || []).flat()].filter((f) => f.a === n || f.b === n);
  const mk = async (name, kind, players) => { const c = await call('tour_create', { name, tc, cfg: { kind }, join: false }, O); for (const p of players) await call('tour_join', { id: c.tour.id }, U[p]); return c.tour.id; };

  console.log('knockout');
  let id = await mk('Inactive cup', 'ko', ['aa', 'bb', 'cc', 'dd']);
  await call('tour_start', { id }, O);
  let t = await get(id), f = fxOf(t, 'aa')[0], opp = f.a === 'aa' ? f.b : f.a;
  ok('before: aa\'s semi-final is open', !f.res, f);
  await mark('aa');
  t = await get(id); f = fxOf(t, 'aa')[0];
  ok('aa is marked inactive: no automatic win while the opponent has not turned up', !f.res, f);
  await call('tour_ok', { id, fx: f.id }, U[opp]);
  t = await get(id); f = fxOf(t, 'aa')[0];
  ok('the opponent turns up: the semi-final goes to them', f.res && f.by === 'inactive' && (f.res === 'a' ? f.a : f.b) === opp, f);
  ok('the opponent is in the final', t.ko.rounds[1].some((x) => x.a === opp || x.b === opp), t.ko.rounds[1]);
  const other = t.ko.rounds[0].find((x) => !x.res);
  await call('tour_award', { id, fx: other.id, res: 'a' }, O);
  t = await get(id); const fin = t.ko.rounds[1][0], foe = fin.a === opp ? fin.b : fin.a;
  await mark(foe);
  ok('the final is not decided before the other finalist turns up', (await get(id)).phase !== 'done', null);
  const pl = await call('tour_play', { id, fx: fin.id }, U[opp]);
  ok('opening the match counts as turning up', !!pl.code, pl);
  t = await get(id);
  ok('a finalist is marked inactive: the other player is champion', t.phase === 'done' && t.champion === opp && t.ko.rounds[1][0].by === 'inactive', [t.phase, t.champion, t.ko.rounds[1][0]]);
  const g = await call('tour_get', { id }, O);
  ok('the tournament chat says why', g.chat.some((m) => /is inactive/.test(m.t)), g.chat.map((m) => m.t));

  console.log('round robin, a game on the board');
  id = await mk('Live cup', 'rr', ['ee', 'ff', 'gg']);
  await call('tour_start', { id }, O);
  t = await get(id); const live = fxOf(t, 'ee')[0];
  const r1 = await call('tour_play', { id, fx: live.id }, U[live.a]); await call('tour_play', { id, fx: live.id }, U[live.b]);
  const rm = (await call('room', { code: r1.code }, U[live.a]));
  const w = rm.players.w.name; await call('move', { code: r1.code, from: sq('e2'), to: sq('e4') }, U[w]);
  await mark('ee');
  t = await get(id);
  const mine = fxOf(t, 'ee'), still = mine.find((x) => x.id === live.id), rest = mine.filter((x) => x.id !== live.id);
  ok('the match being played is left to finish', !still.res, still);
  ok('ee\'s other match waits for the opponent to turn up', rest.length && rest.every((x) => !x.res), rest);
  for (const x of rest) await call('tour_ok', { id, fx: x.id }, U[x.a === 'ee' ? x.b : x.a]);
  t = await get(id);
  ok('then it goes to the opponent', fxOf(t, 'ee').filter((x) => x.id !== live.id).every((x) => x.by === 'inactive'), fxOf(t, 'ee'));
  ok('matches without ee are untouched', fxOf(t, 'ff').concat(fxOf(t, 'gg')).filter((x) => x.a !== 'ee' && x.b !== 'ee').every((x) => !x.res), null);

  console.log('two inactive players, and a tournament starting after the mark');
  id = await mk('Late cup', 'rr', ['hh', 'ii', 'jj']);
  await mark('hh'); await mark('ii');
  await call('tour_start', { id }, O);
  t = await get(id);
  const hi = t.groups[0].fixtures.find((x) => [x.a, x.b].sort().join() === 'hh,ii');
  ok('marked before the start: nothing is decided at the start', fxOf(t, 'jj').every((x) => !x.res), fxOf(t, 'jj'));
  for (const x of fxOf(t, 'jj')) await call('tour_ok', { id, fx: x.id }, U.jj);
  t = await get(id);
  ok('jj turns up: their matches go to jj', fxOf(t, 'jj').every((x) => x.res && x.by === 'inactive' && (x.res === 'a' ? x.a : x.b) === 'jj'), fxOf(t, 'jj'));
  ok('both inactive: left for the organizer', !hi.res, hi);
  await mark('hh', false); await mark('ii', false);
  ok('marked active again: nothing changes back on its own (the organizer can reverse a result)', (await get(id)).groups[0].fixtures.filter((x) => x.by === 'inactive').length === 2, null);

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
