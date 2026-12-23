// The front page for people who aren't signed in (public/landing.js): the puzzles are sound, playable with the mouse, and the page's
// links and buttons go where they say. Run: node scripts/test-landing.js (needs Playwright; OUT=dir saves screenshots)
const { chromium } = require('playwright'); const PORT = (process.env.PORT = process.env.TEST_PORT || '4711'); process.env.SUPABASE_URL = ''; process.env.SUPABASE_SERVICE_KEY = '';
const B = `http://localhost:${PORT}`, log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
const Chess = require('../public/chess.js'); let passed = 0, failed = 0; const ok = (n, c, g) => { c ? passed++ : failed++; console.log(c ? '  ✓' : '  ✗', n, c ? '' : '\n      got: ' + JSON.stringify(g)); };
(async () => {
  const br = await chromium.launch(), c = await br.newContext({ viewport: { width: 1366, height: 768 } }), p = await c.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.setDefaultTimeout(8000);
  await p.route(/fonts\.g|jsdelivr/, (x) => x.abort());
  await p.goto(B + '/'); await p.waitForSelector('#gBoard .sq');
  const P = await p.evaluate(() => Landing.P), bad = P.filter(([fen, mv, r]) => { let s = Chess.fromFEN(fen); for (const u of mv.split(' ')) { const m = Chess.findUci(s, u); if (!m) return true; s = Chess.apply(s, m); } return Chess.status(s).reason !== 'checkmate' || !(r > 0); }); ok('every puzzle ends in checkmate', P.length >= 5 && !bad.length, bad);
  const say = () => p.textContent('#lpSay'), at = (q) => p.locator(`#gBoard .sq[data-sq="${'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8}"]`), click = async (u) => { await at(u.slice(0, 2)).click(); await at(u.slice(2, 4)).click(); };
  ok('it opens on a mate in one that is on screen without scrolling', /White to move\. Checkmate in 1\./.test(await say()) && await p.evaluate(() => document.querySelector('#lpFoot').getBoundingClientRect().bottom <= innerHeight), await say());
  if (process.env.OUT) await p.screenshot({ path: process.env.OUT + '/top.png' });
  await click('h1h2'); ok('a wrong move is taken back', /Try again/.test(await say())); await p.waitForTimeout(900); ok('and the board is as it was', !!(await at('h1').locator('.piece, .glyph').count()) && !(await at('h2').locator('.piece, .glyph').count()));
  await p.click('#lpHint'); ok('the hint shows the piece', await at('h1').evaluate((e) => e.classList.contains('pzhintsq')));
  await click('h1h7'); ok('solving it', /Checkmate/.test(await say()) && await p.isVisible('#lpNext'), await say());
  await p.click('#lpNext'); const a = await at('d1').boundingBox(), b = await at('d6').boundingBox(); await p.mouse.move(a.x + 20, a.y + 20); await p.mouse.down(); await p.mouse.move(b.x + 10, b.y + 40, { steps: 6 }); await p.mouse.move(b.x + 25, b.y + 25); await p.mouse.up(); ok('pieces can be dragged', /Checkmate/.test(await say()), await say());
  await p.waitForTimeout(150);                                                                  // the board ignores clicks for 80 ms after a drag, faster than a person
  await p.click('#lpNext'); await click('h4h7'); ok('mate in two: the first move is answered', /finish it/.test(await say()), await say()); await p.waitForTimeout(700); await click('f4h4'); ok('and finished', /Checkmate/.test(await say()), await say());
  await p.reload(); await p.waitForSelector('#gBoard .sq'); ok('it remembers where they were', /Puzzle 4 of/.test(await p.textContent('#lpFoot')), await p.textContent('#lpFoot'));
  await p.click('#lpSkip'); await p.click('#lpSkip'); ok('black\'s puzzle is seen from black\'s side', /Black to move/.test(await say()) && await p.evaluate(() => document.querySelector('#gBoard .sq').dataset.sq === '63')); await click('g2g1'); await p.waitForTimeout(700); await click('e4f2'); ok('after the last one: more puzzles', (await p.getAttribute('#lpFoot a', 'href')) === '/puzzle', await say());
  if (process.env.OUT) { await p.locator('#lpMore').scrollIntoViewIfNeeded(); await p.screenshot({ path: process.env.OUT + '/full.png', fullPage: true }); }
  ok('the page says how it goes, what is different, and answers questions', (await p.locator('.lphow li').count()) === 3 && (await p.locator('.lprows article').count()) === 4 && (await p.locator('.lpfaq details').count()) === 4);
  await p.click('.lpend button'); await p.waitForTimeout(900); ok('the last button goes back to the name box', await p.evaluate(() => document.activeElement.id === 'gName' && scrollY < 80), await p.evaluate(() => [document.activeElement.id, scrollY]));
  await p.click('.lpsolo a[href="/?learn"]'); await p.waitForFunction(() => document.body.dataset.view === 'learn'); ok('Learn opens without an account', true); await p.goto(B + '/'); await p.waitForSelector('.lpsolo'); await p.click('.lpsolo a[href="/puzzle"]'); await p.waitForFunction(() => document.body.dataset.view === 'puzzles'); ok('Puzzles too', true);
  await p.goto(B + '/'); await p.waitForSelector('#lpMore'); await p.fill('#gName', 'Alex'); await p.click('#gStart'); await p.waitForFunction(() => document.body.dataset.view !== 'welcome'); ok('Play a friend now still starts a game', !(await p.isVisible('#lpMore')));
  ok('no page errors', !errs.length, errs); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('  ✗', e.stack); process.exit(1); });
