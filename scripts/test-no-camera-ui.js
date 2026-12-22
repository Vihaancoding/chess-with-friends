// The game page has no Camera tab and no voice chat (switched off with CALLS_ON in public/main.js): for both players and
// for someone watching, only the chat shows. Run: node scripts/test-no-camera-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4160 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = '';
const PORT = process.env.PORT, SHOT = process.env.SHOT, origLog = console.log; console.log = () => {}; require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return r.json(); };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
(async () => {
  await sleep(300);
  const P = {}; for (const n of ['ann', 'bob', 'cat']) { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); P[n] = { name: r.name, token: r.token }; }
  const g = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, P.ann); await api('join', { code: g.code }, P.bob);
  await api('move', { code: g.code, from: sq('e2'), to: sq('e4') }, P.ann);
  const br = await chromium.launch();
  const open = async (who) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await ctx.addInitScript((x) => localStorage.setItem('chess:user', JSON.stringify(x)), P[who]);
    await p.goto(`http://localhost:${PORT}/?game=${g.code}`); await p.waitForSelector('#board .sq'); await sleep(2500); return p;
  };
  for (const who of ['ann', 'bob', 'cat']) {
    const p = await open(who), role = who === 'cat' ? 'someone watching' : 'a player';
    ok(`${role}: no Camera tab`, await p.$eval('#tabCam', (e) => e.classList.contains('hidden') || !e.offsetParent), null);
    ok(`${role}: the camera pane stays closed`, await p.$eval('#camPane', (e) => e.classList.contains('hidden')), null);
    ok(`${role}: no Start voice button`, !(await p.$('#callctl [data-c]')) && !/voice/i.test(await p.textContent('#callctl')), await p.textContent('#callctl'));
    ok(`${role}: the chat is there`, await p.isVisible('#chatPane'), null);
    if (SHOT && who === 'ann') await p.screenshot({ path: SHOT + '-game.png' });
  }
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
