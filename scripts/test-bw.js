// The monthly data meter (lib/bw.js): bytes counted by server.js add up in the store, pages are told to check in less
// often near the host's cap, admins are warned, and players with no picture aren't asked for one on every redraw.
// Run: node scripts/test-bw.js (the last part needs Playwright)
process.env.PORT = String(4700 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1'; process.env.NO_BW_METER = '1';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const store = require('../lib/store'), BW = require('../lib/bw');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await sleep(300);
  console.log('the meter');
  ok('off until started: nothing changes', BW.level() === 1 && !BW.view().on, BW.view());
  const timer = BW.start(store, 3600e3); clearInterval(timer);
  await sleep(50);
  BW.add(1000); BW.add(2500); await BW.flush();
  const m = new Date().toISOString().slice(0, 7), saved = await store.get('bwmeter:' + m);
  ok('bytes are added up in the store, per month', saved && saved.used === 3500, saved);
  BW.add(500); await BW.flush();
  ok('…and keep adding up', (await store.get('bwmeter:' + m)).used === 4000 && BW.view().used === 4000, BW.view());
  ok('the cap is 5 GB unless BW_LIMIT_GB says otherwise', BW.LIMIT === 5e9, BW.LIMIT);
  ok('well under the cap: normal speed, no warning', BW.level() === 1 && !BW.view().warn, BW.view());
  BW._set(3.1e9); ok('past 60 %: admins are warned, speed unchanged', BW.view().warn && BW.level() === 1, BW.view());
  BW._set(3.8e9); ok('past 75 %: pages check in 2x less often', BW.level() === 2, BW.view());
  BW._set(4.6e9); ok('past 90 %: 4x less often', BW.level() === 4, BW.view());

  console.log('what pages are told');
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('amy'), Ad = await su('boss');
  await api('admin_claim', { key: 'k' }, Ad).catch(() => null);
  let me = await api('me', {}, A);
  ok('players get the slow-down, not the numbers', me.slow === 4 && !me.bw, { slow: me.slow, bw: me.bw });
  const u = await store.get('user:boss'); u.admin = true; await store.set('user:boss', u);
  me = await api('me', {}, Ad);
  ok('admins also get the numbers', me.bw && me.bw.used === 4.6e9 && me.bw.limit === 5e9, me.bw);
  const ov = await api('admin_overview', {}, Ad);
  ok('the admin page has the month\'s total', ov.bw && ov.bw.on && ov.bw.used === 4.6e9, ov.bw);
  BW._set(1e6); me = await api('me', {}, A);
  ok('back under: normal speed', me.slow == null, me.slow);

  console.log('in the browser');
  const { chromium } = require('playwright');
  const others = []; for (let i = 0; i < 6; i++) others.push(await su('nopic' + i));
  for (const o of others) await api('me', {}, o);                    // online
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/fonts\.g|jsdelivr/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, Ad);
  const av = []; p.on('request', (r) => { if (/r=avatar/.test(r.url())) av.push(r.url()); });
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)'); await p.waitForFunction(() => /nopic5/.test(document.querySelector('#onlinelist').textContent));
  await sleep(1500); const first = av.length;
  for (let i = 0; i < 3; i++) { await p.evaluate(() => { onlineSig = ''; pollLobby(true); }); await sleep(700); }
  ok('players with no picture are asked for once, not on every redraw', first > 0 && av.length === first, { first, after: av.length, extra: av.slice(first) });
  BW._set(3.2e9); await p.evaluate(() => pollLobby(true)); await sleep(800);
  ok('an admin sees the data warning on the home page', /free data/.test(await p.textContent('#announce')), await p.textContent('#announce'));
  BW._set(3.9e9); await p.evaluate(() => pollLobby(true)); await sleep(800);
  ok('the page slows its checks when told to', (await p.evaluate(() => SLOW)) === 2, null);
  await p.evaluate(() => openAdmin && openAdmin()).catch(() => {});
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
