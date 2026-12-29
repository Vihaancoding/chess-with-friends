// The mascots (public/pals.js), two squares acting out what is happening: waiting for a friend, winning, losing, the streak card,
// empty lists and the logo in the corner; hidden from screen readers and still for people who ask for less motion. SHOTS=folder saves pictures. Run: node scripts/test-pals.js
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4540 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = '';
const PORT = process.env.PORT, SHOTS = process.env.SHOTS, BASE = `http://localhost:${PORT}`, origLog = console.log; console.log = () => {}; require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (route, body, who) => { const r = await fetch(`${BASE}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const ann = await su('ann'), bob = await su('bob'), br = await chromium.launch();
  const open = async (who, path, o = {}) => {
    const c = await br.newContext({ viewport: { width: 1366, height: 768 }, ...o }), p = await c.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await c.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, who);
    await p.goto(BASE + path); return p;
  };
  const pal = (p, sel) => p.$eval(`${sel} .pals`, (e) => e.getBoundingClientRect().width ? e.dataset.pals : 'hidden').catch(() => null), shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` });
  const A = await open(ann, '/'); await A.waitForSelector('#dailycard .pals'); await A.waitForTimeout(500);
  ok('the streak card: the two say hello before the first streak', (await pal(A, '#dailycard')) === 'hello', await pal(A, '#dailycard')); await shot(A, 'p-home');
  ok('an empty list has them, with its words', await A.$$eval('.palempty', (l) => l.length > 0 && l.every((x) => x.querySelector('.pals') && x.textContent.trim().length > 10)), null);
  ok('screen readers skip every one', await A.$$eval('.pals', (l) => l.every((x) => x.getAttribute('aria-hidden') === 'true')), null);
  const logo = await A.evaluate(async () => { const out = {}; for (const k of ['look', 'hop', 'bump']) { const s = Pals.act(k), again = Pals.act(k), n = document.querySelector('.side .brand svg').getAnimations({ subtree: true }).length; await new Promise((q) => setTimeout(q, 2500)); out[k] = [s, again, n > 2, document.querySelector('.side .brand svg').getAnimations({ subtree: true }).length]; } return out; });
  ok('the logo in the corner looks around, hops and bumps, one at a time, then stands still again', Object.values(logo).every((x) => x.join() === 'true,false,true,0'), logo);
  await A.click('#navTour'); await A.waitForSelector('#tourList [data-topen]'); await A.evaluate(() => { clearInterval(tourTimer); paintTourList([]); }); ok('no tournaments: they look around', (await pal(A, '#tourList')) === 'look', await pal(A, '#tourList')); await shot(A, 'p-tours');
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, ann);
  await A.goto(`${BASE}/?g=${g.code}`); await A.evaluate((c) => enterGame(c, null), g.code); await A.waitForSelector('#invite .pals'); ok('waiting for a friend: an empty place next to you', (await pal(A, '#invite')) === 'wait', await pal(A, '#invite')); await shot(A, 'p-wait');
  await api('join', { code: g.code }, bob); const B = await open(bob, '/', { reducedMotion: 'reduce' }); await B.waitForSelector('#dailycard .pals'); await B.evaluate((c) => enterGame(c, null), g.code);
  await A.waitForSelector('#invite', { state: 'hidden' }); ok('nothing of them during the game', !(await A.$$eval('#game .pals', (l) => l.some((x) => x.getBoundingClientRect().width))), null); ok('and the logo stands still', !(await A.evaluate(() => Pals.act())));
  const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8; for (const [i, m] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) await api('move', { code: g.code, from: sq(m.slice(0, 2)), to: sq(m.slice(2)) }, i % 2 ? bob : ann);
  await A.waitForSelector('#over:not(.hidden)'); await B.waitForSelector('#over:not(.hidden)'); await A.waitForTimeout(1500);
  ok('you lost: your friend is on top; you won: you are', (await pal(A, '#opals')) === 'lost' && (await pal(B, '#opals')) === 'won', [await pal(A, '#opals'), await pal(B, '#opals')]); await shot(A, 'p-lost'); await shot(B, 'p-won');
  ok('less motion: they stand still', await B.$$eval('#opals .pals *', (l) => l.every((x) => getComputedStyle(x).animationName === 'none')) && !(await B.evaluate(() => Pals.act())), null);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
