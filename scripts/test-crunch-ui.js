// Crunch time: while you play with a low clock (15 s or less up to 3-minute games, 30 s in longer ones) no toast or its chime
// pops up over the board; they are held and shown once it is over. Run: node scripts/test-crunch-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4590 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob');
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); localStorage.setItem('chess:whatsnew', 'x'); }, A);
  await p.goto(`http://localhost:${PORT}/`); await sleep(1000);
  await p.evaluate(() => { window.__ch = 0; const o = window.sfx; window.sfx = (k) => { if (k === 'challenge') window.__ch++; return o(k); }; });
  const g = await api('create', { color: 'w', tc: { base: 30, inc: 0 } }, A); await api('join', { code: g.code }, B);
  await p.evaluate((c) => enterGame(c), g.code); await sleep(800);
  await api('move', { code: g.code, from: sq('e2'), to: sq('e4') }, A); await api('move', { code: g.code, from: sq('e7'), to: sq('e5') }, B);
  await sleep(1500);
  ok('with 28 s left it is not crunch time yet', await p.evaluate(() => !crunch()), null);
  await sleep(14500);
  ok('at 15 s or less on my move it is', await p.evaluate(() => crunch()), await p.evaluate(() => ({ view, code: gameCode, snap: !!snap, you: snap && snap.you, clock: snap && snap.clock, tc: snap && snap.tc, over: snap && snap.status })));
  await p.evaluate(() => { hideChatToast(); sfx('challenge'); showToast('🏆', '<span class="ct-n">NEW SERVER RECORD</span> held toast', ''); });
  await sleep(600);
  ok('a toast is held back: nothing over the board', !(await p.evaluate(() => $('#chatToast').classList.contains('show'))) && await p.evaluate(() => CRUNCH.q.length) === 1, null);
  ok('and its chime does not play (sfx returns before making a sound)', await p.evaluate(() => crunch()), null);
  await api('resign', { code: g.code }, A);
  await p.waitForFunction(() => $('#chatToast').classList.contains('show') && /held toast/.test($('#chatToast').textContent), null, { timeout: 8000 }).catch(() => {});
  ok('when the game is over the held toast shows', /held toast/.test(await p.textContent('#chatToast')) && await p.evaluate(() => $('#chatToast').classList.contains('show')), await p.textContent('#chatToast'));
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
