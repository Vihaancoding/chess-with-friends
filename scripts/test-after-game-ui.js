// The page after a game, on a laptop: the board stays in view while the review beside it is scrolled, and the game
// opens on the Analysis board at the same move. Run: node scripts/test-after-game-ui.js (needs Playwright)
const { chromium } = require('playwright'); process.env.PORT = String(4860 + Math.floor(Math.random() * 20)); process.env.SUPABASE_URL = '';
const L = console.log; console.log = () => {}; require('../server.js'); console.log = L;
const Chess = require('../public/chess.js'), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), B = 'http://localhost:' + process.env.PORT;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (r, b, w) => (await fetch(`${B}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(b) })).json();
(async () => {
  await sleep(300);
  const su = (n) => api('signup', { email: n + '@x.io', password: 'password1', username: n }), A = await su('ann'), C = await su('bob');
  const g = await api('create', { color: 'w', tc: { base: 600, inc: 0 } }, A); await api('join', { code: g.code }, C);
  let st = Chess.initial(), i = 0;
  for (const s of 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3 Nb4'.split(' ')) { const m = Chess.legalMoves(st).find((x) => Chess.notate(st, x).replace(/[+#]/g, '') === s.replace(/[+#]/g, '')); st = Chess.apply(st, m); await api('move', { code: g.code, from: m.from, to: m.to }, i++ % 2 ? C : A); }
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 1366, height: 768 } }), p = await ctx.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, { name: C.name, token: C.token });   // bob, so the board is turned
  await p.goto(`${B}/?game=${g.code}`); await p.waitForFunction(() => typeof snap !== 'undefined' && snap && snap.moves.length === 16); await sleep(500);
  ok('the game counts as being played', await p.evaluate(() => !!localStorage.getItem('chess:playing')));
  await api('resign', { code: g.code }, C); await p.waitForSelector('#over:not(.hidden)'); await p.click('#oClose'); await sleep(500);
  ok('and no longer once it is over', await p.evaluate(() => !localStorage.getItem('chess:playing')));

  await p.click('#anBtn'); await p.waitForFunction(() => document.querySelector('#anComment').textContent.trim(), null, { timeout: 30000 });
  await p.evaluate(() => scrollTo(0, 1e5)); await sleep(300);
  const box = await p.evaluate(() => { const r = document.querySelector('#board').getBoundingClientRect(); return [scrollY, r.top, r.bottom, innerHeight]; });
  ok('the page is scrolled, and the whole board is still in view', box[0] > 50 && box[1] >= 0 && box[2] <= box[3], box);

  for (let k = 0; k < 4; k++) await p.keyboard.press('ArrowLeft');
  const fen = await p.evaluate(() => snap && Chess.key(buildStates(snap.hist).states[curPly()]));
  await p.click('#anOpen'); await p.waitForSelector('#anBoard'); await sleep(500);
  const a = await p.evaluate(() => ({ key: Chess.key(AnBoard.cur.st), n: AnBoard.tree.main ? 0 : (() => { let c = 0, x = AnBoard.tree.root; while (x.children[0]) { x = x.children[0]; c++; } return c; })(), h: AnBoard.tree.headers, flip: AnBoard.flip, paused: AnBoard.paused }));
  ok('Open in Analysis: the same position', a.key === fen, [a.key, fen]);
  ok('the whole game, with names and result', a.n === 16 && a.h.White === 'ann' && a.h.Black === 'bob' && a.h.Result === '1-0', a);
  ok('from the same side, and the engine is not paused', a.flip === true && a.paused === '', a);

  // unsaved work on the board is not replaced without asking
  await p.evaluate(() => { Analysis.play(AnBoard.cur, Chess.legalMoves(AnBoard.cur.st)[0]); });
  const before = await p.evaluate(() => Analysis.toPGN(AnBoard.tree)); await p.goBack(); await p.waitForFunction(() => view === 'game' && snap && snap.status.over);
  let asked = 0; p.on('dialog', (d) => { asked++; d.dismiss(); });
  await p.evaluate(() => { document.querySelector('#over').classList.add('hidden'); document.querySelector('#anOpen').onclick(); }); await sleep(800);
  ok('moves tried there are kept when you say no', asked === 1 && (await p.evaluate(() => Analysis.toPGN(AnBoard.tree))) === before, asked);
  // a game from a position of its own, Black to move first
  await p.evaluate(() => {
    const board = Array(64).fill(null); board[4] = 'bK'; board[60] = 'wK'; board[8] = 'bP'; board[55] = 'wP'; board[0] = 'bR';
    let s = startState({ board, turn: 'b' }); const hist = [], moves = [];
    for (const [from, to] of [[8, 16], [55, 47], [0, 8]]) { const m = Chess.legalMoves(s).find((x) => x.from === from && x.to === to); moves.push(Chess.notate(s, m)); s = Chess.apply(s, m); hist.push({ from, to }); }
    AnBoard.tree = null; localStorage.removeItem('chess:anwork');
    snap = { start: { board, turn: 'b' }, you: 'w', players: { w: { name: 'ann' }, b: { name: 'Computer' } }, status: { over: true, result: 'w' }, moves, hist, state: s }; viewPly = 2; view = 'game';
    window.wantKey = Chess.key(buildStates(hist).states[2]); document.querySelector('#anOpen').onclick();
  });
  await sleep(800);
  const c = await p.evaluate(() => [AnBoard.cur && Chess.key(AnBoard.cur.st), wantKey, AnBoard.tree && Analysis.mainline(AnBoard.tree.root).length]);
  ok('a game from a custom position opens too', c[0] === c[1] && c[2] === 3, c);
  ok('no errors on the page', !errs.length, errs);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
