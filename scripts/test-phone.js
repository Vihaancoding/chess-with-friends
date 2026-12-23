// The pages someone from a reel sees on a phone: front page, puzzle page, sending the link. OUT=dir saves pictures.
process.env.PORT = process.env.TEST_PORT || '4733'; process.env.SUPABASE_URL = ''; process.env.SUPABASE_SERVICE_KEY = '';
require('../server.js');
const { chromium, devices } = require('playwright'), B = 'http://localhost:' + process.env.PORT;
let pass = 0, fail = 0;
const ok = (n, c, got) => { c ? pass++ : fail++; console.log(`  ${c ? '✓' : '✗'} ${n}${c ? '' : '\n      got: ' + JSON.stringify(got)}`); };
(async () => {
  const br = await chromium.launch(), errs = [];
  const c = await br.newContext({ ...devices['iPhone 13'], viewport: { width: 375, height: 553 } });
  await c.addInitScript(() => { navigator.share = (d) => { window.shared = d; return Promise.resolve(); }; });
  const p = await c.newPage(), cdp = await c.newCDPSession(p); p.on('pageerror', (e) => errs.push(e.message));
  const pic = (n) => process.env.OUT && p.screenshot({ path: `${process.env.OUT}/${n}.png` });
  const swipe = async (sel) => {                                           // a finger moving up 160 px from the middle of that square
    await p.evaluate(() => scrollTo(0, 0)); const b = await p.locator(sel).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2, from = await p.evaluate(() => scrollY);
    const t = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y - dy }] });
    await t('touchStart', 0); for (let d = 16; d <= 160; d += 16) { await t('touchMove', d); await p.waitForTimeout(16); } await t('touchEnd'); await p.waitForTimeout(300);
    return await p.evaluate(() => scrollY) - from;
  };
  const wide = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await p.goto(B + '/'); await p.waitForSelector('#lpMore');
  const box = await p.locator('#lpFoot').boundingBox(); ok('front page: the whole puzzle and its buttons are on the first screen', box.y + box.height <= 553, box);
  ok('nothing sticks out sideways', await wide() <= 0, await wide());
  ok('the keyboard does not open by itself', await p.evaluate(() => document.activeElement === document.body));
  const free = await p.evaluate(() => [...document.querySelectorAll('#gBoard .sq')].filter((e) => !e.classList.contains('mine') && +e.dataset.sq > 31 && +e.dataset.sq < 40).map((e) => e.dataset.sq)[0]);
  let y = await swipe(`#gBoard .sq[data-sq="${free}"]`); ok('a swipe over the board scrolls the page', y > 60, y);
  y = await swipe('#gBoard .sq.mine >> nth=0'); ok('a swipe on your own piece drags the piece', y === 0, y); await pic('phone-home');
  await p.goto(B + '/learn-fork'); await p.waitForSelector('#vbox'); await p.waitForTimeout(500);
  const bar = await p.evaluate(() => { const e = document.querySelector('.side'), r = e.getBoundingClientRect(); return [r.left, innerWidth - r.right, parseFloat(getComputedStyle(e).borderRadius)]; });
  ok('the top bar is rounded, with space around it', bar[0] === 8 && bar[1] === 8 && bar[2] >= 12, bar); await pic('phone-bar');
  await p.goto(B + '/'); await p.waitForSelector('#lpMore'); await p.fill('#gName', 'Alex'); await p.tap('#gStart'); await p.waitForSelector('#gSend');
  const s = await p.locator('#gSend').boundingBox(), bd = await p.locator('#board').boundingBox(); ok('the link to send is above the board, on screen', s.y + s.height < Math.min(553, bd.y), [s, bd]);
  await p.tap('#gSend'); const sh = await p.evaluate(() => window.shared); ok('Send it opens the phone\'s share menu with the link', sh && /\?play=/.test(sh.url), sh); await pic('phone-send');
  ok('no page errors', !errs.length, errs);
})().catch((e) => ok(e.message, false)).finally(() => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); });
