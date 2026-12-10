// Server records in the browser: the Hall of Fame page, and the announcements (gold, fire with a counter, red alert), which
// become a toast over a live game. Run: node scripts/test-records-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4480 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const app = require('../lib/app');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const SHOT = process.env.SHOT;
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat');
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, A); await api('join', { code: g.code }, B);
  for (const [i, m] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) await api('move', { code: g.code, from: sq(m.slice(0, 2)), to: sq(m.slice(2, 4)) }, i % 2 ? B : A);
  await sleep(1500);
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, C);
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)'); await sleep(1500);

  console.log('the Hall of Fame');
  await p.click('#navRecords'); await p.waitForSelector('#rcGrid .rccard', { timeout: 10000 });
  const mate = p.locator('.rccard', { hasText: 'Fastest checkmate' });
  ok('the page lists every record; the fastest mate has its holder, value, date and the game', (await p.$$('#rcGrid .rccard')).length === 12 && /bob/.test(await mate.textContent()) && /2\s*moves to mate/.test(await mate.textContent()) && (await mate.locator('[data-rcg]').count()) === 1, await mate.textContent());
  ok('an empty category invites someone to set it', /No record yet/.test(await p.locator('.rccard', { hasText: 'Most blunders' }).textContent()), null);
  ok('the address is /?records', /\?records/.test(p.url()), p.url());
  if (SHOT) await p.screenshot({ path: SHOT + '-hall.png' });
  await p.click('[data-rct="sea"]');
  ok('the Season tab says when the season ends and that all-time records never reset', /Season 1/.test(await p.textContent('#rcGrid')) && /never reset/.test(await p.textContent('#rcGrid')), await p.textContent('#rcGrid'));
  await p.click('[data-rct="all"]'); await mate.locator('[data-rcg]').click(); await p.waitForSelector('#board .sq');
  ok('Watch the game opens the replay, with a way back to the Hall of Fame', /Back to Hall of Fame/.test(await p.textContent('#leave')), await p.textContent('#leave'));
  await p.click('#leave'); await p.waitForSelector('#rcGrid .rccard');
  ok('and back', await p.evaluate(() => view === 'records'), null);

  console.log('the announcements');
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)'); await sleep(2500);
  const sent = await app.recordsOffer([{ cat: 'streak', name: 'ann', val: 6, game: g.code + 'x', at: Date.now() }]); if (process.env.DBG) console.log('sent', JSON.stringify(sent), await p.evaluate(() => [RTC.mode, typeof onRecord, SSE.open, [...SSE.topics.keys()]]));
  await p.waitForSelector('#recfx.fx-fire', { timeout: 8000 }); await sleep(2200);
  ok('a streak record: fire, NEW SERVER RECORD, and the counter has climbed to 6', /NEW SERVER RECORD/.test(await p.textContent('#recfx')) && (await p.textContent('#rcCount')) === '6' && (await p.$$('#recfx .rcflame')).length > 5 && /ann/.test(await p.textContent('#recfx')), await p.textContent('#recfx'));
  if (SHOT) await p.screenshot({ path: SHOT + '-fire.png' });
  await p.click('#recfx'); await sleep(500);
  ok('a click puts it away', !(await p.$('#recfx')), null);
  await app.recordsOffer([{ cat: 'blunders', name: 'bob', val: 5, game: 'bl1', at: Date.now() }]);
  await p.waitForSelector('#recfx.fx-blunder', { timeout: 8000 }); await sleep(900);
  ok('a blunder record: the red alert, falling pieces and a joke', (await p.$$('#recfx .rcfall')).length > 5 && /5\s*blunders/.test(await p.textContent('#recfx')) && (await p.textContent('#recfx .rcjoke')).length > 5, await p.textContent('#recfx'));
  if (SHOT) await p.screenshot({ path: SHOT + '-blunder.png' });
  await p.click('#recfx'); await sleep(400);
  await app.recordsOffer([{ cat: 'brilliant', name: 'ann', val: 3, game: g.code + 'y', at: Date.now() }]);
  await p.waitForSelector('#recfx.fx-gold', { timeout: 8000 }); await sleep(900);
  ok('a brilliant record: gold, with lit pieces', (await p.$$('#recfx .rclit')).length === 6 && /3\s*brilliant moves/.test(await p.textContent('#recfx')), await p.textContent('#recfx'));
  if (SHOT) await p.screenshot({ path: SHOT + '-gold.png' });
  await p.waitForSelector('#recfx', { state: 'detached', timeout: 12000 });
  ok('it goes away on its own', !(await p.$('#recfx')), null);

  console.log('over a live game it is only a toast');
  const g2 = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, C); await api('join', { code: g2.code }, A);
  await p.goto(`http://localhost:${PORT}/?game=${g2.code}`); await p.waitForSelector('#board .sq'); await sleep(2500);
  await app.recordsOffer([{ cat: 'upset', name: 'bob', val: 300, game: 'up1', at: Date.now() }]);
  await p.waitForSelector('#chatToast.show', { timeout: 8000 });
  ok('the player gets a small toast and nothing covers the board', /NEW SERVER RECORD/.test(await p.textContent('#chatToast')) && !(await p.$('#recfx')), await p.textContent('#chatToast'));
  ok('the toast does not pull the player out of their game', !(await p.evaluate(() => $('#chatToast').dataset.game)), null);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
