// The game review's brilliant moves are the ones the Hall of Fame and the move stats count: same shared rule
// (public/msrules.js), Stockfish at the same fixed depth on a fresh hash, so the scores don't depend on the device or the order.
// Run: node scripts/test-review-brilliant-ui.js (needs Playwright, ~1-2 min)
const { chromium } = require('playwright');
process.env.PORT = String(4390 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
process.env.STATS_AUDIT = '0';   // one helper here: nobody else to check its numbers (scripts/test-security.js covers that)
require('../server.js'); console.log = origLog;
const Chess = require('../public/chess.js'), Dmg = require('../lib/damage');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
// the Fried Liver: 6.Nxf7 is a knight sacrifice that works
const SAN = 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3 Nb4';
const MV = (() => { let st = Chess.initial(); return SAN.split(' ').map((u) => { const m = Chess.legalMoves(st).find((x) => Chess.notate(st, x).replace(/[+#]/g, '') === u.replace(/[+#]/g, '')); st = Chess.apply(st, m); return m; }); })();

(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat');
  const g = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, A); await api('join', { code: g.code }, B);
  for (let i = 0; i < MV.length; i++) await api('move', { code: g.code, from: MV[i].from, to: MV[i].to }, i % 2 ? B : A);
  await api('resign', { code: g.code }, B); await sleep(800);

  const br = await chromium.launch(), page = async (who) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); localStorage.setItem('chess:skin', JSON.stringify({ engine: 'stockfish' })); }, who);
    await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)', { timeout: 15000 });
    return p;
  };

  console.log('the same scores whatever the order (fixed depth, fresh hash)');
  const pc = await page(C);
  const evs = await pc.evaluate(async (mv) => {
    const states = [Chess.initial()]; for (const m of mv) states.push(Chess.apply(states[states.length - 1], Chess.legalMoves(states[states.length - 1]).find((x) => x.from === m.from && x.to === m.to)));
    const run = (order) => new Promise((res) => { const w = new StockfishWorker(), got = {}; w.onmessage = (e) => { if (e.data.done) { w.terminate(); res(got); } else got[e.data.i] = e.data.bestScore; }; w.postMessage({ type: 'analyze', id: 1, states, hist: mv, order, depth: MSRules.DEPTH, fresh: true, ms: 2500 }); });
    const idx = [...Array(mv.length).keys()].map((i) => i + 1);
    return [await run(idx), await run(idx.slice().reverse())];
  }, MV.map((m) => ({ from: m.from, to: m.to })));
  ok('forwards and backwards, every position gets the same score', JSON.stringify(evs[0]) === JSON.stringify(evs[1]), evs);

  console.log('the Hall of Fame count (move stats, in another player\'s browser)');
  let st = null; for (let k = 0; k < 300 && !(st && st.pending === 0); k++) { await sleep(500); st = await api('stats_board', {}, A); }
  const counted = await api('stats_moves', { name: 'ann', kind: 'brilliant' }, A);
  const official = counted.list.filter((x) => x.p != null).map((x) => x.p).sort((a, b) => a - b);
  ok('the stats count Nxf7 as brilliant', counted.total >= 1 && official.includes(11), counted);

  console.log('the review shows the same brilliant moves');
  const pa = await page(A);
  await pa.evaluate((c) => enterGame(c), g.code); await pa.waitForFunction(() => snap && snap.status && snap.status.over, null, { timeout: 15000 });
  await pa.evaluate(() => startAnalysis(false));
  const done = await pa.waitForFunction(() => AN.off, null, { timeout: 120000 }).then(() => true, () => false);
  ok('the review finishes its Hall of Fame check', done, null);
  const rev = await pa.evaluate(() => AN.cls.map((c, i) => (c === 'brilliant' ? i + 1 : 0)).filter(Boolean));
  const annPlies = rev.filter((p) => p % 2 === 1);
  ok("ann's brilliant moves in the review are exactly the ones counted", JSON.stringify(annPlies) === JSON.stringify(official), { review: rev, counted: official });
  ok('the review shows Nxf7 as brilliant', rev.includes(11), rev);

  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
