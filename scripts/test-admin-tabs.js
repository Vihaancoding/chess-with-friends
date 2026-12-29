// The admin page in tabs: each panel is on one tab, a tab has its own address, Back returns to the last one, and a number
// on a tab says how many things wait there. SHOTS=folder saves a picture of each tab. Run: node scripts/test-admin-tabs.js
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4530 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, SHOTS = process.env.SHOTS, origLog = console.log; console.log = () => {}; require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return r.json(); };
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const adm = await su('boss'); await su('pete'); await su('mia'); await api('admin_claim', { key: 'k' }, adm);
  await api('access_request', { kind: 'join', name: 'Tom', email: 'tom@x.io', note: 'Pete plays here' });
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1366, height: 768 } }), p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { if (!localStorage.getItem('chess:user')) localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, adm);
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#navAdmin:not(.hidden)', { state: 'attached' }); await p.waitForTimeout(600);
  await p.goto(`http://localhost:${PORT}/?admin`); await p.waitForSelector('#areqList [data-aact]');
  const seen = () => p.$$eval('#admin section', (l) => l.filter((x) => x.offsetParent).map((x) => x.id)), tabs = await p.$$eval('[data-adtab]', (l) => l.map((x) => x.dataset.adtab));
  ok('it opens on Overview, one section at a time', (await seen()).join() === 'ads-home' && tabs.length === 8, await seen());
  ok('a request to join shows as a number on Overview', (await p.textContent('#adt-home .adn')) === '1' && !(await p.$('#adt-fair .adn')), null);
  ok('every panel is on a tab', await p.$$eval('#admin .panel', (l) => l.length > 25 && l.every((x) => x.closest('section'))), null);
  for (const t of tabs) {
    await p.click('#adt-' + t); await p.waitForTimeout(250);
    const g = await p.evaluate(() => ({ u: location.search, wide: document.documentElement.scrollWidth > innerWidth }));
    ok(`${t} opens on its own`, (await seen()).join() === 'ads-' + t && g.u === (t === 'home' ? '?admin' : '?admin=' + t) && !g.wide, g);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${t}.png` });
  }
  await p.click('#adt-players'); await p.click('#adt-fair'); await p.goBack(); await p.waitForFunction(() => document.querySelector('#adt-players').getAttribute('aria-selected') === 'true', null, { timeout: 5000 }).catch(() => {});
  ok('Back returns to the last tab', (await seen()).join() === 'ads-players', await seen());
  for (let i = 0; i < 2; i++) { await p.reload(); await p.waitForSelector('#adusers tr'); await p.waitForTimeout(500); } ok('a refresh stays on the tab', (await seen()).join() === 'ads-players', await seen());
  await p.focus('#adt-players'); await p.keyboard.press('ArrowRight'); ok('the arrow keys move between tabs', (await seen()).join() === 'ads-servers', await seen());
  await p.click('#adt-players'); await p.evaluate(() => loadAdmin()); await p.waitForTimeout(700); ok('refreshing the numbers keeps the tab', (await seen()).join() === 'ads-players', await seen());
  await p.click('#adt-home'); await p.click('[data-aact="deny"]'); await p.waitForSelector('#adt-home .adn', { state: 'detached', timeout: 5000 }).catch(() => {});
  ok('answering it clears the number', !(await p.$('#adt-home .adn')), null);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
