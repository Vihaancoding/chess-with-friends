// The live-game board on the Analysis and Study pages (public/boardkit.js): drag with the swinging ghost and the drop
// outline, click to move, right-click circles, right-drag arrows (knight moves bend), Esc clears, flip.
// Run: node scripts/test-boardkit-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4520 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = '';
const PORT = process.env.PORT, SHOTS = process.env.SHOTS || '', path = require('path'), origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); return r.json(); };
const idx = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
(async () => {
  await sleep(300);
  const r = await api('signup', { email: 'kit@x.io', password: 'password1', username: 'kit' }); const U = { name: r.name, token: r.token };
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 1400, height: 950 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
  await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:help', '0'); localStorage.setItem('chess:anset', JSON.stringify({ on: false })); }, U);
  await p.goto(`http://localhost:${PORT}/`); await sleep(1000);

  for (const [name, nav, B] of [['Analysis', '#navAnalysis', '#anBoard'], ['Study', '#navStudy', '#stBoard']]) {
    console.log(name);
    await p.click(nav); await p.waitForSelector(`${B} .bkgrid .sq`, { timeout: 10000 });
    const at = async (s) => { const b = await p.locator(`${B} .sq[data-sq="${idx(s)}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const piece = (s) => p.evaluate(([B, i]) => { const q = document.querySelector(`${B} .sq[data-sq="${i}"] .piece, ${B} .sq[data-sq="${i}"] .glyph`); return !!q; }, [B, idx(s)]);
    ok('64 squares with coordinates, like the game board', await p.evaluate((B) => document.querySelectorAll(`${B} .sq`).length === 64 && document.querySelectorAll(`${B} .coord`).length === 16, B));

    // drag e2 → e4: ghost follows, drop square outlined
    let [x, y] = await at('e2'); await p.mouse.move(x, y); await p.mouse.down();
    const [tx, ty] = await at('e4'); await p.mouse.move(x, y - 20, { steps: 3 }); await p.mouse.move(tx, ty, { steps: 6 });
    ok('dragging shows the piece under the pointer', await p.evaluate(() => !!document.querySelector('body > .dragghost')));
    ok('the drop square is outlined and moves are hinted', await p.evaluate(([B, i]) => document.querySelector(`${B} .sq[data-sq="${i}"]`).classList.contains('dragover') && document.querySelectorAll(`${B} .sq.hint`).length === 2, [B, idx('e4')]));
    await p.mouse.up();
    ok('the drop plays the move', await piece('e4') && !(await piece('e2')) && !(await p.evaluate(() => !!document.querySelector('.dragghost'))));
    ok('last move highlighted', await p.evaluate((B) => document.querySelectorAll(`${B} .sq.last`).length === 2, B));

    await sleep(150);                                              // a click right after a drop is ignored (as on the game board)
    // click-to-move: e7, e5
    await p.mouse.click(...(await at('e7'))); await p.mouse.click(...(await at('e5')));
    ok('click a piece then a square', await piece('e5') && !(await piece('e7')));

    // right-click circle, right-drag arrow, knight arrow bends
    const rclick = async (s) => { const [a, b] = await at(s); await p.mouse.move(a, b); await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' }); };
    const rdrag = async (s, t, mod) => { const [a, b] = await at(s), [c, d] = await at(t); if (mod) await p.keyboard.down(mod); await p.mouse.move(a, b); await p.mouse.down({ button: 'right' }); await p.mouse.move(c, d, { steps: 4 }); await p.mouse.up({ button: 'right' }); if (mod) await p.keyboard.up(mod); };
    await rclick('d4'); await rdrag('g1', 'f3'); await rdrag('d1', 'h5', 'Shift');
    const ov = await p.evaluate((B) => { const s = document.querySelector(`${B} .bkarrows`).innerHTML; return { circles: (s.match(/<circle/g) || []).length, arrows: (s.match(/<polygon/g) || []).length, red: s.includes('#b02020'), bent: /points="[^"]+ [^"]+ [^"]+"/.test(s) }; }, B);
    ok('right-click circles a square, right-drag draws arrows (Shift red)', ov.circles === 1 && ov.arrows === 2 && ov.red, ov);
    ok('a knight arrow bends into an L', ov.bent, ov);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `kit-${name}.png`) });
    await p.keyboard.press('Escape');
    ok('Esc clears them', await p.evaluate((B) => document.querySelector(`${B} .bkarrows`).innerHTML === '', B));
    await rdrag('a2', 'a4');
    await p.mouse.click(...(await at('g1'))); await p.mouse.click(...(await at('f3')));
    ok('a left click clears drawings; the move is played', await piece('f3') && await p.evaluate((B) => document.querySelector(`${B} .bkarrows`).innerHTML === '', B));
  }
  console.log('Puzzles');
  await p.click('#navPuzzles'); await p.waitForSelector('#pzStart', { timeout: 10000 });
  await p.click('#pzStart'); await p.waitForSelector('#pzBoard .bkgrid .sq', { timeout: 10000 });
  await p.waitForFunction(() => Puzzles.P && !Puzzles.P.busy, null, { timeout: 15000 });
  ok('the puzzle board is the game board, with labelled squares', await p.evaluate(() => document.querySelectorAll('#pzBoard .sq').length === 64 && document.querySelector('#pzBoard .coord') && document.querySelector('#pzBoard .sq').getAttribute('role') === 'gridcell'));
  await p.evaluate(() => scrollTo(0, 0));
  const pq = async (i) => { const b = await p.locator(`#pzBoard .sq[data-sq="${i}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  { const [a, b] = await pq(27), [c, d] = await pq(36); await p.mouse.move(a, b); await p.mouse.down({ button: 'right' }); await p.mouse.move(c, d, { steps: 4 }); await p.mouse.up({ button: 'right' }); }
  ok('right-drag draws an arrow on the puzzle', await p.evaluate(() => /<polygon/.test(document.querySelector('#pzBoard .bkarrows').innerHTML)));
  const mv = await p.evaluate(() => { const st = Puzzles.P.st, ms = Chess.legalMoves(st).filter((m) => !m.promo); return ms[0] && [ms[0].from, ms[0].to]; });
  { const [a, b] = await pq(mv[0]), [c, d] = await pq(mv[1]); await p.mouse.move(a, b); await p.mouse.down(); await p.mouse.move(a, b - 15, { steps: 3 }); await p.mouse.move(c, d, { steps: 6 });
    ok('a puzzle piece can be dragged with the ghost', await p.evaluate(() => !!document.querySelector('body > .dragghost')));
    await p.mouse.up(); }
  await p.waitForFunction(() => Puzzles.P.status !== 'ready' && !Puzzles.P.busy, null, { timeout: 10000 }).catch(() => {});
  ok('dropping it plays the move into the puzzle', await p.evaluate(() => Puzzles.P.status !== 'ready'), await p.evaluate(() => [Puzzles.P.status, Puzzles.P.wrongs, document.querySelector('#pzPrompt').innerText]));
  console.log(`\n${passed} passed, ${failed} failed`);
  await br.close(); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
