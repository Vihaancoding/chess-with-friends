// Your 2026, wrapped: the counting (lib/wrapped.js) on small games checked by hand, then the server and the show in a browser in 2027.
// Run: node scripts/test-wrapped.js (needs Playwright, ~30 s). OUT=dir saves a picture of every screen; VIEW=390x844 shows it on a phone.
const { chromium } = require('playwright');
process.env.PORT = process.env.TEST_PORT || String(4700 + Math.floor(Math.random() * 90)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k';
const PORT = process.env.PORT, log = console.log; console.log = () => {}; require('../server.js'); console.log = log;
const W = require('../lib/wrapped'), Chess = require('../public/chess.js'), store = require('../lib/store');
let failed = 0, passed = 0; const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const api = async (route, body, w) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(w ? { 'x-name': w.name, 'x-token': w.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (q) => 'abcdefgh'.indexOf(q[0]) + (8 - +q[1]) * 8, hist = (t) => t.split(' ').map((u) => ({ from: sq(u), to: sq(u.slice(2)), ...(u[4] ? { promo: u[4].toUpperCase() } : {}) }));
const T0 = Date.parse('2026-05-10T12:00:00Z'), row = (id, t, x) => ({ id, at: T0 + t * 60e3, opp: 'bob', color: 'w', result: 'win', reason: 'checkmate', tc: { base: 300, inc: 0 }, dur: 5 * 60e3, ...x });

// a made-up year: legal games from a seeded dice, with a taste for captures
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
function year(n) {
  const rows = [], games = {}, opps = ['sam', 'mia', 'leo', 'ava'];
  for (let k = 0; k < n; k++) {
    let st = Chess.initial(); const h = [], mt = [], ck = [], c = { w: 300e3, b: 300e3 }; let end = null;
    for (let i = 0; i < 90; i++) {
      const ms = Chess.legalMoves(st); if (!ms.length) break; const caps = ms.filter((m) => st.board[m.to]), m = (caps.length && rnd() < 0.55 ? caps : ms)[Math.floor(rnd() * (caps.length && rnd() < 0.3 ? caps.length : 1e9)) % (caps.length && ms.length > 0 ? caps.length : ms.length)] || ms[0];
      const t = Math.round(rnd() < 0.3 ? 400 + rnd() * 500 : 1500 + rnd() * rnd() * 30000); mt.push(t); c[st.turn] = Math.max(900, c[st.turn] - t); ck.push(c[st.turn]);
      h.push(m.promo ? { from: m.from, to: m.to, promo: m.promo } : { from: m.from, to: m.to }); st = Chess.apply(st, m); end = Chess.status(st); if (end.over) break;
    }
    const color = k % 2 ? 'b' : 'w', roll = rnd(), id = `AAAAA-${k.toString(36)}x`, at = Date.parse('2026-02-01T00:00Z') + Math.floor(k / 5) * 4 * 86400e3 + [15, 17, 17, 21, 22][k % 5] * 3600e3 + (k % 5) * 6 * 60e3;
    rows.push({ id, at, opp: opps[Math.floor(rnd() * rnd() * 4)], color, result: (k % 5 < 3 ? roll < 0.75 : roll < 0.3) ? 'win' : roll > 0.93 ? 'draw' : 'loss', reason: roll < 0.4 ? 'checkmate' : 'resignation', tc: { base: 300, inc: 0 }, moves: h.length, dur: mt.reduce((a, x) => a + x, 0) });
    games[id] = { id, hist: h, mt, ck };
  }
  return { rows: rows.sort((a, b) => b.at - a.at), games };
}

(async () => {
  // the numbers, by hand. Scholar's mate as white: e4 (2 squares), Bc4 (3 diagonals), Qh5 (4 diagonals), Qxf7 (2 diagonals)
  const mate = hist('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7'), r2 = Math.SQRT2 * 0.057;
  const g3 = [0, 1, 2].map((i) => row('g' + i, i * 60, { moves: 7 })), rec = Object.fromEntries(g3.map((x) => [x.id, { hist: mate, mt: [500, 1, 900, 1, 20000, 1, 3000], ck: [299500, 1, 298600, 1, 278600, 1, 8000] }]));
  let w = W.build(g3, rec, { tz: 'UTC', name: 'ann' });
  ok('the distance is what the pieces really moved', w.walk.by.P === Math.round(3 * 2 * 0.57) / 10 && w.walk.by.B === Math.round(3 * 3 * r2 * 10) / 10 && w.walk.by.Q === Math.round(3 * 6 * r2 * 10) / 10 && w.walk.by.N === 0, w.walk);
  ok('the queen gets her captures, and thinking time is right', w.mvp.role === 'Q3' && w.mvp.n === 3 && w.mvp.of === 3 && w.long.ms === 20000 && w.long.to === sq('h5') && w.long.no === 3 && w.long.avg === 6100 && w.think.quick === 6, [w.mvp, w.long, w.think]);
  ok('the closest clock, and the quickest mate', w.escape.shave.ms === 8000 && w.odd.quickWin.plies === 7, [w.escape, w.odd]);
  const ep = hist('e2e4 a7a6 e4e5 d7d5 e5d6 e7d6 g1f3 b8c6 f1e2 g8f6 e1g1 f8e7'), eg = [0, 1, 2].map((i) => row('e' + i, i * 60, { moves: 12 }));
  w = W.build(eg, Object.fromEntries(eg.map((x) => [x.id, { hist: ep }])), { tz: 'UTC' });
  ok('en passant and castling are seen, and the piece that dies first is named by where it started', w.odd.ep === 3 && w.odd.castleK === 3 && w.first.role === 'P4' && w.first.n === 3 && w.long === null, [w.odd, w.first]);
  // black wins a pawn, then white hangs the queen: 9 behind, and it stays that way
  const down = hist('e2e4 e7e5 d1h5 g8f6 h5e5 f8e7 e5e7 d8e7 b1c3 a7a6 g1f3 a6a5'), dg = [0, 1, 2].map((i) => row('d' + i, i * 60, { moves: 12 }));
  w = W.build(dg, Object.fromEntries(dg.map((x) => [x.id, { hist: down }])), { tz: 'UTC' }); ok('a comeback counts what was really lost (a queen for a pawn and a bishop: 5)', w.escape.back.down === 5 && w.escape.backs === 3, w.escape);
  const trade = hist('e2e4 d7d5 e4d5 d8d5 b1c3 d5e6 f1e2 a7a6'), tg = [0, 1, 2].map((i) => row('t' + i, i * 60, { moves: 8 })); w = W.build(tg, Object.fromEntries(tg.map((x) => [x.id, { hist: trade }])), { tz: 'UTC' }); ok('an even trade is no comeback', w.escape === null, w.escape);
  ok('games without a clock say nothing about thinking time or hours together', W.build(g3.map((x) => ({ ...x, tc: null, dur: 9e8 })), rec, {}).long === null && W.build(g3.map((x) => ({ ...x, tc: null, dur: 9e8 })), rec, {}).pal === null);
  ok('only 2026 counts, in the player\'s own time zone', W.pick([row('a', 0, { at: Date.parse('2026-12-31T23:30Z'), moves: 9 }), row('b', 0, { at: Date.parse('2025-12-31T23:30Z'), moves: 9 })], 'Asia/Kolkata').map((x) => x.id).join() === 'b' && W.pick([row('z', 0, { moves: 9, reason: 'ended by an admin' })], 'UTC').length === 0);
  ok('it is due in 2027 only, by the player\'s calendar', W.due('Asia/Kolkata', Date.parse('2026-12-31T20:00Z')) && !W.due('America/New_York', Date.parse('2027-01-01T03:00Z')) && !W.due('UTC', Date.parse('2028-01-01T03:00Z')) && W.due('nonsense', Date.parse('2027-01-01T03:00Z')));
  ok('two games are not a year', W.build(g3.slice(0, 2), rec, {}) === null);

  // the server
  const su = async (n) => { const x = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: x.name, token: x.token }; }, ann = await su('ann'), bob = await su('bob'), few = await su('few'), Y = year(160);
  await store.set('games:ann', Y.rows); for (const g of Object.values(Y.games)) await store.set('game:' + g.id, g); await store.set('games:few', Y.rows.slice(0, 2)); await store.set('games:bob', Y.rows);
  const real = Date.now, off = Date.parse('2027-01-02T10:00:00Z') - real(); let r;
  Date.now = () => Date.parse('2026-12-31T10:00:00Z'); r = await api('wrapped', { tz: 'UTC' }, ann); ok('in 2026 it waits', r.wait && !r.wrap, r);
  await api('wrapped', { seen: true, tz: 'UTC' }, ann); ok('and cannot be used up early', !(await store.get('wrap:2026:ann')));
  ok('the preview is for admins', (await api('wrapped', { preview: true, tz: 'UTC' }, ann)).status === 403);
  Date.now = () => real() + off; ok('it needs an account', (await api('wrapped', { tz: 'UTC' })).status === 401);
  r = await api('wrapped', { tz: 'UTC' }, few); ok('with 2 games there is none', r.done && !r.wrap, r);
  r = await api('wrapped', { tz: 'UTC' }, ann); ok('in 2027 it is there, and small', r.wrap && r.wrap.games === 160 && JSON.stringify(r).length < 9000, JSON.stringify(r).length);

  // the browser
  const [VW, VH] = (process.env.VIEW || '1366x768').split('x').map(Number), br = await chromium.launch(), shot = (p, n) => process.env.OUT && p.screenshot({ path: `${process.env.OUT}/${n}.png` });
  const page = async (who, when = '2027-01-02T10:00:00Z') => { const ctx = await br.newContext({ viewport: { width: VW, height: VH }, hasTouch: VW < 820, timezoneId: 'UTC', acceptDownloads: true }), p = await ctx.newPage(); p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.clock.install({ time: new Date(when) }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort()); await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', '2026-12-move-gold'); localStorage.setItem('chess:help', '0'); }, who); await p.goto(`http://localhost:${PORT}/`); return p; };
  let p = await page(ann); await p.waitForSelector('#wrapped', { timeout: 15000 }); await p.waitForTimeout(1200); ok('it opens by itself on the first visit of 2027', /ann, your 2026/.test(await p.textContent('#wrapped h2')));
  const seen = [], bad = [];
  for (let i = 0; i < 16; i++) {
    const id = await p.$eval('#wrapped .sl', (e) => e.dataset.id); seen.push(id); await p.waitForTimeout(id === 'long' ? 2800 : 1500); await shot(p, `${String(i).padStart(2, '0')}-${id}`);
    const fit = () => p.evaluate(() => { const o = []; for (const e of document.querySelectorAll('#wrapped .sl *')) { const b = e.getBoundingClientRect(); if (b.width && !e.closest('.wydots') && (b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.top < 0)) o.push(e.tagName + '.' + e.className); } const v = document.querySelector('#wrapped .vs>*').getBoundingClientRect(); for (const t of [...document.querySelectorAll('#wrapped h2, #wrapped .p, #wrapped .go, #wrapped .note')].map((e) => e.getBoundingClientRect())) if (t.right > v.left && t.left < v.right && t.bottom > v.top && t.top < v.bottom) o.push('overlap'); if (/undefined|NaN|null/.test(document.querySelector('#wrapped').textContent)) o.push('bad text'); return o; });
    bad.push(...(await fit()).map((x) => id + ' ' + x));
    if (id === 'end') break;
    if (id === 'square') { await p.click('#wrapped [data-sq="59"]'); await p.waitForTimeout(1300); await shot(p, `${String(i).padStart(2, '0')}-square2`); ok('a guess gets its answer', /It was [a-h][1-8]/.test(await p.textContent('#wrapped h2')) && /You said d1/.test(await p.textContent('#wrapped .p')), await p.textContent('#wrapped .tx')); bad.push(...(await fit()).map((x) => 'square2 ' + x)); }
    if (id === 'first') { await p.click('#wrapped [data-role]'); await p.waitForTimeout(1000); await shot(p, `${String(i).padStart(2, '0')}-first2`); bad.push(...(await fit()).map((x) => 'first2 ' + x)); }
    if (i === 2) { await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(1500); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1500); if (await p.$('#wrapped [data-tell]')) await p.click('#wrapped [data-tell]'); }
    await p.click('#wrapped [data-next]'); await p.waitForFunction((x) => document.querySelector('#wrapped .sl').dataset.id !== x, id, { timeout: 5000 });
  }
  ok('every screen is there, in order', seen.join() === 'start,walk,square,mvp,first,long,pal,clock,escape,again,odd,end', seen); ok('nothing is cut off, overlapping or blank', !bad.length, bad);
  await p.click('#wrapped [data-share]'); await p.waitForSelector('.wysh [data-save]:not(:disabled)'); await p.waitForTimeout(200); await shot(p, 'share-end');
  const dl = p.waitForEvent('download'); await p.click('.wysh [data-save]'); const f = await dl; if (process.env.OUT) await f.saveAs(process.env.OUT + '/card.png'); ok('the picture can be saved', f.suggestedFilename() === 'my-chess-2026.png');
  await p.keyboard.press('Escape'); ok('Escape closes the sharing panel, not the show', !(await p.$('.wysh')) && !!(await p.$('#wrapped')));
  await p.click('#wrapped [data-end]'); ok('it closes to the home page', !(await p.$('#wrapped')));
  await p.reload(); await p.waitForTimeout(3000); ok('it never comes back in this browser', !(await p.$('#wrapped'))); await p.context().close();
  p = await page(ann); await p.waitForTimeout(3000); ok('nor on another device', !(await p.$('#wrapped'))); await p.context().close();
  p = await page(bob, '2026-12-31T12:00:00Z'); await p.waitForTimeout(2500); ok('it stays away in 2026', !(await p.$('#wrapped'))); await p.context().close();
  p = await page(bob); await p.waitForSelector('#wrapped'); await p.waitForTimeout(500); await p.click('#wrapped [data-next]'); await p.waitForTimeout(1500);
  await p.evaluate(() => { view = 'game'; }); await p.waitForFunction(() => !document.querySelector('#wrapped')); await p.evaluate(() => enterLobby()); await p.waitForSelector('#wrapped'); ok('a game that starts moves it aside, and it goes on where it was', await p.$eval('#wrapped .sl', (e) => e.dataset.id) === 'walk');
  { const id = () => p.$eval('#wrapped .sl', (e) => e.dataset.id), was = await id(); await p.click(await p.$('#wrapped [data-tell]') ? '#wrapped [data-tell]' : '#wrapped [data-back]'); await p.waitForTimeout(1500); if (await id() === was) await p.click('#wrapped [data-back]'); await p.waitForTimeout(1500); ok('and the pages still turn after that', (await id()) !== was, was); }
  await p.keyboard.press('Escape'); ok('closing early asks once', /Close for good/.test(await p.textContent('#wrapped .x'))); await shot(p, 'x-close'); await p.keyboard.press('Escape'); ok('and then closes', !(await p.$('#wrapped')));
  // on a phone, upright and on its side: every screen fits, and a swipe turns the page
  for (const [w, h] of [[390, 844], [360, 640], [844, 390]]) {
    await p.setViewportSize({ width: w, height: h }); const off = await p.evaluate(async (d) => {
      const o = []; await loadWrapped(); const list = Wrapped.slides(d); for (let at = 0; at < list.length; at++) { Wrapped.open(d, { at, preview: true }); for (const told of list[at].guess ? [0, 1] : [0]) { if (told) document.querySelector('#wrapped [data-tell]').click(); for (const a of document.querySelector('#wrapped').getAnimations({ subtree: true })) a.finish();
        const v = document.querySelector('#wrapped .vs>*').getBoundingClientRect(); for (const e of document.querySelectorAll('#wrapped .sl *')) { const b = e.getBoundingClientRect(); if (b.width && (b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.top < 0)) { o.push(list[at].id + ' ' + e.tagName + '.' + e.className); break; } }
        for (const e of document.querySelectorAll('#wrapped h2, #wrapped .p, #wrapped .go, #wrapped .note')) { const t = e.getBoundingClientRect(); if (t.right > v.left && t.left < v.right && t.bottom > v.top + 1 && t.top < v.bottom - 1) o.push(list[at].id + ' overlap ' + e.className); } if (v.height < 60) o.push(list[at].id + ' tiny'); }
        document.querySelector('#wrapped .x').click(); } return o; }, r.wrap); ok(`every screen fits ${w}x${h}`, !off.length, off);
  }
  await p.evaluate((d) => { Wrapped.open(d, { preview: true }); const el = document.querySelector('#wrapped'), T = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 }); el.dispatchEvent(new TouchEvent('touchstart', { touches: [T(300)] })); el.dispatchEvent(new TouchEvent('touchend', { changedTouches: [T(120)] })); }, r.wrap); await p.waitForFunction(() => document.querySelector('#wrapped .sl').dataset.id === 'walk'); ok('a swipe turns the page', true); await p.click('#wrapped .x'); await p.setViewportSize({ width: 1366, height: 768 });
  // sharing one screen: a picture of it in both shapes, sent, copied or saved; no opponent's name on it
  await p.setViewportSize({ width: 1366, height: 768 }); await p.evaluate(() => { const x = document.querySelector('#wrapped .x'); if (x) x.click(); });
  const sh = await p.evaluate(async (d) => {
    const wait = async (f) => { for (let i = 0; i < 80 && !f(); i++) await new Promise((q) => setTimeout(q, 50)); return f(); }, words = [], o = { ids: [], wide: [], pics: {} }, ft = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t, x, y) { words.push(t); if (x + this.measureText(t).width > 1082 || y > this.canvas.height) o.wide.push(t); return ft.apply(this, arguments); };
    navigator.canShare = () => true; navigator.share = async (x) => { o.sent = [x.files[0].name, x.files[0].type, x.files[0].size > 20000, x.text]; };
    const list = Wrapped.slides(d); o.none = [];
    for (let at = 0; at < list.length; at++) {
      Wrapped.open(d, { at, preview: true }); if (list[at].guess) { if (document.querySelector('#wrapped [data-share]')) o.early = list[at].id; document.querySelector('#wrapped [data-tell]').click(); }
      const b = document.querySelector('#wrapped [data-share]'); if (!b) o.none.push(list[at].id); else {
        b.click(); for (const k of ['story', 'post']) { document.querySelector(`[data-shape=${k}]`).click(); await wait(() => !document.querySelector('.wysh [data-save]').disabled); const c = document.querySelector('.wysh canvas'); o.pics[list[at].id + '-' + k] = c.toDataURL('image/jpeg', 0.8); if (c.height !== (k === 'story' ? 1920 : 1350)) o.wide.push('shape ' + k); }
        o.ids.push(list[at].id); if (list[at].id === 'walk') { document.querySelector('.wysh [data-send]').click(); await wait(() => o.sent); }
        document.querySelector('.wysh [data-shx]').click(); }
      document.querySelector('#wrapped .x').click();
    }
    CanvasRenderingContext2D.prototype.fillText = ft; o.words = words; return o;
  }, r.wrap);
  if (process.env.OUT) for (const [k, v] of Object.entries(sh.pics)) require('fs').writeFileSync(`${process.env.OUT}/pic-${k}.jpg`, Buffer.from(v.split(',')[1], 'base64'));
  ok('every screen but the first can be shared, a guess only after its answer', sh.none.join() === 'start' && sh.ids.length === 11 && !sh.early, [sh.none, sh.ids, sh.early]); ok('the words fit on every picture', !sh.wide.length, sh.wide);
  ok('no opponent is named on any of them', !sh.words.some((t) => /\b(sam|mia|leo|ava)\b/i.test(t)), sh.words.filter((t) => /\b(sam|mia|leo|ava)\b/i.test(t)));
  const odd = await p.evaluate((d) => { const q = JSON.parse(JSON.stringify(d)); Object.assign(q.odd, { ep: 0, under: 0, stroll: null, quickWin: null, day: null }); const n = Wrapped.slides(q).findIndex((x) => x.id === 'odd'); Wrapped.open(q, { at: n, preview: true }); const b = !!document.querySelector('#wrapped [data-share]'); document.querySelector('#wrapped .x').click(); return n > 0 && b; }, r.wrap);
  ok('the small print can be shared with only castling and quick moves on it', odd);
  const bad2 = await p.evaluate(async (d) => { const t = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = (f) => f(null); Wrapped.open(d, { at: 1, preview: true }); document.querySelector('#wrapped [data-share]').click(); await new Promise((q) => setTimeout(q, 700)); const a = [document.querySelector('.wyshm').textContent, document.querySelector('.wysh [data-save]').disabled]; HTMLCanvasElement.prototype.toBlob = t; document.querySelector('.wysh [data-shape=post]').click(); await new Promise((q) => setTimeout(q, 900)); a.push(document.querySelector('.wysh [data-save]').disabled); return a; }, r.wrap);
  ok('a picture that cannot be made says so, and can be tried again', /could not be made/.test(bad2[0]) && bad2[1] && !bad2[2], bad2);
  for (const [w, h] of [[320, 568], [360, 640], [390, 844], [844, 390]]) {
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(200); await shot(p, `share-${w}`);
    const cut = await p.evaluate(async () => { const o = [], bx = document.querySelector('.wyshb').getBoundingClientRect(); if (bx.top < 0 || bx.bottom > innerHeight || bx.left < 0 || bx.right > innerWidth) o.push('panel'); for (const b of document.querySelectorAll('.wysh button')) { b.scrollIntoView({ block: 'nearest' }); const q = b.getBoundingClientRect(); if (q.top < 0 || q.bottom > innerHeight || q.left < 0 || q.right > innerWidth) o.push(b.textContent); } return o; });
    ok(`the sharing panel fits ${w}x${h}`, !cut.length, cut);
  }
  await p.setViewportSize({ width: 1366, height: 768 }); await p.evaluate(() => { document.querySelector('.wysh [data-shx]').click(); document.querySelector('#wrapped .x').click(); });
  ok('Send hands the picture and a link to the device', sh.sent && sh.sent[0] === 'my-chess-2026-walk.png' && sh.sent[1] === 'image/png' && sh.sent[2] && /http/.test(sh.sent[3]), sh.sent);
  await store.set('user:bob', { ...(await store.get('user:bob')), admin: true }); await p.evaluate(() => { user.admin = true; enterAdmin('site'); }); await p.click('#wrapPreview'); await p.waitForSelector('#wrapped', { timeout: 10000 }); ok('an admin can preview theirs again', true);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
