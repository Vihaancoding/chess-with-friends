// The daily puzzle and its day streak: the rules (lib/dailypuz.js), the server, and the card and the puzzle page in a browser.
// Run: node scripts/test-daily.js (needs Playwright, ~20 s). OUT=dir saves pictures.
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4600 + Math.floor(Math.random() * 90)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.ANTHROPIC_API_KEY; delete process.env.LLAMA_API_KEY;
const PORT = process.env.PORT, log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
const D = require('../lib/dailypuz'), PZ = require('../lib/puzzles'), Chess = require('../public/chess.js'), store = require('../lib/store');
let failed = 0, passed = 0; const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (route, body, w) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const ago = (n) => new Date(Date.parse(D.dayIn('UTC')) - n * 86400e3).toISOString().slice(0, 10);
(async () => {
  // the rules
  const run = (list, d = D.fresh()) => { const out = list.map((n) => D.finish(d, `2026-03-${String(n).padStart(2, '0')}`)); return { d, out, last: out[out.length - 1] }; };
  let r = run([1, 2, 3]); ok('three days in a row make 3, and 3 is a milestone', r.d.cur === 3 && r.last.mile === 3, r.last);
  ok('the same day twice counts once', D.finish(r.d, '2026-03-03') === null && r.d.cur === 3 && D.finish(r.d, '2026-03-01') === null, r.d);
  r = run([1, 2, 4]); ok('a missed day is covered by the streak saver, once', r.d.cur === 3 && r.last.used === 1 && r.d.saves === 0 && D.week(r.d, '2026-03-04').map((x) => x.s).slice(-4).join() === 'done,done,saved,done', r.d);
  ok('with no saver left, the next gap ends the streak and says how long it was', D.live(r.d, '2026-03-06').cur === 0 && D.finish(r.d, '2026-03-06').lost === 3 && r.d.cur === 1 && r.d.best === 3, r.d);
  r = run([1, 2, 5]); ok('two missed days with one saver: over, and the saver is kept', r.d.cur === 1 && r.d.saves === 1, r.d);
  r = run([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]); ok('every 7 days earns a saver, at most two are held', r.out[6].earned && !r.out[13].earned && r.d.saves === 2, r.d.saves);
  ok('the day is the player\'s own', D.dayIn('Asia/Kolkata', Date.parse('2026-03-01T20:00Z')) === '2026-03-02' && D.dayIn('America/New_York', Date.parse('2026-03-02T03:00Z')) === '2026-03-01' && D.dayIn('nonsense', Date.parse('2026-03-02T03:00Z')) === '2026-03-02', null);
  const sun = D.puzzleOf(PZ, '2026-03-01'), mon = D.puzzleOf(PZ, '2026-03-02'); ok('Monday is easy, Sunday is hard', mon.rating < 900 && sun.rating > 1300, [mon.rating, sun.rating]);

  // the server
  const su = async (n) => { const x = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: x.name, token: x.token }; }, ann = await su('ann'), bob = await su('bob'), tz = 'UTC';
  const row = D.puzzleOf(PZ, D.dayIn('UTC')), solve = async (w) => { let x; for (let s = 1; s < row.mv.length; s += 2) x = await api('puzzle_move', { id: row.id, step: s, move: row.mv[s] }, w); return x; };
  const bad = () => { const st = PZ.stateAfter(row, 1); return Chess.legalMoves(st).filter((m) => !m.promo).map((m) => Chess.sqName(m.from) + Chess.sqName(m.to)).find((u) => !PZ.checkMove(row, 1, u).ok); };
  r = await api('puzzle_daily', { tz }, ann); ok('a new player: no streak, one saver, not done', r.cur === 0 && !r.done && r.saves === 1 && r.week.length === 7 && r.today === 0 && !JSON.stringify(r).includes(row.id), r);
  ok('it needs an account', (await api('puzzle_daily', { tz })).status === 401);
  const a = await api('puzzle_daily', { tz, start: true }, ann), b = await api('puzzle_daily', { tz, start: true }, bob); ok('everyone gets the same puzzle, without its solution', a.puzzle.id === row.id && b.puzzle.id === row.id && !JSON.stringify(a).includes(row.mv[1]), a);
  await api('puzzle_move', { id: row.id, step: 1, move: bad() }, ann); const r1 = (await api('puzzle_stats', {}, ann)).rating;
  await api('puzzle_daily', { tz, start: true }, ann); r = await solve(ann); ok('a mistake does not cost the streak, and starting again does not wipe the mistake', r.done && !r.clean && r.daily && r.daily.cur === 1 && r.rating === r1, r);
  await api('puzzle_daily', { tz, start: true }, ann); r = await solve(ann); ok('the same day again: no second day, no rating points', r.done && !r.daily && !r.counted && r.rating === r1, r);
  await api('puzzle_solution', { id: row.id }, bob); r = await api('puzzle_daily', { tz }, bob); ok('looking at the solution alone does not count', !r.done && r.cur === 0, r);
  r = await solve(bob); ok('playing it through afterwards does', r.daily && r.daily.cur === 1, r);
  const put = async (n, d) => { const k = 'pz:' + n, p = await store.get(k); await store.set(k, { ...p, cur: null, daily: { ...D.fresh(), ...d } }); };
  r = await api('puzzle_next', { mode: 'mixed', filter: {} }, bob); ok('other puzzles never touch the streak', r.puzzle && !(await store.get('pz:bob')).cur.daily, r);
  await put('ann', { cur: 6, best: 6, last: ago(2), n: 6, log: [[ago(3), 1], [ago(2), 1]] }); r = await api('puzzle_daily', { tz }, ann); ok('one missed day: the streak is still there, held by the saver', r.cur === 6 && r.missed === 1 && r.saves === 0, r);
  await put('ann', { cur: 6, best: 6, last: ago(4), n: 6 }); r = await api('puzzle_daily', { tz }, ann); ok('three missed days: gone, and it says so', r.cur === 0 && r.lost === 6, r);
  await put('ann', { cur: 6, best: 6, last: ago(1), n: 6, log: [6, 5, 4, 3, 2, 1].map((n) => [ago(n), 1]) });

  // the browser
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1300, height: 950 } }), p = await ctx.newPage(); p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); });
  await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort()); await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', '2026-12-move-gold'); localStorage.setItem('chess:help', '0'); }, ann);
  const shot = (n) => process.env.OUT && p.screenshot({ path: `${process.env.OUT}/${n}.png` }), T = (s) => p.textContent(s);
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#dailycard .dly', { timeout: 15000 });
  ok('the home page shows the streak, what to do today and a mark on Puzzles', /6 day streak/.test(await T('#dailycard')) && /make it 7/.test(await T('#dailycard')) && await p.$eval('#navPuzzles', (e) => e.classList.contains('dlydue')), await T('#dailycard')); await p.waitForTimeout(400); await shot('home');
  await p.click('#dailycard [data-dly]'); await p.waitForFunction(() => window.Puzzles && Puzzles.P && !Puzzles.P.busy, null, { timeout: 15000 }); ok('one click opens today\'s puzzle', await p.evaluate(() => Puzzles.P.id) === row.id);
  const sq = (u) => 'abcdefgh'.indexOf(u[0]) + (8 - +u[1]) * 8;
  for (let s = 1; s < row.mv.length; s += 2) { const u = row.mv[s]; await p.waitForFunction((n) => Puzzles.P.step === n && !Puzzles.P.busy, s); await p.click(`#pzBoard [data-sq="${sq(u)}"]`); await p.click(`#pzBoard [data-sq="${sq(u.slice(2))}"]`); if (u[4]) await p.click(`[data-pzpromo="${u[4].toUpperCase()}"]`); }
  await p.waitForSelector('.dlywon'); ok('solving it says 7 days, and that a saver was earned', /7 days in a row/.test(await T('.dlywon')) && /earned a streak saver/.test(await T('.dlywon')), await T('.dlywon')); await p.waitForTimeout(500); await shot('won');
  await p.click('[data-pznext]'); await p.waitForFunction((id) => Puzzles.P && Puzzles.P.id !== id && !Puzzles.P.busy, row.id, { timeout: 10000 }); ok('"Next puzzle" goes on with other puzzles', true);
  await p.click('[data-pzback]'); await p.waitForFunction(() => /Done for today/.test(document.querySelector('#pzDaily').textContent)); ok('the puzzle page shows it done, with everyone\'s streaks', /2 players solved it today/.test(await T('#pzDaily')) && /ann/.test(await T('#pzDaily .dlytop')) && !(await p.$eval('#navPuzzles', (e) => e.classList.contains('dlydue'))), await T('#pzDaily')); await shot('page');
  await api('admin_claim', { key: 'k' }, bob); await api('admin_features', { id: 'daily', off: true }, bob); r = await api('puzzle_daily', { tz }, ann); ok('an admin can switch it off', r.off === true, r);
  await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#onlinelist'); await p.waitForTimeout(800); ok('and then the card is gone', !(await p.isVisible('#dailycard')));
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
