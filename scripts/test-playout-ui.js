// "Play it out" on the puzzle page, in the browser. Run: node scripts/test-playout-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4380 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
for (const k of ['ANTHROPIC_API_KEY', 'LLAMA_API_KEY']) delete process.env[k];
const PORT = process.env.PORT, SHOTS = process.env.SHOTS, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const PZ = require('../lib/puzzles'), store = require('../lib/store');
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
  const start = async (themes, not) => {
    const row = [...D.byId.values()].find((x) => x.themes.includes(themes) && !x.themes.includes(not) && x.mv.length === 4 && x.mv.every((m) => m.length === 4));
    await store.set('pz:ann', { ...((await store.get('pz:ann')) || PZ.newProgress()), cur: { id: row.id, t0: Date.now(), hints: 0, wrong: 0, recorded: false, done: false, gaveUp: false } });
    await p.evaluate((id) => Puzzles.retry(id), row.id); await p.waitForFunction((id) => Puzzles.P && Puzzles.P.id === id && !Puzzles.P.busy, row.id);
    return row;
  };
  const solve = async (row) => { for (let i = 1; i < row.mv.length; i += 2) { await p.waitForFunction((s) => Puzzles.P.step === s && !Puzzles.P.busy, i); await move(row.mv[i]); } await p.waitForFunction(() => Puzzles.P.finished); };

  console.log('play it out');
  await p.goto(`http://localhost:${PORT}/?puzzles`); await p.waitForSelector('#pzAsk');
  let row = await start('fork', 'mate');
  ok('it is not offered before the puzzle is over', !(await p.$('[data-pzplay]')), null);
  await solve(row); await p.waitForSelector('[data-pzplay]'); await shot('playout-1');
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
  ok('the puzzle rating is untouched by all this', (await store.get('pz:ann')).n === 1, null);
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
