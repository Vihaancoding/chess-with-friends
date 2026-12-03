// A challenge pops up like a chat message wherever you are (not on the lobby, which has the banner, and not during your own
// game), with Accept and Decline. Run: node scripts/test-challenge-toast-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4480 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat');
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, A);
  await p.goto(`http://localhost:${PORT}/?reels`); await sleep(1500);
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, B);
  await p.waitForSelector('#chatToast.show [data-tca="accept"]', { timeout: 15000 }).catch(() => {});
  const txt = await p.evaluate(() => $('#chatToast').classList.contains('show') ? $('#chatToast').textContent : '');
  ok('on another page, a challenge pops up like a message: who, time control, Accept and Decline', /bob/.test(txt) && /challenges you/.test(txt) && /5 \+ 0/.test(txt) && /Accept/.test(txt) && /Decline/.test(txt), txt);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, clip: { x: 380, y: 0, width: 520, height: 150 } });
  await p.click('#chatToast [data-tca="decline"]'); await sleep(800);
  const ob = await api('ping', {}, B);
  ok('Decline: the pop-up goes, and the challenger is told', !(await p.evaluate(() => $('#chatToast').classList.contains('show'))) && ob.outbox && ob.outbox.status === 'declined', ob.outbox);
  await api('cancel', {}, B);
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, C);
  await p.waitForSelector('#chatToast.show [data-tca="accept"]', { timeout: 15000 }).catch(() => {});
  await p.click('#chatToast [data-tca="accept"]'); await sleep(1500);
  const g = await p.evaluate(() => ({ view, code: gameCode, you: snap && snap.you }));
  ok('Accept: straight into the game', g.view === 'game' && g.code && g.code !== 'ARCHIVE', g);
  // during your own game: no pop-up (the sound and the lobby banner still tell you)
  await api('challenge', { to: 'ann', tc: { base: 300, inc: 0 } }, B); await sleep(2500);
  ok('never during your own game', !(await p.evaluate(() => $('#chatToast').classList.contains('show') && !!$('#chatToast [data-tca]'))));
  await api('cancel', {}, B);
  // on the lobby the banner is already there: no pop-up on top of it
  await p.evaluate(() => enterLobby()); await sleep(800);
  await api('challenge', { to: 'ann', tc: { base: 180, inc: 2 } }, B); await sleep(2500);
  ok('not on the lobby (the banner shows it there)', !(await p.evaluate(() => $('#chatToast').classList.contains('show') && !!$('#chatToast [data-tca]'))) && /bob/.test(await p.textContent('#banners')));
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
