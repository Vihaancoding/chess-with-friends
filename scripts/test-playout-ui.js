// "Play it out" on the puzzle page, in the browser. Run: node scripts/test-playout-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4380 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
for (const k of ['ANTHROPIC_API_KEY', 'LLAMA_API_KEY']) delete process.env[k];
const PORT = process.env.PORT, SHOTS = process.env.SHOTS, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const PZ = require('../lib/puzzles'), Chess = require('../public/chess.js'), store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const post = (r, b) => fetch(`http://localhost:${PORT}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((x) => x.json());
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const r = await post('signup', { email: 'ann@x.io', password: 'password1', username: 'ann' });
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1280, height: 950 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); });
  await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { if (self === top) localStorage.setItem('chess:user', JSON.stringify(x)); }, r);
  const D = PZ.load(), sq = (u) => 'abcdefgh'.indexOf(u[0]) + (8 - +u[1]) * 8, shot = (n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` });
  const move = async (u) => { await p.click(`#pzBoard [data-sq="${sq(u)}"]`); await p.click(`#pzBoard [data-sq="${sq(u.slice(2))}"]`); if (u[4]) await p.click(`[data-pzpromo="${u[4].toUpperCase()}"]`); };
  const P = (f) => p.evaluate(f), mine = () => p.waitForFunction(() => { const P = Puzzles.P; return P.play && !P.busy && !P.play.over; }, null, { timeout: 20000 });
  // start a puzzle of one kind, and solve it
  const start = async (themes, not, want = () => true) => {
    const row = [...D.byId.values()].find((x) => x.themes.includes(themes) && !x.themes.includes(not) && x.mv.length === 4 && x.mv.every((m) => m.length === 4) && want(x));
    await store.set('pz:ann', { ...((await store.get('pz:ann')) || PZ.newProgress()), cur: { id: row.id, t0: Date.now(), hints: 0, wrong: 0, recorded: false, done: false, gaveUp: false } });
    await p.evaluate((id) => Puzzles.retry(id), row.id); await p.waitForFunction((id) => Puzzles.P && Puzzles.P.id === id && !Puzzles.P.busy, row.id);
    return row;
  };
  const solve = async (row) => { for (let i = 1; i < row.mv.length; i += 2) { await p.waitForFunction((s) => Puzzles.P.step === s && !Puzzles.P.busy, i); await move(row.mv[i]); } await p.waitForFunction(() => Puzzles.P.finished); };

  console.log('play it out');
  await p.goto(`http://localhost:${PORT}/?puzzles`); await p.waitForSelector('#pzAsk');
  let row = await start('fork', 'mate');
  ok('it is not offered before the puzzle is over', !(await p.$('[data-pzplay]')), null);
  // the first press loads the code: slowly here, and the player has gone on to another puzzle by then
  await p.route(/playout\.js/, async (x) => { await new Promise((r) => setTimeout(r, 4000)); x.continue(); });
  await solve(row); await p.click('[data-pzplay]');
  const quiet = (x) => { const st = Chess.fromFEN(x.fen); st.half = +x.fen.split(' ')[4]; return Chess.apply(st, Chess.findUci(st, x.mv[0])).half; };
  row = await start('fork', 'mate', (x) => quiet(x) > 5);
  ok('quiet moves from before the puzzle count towards the 50-move rule', await P(() => Puzzles.P.st.half) === quiet(row), [await P(() => Puzzles.P.st.half), quiet(row)]);
  await solve(row); const loaded = await P(() => !!Puzzles.playOut); await p.waitForFunction(() => Puzzles.playOut, null, { timeout: 9000 }); await p.waitForTimeout(100);
  ok('a slow first press does not start a game from a later puzzle', !loaded && await P(() => !Puzzles.P.play), loaded);
  await p.waitForSelector('[data-pzplay]'); await shot('playout-1');
  const end = await P(() => Puzzles.P.st.board.join());
  await p.click('[data-pzplay]'); await mine();
  ok('the computer answers from the position the puzzle ended in, then it is your move', await P(() => { const G = Puzzles.P.play; return G.states.length === 2 && G.states[1].st.turn === Puzzles.P.side; }) && (await P(() => Puzzles.P.play.states[0].st.board.join())) === end, null);
  const step = async () => { const u = await P(() => { const P = Puzzles.P, m = Chess.legalMoves(P.st).find((x) => !x.promo && !Chess.status(Chess.apply(P.st, x)).over); return Chess.sqName(m.from) + Chess.sqName(m.to); }); await move(u); };
  await step(); await p.waitForFunction(() => Puzzles.P.play.states.length === 4, null, { timeout: 20000 }); await mine();
  ok('your move is played on the board and answered', await P(() => Puzzles.P.play.states.length) === 4 && /Not rated/.test(await p.textContent('#pzPrompt')), null); await shot('playout-2');
  await p.click('[data-pzundo]');
  ok('Take back undoes your move and the answer', await P(() => Puzzles.P.play.states.length === 2 && !Puzzles.P.busy && Puzzles.P.st === Puzzles.P.play.states[1].st), null);
  await step(); const held = await P(() => document.querySelector('[data-pzundo]').disabled && Puzzles.P.busy); await p.waitForFunction(() => Puzzles.P.play.states.length === 4, null, { timeout: 20000 });
  ok('Take back waits while the computer is thinking', held, held);
  await p.selectOption('#pzLevel', 'easy'); await p.click('[data-pzplay]'); await mine();
  ok('Start over goes back to where the puzzle ended, at the level you picked', await P(() => Puzzles.P.play.states.length === 2 && document.querySelector('#pzLevel').value === 'easy'), null);
  // to the end: a position one move from mate is put on the board
  await P(() => { const P = Puzzles.P, me = P.side, st = Chess.fromFEN(me === 'w' ? '7k/R7/1R6/8/8/8/8/K7 w - - 0 1' : 'k7/8/8/8/8/1r6/r7/7K b - - 0 1'); P.play.states.push({ st, last: null }); P.st = st; Puzzles.paintBoard(); });
  await move(await P(() => (Puzzles.P.side === 'w' ? 'b6b8' : 'b3b1')));
  ok('checkmate ends it and says you won', /You won it/.test(await p.textContent('#pzPrompt')) && await P(() => Puzzles.P.play.over.result === Puzzles.P.side), await p.textContent('#pzPrompt')); await shot('playout-3');
  await p.click('[data-pzundo]');
  ok('even the last move can be taken back', await P(() => !Puzzles.P.play.over && Puzzles.P.st.turn === Puzzles.P.side), null);
  await P(() => { const P = Puzzles.P, w = P.side === 'w', f = (a, b) => Chess.fromFEN(w ? a : b);   // the same position three times, the first right after a pawn moved two squares
    const A = f('k7/8/8/8/4P3/8/8/K5R1 b - e3 0 1', 'k5r1/8/8/4p3/8/8/8/K7 w - e6 0 1'), B = f('k7/8/8/8/4P3/8/8/K6R w - - 0 1', 'k6r/8/8/4p3/8/8/8/K7 b - - 0 1');
    P.play.states = [A, B, { ...A, ep: null }, B].map((st) => ({ st, last: null })); P.play.over = null; P.st = B; P.busy = false; Puzzles.paintBoard(); });
  await move(await P(() => (Puzzles.P.side === 'w' ? 'h1g1' : 'h8g8')));
  ok('the same position three times is a draw', /A draw.*three times/.test(await p.textContent('#pzPrompt')), await p.textContent('#pzPrompt'));
  ok('the puzzle rating is untouched by all this', (await store.get('pz:ann')).n === 2, (await store.get('pz:ann')).n);
  row = await start('mateIn2'); await solve(row); await p.waitForSelector('[data-pznext]');
  ok('a puzzle that ends in mate has nothing left to play', !(await p.$('[data-pzplay]')), null);
  row = await start('fork', 'mate'); await p.click('[data-pzsol]'); await p.waitForSelector('[data-pznext]');
  const early = await p.$('[data-pzplay]'); await p.waitForSelector('[data-pzplay]', { timeout: 8000 });
  ok('after "Show solution" it is offered once the moves have been shown', !early && await P(() => !Chess.status(Puzzles.P.st).over && Puzzles.P.st.turn !== Puzzles.P.side), null);
  await p.route(/stockfish/, (x) => x.abort()); await P(() => { Puzzles.analyse = async () => { throw new Error('x'); }; }); await p.click('[data-pzplay]'); await p.waitForSelector('[data-pzplayretry]');
  ok('no engine: it says so and offers another try', /could not move/.test(await p.textContent('#pzPrompt')), null);
  await p.click('[data-pznext]'); await p.waitForSelector('#pzHome:not(.hidden) #pzAsk, #pzHome:not(.hidden) #pzModes, #pzHome:not(.hidden) [data-pzmode]');
  ok('Next puzzle still leads on (after a retried puzzle: the setup)', await p.isHidden('#pzPlay'), null);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
