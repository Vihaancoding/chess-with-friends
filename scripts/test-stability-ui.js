// Browser stability: timers that must not pile up when moving between screens, screens that must not get stuck after a
// failed request, and slow answers for a page you already left that must not paint over the one you are on.
// Run: node scripts/test-stability-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4960 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await p.addInitScript((u) => {
    localStorage.setItem('chess:user', JSON.stringify(u)); localStorage.setItem('chess:help', '0');
    // count the live intervals per callback name, so a timer left running by an earlier screen shows up
    const si = window.setInterval, ci = window.clearInterval, live = new Map();
    window.__iv = live;
    window.setInterval = function (fn, ms, ...a) { const id = si.call(window, fn, ms, ...a); live.set(id, (fn && fn.name) || 'anon'); return id; };
    window.clearInterval = function (id) { live.delete(id); return ci.call(window, id); };
    window.__ivCount = (name) => [...live.values()].filter((n) => n === name).length;
  }, A);
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)'); await sleep(500);

  console.log('timers do not pile up');
  const g1 = await api('create', { tc: { base: 300, inc: 0 } }, B); await api('join', { code: g1.code }, A);
  const g2 = await api('create', { tc: { base: 300, inc: 0 } }, B); await api('join', { code: g2.code }, A);
  await p.evaluate((c) => enterGame(c), g1.code); await sleep(400);
  await p.evaluate((c) => enterGame(c), g2.code); await sleep(400);   // straight from one game to the next (a rematch, a toast)
  ok('one game to another: a single clock timer', (await p.evaluate(() => __ivCount('drawClocks'))) === 1, await p.evaluate(() => __ivCount('drawClocks')));
  await p.evaluate(() => enterBot(makeBot(1, 'w', null))); await sleep(300);
  await p.evaluate((c) => enterGame(c), g1.code); await sleep(400);
  ok('a computer game, then an online one: a single clock timer', (await p.evaluate(() => __ivCount('drawClocks'))) === 1, await p.evaluate(() => __ivCount('drawClocks')));
  await p.evaluate(() => enterLobby()); await sleep(300);
  ok('back in the lobby: no clock timer', (await p.evaluate(() => __ivCount('drawClocks'))) === 0, await p.evaluate(() => __ivCount('drawClocks')));

  console.log('a failed request does not lose a challenge or leave it stuck');
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, B);
  await p.waitForSelector('#banners [data-a="accept"]', { timeout: 15000 });
  let drop = true;
  await p.route(/r=accept\b/, (r) => (drop ? r.abort() : r.continue()));
  await p.click('#banners [data-a="accept"]'); await sleep(600);
  const st = await p.evaluate(() => ({ view, btn: (document.querySelector('#banners [data-a="accept"]') || {}).textContent, dis: (document.querySelector('#banners [data-a="accept"]') || {}).disabled, err: $('#err').textContent, toast: $('#chatToast').classList.contains('show') && /Joining/.test($('#chatToast').textContent) }));
  ok('accept with the connection down: the challenge stays, Accept works again, and says why', st.view === 'lobby' && st.btn === 'Accept' && st.dis === false && /Connection/.test(st.err) && !st.toast, st);
  drop = false;
  await p.click('#banners [data-a="accept"]');
  await p.waitForFunction(() => view === 'game', null, { timeout: 8000 }).catch(() => {});
  ok('…and the second try joins the game', await p.evaluate(() => view === 'game'), await p.evaluate(() => view));
  await p.evaluate(() => enterLobby()); await sleep(300);

  console.log('pages loaded on first use');
  await p.route(/\/puzzles\.js/, async (r) => { await sleep(1500); r.continue(); });
  await p.click('#navPuzzles'); await sleep(200); await p.click('#navTour'); await sleep(2200);
  ok('a slow page you already left does not pull you back to it', await p.evaluate(() => view === 'tours' && document.body.dataset.view === 'tours'), await p.evaluate(() => [view, document.body.dataset.view]));
  await p.click('#navPuzzles'); await p.waitForFunction(() => document.body.dataset.view === 'puzzles', null, { timeout: 8000 }).catch(() => {});
  ok('…and it opens normally the next time', await p.evaluate(() => document.body.dataset.view === 'puzzles'), await p.evaluate(() => document.body.dataset.view));
  await p.evaluate(() => enterLobby()); await sleep(300);
  let down = true;
  await p.route(/\/records\.js/, (r) => (down ? r.abort() : r.continue()));
  await p.click('#navRecords'); await sleep(600);
  ok('a page that cannot load says so (and no error)', await p.evaluate(() => $('#chatToast').classList.contains('show') && /Could not load that page/.test($('#chatToast').textContent) && view === 'lobby'), await p.evaluate(() => [view, $('#chatToast').textContent]));
  down = false; await p.evaluate(() => hideChatToast());
  await p.click('#navRecords'); await p.waitForFunction(() => document.body.dataset.view === 'records', null, { timeout: 8000 }).catch(() => {});
  ok('…and a retry once the connection is back opens it', await p.evaluate(() => document.body.dataset.view === 'records'), await p.evaluate(() => document.body.dataset.view));

  console.log('pop-ups closed before their answer arrives');
  await p.evaluate(() => enterLobby()); await sleep(300);
  await p.route(/r=(gif_search|feat_list)\b/, async (r) => { await sleep(800); r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"nope"}' }); });
  await p.evaluate(() => openGifPicker(() => {})); await sleep(100); await p.keyboard.press('Escape');
  await p.evaluate(() => openIdeas()); await sleep(100); await p.keyboard.press('Escape');
  await sleep(1200);
  ok('closing the GIF picker or the ideas sheet while they load: no error', true);   // a page error above counts as a failure
  await p.unroute(/r=(gif_search|feat_list)\b/);

  console.log('opening the site during a connection blip');
  {
    const q = await br.newPage({ viewport: { width: 1280, height: 900 } });
    q.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await q.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await q.addInitScript((u) => { localStorage.setItem('chess:user', JSON.stringify(u)); localStorage.setItem('chess:help', '0'); }, A);
    let down = 1;
    await q.route(/r=resume\b/, (r) => (down-- > 0 ? r.abort() : r.continue()));
    await q.goto(`http://localhost:${PORT}/`);
    await q.waitForFunction(() => view !== 'welcome', null, { timeout: 10000 }).catch(() => {});
    ok('a signed-in player is not sent to the sign-up page by one failed request', await q.evaluate(() => view === 'lobby'), await q.evaluate(() => view));
    await q.close();
  }

  console.log('live updates come on even if the first try failed');
  const q = await br.newPage({ viewport: { width: 1280, height: 900 } });
  q.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await q.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await q.addInitScript((u) => { localStorage.setItem('chess:user', JSON.stringify(u)); localStorage.setItem('chess:help', '0'); }, A);
  let cfgDown = 2;
  await q.route(/r=config\b/, (r) => (cfgDown-- > 0 ? r.abort() : r.continue()));
  await q.goto(`http://localhost:${PORT}/`); await q.waitForSelector('#lobby:not(.hidden)');
  await q.waitForFunction(() => rtLobbyLive, null, { timeout: 15000 }).catch(() => {});
  ok('the connection dropped while the page opened: live updates still come on', await q.evaluate(() => rtLobbyLive && RTC.mode === 'sse'), await q.evaluate(() => [rtLobbyLive, RTC.mode]));
  await q.close();

  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
