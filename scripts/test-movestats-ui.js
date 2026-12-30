// Move stats: a browser that did not play a game counts it in the background with its own Stockfish (fixed depth), and
// both players' totals and move logs fill in. There is no leaderboard. Run: node scripts/test-movestats-ui.js (needs Playwright, ~1 min)
const { chromium } = require('playwright');
process.env.PORT = String(4380 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
process.env.STATS_AUDIT = '0';   // one helper here: nobody else to check its numbers (scripts/test-security.js covers that)
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const MV = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];     // Black's 3...Nf6?? walks into mate
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat');
  const g = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, A); await api('join', { code: g.code }, B);
  for (let i = 0; i < MV.length; i++) await api('move', { code: g.code, from: sq(MV[i].slice(0, 2)), to: sq(MV[i].slice(2, 4)) }, i % 2 ? B : A);
  await sleep(800);

  console.log('the server hands out games to count');
  const b0 = await api('stats_board', {}, A);
  ok('the finished game is waiting to be counted', b0.pending === 1 && b0.status.state === 'waiting' && b0.depth === 12 && b0.verifyDepth === 16, b0);
  ok('a player is never handed their own game', (await api('stats_job', {}, A)).job === null && (await api('stats_job', {}, B)).job === null, null);

  console.log('a third player\'s browser counts it');
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); }, C);
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)', { timeout: 15000 });
  ok('there is no Move stats leaderboard on the home page', !(await p.$('#statscard')), null);
  const seen = await p.waitForFunction(() => MC.run && MC.run.at > 0 && MC.run.w === 'ann' && MC.run.b === 'bob', null, { timeout: 30000 }).then(() => true, () => false);
  ok('the browser starts counting the game on its own, position by position', seen, null);
  let st = null; for (let k = 0; k < 240 && !(st && st.pending === 0); k++) { await sleep(500); st = await api('stats_board', {}, A); }
  ok('once counted, nothing is left waiting', st && st.pending === 0 && st.status.state === 'idle', st && st.status);
  const bob = st.rows.find((r) => r.name === 'bob'), ann = st.rows.find((r) => r.name === 'ann');
  ok('both players got their totals', !!ann && ann.games === 1 && bob && bob.games === 1, st.rows);
  ok('Stockfish saw the blunder that walked into mate', bob && bob.blunder >= 1, bob);
  ok('one engine was kept and reused for the whole game', await p.evaluate(() => !!MC.eng && MC.done >= 1), null);
  const bl = await api('stats_moves', { name: 'bob', kind: 'blunder' }, A);
  ok('the blunder is logged as 3...Nf6 against Ann', bl.list.some((x) => x.san === 'Nf6' && x.p === 6 && x.o === 'ann'), bl);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
