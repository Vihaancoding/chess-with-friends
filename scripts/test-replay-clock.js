// Replay clock: stepping through a finished timed game shows both clocks as they stood after each move
// (from the clock the server records after every move). Run: node scripts/test-replay-clock.js  (needs Playwright)
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 4030 + Math.floor(Math.random() * 9), BASE = `http://localhost:${PORT}`;
let failed = 0, passed = 0;
const ok = (name, cond, got) => { if (cond) { passed++; console.log('  ✓', name); } else { failed++; console.log('  ✗', name, '\n      got:', JSON.stringify(got)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => {
  const r = await fetch(`${BASE}/api?r=${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) });
  return { status: r.status, ...(await r.json()) };
};
const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8;

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, SUPABASE_URL: '' }, stdio: 'ignore' });
  await sleep(800);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const alice = await su('alice'), bob = await su('bob');
  const c = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, alice); await api('join', { code: c.code }, bob);
  const mv = (u, who) => api('move', { code: c.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, who);
  await mv('e2e4', alice); await mv('e7e5', bob);              // the clocks start after both first moves
  await sleep(3200); await mv('g1f3', alice);                   // white thinks 3 s
  await sleep(6200); await mv('b8c6', bob);                     // black thinks 6 s
  await api('resign', { code: c.code }, alice);
  const s = await api('room', { code: c.code }, alice);
  ok('a finished game sends the per-move clock', Array.isArray(s.ck) && s.ck.length === 4, s.ck);
  let id = null;
  for (let i = 0; i < 40 && !id; i++) { const g = (await api('games', { name: 'alice' }, alice)).games; id = g.length ? g[0].id : null; if (!id) await sleep(100); }

  const br = await chromium.launch(), page = await br.newPage({ viewport: { width: 1280, height: 860 } });
  page.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); });
  await page.route(/cdn\.jsdelivr\.net/, (r) => r.abort());
  await page.addInitScript((u) => localStorage.setItem('chess:user', JSON.stringify(u)), alice);
  const clocks = () => page.$$eval('.clock[data-c]', (els) => Object.fromEntries(els.map((e) => [e.dataset.c, e.textContent.trim()])));
  const at = async (p) => { await page.evaluate((p) => goPly(p), p); await sleep(150); return clocks(); };
  for (const [label, url] of [['archive', '/?archive=' + id], ['just-ended game', '/?game=' + c.code]]) {
    console.log(label);
    await page.goto(BASE + url); await page.waitForSelector('.clock[data-c="w"]'); await sleep(600);
    let k = await at(0); ok('start: both clocks full', k.w === '5:00' && k.b === '5:00', k);
    k = await at(3); ok('after white\'s 2nd move: white 4:56/4:57, black full', /^4:5[67]$/.test(k.w) && k.b === '5:00', k);
    k = await at(null); ok('end: black shows the 6 s think too', /^4:5[67]$/.test(k.w) && /^4:5[34]$/.test(k.b), k);
  }
  await br.close(); srv.kill();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
