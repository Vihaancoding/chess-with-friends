// "Your mistakes" on the puzzle page: a blunder from a real game becomes a puzzle, any good move solves it, the move played
// doesn't, a missed one comes back and a solved one doesn't, and only its player gets it. Run: node scripts/test-mistakes-ui.js (needs Playwright, ~40 s)
const { chromium } = require('playwright'); process.env.PORT = String(4900 + Math.floor(Math.random() * 40)); process.env.SUPABASE_URL = ''; process.env.STATS_SERVER = '1'; process.env.STATS_SF_VERIFY_DEPTH = '14';
const L = console.log; console.log = () => {}; require('../server.js'); console.log = L;
const store = require('../lib/store'), B = 'http://localhost:' + process.env.PORT, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (r, b, w) => { const x = await fetch(`${B}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(b || {}) }); return { status: x.status, ...(await x.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; }, A = await su('ann'), C = await su('bob');
  ok('nobody has any before their first checked game', (await api('puzzle_mine', { count: true }, C)).total === 0 && (await api('puzzle_mine', {}, C)).puzzle === null);
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, A); await api('join', { code: g.code }, C);
  let i = 0; for (const m of ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7']) await api('move', { code: g.code, from: sq(m.slice(0, 2)), to: sq(m.slice(2, 4)) }, i++ % 2 ? C : A);
  let s; for (let k = 0; k < 120 && !(s && s.total); k++) { await sleep(400); await api('stats_board', {}, A); s = await api('puzzle_mine', { count: true }, C); }
  ok('walking into mate is one to fix', s.total === 1 && s.fixed === 0, s);

  console.log('the server');
  const q = await api('puzzle_mine', {}, C), z = q.puzzle || {};
  ok('the position before the move, with the move that was played', z.uci === 'g8f6' && z.san === 'Nf6' && z.pos.turn === 'b' && z.opp === 'ann' && z.last.to === sq('h5'), z);
  ok('someone else cannot mark it, and nonsense is refused', (await api('puzzle_mine_done', { id: z.id, res: 'ok' }, A)).status === 404 && (await api('puzzle_mine_done', { id: z.id, res: 'x' }, C)).status === 400 && (await api('puzzle_mine', {})).status === 401);

  console.log('on the page');
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: +process.env.DPR || 1 }), p = await ctx.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route(/cdn\.jsdelivr\.net/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, C);
  const shot = (n) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
  const move = async (u) => { await p.click(`#pzBoard [data-sq="${sq(u.slice(0, 2))}"]`); await p.click(`#pzBoard [data-sq="${sq(u.slice(2, 4))}"]`); };
  const status = (x) => p.waitForFunction((x) => Puzzles.P && Puzzles.P.status === x && !Puzzles.P.busy, x, { timeout: 15000 });
  await p.goto(`${B}/?puzzles`); await p.click('[data-pzmode="mine"]'); await p.waitForSelector('.pzmine');
  ok('the tab says how many there are', /1 to fix/.test(await p.textContent('.pzmine')) && /0 of 1/.test(await p.textContent('.pzmine'))); await shot('mine-1-tab');
  await p.click('[data-pzstart="mine"]'); await status('ready');
  ok('it says who, and what was played', /Against ann/.test(await p.textContent('#pzPrompt')) && /You played Nf6/.test(await p.textContent('#pzPrompt')), await p.textContent('#pzPrompt')); await shot('mine-2-play');
  await move('g8f6'); await status('wrong');
  ok('the move from the game is not accepted, and it says so', /move you played in the game/.test(await p.textContent('#pzPrompt')), await p.textContent('#pzPrompt')); await sleep(300);
  ok('it is kept as missed', (await store.get('pzmine:bob')).k[z.id].r === 'miss');
  await move('g7g6'); await status('solved');
  const t = await p.textContent('#pzResult');
  ok('a better move solves it, with what happened', /g6/.test(t) && /In the game you played Nf6/.test(t) && /checkmated/.test(t), t); await sleep(500); await shot('mine-3-solved');
  await p.click('[data-pznext]'); await p.waitForFunction(() => /all for now/.test(document.querySelector('#pzPrompt').textContent), null, { timeout: 8000 });
  await p.click('#pzPlay [data-pzback]'); await p.waitForSelector('.pzmine');
  await sleep(400); ok('after a mistake it is still to fix', /1 to fix/.test(await p.textContent('.pzmine')));

  await p.click('[data-pzstart="mine"]'); await status('ready');
  const other = await p.evaluate(() => { const M = Puzzles.P.meta.mine, y = M.moves.filter((q) => MSRules.winPct(M.moves[0].s) - MSRules.winPct(q.s) <= 5)[1]; return y ? Chess.sqName(y.m.from) + Chess.sqName(y.m.to) : null; });
  await move(other || 'g7g6'); await status('solved');
  ok('it came back, and another good move counts too', !!other && !/not count/.test(await p.textContent('#pzPrompt')), other); await sleep(300);
  s = await api('puzzle_mine', { count: true }, C); ok('solved at the first try: fixed, and it does not come back', s.fixed === 1 && s.total === 1 && (await api('puzzle_mine', {}, C)).puzzle === null, s);
  ok('the puzzle rating has not moved', (await api('puzzle_stats', {}, C)).n === 0);
  await p.click('#pzMineGame'); await p.waitForFunction(() => view === 'game' && snap && snap.hist.length === 7);
  ok('See it in the game opens the game at that move', await p.evaluate(() => curPly()) === 6, await p.evaluate(() => curPly()));

  console.log('when things go wrong');
  const log = await store.get('mlog:bob'), real = log.k.blunder[0];
  await store.set('mlog:bob', { ...log, k: { ...log.k, blunder: [...Array.from({ length: 60 }, (_, n) => ({ ...real, g: 'GONE-' + n, t: real.t + 1000 + n })), real] } }); await store.del('pzmine:bob');
  const far = await api('puzzle_mine', {}, C); ok('sixty games that are gone do not hide the one behind them, and are not counted', far.puzzle && far.puzzle.id === z.id && far.total === 1, far);
  await store.set('mlog:bob', { ...log, v: 99 }); await store.del('pzmine:bob');
  const start = async () => { await p.goto(`${B}/?puzzles`); await p.waitForSelector('.pzmine'); await p.click('[data-pzstart="mine"]'); };
  await p.route(/r=puzzle_mine_done/, (x) => x.abort()); await start(); await status('ready'); await move('g7g6'); await status('solved'); await sleep(300);
  ok('a solve the server never got is kept in the browser', !(await store.get('pzmine:bob')) && await p.evaluate((id) => JSON.parse(localStorage['chess:pzmine:bob'])[id].r, z.id) === 'ok');
  await p.unroute(/r=puzzle_mine_done/); await p.goto(`${B}/?puzzles`); await p.waitForFunction(() => /All fixed/.test((document.querySelector('.pzmine') || {}).textContent), null, { timeout: 8000 });
  ok('and sent the next time the tab opens', (await store.get('pzmine:bob')).k[z.id].r === 'ok' && await p.evaluate(() => localStorage['chess:pzmine:bob']) === '{}');
  await p.evaluate(() => { localStorage['chess:pzmine:bob'] = JSON.stringify({ 'OTHER-1:4': { r: 'ok', at: Date.now() }, 'OLD-1:4': { r: 'ok', at: 1 } }); }); await p.goto(`${B}/?puzzles`); await p.waitForSelector('.pzmine'); await sleep(300);
  ok('one from another server is kept for it', await p.evaluate(() => JSON.parse(localStorage['chess:pzmine:bob'])['OTHER-1:4'].r) === 'ok');
  await store.del('pzmine:bob'); await p.goto(`${B}/?puzzles`); await p.waitForSelector('.pzmine');
  const fake = (depth, all, last) => p.evaluate(([depth, all, last]) => { Puzzles.analyse = async (st) => { const l = Chess.legalMoves(st); return { depth, scores: l.slice(0, all ? l.length : 3).map((m, i) => ({ from: m.from, to: m.to, promo: m.promo, s: 0, d: i ? last || depth : depth })) }; }; }, [depth, all, last]);
  const over = () => p.waitForFunction(() => /all for now|All fixed|Every mistake/.test(document.querySelector('#pzPrompt').textContent), null, { timeout: 8000 });
  await fake(6, true); await p.click('[data-pzstart="mine"]'); await over(); ok('a shallow look does not write a mistake off', !(await store.get('pzmine:bob')));
  await p.click('#pzPlay [data-pzback]'); await fake(16, false); await p.click('[data-pzstart="mine"]'); await over(); ok('nor does one that missed some moves', !(await store.get('pzmine:bob')));
  await p.click('#pzPlay [data-pzback]'); await fake(16, true, 9); await p.click('[data-pzstart="mine"]'); await over(); ok('nor one deep for the first move only', !(await store.get('pzmine:bob')));
  await p.click('#pzPlay [data-pzback]'); await fake(16, true); await p.click('[data-pzstart="mine"]'); await over(); await sleep(200); ok('a deep, complete one does', (await store.get('pzmine:bob')).k[z.id].r === 'skip');

  console.log('hint and solution');
  await store.del('pzmine:bob'); await p.goto(`${B}/?puzzles`); await p.waitForSelector('.pzmine');
  await p.click('[data-pzstart="mine"]'); await status('ready'); await p.click('[data-pzhint]'); await p.waitForSelector('.pzhintmsg');
  ok('a hint names a piece', /Look at the \w+/.test(await p.textContent('.pzhintmsg'))); await p.click('[data-pzsol]'); await p.waitForSelector('#pzMineGame'); await sleep(1200);
  ok('the solution is played on the board, and it stays to fix', (await p.evaluate(() => Puzzles.P.st.turn)) === 'w' && (await store.get('pzmine:bob')).k[z.id].r === 'miss' && /first choice/.test(await p.textContent('#pzResult')));
  await p.click('[data-pzreset]'); await status('ready'); ok('and can be played again', (await p.evaluate(() => Puzzles.P.st.turn)) === 'b');
  ok('no errors on the page', !errs.length, errs);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
