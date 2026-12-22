// An admin pauses a server: tournament deadlines and forfeits stop, players see why, and on resume the deadlines move on
// by the time the server was paused. Only admins can pause. Run: node scripts/test-server-pause.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; process.env.ADMIN_KEY = 'k';
const handler = require('../lib/app'), store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(s) { let j = {}; try { j = JSON.parse(s); } catch {} resolve({ status: this.code || 200, ...j }); } }));
const tc = { base: 300, inc: 0 };
(async () => {
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const O = await su('owner'), U = {}; for (const n of ['aa', 'bb', 'cc', 'dd']) U[n] = await su(n);
  await call('admin_claim', { key: 'k' }, O);
  const get = async (id) => (await call('tour_get', { id }, O)).tour;
  const all = (t) => [...(t.groups || []).flatMap((g) => g.fixtures), ...((t.ko && t.ko.rounds) || []).flat()];
  const age = async (id, fn) => { const k = 'tour:' + id, t = await store.get(k); fn(t); t.v = (t.v || 0) + 1; await store.set(k, t); };
  const sweep = () => handler.tourDeadlines(true);
  const c = await call('tour_create', { name: 'Pause cup', tc, cfg: { kind: 'ko' }, join: false }, O), id = c.tour.id;
  for (const p of ['aa', 'bb', 'cc', 'dd']) await call('tour_join', { id }, U[p]);
  await call('tour_start', { id }, O);
  await sweep();
  let t = await get(id); const m = all(t).find((f) => f.a && f.b && !f.res);
  await call('tour_ok', { id, fx: m.id }, U[m.a]);

  ok('a player cannot pause the server', (await call('admin_server_edit', { id: '1', pause: true }, U.aa)).status === 403, null);
  ok('an admin pauses it', (await call('admin_server_edit', { id: '1', pause: true }, O)).ok === true, null);
  ok('players are told the server is paused', (await call('me', {}, U.aa)).user.srvPaused === true, null);
  ok('the admin list shows it paused', !!(await call('admin_servers', {}, O)).servers.find((x) => x.id === '1').paused, null);
  await age(id, (t) => all(t).forEach((f) => { if (f.due) f.due = Date.now() - 1000; }));
  await sweep();
  t = await get(id);
  ok('while paused, a passed deadline decides nothing', all(t).filter((f) => f.by === 'noshow').length === 0, all(t));
  ok('and nobody gets a strike', !((await store.get('user:' + m.b)).strikes || []).length, null);

  // resume after (pretend) two hours: the deadlines move on by two hours
  const s = await store.get('servers') || { list: [{ id: '1', name: 'Server 1', code: null }], next: 2 };
  if (!s.list[0].paused) { console.log('  ✗ no pause stored'); process.exit(1); }
  s.list[0].paused.at -= 2 * 3600e3; s.v = (s.v || 0) + 1; await store.set('servers', s);
  const before = all(await get(id)).find((f) => f.id === m.id).due;
  ok('an admin resumes it', (await call('admin_server_edit', { id: '1', pause: false }, O)).ok === true, null);
  const after = all(await get(id)).find((f) => f.id === m.id).due;
  ok('the deadline moved on by the time it was paused', Math.abs(after - before - 2 * 3600e3) < 5000, [before, after]);
  ok('players no longer see the pause', !(await call('me', {}, U.aa)).user.srvPaused, null);
  await age(id, (t) => all(t).forEach((f) => { if (f.due) f.due = Date.now() - 1000; }));
  await sweep();
  ok('after resuming, deadlines work again', all(await get(id)).some((f) => f.by === 'noshow'), all(await get(id)));

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
