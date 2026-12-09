// "Count faster" on the admin page: one tab runs several Stockfish engines at once, each counting a different game.
// Run: node scripts/test-stats-boost-ui.js (needs Playwright, ~1-2 min)
const { chromium } = require('playwright');
process.env.PORT = String(4820 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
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
  const A = await su('ann'), B = await su('bob'), ADM = await su('root');
  await api('admin_claim', { key: 'k' }, ADM);
  for (let k = 0; k < 8; k++) {
    const g = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, A); await api('join', { code: g.code }, B);
    const mv = LINES[k % 3].split(' '); for (let i = 0; i < mv.length; i++) await api('move', { code: g.code, from: sq(mv[i].slice(0, 2)), to: sq(mv[i].slice(2, 4)) }, i % 2 ? B : A);
    await api('draw_offer', { code: g.code }, A); await api('draw_accept', { code: g.code }, B);
  }
  await sleep(500);
  ok('8 games wait to be counted', (await api('stats_board', {}, A)).pending === 8, null);

  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); localStorage.setItem('chess:whatsnew', 'x'); }, ADM);
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)', { timeout: 15000 });
  await p.evaluate(() => { MC.stop++; mcCount = async () => {}; });                // only the button counts in this test
  await p.route(/r=(stats_board|admin_analysis)$/, () => {});                                  // slow analysis routes must not hide the button
  await p.evaluate(() => enterAdmin()); await p.waitForSelector('#adBoostBtn', { timeout: 5000 }).catch(() => {});
  ok('the button shows even while admin_analysis and stats_board hang', !!(await p.$('#adBoostBtn')), null);
  await p.unroute(/r=(stats_board|admin_analysis)$/);
  await p.evaluate(() => loadAdmin()); await p.waitForFunction(() => /8 games waiting/.test($('#adBoost').textContent), null, { timeout: 10000 }).catch(() => {});
  ok('the admin page says how many games wait, with a Count faster button', /8 games waiting to be counted/.test(await p.textContent('#adBoost')), await p.textContent('#adBoost'));
  const t0 = Date.now();
  await p.click('#adBoostBtn');
  const lanes = await p.waitForFunction(() => MC.lanes.length >= 2 && MC.lanes.filter((x) => x.run).length >= 2, null, { timeout: 20000 }).then(() => p.evaluate(() => ({ n: MC.lanes.length, games: MC.lanes.map((x) => x.run && x.run.id) })), () => null);
  ok('several engines run at once, each on a different game', lanes && lanes.n >= 2 && new Set(lanes.games.filter(Boolean)).size === lanes.games.filter(Boolean).length, lanes);
  if (process.env.SHOT) { await sleep(1200); await (await p.$('#adBoost')).screenshot({ path: process.env.SHOT + '-lanes.png' }); }
  // more engines while it runs, then fewer
  await p.selectOption('#adBoostN', '5'); await p.waitForFunction(() => MC.lanes.length === 5, null, { timeout: 8000 }).catch(() => {});
  ok('picking 5 engines starts more while it runs', await p.evaluate(() => MC.lanes.length) === 5, await p.evaluate(() => MC.lanes.length));
  await p.selectOption('#adBoostN', '2'); await p.waitForFunction(() => MC.lanes.length === 2, null, { timeout: 15000 }).catch(() => {});
  ok('picking 2 stops the extra ones', await p.evaluate(() => MC.lanes.length) === 2 && await p.evaluate(() => localStorage.getItem('chess:engines')) === '2', await p.evaluate(() => MC.lanes.length));
  let b = null; for (let k = 0; k < 240; k++) { await sleep(500); b = await api('stats_board', {}, A); if (b.pending === 0) break; }
  ok('every game gets counted', b && b.pending === 0, b && b.pending);
  console.log(`      (${Math.round((Date.now() - t0) / 1000)} s with ${lanes && lanes.n} engines)`);
  const ann = b.rows.find((r) => r.name === 'ann'), bob = b.rows.find((r) => r.name === 'bob');
  ok('each game counted exactly once for each player', ann && ann.games === 8 && bob && bob.games === 8, b.rows);
  await p.evaluate(() => paintAdBoost()); await sleep(800);
  ok('the panel shows the progress and a Stop button', /Counting faster/.test(await p.textContent('#adBoost')) && /Stop/.test(await p.textContent('#adBoostBtn')), await p.textContent('#adBoost'));
  if (process.env.SHOT) await (await p.$('#adAna')).screenshot({ path: process.env.SHOT + '-boost.png' });
  await p.click('#adBoostBtn'); await sleep(1500);
  ok('Stop ends it: the engines close', await p.evaluate(() => !MC.boost && MC.lanes.length === 0), await p.evaluate(() => MC.lanes.length));
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
