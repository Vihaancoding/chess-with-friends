// Analysis board in the browser: Stockfish lines, moves by click, variations, comments, PGN/FEN, Game Review with
// labels and explanations, and the engine pausing while you play a live game. Run: node scripts/test-anboard-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4510 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = '';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); return r.json(); };
(async () => {
  await sleep(300);
  const r = await api('signup', { email: 'ann@x.io', password: 'password1', username: 'ann' }); const A = { name: r.name, token: r.token };
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1400, height: 950 } }); const p = await ctx.newPage();
  p.on('dialog', (d) => d.accept());                                   // "Replace the moves on the board?"
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); }, A);
  await p.goto(`http://localhost:${PORT}/`); await sleep(1200);
  for (let i = 0, at = Date.now(), n = 0; i < 40 && Date.now() - at < 1500; i++) { const m = await p.evaluate(() => performance.getEntriesByType('resource').length); if (m !== n) { n = m; at = Date.now(); } await sleep(250); }   // the home page's own requests are over
  const apiCalls = []; p.on('request', (q) => { if (/\/api\?r=/.test(q.url()) && !/r=(ping|me|presence|poll_get|feat_list|online|pres|stats_job|stats_submit|visit)/.test(q.url())) apiCalls.push(q.url()); });   // stats_job: the site-wide background move counting, not this page
  await p.click('#navAnalysis'); await p.waitForSelector('#anBoard .sq', { timeout: 10000 });
  ok('Analysis opens from the sidebar at /?analysis', await p.evaluate(() => view === 'analysis' && location.search === '?analysis'));
  await p.waitForFunction(() => document.querySelectorAll('#anLines .anline').length === 3, null, { timeout: 30000 }).catch(() => {});
  ok('Stockfish runs in the browser: 3 lines with evals and SAN, depth shown', (await p.$$('#anLines .anline')).length === 3 && /depth \d+/.test(await p.textContent('#anEngInfo')) && /1\. /.test(await p.textContent('#anLines')), await p.textContent('#anLines'));
  ok('the best-move arrow is drawn', await p.evaluate(() => document.querySelector('#anBoard .bkarrows').innerHTML.includes('polygon')));
  const click = async (sq) => { const i = 'abcdefgh'.indexOf(sq[0]) + (8 - +sq[1]) * 8; await p.click(`#anBoard .sq[data-sq="${i}"]`); };
  for (const [a, b] of [['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6']]) { await click(a); await click(b); }
  ok('moves by clicking: 1. e4 e5 2. Nf3 Nc6', /1\. e4 e5 2\. Nf3 Nc6/.test((await p.textContent('#anMoves')).replace(/\s+/g, ' ')), await p.textContent('#anMoves'));
  await p.waitForFunction(() => /Open Game|King's Knight|Italian|Ruy|Four Knights|Scotch|Petrov|Knight/.test($('#anOpening').textContent), null, { timeout: 8000 }).catch(() => {});
  ok('the opening is named', /Knight|Open/.test(await p.textContent('#anOpening')), await p.textContent('#anOpening'));
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await sleep(200);
  ok('← goes back (two plies: after 1... e5)', await p.evaluate(() => AnBoard.cur.san === 'e5'));
  await click('f1'); await click('c4');
  ok('a different move there becomes a variation, not an overwrite', /\(2\. Bc4\)/.test((await p.textContent('#anMoves')).replace(/\s+/g, ' ')) && /Nf3 \(2\. Bc4\)\s*2… Nc6/.test(await p.textContent('#anMoves')), await p.textContent('#anMoves'));
  await p.fill('#abComment', 'the Italian'); await p.keyboard.press('Tab');
  await p.click('#anExport'); const pgn = await p.inputValue('#anPgn');
  ok('PGN export has the variation and the comment', /\(2\. Bc4 \{the Italian\}\)/.test(pgn) && /2\. Nf3/.test(pgn), pgn);
  await p.click('#anPromote'); await sleep(100);
  ok('Promote makes the variation the main line', /2\. Bc4/.test(await p.evaluate(() => Analysis.toPGN(AnBoard.tree).split('\n\n')[1].slice(0, 20))));
  await p.click('#anDel'); await sleep(100);
  ok('Delete from here removes it', !/Bc4/.test(await p.textContent('#anMoves')));
  // PGN import, then the review
  await p.fill('#anPgn', '[White "Hu"]\n[Black "Mo"]\n\n1. e4 e5 2. Qh5 Nc6 3. Qxf7+ Kxf7 *'); await p.click('#anImport'); await sleep(200);
  ok('PGN import loads the game and its players', /Qxf7\+/.test(await p.textContent('#anMoves')) && await p.inputValue('[data-h="White"]') === 'Hu');
  await p.click('#anReview');
  await p.waitForFunction(() => AnBoard.sum, null, { timeout: 90000 }).catch(() => {});
  const lab = await p.evaluate(() => Analysis.mainline(AnBoard.tree.root).map((n) => n.cls));
  ok('Review labels every move; the hung queen is a Blunder', lab.length === 6 && lab.every(Boolean) && lab[4] === 'blunder', lab);
  ok('the summary shows accuracy for both players and label counts', /Accuracy/.test(await p.textContent('#abSummary')) && /Hu/.test(await p.textContent('#abSummary')) && (await p.$$('#abSummary .anlab:not(.acc)')).length === 10);
  await p.evaluate(() => { const n = Analysis.mainline(AnBoard.tree.root)[4]; document.querySelector(`.anmv[data-id="${n.id}"]`).click(); }); await sleep(200);
  const ex = await p.textContent('#anExplain');
  ok('picking it shows the explanation card naming the hanging queen, the eval change and best move', /blunder/i.test(ex) && /queen on f7/.test(ex) && /Best was/.test(ex), ex);
  const arr = await p.evaluate(() => ({ n: (document.querySelector('#anBoard .bkarrows').innerHTML.match(/<polygon/g) || []).length, cls: AnBoard.cur.cls, best: AnBoard.cur.bestUci, uci: AnBoard.cur.uci }));
  ok('arrows: played move and best move', arr.n === 2, arr);
  ok('the eval graph is drawn', await p.isVisible('#abGraph'));
  await p.click('#anShowBest'); await sleep(200);
  ok('Show best line plays it as a temporary variation', await p.evaluate(() => !!AnBoard.temp && document.querySelectorAll('.anmv.temp').length > 0));
  await p.keyboard.press('Home'); await sleep(200);
  ok('…which goes away when you leave it', await p.evaluate(() => !AnBoard.temp && !document.querySelector('.anmv.temp')));
  // FEN
  await p.fill('#anFen', '8/8/8/8/8/8/8/8 w - - 0 1'); await p.click('#anSetFen');
  ok('a bad FEN is refused with a reason', /king/i.test(await p.textContent('#anErr')));
  await p.fill('#anFen', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1'); await p.click('#anSetFen'); await sleep(300);
  ok('a good FEN sets the position', await p.evaluate(() => AnBoard.cur.st.board.filter(Boolean).length === 3));
  // save on this device
  await p.click('#anSave');
  ok('Save keeps it on this device', /Saved on this device/.test(await p.textContent('#anSaved')) && await p.evaluate(() => JSON.parse(localStorage.getItem('chess:studies')).length === 1));
  // your live game in another tab: the engine pauses
  await p.evaluate(() => localStorage.setItem('chess:playing', JSON.stringify({ at: Date.now() }))); await sleep(3500);
  ok('while you play a game (any tab), the engine pauses and says why', await p.isVisible('#anPause') && /while you play/.test(await p.textContent('#anPause')) && (await p.$$('#anLines .anline')).length === 0);
  await p.evaluate(() => localStorage.setItem('chess:playing', JSON.stringify({ at: 0 }))); await sleep(3500);
  await p.waitForFunction(() => document.querySelectorAll('#anLines .anline').length > 0, null, { timeout: 20000 }).catch(() => {});
  ok('…and picks up again after', !(await p.isVisible('#anPause')) && (await p.$$('#anLines .anline')).length > 0);
  ok('nothing here called the server', apiCalls.length === 0, apiCalls);
  if (process.env.SHOT) {
    await p.fill('#anPgn', '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'); await p.click('#anImport'); await p.click('#anReview');
    await p.waitForFunction(() => AnBoard.sum, null, { timeout: 90000 }).catch(() => {}); await p.keyboard.press('End'); await p.keyboard.press('ArrowLeft'); await sleep(1500);
    await p.screenshot({ path: process.env.SHOT });
  }
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
