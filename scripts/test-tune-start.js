// Live game alert for every game: when a public timed game starts, people in the lobby get a "live game started"
// alert (even if the game never gets exciting). Run: node scripts/test-tune-start.js  (needs Playwright)
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 4040 + Math.floor(Math.random() * 9), BASE = `http://localhost:${PORT}`;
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
  const alice = await su('alice'), bob = await su('bob'), cara = await su('cara'), dan = await su('dan');
  const br = await chromium.launch();
  const open = async (u, prefs) => {
    const page = await br.newPage({ viewport: { width: 1280, height: 860 } });
    page.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); });
    await page.route(/cdn\.jsdelivr\.net/, (r) => r.abort());
    await page.addInitScript(([u, p]) => { localStorage.setItem('chess:user', JSON.stringify(u)); if (p) localStorage.setItem('chess:tune', JSON.stringify(p)); }, [u, prefs]);
    await page.goto(BASE + '/'); await page.waitForSelector('#lobby:not(.hidden)'); await sleep(1500);
    return page;
  };
  const watcher = await open(cara, { on: true, cats: { tactics: 1 } });     // saved prefs from before the new category: it is on for them too
  const optOut = await open(dan, { on: true, cats: { start: 0 } });
  const c = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, alice); await api('join', { code: c.code }, bob);
  await api('move', { code: c.code, from: sq('e2'), to: sq('e4') }, alice); await api('move', { code: c.code, from: sq('e7'), to: sq('e5') }, bob);
  const toast = async (p) => { for (let i = 0; i < 30; i++) { const t = await p.evaluate(() => { const el = document.querySelector('#chatToast'); return el && !el.classList.contains('hidden') ? el.innerText : ''; }); if (/LIVE GAME JUST STARTED/i.test(t)) return t; await sleep(200); } return ''; };
  const t = await toast(watcher);
  ok('a quiet game starting alerts people in the lobby', /alice/.test(t) && /bob/.test(t), t);
  ok('the alert opens the game', await watcher.evaluate(() => document.querySelector('#chatToast').dataset.watch) === c.code, null);
  ok('switching the category off stops it', !(await toast(optOut)), null);
  await br.close(); srv.kill();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
