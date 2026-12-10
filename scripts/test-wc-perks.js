// World Championship perks: Championship points, the Champion's board and king design (in their games; on every game during a
// coronation, unless switched off), Beat the Champion, the title records.
// Run: node scripts/test-wc-perks.js (needs Playwright, ~50 s)
process.env.PORT = String(4900 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; delete process.env.STATS_SERVER;
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const WC = require('../lib/wc');
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const realNow = Date.now; let off = 0; Date.now = () => realNow() + off;
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { ...(await r.json()), http: r.status }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8, DAY = 86400e3;
const tick = () => { off += 31e3; };

(async () => {
  console.log('the pure rules');
  {
    const d = WC.norm(null); WC.startCycle(d, 0, 't'); WC.startMatch(d, { champ: 'a', challenger: 'b', vacant: true }, 'R', 0);
    WC.finish(d, 'b', { b: 5 }, 'score', 1000, null);
    ok('a new Champion: 3 days of coronation from the crowning, with the classic gold king', d.coron.name === 'b' && d.coron.until === 1000 + 3 * DAY && WC.coronNow(d, 2000).king.crest === 'crown' && !WC.coronNow(d, 1000 + 3 * DAY + 1), d.coron);
    ok('only real designs are accepted', !WC.cleanKing({ finish: 'plastic', crest: 'cross' }) && !WC.cleanKing({ finish: 'gold', crest: '<b>' }) && JSON.stringify(WC.cleanKing({ crest: 'cross', x: 2 })) === '{"finish":"gold","crest":"cross"}' && !WC.cleanKing({ finish: 'emerald', crest: 'cross' }) && WC.cleanKing({ crest: 'crown', mono: 'ab' }).mono === 'AB' && !WC.cleanKing({ crest: 'crown', mono: 'ABC' }) && !WC.cleanKing({ crest: 'crown', mono: '<' }), null);
    WC.startCycle(d, 10, 't2'); WC.startMatch(d, { champ: 'b', challenger: 'c', vacant: false }, 'R2', 10);
    WC.finish(d, 'b', { b: 4, c: 4 }, 'retains', 9e9, null);
    ok('a defence: 1 day', d.coron.ms === DAY && d.coron.until === 9e9 + DAY && d.coron.defence, d.coron);
    const t = { ko: { rounds: [[{ a: 'p', b: 'q', res: 'a' }, { a: 'r', b: null, res: 'a', by: 'bye' }], [{ a: 'p', b: 'r', res: 'b' }]] } };
    ok('Candidates points: 5 a match won (not a bye), 10 for each finalist', JSON.stringify(WC.candPoints(t)) === JSON.stringify({ p: 15, r: 15 }), WC.candPoints(t));
  }

  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('ann'), B = await su('bob'), C = await su('cat'), D = await su('dan'), ADM = await su('root');
  const U = { ann: A, bob: B, cat: C, dan: D };
  await api('admin_claim', { key: 'k' }, ADM);
  const room = (code, who = A) => api('room', { code }, who);
  const game = async (code, loser) => {
    let s = await room(code); const w = U[s.players.w.name], b = U[s.players.b.name];
    await api('move', { code, from: sq('e2'), to: sq('e4') }, w); await api('move', { code, from: sq('e7'), to: sq('e5') }, b);
    await api('resign', { code }, U[loser]);
    await sleep(150); s = await room(code);
    if (!s.match.done) { await api('rematch', { code }, w); await api('rematch', { code }, b); }
    return s.match;
  };
  let w = await api('wc_get', {}, A); const t1 = w.cycle.tour;
  await api('tour_join', { id: t1 }, A); await api('tour_join', { id: t1 }, B);
  off += 3 * DAY + 60e3; tick(); await api('wc_get', {}, A);
  { const t = (await api('tour_get', { id: t1 }, A)).tour, f = t.ko.rounds[t.ko.rounds.length - 1][0];
    const { code } = await api('tour_play', { id: t1, fx: f.id }, A); await api('tour_play', { id: t1, fx: f.id }, B);
    let m; do { m = await game(code, 'bob'); } while (!m.done); }
  tick(); w = await api('wc_get', {}, A);
  console.log('Championship points');
  const pts = Object.fromEntries(w.points.map((x) => [x.name, x.n]));
  ok('the Candidates give points: ann 15 (a match won and the final), bob 10 (the final)', pts.ann === 15 && pts.bob === 10, w.points);
  const code1 = w.cycle.match.code; for (let i = 0; i < 5; i++) await game(code1, 'bob'); await sleep(300); tick();
  w = await api('wc_get', {}, A);
  ok('ann is Champion: the coronation is on', w.champ.name === 'ann' && w.coron && w.coron.name === 'ann', [w.champ, w.coron]);

  console.log('the perks');
  ok('only the Champion can set them', (await api('wc_perks_save', { board: { name: 'x', l: '#ffffff', d: '#000000' } }, B)).http === 403, null);
  ok('a board needs two colours', (await api('wc_perks_save', { board: { name: 'x', l: 'red', d: '#000000' } }, A)).http === 400, null);
  w = await api('wc_perks_save', { board: { name: 'Ann <b>Arena</b>', l: '#F3E7C4', d: '#8b2f2f' } }, A);
  ok('the board is saved (name cleaned, colours lower-case)', w.perks.ann.board.name === 'Ann bArena/b' && w.perks.ann.board.l === '#f3e7c4', w.perks);
  ok('a made-up king design is refused', (await api('wc_perks_save', { king: { finish: 'plastic', crest: 'cross' } }, A)).http === 400, null);
  w = await api('wc_perks_save', { king: { crest: 'cross' } }, A);
  ok('the king design is saved', w.perks.ann.king.crest === 'cross' && w.coron.king.crest === 'cross', w.perks);
  const me = await api('me', {}, D);
  ok('the main page knows the board, the king and the coronation', me.wc.board && me.wc.board.d === '#8b2f2f' && me.wc.king.crest === 'cross' && me.wc.coron && me.wc.coron.king.crest === 'cross', me.wc);

  console.log('Beat the Champion');
  const g = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, C); await api('join', { code: g.code }, A);
  for (const [i, m] of ['e2e4', 'f7f6', 'd2d4', 'g7g5', 'd1h5'].entries()) await api('move', { code: g.code, from: sq(m.slice(0, 2)), to: sq(m.slice(2, 4)) }, i % 2 ? A : C);
  await sleep(600); off += 16e3;
  w = await api('wc_get', {}, A);
  ok('cat mates the Champion in a rated game: one Beat the Champion', w.beats.length === 1 && w.beats[0].name === 'cat' && w.beats[0].n === 1 && w.beatLog[0].champ === 'ann', [w.beats, w.beatLog]);
  ok('the title records: most titles, longest reign, most wins over a Champion', w.records.titles.name === 'ann' && w.records.reign.name === 'ann' && w.records.beats.name === 'cat' && !w.records.defences, w.records);

  // ----- the browser -----
  const { chromium } = require('playwright'), SHOT = process.env.SHOT;
  const br = await chromium.launch();
  const page = async (who) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await ctx.addInitScript(([x, o]) => { const n = Date.now; Date.now = () => n() + o; localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, [who, off]);
    return p;
  };
  console.log('the Champion designs a king');
  {
    const p = await page(A);
    await p.goto(`http://localhost:${PORT}/?wc`); await p.waitForSelector('#wckStage svg', { timeout: 8000 });
    ok('the Champion sees the designer; the page has the coronation, points, Beat the Champion and records', !!(await p.$('.wc-coron')) && /Championship points/.test(await p.textContent('#wcMain')) && /Beat the Champion/.test(await p.textContent('#wcMain')) && (await p.$$('.wc-rec')).length === 4, null);
    ok('it starts from the saved design', await p.$eval('[data-wkc="cross"]', (e) => e.classList.contains('on')), null);
    await p.click('[data-wkc="crown"]'); await p.fill('#wckMono', 'ax');
    await p.waitForTimeout(16000);                                            // the page's own 15 s refresh must not undo the choice
    ok('choices survive the page refreshing', await p.$eval('[data-wkc="crown"]', (e) => e.classList.contains('on')), null);
    await p.click('#wckSave'); await p.waitForFunction(() => /Saved/.test(document.querySelector('#wckMsg').textContent), null, { timeout: 5000 }).catch(() => {});
    ok('saved; the monogram is upper-cased', /Saved/.test(await p.textContent('#wckMsg')) && (await p.inputValue('#wckMono')) === 'AX', await p.textContent('#wckMsg'));
    if (SHOT) await p.screenshot({ path: SHOT + '-editor.png', fullPage: true });
    if (SHOT) await p.locator('.wc-edit').screenshot({ path: SHOT + '-designer.png' });
    await p.context().close();
  }
  w = await api('wc_get', {}, A);
  ok('the server has the new design', w.perks.ann.king.crest === 'crown' && w.perks.ann.king.mono === 'AX', w.perks.ann.king);

  console.log('on the board');
  const g2 = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, A); await api('join', { code: g2.code }, D);
  const g3 = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, B); await api('join', { code: g3.code }, C);
  {
    const p = await page(C);
    await p.goto(`http://localhost:${PORT}/?game=${g2.code}`); await p.waitForSelector('#board .sq'); await p.waitForSelector('#board .wck', { timeout: 8000 }).catch(() => {});
    ok('a game of the Champion: both kings are the Champion\'s king, for a viewer too', (await p.$$('#board .wck')).length === 2, null);
    ok('…on the Champion\'s board, named under it', (await p.evaluate(() => getComputedStyle(document.querySelector('#board')).getPropertyValue('--dark').trim())) === '#8b2f2f' && /Ann bArena\/b/.test(await p.textContent('#wcTag')), await p.textContent('#wcTag'));
    ok('the Champion\'s name is written across the board', (await p.textContent('#wcMark')) === 'ANN' && !(await p.$eval('#wcMark', (e) => e.classList.contains('hidden'))), await p.textContent('#wcMark'));
    if (SHOT) { await p.keyboard.press('Escape'); await sleep(2500); await p.screenshot({ path: SHOT + '-champgame.png' }); }
    await p.goto(`http://localhost:${PORT}/?game=${g3.code}`); await p.waitForSelector('#board .sq'); await p.waitForSelector('#board .wck', { timeout: 8000 }).catch(() => {});
    ok('coronation: any other game has the king and the name too, on its usual board', (await p.$$('#board .wck')).length === 2 && (await p.textContent('#wcMark')) === 'ANN' && /Coronation/.test(await p.textContent('#wcTag')) && !(await p.evaluate(() => document.querySelector('#board').style.getPropertyValue('--dark'))), await p.textContent('#wcTag'));
    if (SHOT) await p.screenshot({ path: SHOT + '-coron.png' });
    await p.evaluate(() => { SKIN.coron = false; render(); });
    ok('switched off in the settings: ordinary kings, no name', (await p.$$('#board .wck')).length === 0 && (await p.$eval('#wcMark', (e) => e.classList.contains('hidden'))) && (await p.$eval('#wcTag', (e) => e.classList.contains('hidden'))), null);
    await p.goto(`http://localhost:${PORT}/?u=cat`).catch(() => {});
    await p.evaluate(() => enterProfile('cat')); await p.waitForSelector('#pfWc:not(.hidden)', { timeout: 8000 }).catch(() => {});
    ok('cat\'s profile shows Beat the Champion', /Beat the Champion/.test(await p.textContent('#pfWc')), await p.textContent('#pfWc'));
    await p.evaluate(() => enterRecords()); await p.waitForSelector('.rcwall', { timeout: 8000 }).catch(() => {});
    ok('the Hall of Fame has the title records', /Most titles/.test(await p.textContent('#rcFeed')) && /Most wins over a reigning Champion/.test(await p.textContent('#rcFeed')), await p.textContent('#rcFeed'));
    await p.context().close();
  }
  console.log('after the coronation');
  off += 3 * DAY + 60e3;
  {
    const g4 = await api('create', { color: 'w', tc: { base: 300, inc: 0 } }, B); await api('join', { code: g4.code }, C);
    const p = await page(C);
    await p.goto(`http://localhost:${PORT}/?game=${g4.code}`); await p.waitForSelector('#board .sq'); await sleep(1200);
    ok('3 days on, other games have ordinary kings again', (await p.$$('#board .wck')).length === 0, null);
    await p.context().close();
  }
  await br.close();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
