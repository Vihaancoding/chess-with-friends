// Competitive cycles, the close-out rules through the real server: proposed times, preferred hours, Away, reports and an admin
// void, the abort rule, reminders, ready evidence at the deadline (no-show / completed / scheduling failure), the 30-day grace,
// strikes, bounded rating deductions (labelled, reversible by an admin), sitting out, auto-Away, the profile record and admin
// settings. Run: node scripts/test-cycles-rules.js
process.env.PORT = String(4670 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const H = 3600e3, D = 24 * H;
const until = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(100); } return null; };
const edit = async (fn) => { const d = await store.get('cycles'); fn(d); await store.set('cycles', d); };

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const activate = async (who, r) => { const k = 'user:' + who.name.toLowerCase(), x = await store.get(k), rec = { r, rd: 60, vol: 0.06, n: 40, last: Date.now() }; await store.set(k, { ...x, ratings: { blitz: rec } }); const lb = (await store.get('lb')) || {}; lb[x.name] = { ratings: { blitz: { r, prov: false, n: 40 } }, w: 0, l: 0, d: 0 }; await store.set('lb', lb); };
  const setR = async (who, r) => { const k = 'user:' + who.name.toLowerCase(), x = await store.get(k); await store.set(k, { ...x, ratings: { blitz: { r, rd: 60, vol: 0.06, n: 40 } } }); };
  const P = [await su('ana'), await su('ben'), await su('cat'), await su('dov')], ADM = await su('root');
  for (const [i, p] of P.entries()) await setR(p, 1500 + i * 20);
  await api('admin_claim', { key: 'k' }, ADM);
  for (const [i, p] of P.entries()) await activate(p, 1500 + i * 20);
  await api('admin_cycles', {}, ADM);
  const fxOf = async (a, b) => (await store.get('cycles')).cur.fx.find((f) => (f.a === a.name && f.b === b.name) || (f.a === b.name && f.b === a.name));
  const [A, B, C, Dv] = P;
  ok('cycle 1 is open with all six pairings', (await store.get('cycles')).cur.fx.length === 6);

  console.log('times, hours and Away');
  const f01 = await fxOf(A, B);
  ok('a time before the deadline can be proposed', (await api('cycle_propose', { fx: f01.id, at: Date.now() + 2 * H }, A)).status === 200);
  ok('a time after the deadline cannot', (await api('cycle_propose', { fx: f01.id, at: Date.now() + 60 * H }, A)).status === 400);
  ok('the proposer cannot accept their own proposal', (await api('cycle_propose', { fx: f01.id, accept: true }, A)).status === 400);
  const pv = await api('cycle_propose', { fx: f01.id, accept: true }, B);
  ok('the opponent accepts it and both see it', pv.cur.fx.find((x) => x.id === f01.id).prop.ok === true);
  await api('cycle_pref', { hours: [18, 22] }, C);
  const f02 = await fxOf(A, C);
  ok("preferred hours are saved and shown to the opponent", (await api('cycle_get', {}, A)).cur.fx.find((x) => x.id === f02.id).oppHours.join() === '18,22');
  ok('equal hours are refused', (await api('cycle_pref', { hours: [5, 5] }, C)).status === 400);
  const aw = await api('cycle_away', { days: 7 }, Dv);
  ok('Away for 7 days: not eligible for the next cycle', aw.away > Date.now() + 6 * D && !aw.eligible);
  const aw2 = await api('cycle_away', { days: 0 }, Dv);
  ok('Away can be ended', !aw2.away && aw2.eligible);

  console.log('report and void');
  const f23 = await fxOf(C, Dv);
  const g = await api('cycle_play', { fx: f23.id }, C); await api('cycle_play', { fx: f23.id }, Dv);
  const rm = await api('room', { code: g.code }, C), W = rm.players.w.name === C.name ? C : Dv, Bk = W === C ? Dv : C;
  await api('move', { code: g.code, from: sq('e2'), to: sq('e4') }, W); await api('move', { code: g.code, from: sq('e7'), to: sq('e5') }, Bk);
  ok('a player can report a technical problem', (await api('cycle_report', { fx: f23.id, why: 'my connection died' }, C)).status === 200);
  const ad = await api('admin_cycles', {}, ADM);
  ok('the admin sees the report', ad.reports.some((r) => r.fx === f23.id && r.by === C.name && /connection/.test(r.why)), ad.reports);
  ok('players cannot void games', (await api('admin_cycle_void', { fx: f23.id }, C)).status === 403);
  const av = await api('admin_cycle_void', { fx: f23.id }, ADM);
  const fv = await until(async () => { const f = await fxOf(C, Dv); return f.room === null ? f : null; });
  ok('void: the game is aborted (unrated), the fixture can be played again and the report is closed', av.status === 200 && fv && !fv.res && !av.reports.length && (await store.get('room:' + g.code)).aborted, fv);
  ok('a void blames nobody', fv && !Object.keys(fv.aborts || {}).length);

  console.log('abort rule');
  const ab1 = await api('cycle_play', { fx: f01.id }, A); await api('cycle_play', { fx: f01.id }, B);
  await api('resign', { code: ab1.code }, A);
  const fa = await until(async () => { const f = await fxOf(A, B); return f.room === null ? f : null; });
  ok('a first abort (resign before move 2) frees the fixture', fa && !fa.res && fa.aborts[A.name] === 1, fa);
  const ab2 = await api('cycle_play', { fx: f01.id }, A); await api('cycle_play', { fx: f01.id }, B);
  await api('resign', { code: ab2.code }, A);
  const fb = await until(async () => { const f = await fxOf(A, B); return f.res ? f : null; });
  ok('a second abort by the same player is a no-show for them', fb && fb.why === 'abort' && fb.ns.join() === A.name, fb);
  ok('…and the opponent\'s game counts as completed', (await api('cycle_get', {}, B)).cur.fx.find((x) => x.id === f01.id).res === 'fwin' && (await api('cycle_get', {}, A)).cur.fx.find((x) => x.id === f01.id).res === 'noshow');

  console.log('reminders');
  await edit((d) => { d.cur.endAt = Date.now() + 23 * H; d.cur.openAt = Date.now() - 25 * H; });
  await api('admin_cycles', {}, ADM);
  ok('24 h before the deadline the reminder goes out once', (await store.get('cycles')).cur.rem.join() === '24');
  await edit((d) => { d.cur.endAt = Date.now() + 5 * H; });
  await api('admin_cycles', {}, ADM);
  ok('…and again 6 h before', (await store.get('cycles')).cur.rem.join() === '24,6');

  console.log('the deadline: evidence, grace, strikes, deductions');
  // ben used his free no-show 10 days ago; dov has missed every game of the last cycle
  const t = Date.now(), ev = (n) => ({ [n]: [t - 10 * H] });   // one press of Play = showed up
  await edit((d) => {
    d.rel[B.name] = { owed: 3, played: 2, ns: [t - 10 * D], st: 0, sit: 0, miss: 0 };
    d.rel[Dv.name] = { owed: 3, played: 0, ns: [], st: 0, sit: 0, miss: 1 };
    const f = (a, b) => d.cur.fx.find((x) => (x.a === a.name && x.b === b.name) || (x.a === b.name && x.b === a.name));
    f(A, Dv).ready = ev(A.name);                                    // only ana was ready: dov is a no-show, ana's game is completed
    f(A, C).ready = { ...ev(A.name), ...ev(C.name) };               // both ready, never together: scheduling failure
                                                                    // ben and cat: neither showed up, both are no-shows
    d.cur.endAt = Date.now() - 1000; d.next = d.cur.endAt;
    for (const n of Object.keys(d.eat)) d.eat[n] = 0;
  });
  const benBefore = (await store.get('user:ben')).ratings.blitz.r;
  const ad2 = await api('admin_cycles', {}, ADM);
  const old = (await store.get('cycles')).hist[0], F = (a, b) => old.fx.find((x) => (x.a === a.name && x.b === b.name) || (x.a === b.name && x.b === a.name));
  ok('only one side showed up (one press of Play): the other is a no-show', F(A, Dv).why === 'ns' && F(A, Dv).ns.join() === Dv.name, F(A, Dv));
  ok('both showed up but never played: nobody blamed', F(A, C).why === 'sched' && !F(A, C).ns.length);
  ok('neither showed up: both are no-shows', F(B, C).ns.length === 2);
  const rel = (await store.get('cycles')).rel;
  ok("ana: her own no-show (the abort) is her free one in 30 days, no strike", rel[A.name].st === 0 && rel[A.name].ns.length === 1 && rel[A.name].played === 1 && rel[A.name].owed === 2, rel[A.name]);
  ok('ben: grace already used, so two no-shows = two strikes = sits out the next 2 cycles', rel[B.name].sit === 3 && rel[B.name].st === 0, rel[B.name]);
  ok('cat: showed up for the voided game (nobody blamed); her one no-show is free', rel[C.name].st === 0 && rel[C.name].owed === 1, rel[C.name]);
  ok('dov: missed every game two cycles running: set Away', (await store.get('cycles')).away[Dv.name] > Date.now() + 29 * D);
  const adj = (await store.get('cycles')).adj, benAdj = adj.find((x) => x.name === B.name);
  ok('deductions: 5 points per strike, at most 15 per cycle, none for the free no-show', benAdj && benAdj.pts === 10 && !adj.find((x) => x.name === A.name) && !adj.find((x) => x.name === C.name) && adj.find((x) => x.name === Dv.name).pts === 5, adj);
  const ben = (await store.get('user:ben')).ratings.blitz;
  ok("ben's Normal rating drops by 10 as a labelled entry, rd and volatility untouched", Math.round(benBefore - ben.r) === 10 && ben.rd === 60 && ben.vol === 0.06 && /cycle no-show -10/.test(ben.hist[ben.hist.length - 1][2]), ben);
  await api('admin_cycles', {}, ADM);
  ok('applied once only', Math.round(benBefore - (await store.get('user:ben')).ratings.blitz.r) === 10);
  ok('the next cycle does not open: ben sits out and dov is Away (fewer than 4)', !ad2.cur && !(await store.get('cycles')).cur, ad2.cur);
  const bv = await api('cycle_get', {}, B);
  ok('ben sees his record and the sit-out', bv.rel.sitUntil === 3 && !bv.eligible && bv.rel.played === 3 && bv.rel.owed === 6, bv.rel);
  const prof = await api('profile', { name: 'ben' }, A);
  ok('the profile shows the cycle record ("3 of 6 played")', prof.cycle && prof.cycle.played === 3 && prof.cycle.owed === 6, prof.cycle);

  console.log('admin');
  ok('players cannot reverse deductions', (await api('admin_cycle_unpen', { id: benAdj.id }, B)).status === 403);
  const un = await api('admin_cycle_unpen', { id: benAdj.id }, ADM);
  const ben2 = (await store.get('user:ben')).ratings.blitz;
  ok('an admin reverses a deduction (logged in the rating history)', un.status === 200 && Math.abs(ben2.r - benBefore) < 0.01 && /reversed \+10/.test(ben2.hist[ben2.hist.length - 1][2]) && un.adj.find((x) => x.id === benAdj.id).reversed.by === 'root');
  ok('…only once', (await api('admin_cycle_unpen', { id: benAdj.id }, ADM)).status === 400);
  const st = await api('admin_cycle_settings', { tc: { base: 600, inc: 0 }, penalty: false }, ADM);
  ok('settings: time control for the next cycle and penalties off, logged', st.set.tc.base === 600 && st.set.penalty === false && st.log[0].act === 'set');
  ok('an unknown time control is refused', (await api('admin_cycle_settings', { tc: { base: 7, inc: 0 } }, ADM)).status === 400);
  ok('players see the next time control', (await api('cycle_get', {}, A)).nextTc.base === 600);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
