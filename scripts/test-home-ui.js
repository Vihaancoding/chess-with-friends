// Customize the home screen: hide/show and reorder the main page's cards, saved on this device. Run: node scripts/test-home-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4500 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = '';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); return r.json(); };
(async () => {
  await sleep(300);
  const r = await api('signup', { email: 'ann@x.io', password: 'password1', username: 'ann' }); const A = { name: r.name, token: r.token };
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, A);
  await p.goto(`http://localhost:${PORT}/`); await sleep(1500);
  const top = (id) => p.evaluate((i) => document.getElementById(i).getBoundingClientRect().top, id);
  ok('default order: preview above tournaments above live games; beside them, players above chat', (await top('previewwrap')) < (await top('tourcard')) && (await top('tourcard')) < (await top('livecard')) && (await top('onlinecard')) < (await top('chatcard')) && await p.evaluate(() => document.getElementById('chatcard').getBoundingClientRect().left >= document.getElementById('livecard').getBoundingClientRect().right));
  await p.click('#homeEdit'); await sleep(200);
  ok('Customize opens the panel listing the cards', await p.isVisible('#homeModal') && /Lobby chat/.test(await p.textContent('#homeLists')) && /Leaderboard/.test(await p.textContent('#homeLists')));
  await p.uncheck('[data-hshow="livecard"]'); await sleep(100);
  ok('unticking a card hides it', !(await p.isVisible('#livecard')));
  for (let i = 0; i < 2; i++) await p.click('[data-hmove="right:chatcard:-1"]'); await sleep(100);
  ok('moving Lobby chat up puts it above Players', (await top('chatcard')) < (await top('onlinecard')));
  await p.click('[data-hmove="bottom:strkcard:-1"]'); await p.click('[data-hmove="bottom:strkcard:-1"]'); await sleep(100);
  ok('bottom cards reorder too: Win streaks above Leaderboard', (await top('strkcard')) < (await top('lbcard')));
  await p.click('#homeDone'); await p.reload(); await sleep(1500);
  ok('saved: after a reload the card stays hidden and the order stays', !(await p.isVisible('#livecard')) && (await top('chatcard')) < (await top('onlinecard')) && (await top('strkcard')) < (await top('lbcard')));
  await p.click('#homeEdit'); await p.click('#homeReset'); await p.click('#homeDone'); await sleep(200);
  ok('Reset brings back the default', await p.isVisible('#livecard') && (await top('onlinecard')) < (await top('chatcard')) && (await top('lbcard')) < (await top('strkcard')));
  if (process.env.SHOT) { await p.click('#homeEdit'); await sleep(200); await p.screenshot({ path: process.env.SHOT }); }
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
