// Count faster helper accounts: an admin picks accounts whose browsers run the same engines on their own.
// Run: node scripts/test-stats-boost-accounts.js (needs Playwright, ~1 min)
const { chromium } = require('playwright');
process.env.PORT = String(4840 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { ...(await r.json()), http: r.status }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const LINES = ['d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6', 'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5'];

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), ADM = await su('root'), H = await su('helen');
  await api('admin_claim', { key: 'k' }, ADM);
  for (let k = 0; k < 6; k++) {
    const g = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, A); await api('join', { code: g.code }, B);
    const mv = LINES[k % 3].split(' '); for (let i = 0; i < mv.length; i++) await api('move', { code: g.code, from: sq(mv[i].slice(0, 2)), to: sq(mv[i].slice(2, 4)) }, i % 2 ? B : A);
    await api('draw_offer', { code: g.code }, A); await api('draw_accept', { code: g.code }, B);
  }
  await sleep(500);
  ok('6 games wait to be counted', (await api('stats_board', {}, A)).pending === 6, null);
  ok('only admins can pick helpers', !(await api('admin_boost', { name: 'helen' }, A)).ok, null);

  const br = await chromium.launch(), page = async (who) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); localStorage.setItem('chess:whatsnew', 'x'); }, who);
    await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)', { timeout: 15000 });
    await p.evaluate(() => { MC.stop++; mcCount = async () => {}; }); return p;
  };
  // the admin adds helen on the admin page
  const pa = await page(ADM);
  await pa.evaluate(() => enterAdmin('site')); await pa.waitForSelector('#adBoostAdd', { timeout: 10000 });
  await pa.fill('#adBoostName', 'helen'); await pa.click('#adBoostAdd');
  await pa.waitForFunction(() => /helen/.test($('#adBoostAcc').textContent), null, { timeout: 5000 }).catch(() => {});
  ok('the admin page lists helen as a helper', /helen/.test(await pa.textContent('#adBoostAcc')), await pa.textContent('#adBoostAcc'));
  ok('the admin tab itself does not start counting', await pa.evaluate(() => !MC.boost), null);
  ok('the account carries the flag', (await api('me', {}, H)).user.boost === true, null);

  // helen just opens the site: her browser counts on its own
  const ph = await page(H);
  await ph.waitForFunction(() => MC.boost && MC.lanes.length >= 2, null, { timeout: 15000 }).catch(() => {});
  ok("helen's browser starts several engines by itself", await ph.evaluate(() => MC.boost && MC.lanes.length >= 2), await ph.evaluate(() => MC.lanes.length));
  ok('and tells her it is helping', /Helping count games/.test(await ph.textContent('body')), null);
  await sleep(1500);
  const an = await api('admin_analysis', {}, ADM), hn = (an.boost || []).find((h) => h.name === 'helen');
  ok('the admin sees helen counting now', hn && hn.engines >= 1, an.boost);
  let b = null; for (let k = 0; k < 240; k++) { await sleep(500); b = await api('stats_board', {}, A); if (b.pending === 0) break; }
  ok('her engines count every game', b && b.pending === 0, b && b.pending);

  // removed: her browser stops at the next refresh
  await pa.click('[data-boostoff="helen"]'); await sleep(500);
  ok('the admin removes helen', !/helen/.test(await pa.textContent('#adBoostAcc')) && (await api('me', {}, H)).user.boost === false, await pa.textContent('#adBoostAcc'));
  await ph.evaluate(() => pollLobby(true)).catch(() => {}); await sleep(2500);
  ok("helen's browser stops", await ph.evaluate(() => !MC.boost && MC.lanes.length === 0), await ph.evaluate(() => MC.lanes.length));
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
