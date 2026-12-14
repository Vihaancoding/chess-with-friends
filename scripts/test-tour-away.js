// Tournament no-shows: at the start, players who haven't been on the site in the last 5 minutes are left out of the
// draw (startTour in lib/app.js). Too few left: refused (the organizer can start with everyone anyway); a scheduled
// start waits for the organizer. Run: node scripts/test-tour-away.js
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY; delete process.env.TOUR_KEEP_AWAY; process.env.ADMIN_KEY = 'k';
const handler = require('../lib/app'), store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const call = (route, body, who) => new Promise((resolve) => handler({ method: 'POST', url: '/api?r=' + route, headers: who ? { 'x-name': who.name, 'x-token': who.token } : {}, body }, { setHeader() {}, writeHead(c) { this.code = c; }, end(s) { let j = {}; try { j = JSON.parse(s); } catch {} resolve({ status: this.code || 200, ...j }); } }));
const tc = { base: 300, inc: 0 };
(async () => {
  const su = async (n) => { const r = await call('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const O = await su('owner'), U = {}; for (const n of ['aa', 'bb', 'cc', 'dd', 'ee']) U[n] = await su(n);
  await call('admin_claim', { key: 'k' }, O);   // an admin: no limit on running tournaments
  const here = async (...ns) => { const o = (await store.get('online')) || { list: {} }; o.list = o.list || {}; for (const n of ns) o.list[n] = { ts: Date.now(), st: 'lobby' }; await store.set('online', o); };
  const gone = async (n, ago) => { const o = await store.get('online'); o.list[n] = { ts: Date.now() - ago, st: 'lobby' }; await store.set('online', o); };
  const mk = async (name, players, extra) => { const c = await call('tour_create', { name, tc, cfg: { kind: 'rr' }, join: false, ...(extra || {}) }, O); for (const p of players) await call('tour_join', { id: c.tour.id }, U[p]); return c.tour.id; };
  const chat = async (id) => (await call('tour_get', { id }, O)).chat.map((x) => x.t).join(' | ');

  console.log('the organizer starts it');
  let id = await mk('Away cup', ['aa', 'bb', 'cc', 'dd', 'ee']);
  await here('owner', 'aa', 'bb', 'cc'); await gone('dd', 20 * 60e3);   // ee never came at all
  let r = await call('tour_start', { id }, O);
  ok('it starts with the players who are here', r.status === 200 && r.tour.phase === 'groups' && r.tour.players.map((p) => p.name).sort().join() === 'aa,bb,cc', r.tour && r.tour.players);
  ok('the left-out players are named to the organizer', (r.left || []).sort().join() === 'dd,ee', r.left);
  ok('nobody left out is in a match', !r.tour.groups.flatMap((g) => g.fixtures).some((f) => ['dd', 'ee'].includes(f.a) || ['dd', 'ee'].includes(f.b)), null);
  ok("the tournament's chat says who was left out", /Left out .*dd, ee|Left out .*ee, dd/.test(await chat(id)), await chat(id));

  console.log('a few minutes away still counts as here');
  id = await mk('Short break', ['aa', 'bb', 'dd']); await gone('dd', 3 * 60e3);
  r = await call('tour_start', { id }, O);
  ok('3 minutes ago: kept', r.status === 200 && r.tour.players.length === 3 && !(r.left || []).length, r);

  console.log('too few here');
  await gone('dd', 20 * 60e3); id = await mk('Empty cup', ['aa', 'dd', 'ee']);
  r = await call('tour_start', { id }, O);
  ok('refused, and the reason says how many are here', r.status === 400 && /Only 1 of the 3 players/.test(r.error), r);
  ok('nothing changed', (await call('tour_get', { id }, O)).tour.phase === 'signup', null);
  r = await call('tour_start', { id, all: true }, O);
  ok('the organizer can start with everyone anyway', r.status === 200 && r.tour.players.length === 3, r);
  ok('others cannot start it', (await call('tour_start', { id: await mk('Xcup', ['aa', 'bb', 'cc']) }, U.aa)).status === 403, null);

  console.log('a scheduled start');
  const sched = async (players) => { const i = await mk('Sched ' + Math.random(), players, { startAt: Date.now() + 120e3 }); const k = 'tour:' + i, t = await store.get(k); await store.set(k, { ...t, startAt: Date.now() - 1000, v: (t.v || 0) + 1 }); return i; };
  await here('aa', 'bb', 'cc');
  id = await sched(['aa', 'bb', 'cc', 'ee']);
  let t = (await call('tour_get', { id }, U.aa)).tour;
  ok('starts by itself without the absent player', t.phase === 'groups' && t.players.map((p) => p.name).sort().join() === 'aa,bb,cc', t.players);
  ok('and says so in its chat', /Left out .*ee/.test(await chat(id)), await chat(id));
  id = await sched(['aa', 'dd', 'ee']);
  t = (await call('tour_get', { id }, U.aa)).tour;
  ok('too few here: it waits for the organizer', t.phase === 'signup' && !t.startAt && /Waiting for the organizer/.test(await chat(id)), [t.phase, await chat(id)]);
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
