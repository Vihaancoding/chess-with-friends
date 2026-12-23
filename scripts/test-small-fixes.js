// Many small behaviours in one go: move names, a flag against a lone king, taking back a pause or rematch request, final clocks,
// PGN commands, and in the browser: remembered Play card, Enter on names, puzzle setup, lesson resume and dragging, study keys, tournament page.
// Run: node scripts/test-small-fixes.js (~25 s, needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4960 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, BASE = `http://localhost:${PORT}`, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const Chess = require('../public/chess.js');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`${BASE}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;

(async () => {
  await sleep(300);
  // ----- rules -----
  const san = (fen, u) => { const st = Chess.fromFEN(fen); return Chess.notate(st, Chess.findUci(st, u)); };
  ok('two rooks on one rank: the file tells them apart', san('4k3/8/8/8/8/8/4K3/R6R w - - 0 1', 'a1d1') === 'Rad1', san('4k3/8/8/8/8/8/4K3/R6R w - - 0 1', 'a1d1'));
  ok('a lone knight move needs nothing extra', san('4k3/8/8/8/8/8/4K3/N7 w - - 0 1', 'a1b3') === 'Nb3');
  const lone = Chess.fromFEN('4k3/8/8/8/8/8/4K3/R7 b - - 0 1');
  ok('running out of time against a lone king is a draw', Chess.flagged(lone, 'w').result === 'draw' && Chess.flagged(lone, 'b').result === 'w', [Chess.flagged(lone, 'w'), Chess.flagged(lone, 'b')]);

  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat'), D = await su('dan');
  await api('admin_claim', { key: 'k' }, C);
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, A); await api('join', { code: g.code }, B);
  const mv = (who, u) => api('move', { code: g.code, from: sq(u.slice(0, 2)), to: sq(u.slice(2, 4)) }, who), room = (who) => api('room', { code: g.code }, who);
  for (const [w, u] of [[A, 'e2e4'], [B, 'e7e5'], [A, 'g1f3'], [B, 'b8c6']]) await mv(w, u);
  await api('pause_request', { code: g.code }, A);
  ok('a pause request shows', (await room(B)).pauseReq === 'w', (await room(B)).pauseReq);
  await api('pause_respond', { code: g.code, cancel: true }, B);
  ok('only whoever asked can cancel it', (await room(B)).pauseReq === 'w');
  await api('pause_respond', { code: g.code, cancel: true }, A);
  ok('and they can', !(await room(B)).pauseReq, (await room(B)).pauseReq);
  await sleep(1300); await api('resign', { code: g.code }, A);
  let r = await room(B);
  ok('the running clock is charged up to the resignation', r.status.over && r.clock.w < 300000 - 1200 && r.clock.w > 290000, r.clock);
  await api('rematch', { code: g.code }, A); const asked = (await room(B)).rematch;
  await api('rematch', { code: g.code, cancel: true }, A); r = await room(B);
  ok('a rematch request can be taken back', asked.includes('w') && !r.rematch.length && r.status.over, [asked, r.rematch]);

  // ----- a tournament: deadlines for the player, "on" only once both are in the room -----
  const T = await api('tour_create', { name: 'Winter Cup', kind: 'rr', max: 4, gn: 1, kn: 1, tc: { base: 300, inc: 0 } }, C); const tid = T.tour && T.tour.id;
  for (const u of [A, B, C, D]) await api('tour_join', { id: tid }, u);
  const st = await api('tour_start', { id: tid }, C);
  let tg = await api('tour_get', { id: tid }, A);
  const fx = tg.tour && (tg.tour.groups || []).flatMap((x) => x.fixtures).find((f) => f.id === Object.keys(tg.dues || {})[0]), OPP = fx && [B, C, D].find((u) => u.name === (fx.a === 'ann' ? fx.b : fx.a));
  ok('the tournament page is told your deadlines', !!fx && tg.dues && tg.dues[fx.id] > Date.now(), [T.error, st.error, tg.dues]);

  const br = await chromium.launch(), errs = [];
  const page = async (who, path) => { const ctx = await br.newContext({ viewport: { width: 1280, height: 720 } }); ctx.setDefaultTimeout(4000); const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    if (who) await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); localStorage.setItem('chess:whatsnew', 'x'); }, who); await p.goto(BASE + path); await sleep(1300); return p; };
  const p = await page(A, '/?tour=' + tid);
  ok('the tab says which tournament', /^Winter Cup/.test(await p.title()), await p.title());
  const mine = await p.textContent('#tvMine');
  ok('your next game shows its deadline and I\'ll play', /Play it by .+\(in /.test(mine) && /I'll play/.test(mine), mine);
  await p.click('#tvMine [data-tok]'); await sleep(500);
  ok('pressing it is saved', !/I'll play/.test(await p.textContent('#tvMine')), await p.textContent('#tvMine'));
  if (fx) { await api('tour_play', { id: tid, fx: fx.id }, OPP); await p.evaluate(() => loadTours()); await sleep(400); }
  ok('one player in the room is not live yet', !(await p.textContent('#tvLive')).trim(), await p.textContent('#tvLive'));
  if (fx) {   // the other one came in half an hour ago and left: one player in the room is not a live match
    const real = Date.now; Date.now = () => real() + 30 * 60e3; try { await api('tour_play', { id: tid, fx: fx.id }, A); } finally { Date.now = real; }
    const find = async () => JSON.stringify((await api('tour_get', { id: tid }, A)).tour).match(new RegExp(`\\{"id":"${fx.id}"[^{}]*(\\{[^{}]*\\}[^{}]*)*\\}`))[0];
    const f1 = await find(); ok('an old visit to the room does not make the match live', !/"on":/.test(f1) && /"wait":/.test(f1), f1);
    await api('tour_play', { id: tid, fx: fx.id }, OPP); await p.evaluate(() => loadTours()); await sleep(400);
  }
  ok('both in: live', /Live now/.test(await p.textContent('#tvLive')), await p.textContent('#tvLive'));
  const sched = await api('tour_create', { name: 'Later', kind: 'ko', max: 8, gn: 1, kn: 1, tc: { base: 300, inc: 0 }, startAt: Date.now() + 3600e3 }, C);
  await p.evaluate((id) => enterTours(id), sched.tour.id); await sleep(700);
  ok('a scheduled one says it starts by itself, and counts down', /starts by itself/.test(await p.textContent('#tvBody')) && /in \d+/.test(await p.textContent('#tvHead .tcount')), await p.textContent('#tvHead'));
  await p.evaluate(() => { document.querySelector('#tvHead .tvtop')._same = 1; }); await sleep(1200); await p.evaluate(() => loadTours()); await sleep(400);
  ok('a refresh does not rebuild its header', await p.evaluate(() => document.querySelector('#tvHead .tvtop')._same === 1));
  await p.route(/api\?r=tour_list/, (x) => x.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Down"}' })); await p.evaluate(() => { document.querySelector('#tourList')._h = null; document.querySelector('#tourList').innerHTML = 'Loading'; enterTours(); }); await sleep(500);
  ok('a list that fails to load says so, with Try again', !!(await p.$('#tourList [data-tretry]')), await p.textContent('#tourList')); await p.unroute(/api\?r=tour_list/);
  await p.click('#tourList [data-tretry]'); await sleep(500); ok('which works', /Winter Cup/.test(await p.textContent('#tourList')));

  // ----- the Play card remembers, errors are seen, names take Enter -----
  await p.goto(BASE + '/'); await sleep(1200);
  await p.click('#tcgrid [data-v="180,2"]'); await p.click('#colorRow [data-c="b"]');
  await p.reload(); await sleep(1300);
  ok('the colour and time control are remembered', await p.evaluate(() => document.querySelector('#colorRow [data-c="b"]').classList.contains('on') && document.querySelector('#colorRow [data-c="b"]').getAttribute('aria-pressed') === 'true' && $('#tc').value === JSON.parse(localStorage.getItem('chess:play')).tc), await p.evaluate(() => [localStorage.getItem('chess:play'), $('#tc').value]));
  await p.click('#modeBot'); await p.reload(); await sleep(1300);
  ok('and the mode', await p.evaluate(() => $('#modeBot').classList.contains('on'))); await p.click('#modeFriends');
  await p.fill('#code', ''); await p.click('#join'); ok('a missing game code is said', /game code/.test(await p.textContent('#err')));
  await p.evaluate(() => enterProfile(user.name)); await sleep(900); await p.focus('#pfCards [data-cat]:last-child'); await p.keyboard.press('Enter'); await sleep(200);
  ok('Enter picks a rating card and stays on it', await p.evaluate(() => { const c = document.querySelector('#pfCards [data-cat].on'); return !!c && c === document.activeElement && c.getAttribute('aria-pressed') === 'true'; }));
  ok('your own profile says Play my style', (await p.textContent('#pfClone')) === 'Play my style', await p.textContent('#pfClone'));

  // ----- lessons: drag, one hint, resume -----
  await p.goto(BASE + '/learn-italian'); await sleep(1300);
  const drag = async (a, b) => { const c = async (q) => { const e = await (await p.$(`#lboard .sq[data-sq="${sq(q)}"]`)).boundingBox(); return [e.x + e.width / 2, e.y + e.height / 2]; }, [x, y] = await c(a), [X, Y] = await c(b); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move((x + X) / 2, (y + Y) / 2, { steps: 4 }); await p.mouse.move(X, Y, { steps: 4 }); await p.mouse.up(); };
  await p.evaluate(() => $('#lboard').scrollIntoView({ block: 'center' })); await drag('e2', 'e4'); await sleep(900);
  ok('a lesson move can be dragged', await p.evaluate(() => LS.step === 1), await p.evaluate(() => LS.step));
  await p.click('#lHint'); await p.click('#lHint'); await p.click('#lShow');
  ok('hints replace each other', await p.evaluate(() => document.querySelectorAll('#lmsgs .lm.tip').length === 1));
  await p.reload(); await sleep(1300);
  ok('a reload continues at the same step', await p.evaluate(() => LS && LS.step === 1 && LS.st.turn === LS.L.side && !!lessonSolution()), await p.evaluate(() => LS && LS.step));

  // ----- study: arrow keys, promotion choice, kept over a reload -----
  await p.goto(BASE + '/?study'); await sleep(1300);
  await p.evaluate(() => { const S = Study._S; S.start = '8/P6k/8/8/8/8/8/K7 w - - 0 1'; S.moves = []; S.ply = 0; Study.enter(); }); await sleep(200);
  await p.click(`#stBoard .sq[data-sq="${sq('a7')}"]`); await p.click(`#stBoard .sq[data-sq="${sq('a8')}"]`);
  ok('a promotion asks which piece', await p.isVisible('#stPromo [data-pp="N"]')); await p.click('#stPromo [data-pp="N"]'); await sleep(150);
  ok('and plays it', /a8=N/.test(await p.textContent('#stMoves')), await p.textContent('#stMoves'));
  await p.focus('body').catch(() => {}); await p.keyboard.press('ArrowLeft'); ok('the arrow keys step through', await p.evaluate(() => Study._S.ply === 0));
  await p.reload(); await sleep(1300); ok('the board is still there after a reload', /a8=N/.test(await p.textContent('#stMoves')), await p.textContent('#stMoves'));

  // ----- analysis: PGN commands hidden but kept, Copy FEN, asking before replacing -----
  await p.goto(BASE + '/?analysis'); await sleep(1300);
  const pgn = '1. e4 {[%clk 0:05:00] good} e5 {[%eval 0.3]} 2. Nf3 *';
  await p.fill('#anPgn', pgn); await p.click('#anImport'); await sleep(200);
  const shown = await p.textContent('#anMoves'), out = await p.evaluate(() => Analysis.toPGN(AnBoard.tree));
  ok('clocks and evals in a PGN are not shown as notes, but exported', !/%/.test(shown) && /good/.test(shown) && /\[%clk 0:05:00\]/.test(out.replace(/\s+/g, ' ')) && /\[%eval 0.3\]/.test(out.replace(/\s+/g, ' ')), [shown, out]);
  await p.click('#anCopyFen'); ok('Copy FEN gives the position', /^rnbqkbnr\//.test(await p.inputValue('#anFen')));
  let asks = 0; p.on('dialog', (d) => { asks++; d.dismiss(); });
  await p.fill('#anFen', '8/8/8/8/8/8/k7/7K w - - 0 1'); await p.click('#anSetFen'); await sleep(150); const free = asks;
  await p.evaluate(() => { $('#anFen').value = '8/8/8/8/8/1k6/8/7K w - - 0 1'; $('#anSetFen').click(); }); await p.click(`#anBoard .sq[data-sq="${sq('h1')}"]`); await p.click(`#anBoard .sq[data-sq="${sq('h2')}"]`); await p.click('#anSetFen'); await sleep(150);
  ok('replacing the board asks only when moves would be lost', free === 0 && asks === 1 && /Kh2/.test(await p.textContent('#anMoves')), [free, asks]);

  // ----- a logged-out visitor with a tournament link -----
  const v = await page(null, '/?tour=' + tid); ok('a tournament link says so on the log in page', /invited to a tournament/.test(await v.textContent('#authIntro')) && await v.isVisible('#authIntro'));
  ok('logging in without a password says what is missing', await v.evaluate(async () => { $('#emailIn').value = 'a@b.co'; $('#passIn').value = ''; $('#go').click(); await new Promise((r) => setTimeout(r, 100)); return /password/.test($('#werr').textContent) && document.activeElement === $('#passIn'); }), await v.textContent('#werr'));
  ok('no page errors', !errs.length, errs);
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(1); });
