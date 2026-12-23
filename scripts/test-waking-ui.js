// While the server wakes up: the page says so instead of staying empty, and carries on by itself when the server answers.
// Run: node scripts/test-waking-ui.js (needs Playwright, ~20 s)
const { chromium } = require('playwright'); process.env.PORT = String(4940 + Math.floor(Math.random() * 30)); process.env.SUPABASE_URL = '';
const L = console.log; console.log = () => {}; require('../server.js'); console.log = L;
const B = 'http://localhost:' + process.env.PORT, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (r, b, w) => { const x = await fetch(`${B}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(b || {}) }); return { status: x.status, ...(await x.json()) }; };
(async () => {
  await sleep(300);
  const A = await api('signup', { email: 'a@x.io', password: 'password1', username: 'ann' }), g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, A), inv = (await api('guest_start', { name: 'zed' })).invite, br = await chromium.launch(), errs = [];
  const open = async (path, saved, down) => {
    const c = await br.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: +process.env.DPR || 1 }), p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.down = down;
    await c.addInitScript((x) => { if (x) localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, saved);
    await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await p.route(/\/api\?r=/, (x) => (p.down === 'gone' ? x.abort() : p.down === '503' ? x.fulfill({ status: 503, body: 'asleep' }) : p.down === '500' ? x.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"oops"}' }) : p.down === 'meta' ? (/r=puzzle_meta/.test(x.request().url()) ? ((p.down = 'wait'), x.abort()) : sleep(900).then(() => x.continue())) : p.down === 'hang' ? null : p.down === 'wait' ? sleep(900).then(() => { p.down = ''; return x.continue(); }) : x.continue()));
    await p.goto(B + path, { waitUntil: 'commit' }); return p;
  };
  const wake = (p) => p.evaluate(() => { const e = document.querySelector('#wake'); return e && { c: e.className, t: e.textContent }; });
  const shot = (p, n) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
  const fast = { name: A.name, token: A.token, topic: A.topic || 't' }, old = { name: A.name, token: A.token };
  await Promise.all([
    (async () => {
      const p = await open('/?game=' + g.code, fast, 'gone'); await sleep(5500);
      let w = await wake(p); ok('a game link: a full card instead of an empty page', w && w.c === 'full' && /Waking up the server/.test(w.t), w); await shot(p, 'wake-full');
      p.down = ''; await p.waitForFunction(() => view === 'game', null, { timeout: 9000 }); ok('…and the game opens when the server answers', !(await wake(p)));
    })(),
    (async () => {
      const p = await open('/', old, '503'); await sleep(5500);
      const w = await wake(p); ok('an older sign-in (errors from the host): the card too, not the landing page', w && w.c === 'full' && !(await p.isVisible('#welcome')), w);
      p.down = ''; await p.waitForFunction(() => view === 'lobby', null, { timeout: 9000 }); ok('…and it signs in by itself', !(await wake(p)));
    })(),
    (async () => {
      const p = await open('/', fast, 'hang'); await sleep(2500); ok('home: nothing is said for the first seconds', !(await wake(p)));
      await sleep(3000); const w = await wake(p); ok('then a note, with the page still there', w && w.c === 'note' && await p.isVisible('#playcard'), w); await shot(p, 'wake-note');
      p.down = ''; await p.waitForFunction(() => !document.querySelector('#wake'), null, { timeout: 14000 }); ok('…gone when the server answers', true);
    })(),
    (async () => {
      const p = await open('/?puzzles', fast, 'gone'); await sleep(5500);
      ok('puzzles: the note', /Waking/.test(((await wake(p)) || {}).t || ''), await wake(p));
      p.down = ''; await p.waitForSelector('#pzAsk', { timeout: 9000 }).then(() => ok('…and the page that had failed opens by itself', true), async () => ok('…and the page that had failed opens by itself', false, await p.textContent('#puzzles')));
    })(),
    (async () => {
      const p = await open('/', fast, ''); await p.waitForFunction(() => typeof WAKE !== 'undefined' && WAKE.up, null, { timeout: 15000 }); p.down = 'gone'; await sleep(6000);
      ok('a drop later on says nothing here', !(await wake(p)), await wake(p));
    })(),
    (async () => {
      const p = await open('/?play=' + inv, null, 'gone'); await sleep(5500);
      const w = await wake(p); ok('a guest invite: the card, not "expired"', w && w.c === 'full' && !/expired/.test(await p.textContent('body main')), w);
      p.down = ''; await p.waitForSelector('#gjForm', { timeout: 9000 }).then(() => ok('…and then the invitation', true), () => ok('…and then the invitation', false));
    })(),
    (async () => {
      const p = await open('/?puzzles', fast, 'meta'); await p.waitForSelector('#pzAsk', { timeout: 9000 }).then(() => ok('a page that failed before anything was said opens again too', true), async () => ok('a page that failed before anything was said opens again too', false, await p.textContent('#puzzles')));
    })(),
    (async () => {
      const p = await open('/', old, '500'); await sleep(1800); p.down = ''; await p.waitForFunction(() => document.body.dataset.view === 'lobby', null, { timeout: 12000 }).then(() => ok('a saved sign-in is tried again after a server error', true), () => ok('a saved sign-in is tried again after a server error', false));
    })(),
    (async () => {
      const p = await open('/', null, ''); await p.waitForSelector('#gForm'); await sleep(1500); ok('a visitor just gets the landing page', !(await wake(p)));
    })(),
  ]);
  ok('no errors on the pages', !errs.length, errs);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
