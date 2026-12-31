// A puzzle race between two browsers: the tab, inviting, the countdown, solving, the result, the rematch. Run: node scripts/test-race-ui.js (needs Playwright)
// REALTIME=none runs the same race without live updates. SHOTS=<folder> keeps pictures.
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4390 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, SHOTS = process.env.SHOTS, B = `http://localhost:${PORT}`, log = console.log; console.log = () => {};
require('../server.js'); console.log = log;
const PZ = require('../lib/puzzles'), Chess = require('../public/chess.js'), store = require('../lib/store');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const post = (r, b) => fetch(`${B}/api?r=${r}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((x) => x.json());
const sq = (u) => 'abcdefgh'.indexOf(u[0]) + (8 - +u[1]) * 8;
(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const br = await chromium.launch(), page = async (name) => {
    const u = await post('signup', { email: name + '@x.io', password: 'password1', username: name }), cx = await br.newContext({ viewport: { width: 1366, height: 820 }, permissions: ['clipboard-read', 'clipboard-write'] }), p = await cx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', name, e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await cx.addInitScript((x) => { if (self === top) localStorage.setItem('chess:user', JSON.stringify(x)); }, u); return p;
  };
  const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` }), a = await page('ann'), b = await page('bob');
  try {
    await b.goto(B + '/'); await b.waitForSelector('#playcard'); await b.waitForTimeout(1500);
    await a.goto(B + '/?puzzles'); await a.click('[data-pzmode="race"]'); await a.click('[data-rclevel="easy"]'); await a.click('[data-rcmins="1"]');
    await a.waitForTimeout(400); await shot(a, '1-tab'); await a.click('[data-rcnew]'); await a.waitForSelector('[data-rcstart]');
    const code = new URL(a.url()).searchParams.get('race'); ok('a race has its own address', /^[A-Z2-9]{5}$/.test(code), a.url());
    await a.click('[data-rccopy]'); ok('the link can be copied', (await a.evaluate(() => navigator.clipboard.readText())) === `${B}/?race=${code}`);
    await a.waitForSelector('[data-rcinvite="bob"]', { timeout: 5000 }); await shot(a, '2-wait'); 
    if (process.env.REALTIME === 'none') await b.goto(`${B}/?race=${code}`);
    else { await a.click('[data-rcinvite="bob"]'); await b.waitForSelector('#chatToast.show >> text=wants to race you'); await shot(b, '3-invited'); await b.click('#chatToast'); }
    await b.waitForSelector('.rcpeople'); await a.waitForFunction(() => document.querySelectorAll('.rcpeople li').length === 2, null, { timeout: 5000 }); ok('both see each other in the waiting room', (await b.locator('.rcpeople li').count()) === 2);
    ok('only the host has a start button', !(await b.$('[data-rcstart]')));
    await a.click('[data-rcstart]'); await b.waitForSelector('#rcCount:not(.hidden)', { timeout: 3500 }); await a.waitForTimeout(600); await shot(a, '4-count'); ok('a countdown on both', /^[1-4]$/.test(await a.textContent('#rcCount span')) && !(await a.$('#rcBoard [data-sq="0"] .hl')));
    const ids = (await store.get('prace:' + code)).ids, row = (n) => PZ.load().byId.get(ids[n]);
    const ready = (p, n, step = 1) => p.waitForFunction(([n, step]) => new RegExp(`^Puzzle ${n + 1}\\.`).test((document.querySelector('#rcPrompt .muted') || {}).textContent || '') && (step === 1 || document.querySelector('#rcPrompt').textContent.includes(`Move ${(step + 1) / 2} `)), [n, step], { timeout: 9000 });
    const play = async (p, u) => { await p.waitForFunction((s) => { const c = document.querySelector(`#rcBoard [data-sq="${s}"]`); return c && c.classList.contains('mine'); }, sq(u), { timeout: 5000 }); await p.click(`#rcBoard [data-sq="${sq(u)}"]`); await p.click(`#rcBoard [data-sq="${sq(u.slice(2))}"]`); if (u[4]) await p.click(`[data-rcpromo="${u[4].toUpperCase()}"]`); };
    const solve = async (p, n) => { const x = row(n); for (let s = 1; s < x.mv.length; s += 2) { await ready(p, n, s); await play(p, x.mv[s]); } };
    const score = (p, name) => p.evaluate((n) => { const l = [...document.querySelectorAll('#pzRace .rcstand li')].find((x) => x.querySelector('.rcnm').textContent.startsWith(n)); return l && +l.querySelector('b').textContent; }, name);
    const sees = (p, name, n) => p.waitForFunction(([n, k]) => { const l = [...document.querySelectorAll('#pzRace .rcstand li')].find((x) => x.querySelector('.rcnm').textContent.startsWith(n)); return l && +l.querySelector('b').textContent === k; }, [name, n], { timeout: 5000 }).then(() => true, () => false);
    await ready(a, 0); await ready(b, 0); ok('then the same puzzle for both', (await a.innerHTML('#rcPrompt')) === (await b.innerHTML('#rcPrompt')) && !(await a.isVisible('#rcCount')));
    await solve(a, 0); await ready(a, 1); ok('solved: one point, and the next puzzle', (await score(a, 'ann')) === 1); ok('the other one sees it', await sees(b, 'ann', 1));
    { const x = row(0); let st = Chess.fromFEN(x.fen); st = Chess.apply(st, Chess.findUci(st, x.mv[0])); const m = Chess.legalMoves(st).find((k) => !k.promo && !PZ.checkMove(x, 1, Chess.sqName(k.from) + Chess.sqName(k.to)).ok); await play(b, Chess.sqName(m.from) + Chess.sqName(m.to)); await ready(b, 1); ok('a wrong move: no point, the next puzzle, one mistake', (await score(b, 'bob')) === 0 && /1 mistake/.test(await b.textContent('.rcstand .me'))); }
    await solve(a, 1); await ready(a, 2); await a.waitForTimeout(700); await shot(a, '5-race');
    { const x = await a.$$eval('#rcTrack .rclane i', (l) => l.map((e) => [e.getBoundingClientRect().x, e.querySelector('rect').getAttribute('fill')])); ok('a tile each on the track, in their own colours, the one with more points ahead', x.length === 2 && x[0][0] > x[1][0] + 20 && x[0][1] !== x[1][1], x); }
    await a.reload(); await ready(a, 2); ok('a reload carries on where you were', (await score(a, 'ann')) === 2); await solve(a, 2); await ready(a, 3); await sees(b, 'ann', 3);
    await a.waitForSelector('[data-rcagain]', { timeout: 65000 }); await b.waitForSelector('[data-rcagain]', { timeout: 5000 });
    ok('the result says who won, on both', /You won!/.test(await a.textContent('#pzRace h1')) && /ann won/.test(await b.textContent('#pzRace h1')), [await a.textContent('#pzRace h1'), await b.textContent('#pzRace h1')]); ok('and they act it out', !!(await a.$('.rctop [data-pals=champ]')) && !!(await b.$('.rctop [data-pals=lost]'))); await shot(a, '6-won'); await shot(b, '7-lost');
    await a.click('[data-rcagain]'); await a.waitForSelector('[data-rcstart]'); await b.waitForFunction(() => /ann's rematch|the rematch/.test(document.querySelector('[data-rcagain]').textContent), null, { timeout: 12000 }); await b.click('[data-rcagain]');
    await a.waitForFunction(() => document.querySelectorAll('.rcpeople li').length === 2, null, { timeout: 5000 }); await b.waitForSelector('.rcpeople'); ok('the rematch has both in it', a.url() === b.url() && !a.url().includes(code), [a.url(), b.url()]);
    await b.click('[data-rcleave]'); await b.waitForSelector('#rcList .rcrow'); ok('leaving goes back to the Race tab, where the race can be joined again', /ann/.test(await b.textContent('#rcList'))); await shot(b, '8-tab-list');
    await b.goto(`${B}/?race=${code}`); await b.waitForSelector('[data-pzretry]'); await b.click('[data-pzretry]'); await b.waitForSelector('#pzBoard [data-sq]'); ok('a missed puzzle opens in the trainer', !(await b.isVisible('#pzRace')) && (await b.isVisible('#pzBoard')));
    await b.goto(`${B}/?race=ZZZZZ`); await b.waitForSelector('[data-rchome]'); ok('an old link says so', /over, or the link is wrong/.test(await b.textContent('#pzRace'))); await b.click('[data-rchome]'); await b.waitForSelector('[data-rcnew]');
  } catch (e) { failed++; console.error(e); await shot(a, 'x-a'); await shot(b, 'x-b'); }
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
