// Inactive accounts leave competitive cycles (no rated game for 14 days, or every game of a cycle missed) and come back after
// 3 rated games; banned and deleted accounts forfeit their scheduled cycle games to the opponents.
// Run: node scripts/test-cycles-inactive.js (the card check needs Playwright)
process.env.PORT = String(4720 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1';
const Cyc = require('../lib/cycles');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const H = 3600e3, D = 24 * H;

(async () => {
  console.log('the rules');
  const now = 100 * D, doc = Cyc.empty();
  const pl = (name, ...ago) => ({ name, games: ago.map((d) => now - d * D) });
  let r = Cyc.sync(doc, [pl('ann', 1), pl('bob', 15, 20), pl('cat', 13)], now);
  ok('no rated game for 14 days: marked inactive and left out of the draw', r.idle.join() === 'bob' && doc.entered.join() === 'ann,cat' && doc.inact.bob.why === 'idle', [r, doc.entered]);
  ok('an inactive player sees why and how far they are from coming back', JSON.stringify(Cyc.inactView(doc, 'bob', [now - 15 * D])) === JSON.stringify({ why: 'idle', at: now, need: 3, done: 0 }), Cyc.inactView(doc, 'bob', []));
  r = Cyc.sync(doc, [pl('ann', 1), { name: 'bob', games: [now + H, now + 2 * H] }, pl('cat', 13)], now + 3 * H);
  ok('2 rated games after being marked: still out (2/3)', !r.back.length && !doc.entered.includes('bob') && Cyc.inactView(doc, 'bob', [now + H, now + 2 * H]).done === 2, doc.entered);
  r = Cyc.sync(doc, [pl('ann', 1), { name: 'bob', games: [now + H, now + 2 * H, now + 3 * H] }, pl('cat', 13)], now + 4 * H);
  ok('3 rated games: back in from the next draw', r.back.join() === 'bob' && doc.entered.includes('bob') && !doc.inact.bob, [r, doc.entered]);
  ok('a player known only by the last-game time on the rating is not idle', Cyc.sync(Cyc.empty(), [{ name: 'dov', games: [], last: now - D }], now).idle.length === 0);

  // a cycle where cat never shows up, and dov only misses one game
  const cd = Cyc.empty(), ents = ['ann', 'bob', 'cat', 'dov'].map((name, i) => ({ name, r: 1500 + i * 10 }));
  cd.entered = ents.map((e) => e.name);
  const c = Cyc.open(cd, ents, 0);
  for (const f of c.fx) {
    if (f.a === 'cat' || f.b === 'cat') { const o = f.a === 'cat' ? f.b : f.a; f.ready = { [o]: [1] }; continue; }   // cat never presses Play
    if ([f.a, f.b].includes('dov') && [f.a, f.b].includes('bob')) { f.ready = { bob: [1] }; continue; }              // dov misses this one
    f.res = 'draw';
  }
  const out = Cyc.close(cd, 48 * H);
  ok('missed every game of a cycle: marked inactive and out of the next draw', out.inactive.join() === 'cat' && cd.inact.cat.why === 'ns' && !cd.entered.includes('cat'), [out.inactive, cd.entered]);
  ok('missing one game is a no-show, not inactive', !cd.inact.dov && cd.entered.includes('dov'), cd.inact);

  console.log('banned and deleted accounts forfeit');
  const gd = Cyc.empty(), ge = ['ann', 'bob', 'cat', 'dov', 'eve', 'fay'].map((name, i) => ({ name, r: 1500 + i * 10 }));
  gd.entered = ge.map((e) => e.name);
  const g = Cyc.open(gd, ge, 0);
  const bobs = g.fx.filter((f) => f.a === 'bob' || f.b === 'bob');
  bobs[0].res = bobs[0].w === 'bob' ? 'w' : 'b';                       // one game already won by bob: stays
  bobs[1].room = 'LIVE1';                                              // one being played right now: finishes normally
  const won = Cyc.forfeit(gd, 'bob', 'ban', 5 * H, (f) => f.room === 'LIVE1');
  ok('every unplayed game goes to the opponent; a finished one and a live one are left alone', won.length === bobs.length - 2 && bobs.slice(2).every((f) => f.why === 'gone' && Cyc.resultFor(f, 'bob') === 'forfeit' && Cyc.resultFor(f, f.a === 'bob' ? f.b : f.a) === 'fwin') && !bobs[1].res && Cyc.resultFor(bobs[0], 'bob') === 'win', won);
  ok('the opponent gets a full point; the banned player is out of the draw', (() => { const o = won[0] && won[0].opp, st = Cyc.standings(g, Cyc.groupOf(g, o)).find((x) => x.name === o); return st && st.pts === 1 && st.w === 1; })() && !gd.entered.includes('bob'), Cyc.standings(g));
  Cyc.record(gd, bobs[1].id, 'LIVE1', null, {}, 6 * H);
  ok('the live game is aborted later: it goes to the opponent too', bobs[1].why === 'gone' && Cyc.resultFor(bobs[1], 'bob') === 'forfeit', bobs[1]);
  const o2 = Cyc.close(gd, 48 * H);
  ok('no strike, penalty or inactive mark for the forfeits', !o2.strikes.includes('bob') && !o2.pens.some((p) => p.name === 'bob') && !gd.inact.bob, o2);
  ok('an unban lets them be drawn again', Cyc.unforfeit(gd, 'bob') && !gd.gone.bob && Cyc.sync(gd, [{ name: 'bob', games: [48 * H] }], 49 * H).idle.length === 0 && gd.entered.includes('bob'), gd.entered);

  console.log('an admin marks an account inactive');
  const ad = Cyc.empty(), ae = ['ann', 'bob', 'cat', 'dov'].map((name, i) => ({ name, r: 1500 + i * 10 }));
  ad.entered = ae.map((e) => e.name);
  const ac = Cyc.open(ad, ae, 0), annFx = ac.fx.filter((f) => f.a === 'ann' || f.b === 'ann');
  const aw = Cyc.markInactive(ad, 'ann', 'root', H);
  ok('out of the draw, logged with who did it, and her unplayed games go to the opponents', ad.inact.ann.why === 'admin' && ad.inact.ann.by === 'root' && !ad.entered.includes('ann') && ad.log[0].act === 'inactive' && aw.length === annFx.length && annFx.every((f) => Cyc.resultFor(f, f.a === 'ann' ? f.b : f.a) === 'fwin'), [ad.inact, aw]);
  ok('marking again changes nothing', Cyc.markInactive(ad, 'ann', 'root', 2 * H) === null);
  Cyc.sync(ad, [{ name: 'ann', games: [2 * H, 3 * H, 4 * H, 5 * H] }], 6 * H);
  ok('playing rated games does not bring her back: only an admin can', !!ad.inact.ann && !ad.entered.includes('ann') && Cyc.inactView(ad, 'ann', []).need === 0, ad.inact);
  ok('an admin marks her active: back in from the next draw', Cyc.markActive(ad, 'ann', 'root', 7 * H) && Cyc.sync(ad, [{ name: 'ann', games: [5 * H] }], 8 * H) && ad.entered.includes('ann') && ad.log[0].act === 'active', ad.entered);

  console.log('through the server');
  const origLog = console.log; console.log = () => {}; require('../server.js'); console.log = origLog;
  const store = require('../lib/store'), app = require('../lib/app');
  const PORT = process.env.PORT;
  const api = async (route, body, who) => { const x = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: x.status, ...(await x.json()) }; };
  await sleep(300);
  const su = async (n) => { const x = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: x.name, token: x.token }; };
  const activate = async (who, rr, last = Date.now()) => { const k = 'user:' + who.name.toLowerCase(), x = await store.get(k); await store.set(k, { ...x, ratings: { blitz: { r: rr, rd: 60, vol: 0.06, n: 40, last, hist: [[last, rr]] } } }); const lb = (await store.get('lb')) || {}; lb[x.name] = { ratings: require('../lib/rating').summary({ ratings: { blitz: { r: rr, rd: 60, vol: 0.06, n: 40 } } }), w: 0, l: 0, d: 0 }; await store.set('lb', lb); };
  const P = {}; for (const n of ['ann', 'bob', 'cat', 'dov', 'eve', 'fay']) P[n] = await su(n);
  const ADM = await su('root'); await api('admin_claim', { key: 'k' }, ADM);
  for (const [i, n] of Object.keys(P).entries()) await activate(P[n], 1500 + i * 30);
  await app.cycleSweep();
  let d = await store.get('cycles');
  ok('a cycle opens with all six', d.cur && d.cur.players.length === 6, d.cur && d.cur.players);
  const oppOf = (f, n) => (f.a === n ? f.b : f.a);

  // a ban: the same path every ban takes (fair-play decision, community vote, admin)
  const bu = await store.get('user:bob'); bu.banUntil = Date.now() + 7 * D; await store.set('user:bob', bu); await app.banChanged(bu);
  d = await store.get('cycles');
  const bf = d.cur.fx.filter((f) => f.a === 'bob' || f.b === 'bob');
  ok('banned: all of bob\'s cycle games go to the opponents', bf.length && bf.every((f) => f.why === 'gone' && f.ns.join() === 'bob') && !d.entered.includes('bob') && d.gone.bob.why === 'ban', bf);
  const bo = oppOf(bf[0], 'bob'), bv = await api('cycle_get', {}, P[bo]);
  ok('the opponent sees a win: completed, opponent forfeited', bv.cur.fx.some((f) => f.opp === 'bob' && f.res === 'fwin' && f.gone), bv.cur.fx);

  // a deleted account
  const del = await api('admin_delete', { name: 'cat' }, ADM);
  d = await store.get('cycles');
  const cf = d.cur.fx.filter((f) => (f.a === 'cat' || f.b === 'cat') && !(f.a === 'bob' || f.b === 'bob'));
  ok('deleted: cat\'s cycle games go to the opponents', del.ok && cf.length && cf.every((f) => f.why === 'gone' && f.ns.join() === 'cat') && d.gone.cat.why === 'deleted', cf);

  // the deadline: eve never shows up; fay's last rated game is 20 days old
  d = await store.get('cycles');
  for (const f of d.cur.fx) if (!f.res) f.ready = Object.fromEntries([f.a, f.b].filter((n) => n !== 'eve').map((n) => [n, [1]]));
  d.cur.endAt = Date.now() - 1000; d.next = d.cur.endAt; await store.set('cycles', d);
  await activate(P.fay, 1650, Date.now() - 20 * D);
  await app.cycleSweep();
  d = await store.get('cycles');
    ok('eve missed every game she could play (her games vs bob and cat were forfeits): marked inactive', d.inact.eve && d.inact.eve.why === 'ns', d.inact);
  ok('fay: no rated game for 20 days, marked inactive', d.inact.fay && d.inact.fay.why === 'idle', d.inact);
  ok('neither is in the next draw, nor are bob and cat', ['eve', 'fay', 'bob', 'cat'].every((n) => !d.entered.includes(n)) && !(d.cur && d.cur.players.some((n) => ['eve', 'fay', 'bob', 'cat'].includes(n))), [d.entered, d.cur && d.cur.players]);
  const fv = await api('cycle_get', {}, P.fay);
  ok('the card data says why, and 0 of 3 games toward coming back', fv.inactive && fv.inactive.why === 'idle' && fv.inactive.need === 3 && fv.inactive.done === 0, fv.inactive);
  const play = await api('create', { tc: { base: 300, inc: 0 } }, P.fay);
  ok('an inactive player can still create a normal game', !!play.code, play);

  if (process.env.SHOT || true) {
    const { chromium } = require('playwright');
    const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, P.fay);
    await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#cycBody .cyhead', { timeout: 8000 });
    const note = await p.textContent('#cycBody');
    ok('the cycle card: marked inactive, normal games work, 3 more rated games to get back in', /Marked inactive/.test(note) && /No rated game for 14 days/.test(note) && /Play 3 more rated games \(0\/3\)/.test(note), note.slice(0, 300));
    if (process.env.SHOT) await (await p.$('#cyclecard')).screenshot({ path: process.env.SHOT + '-inactive.png' });
    await br.close();
  }

  // three rated games later fay is back
  const fu = await store.get('user:fay'), t0 = Date.now(); fu.ratings.blitz.hist.push([t0 + 1, 1650], [t0 + 2, 1655], [t0 + 3, 1660]); fu.ratings.blitz.last = t0 + 3; await store.set('user:fay', fu);
  d = await store.get('cycles'); if (d.cur) { d.cur.endAt = Date.now() - 1000; d.next = d.cur.endAt; for (const f of d.cur.fx) if (!f.res) f.ready = { [f.a]: [1], [f.b]: [1] }; await store.set('cycles', d); }
  await app.cycleSweep();
  d = await store.get('cycles');
  ok('after 3 rated games fay is back in the draw', !d.inact.fay && (d.entered.includes('fay') || (d.cur && d.cur.players.includes('fay'))), [d.inact, d.entered]);

  // the admin page
  const notAdmin = await api('admin_cycle_inactive', { name: 'dov' }, P.ann);
  ok('only admins can mark accounts inactive', notAdmin.status === 403, notAdmin.status);
  const mk = await api('admin_cycle_inactive', { name: 'dov', on: true }, ADM);
  d = await store.get('cycles');
  ok('admin marks dov inactive: in the list, by root', mk.status === 200 && mk.inactive.some((x) => x.name === 'dov' && x.why === 'admin' && x.by === 'root') && d.inact.dov.why === 'admin', mk.inactive);
  const dv = await api('cycle_get', {}, P.dov);
  ok('dov sees he was marked inactive by an admin, with no games-to-play count', dv.inactive && dv.inactive.why === 'admin' && dv.inactive.need === 0, dv.inactive);
  {
    const { chromium } = require('playwright');
    const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    p.on('dialog', (x) => x.accept());
    await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); localStorage.setItem('chess:whatsnew', 'x'); }, ADM);
    await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)', { timeout: 8000 });
    await p.evaluate(() => enterAdmin('servers')); await p.waitForSelector('#adCyIn', { timeout: 8000 });
    ok('the admin page lists inactive accounts with why, and a Mark active button', /dov · by root/.test(await p.textContent('#adCyc')) && !!(await p.$('[data-adcyact="dov"]')), null);
    await p.fill('#adCyInName', 'ann'); await p.click('#adCyIn');
    await p.waitForSelector('[data-adcyact="ann"]', { timeout: 8000 }).catch(() => {});
    ok('typing a name and pressing Mark inactive marks them', ((await store.get('cycles')).inact.ann || {}).why === 'admin' && /Marked ann inactive/.test(await p.textContent('#adCyc')), (await store.get('cycles')).inact);
    if (process.env.SHOT) await (await p.$('#adCyc')).screenshot({ path: process.env.SHOT + '-admin.png' });
    await p.click('[data-adcyact="dov"]'); await sleep(800);
    ok('Mark active takes dov off the list', !(await store.get('cycles')).inact.dov && !(await p.$('[data-adcyact="dov"]')), (await store.get('cycles')).inact);
    await br.close();
  }

  // an unban
  delete bu.banUntil; await store.set('user:bob', bu); await app.banChanged(bu);
  d = await store.get('cycles');
  ok('unbanned: bob can be drawn again', !d.gone.bob, d.gone);

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
