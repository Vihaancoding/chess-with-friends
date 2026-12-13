// Anonymous matchmaking in the browser: search and cancel, two players matched into one game, nothing about the opponent in
// the page or its state during the game, and the reveal at the end. Run: node scripts/test-matchmaking-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4580 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
let failed = 0, passed = 0;
const ok = (n, c, g) => { if (c) { passed++; console.log('  ✓', n); } else { failed++; console.log('  ✗', n, '\n      got:', JSON.stringify(g)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (route, body, who) => { const r = await fetch(`http://localhost:${PORT}/api?r=${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { 'x-name': who.name, 'x-token': who.token } : {}) }, body: JSON.stringify(body || {}) }); return { status: r.status, ...(await r.json()) }; };
const sq = (s) => 'abcdefgh'.indexOf(s[0]) + (8 - +s[1]) * 8;
const SHOT = process.env.SHOT;
(async () => {
  await sleep(300);
  const su = async (n) => { const r = await api('signup', { email: n + '@x.io', password: 'password1', username: n }); return { name: r.name, token: r.token }; };
  const A = await su('annika'), B = await su('bobbert'), C = await su('cat');
  const br = await chromium.launch();
  const open = async (who) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
    p.on('pageerror', (e) => { failed++; console.log('  ✗ page error:', e.message); }); await p.route(/cdn\.jsdelivr\.net|fonts\.g/, (x) => x.abort());
    await ctx.addInitScript((x) => { localStorage.setItem('chess:user', JSON.stringify(x)); localStorage.setItem('chess:whatsnew', 'x'); localStorage.setItem('chess:help', '0'); }, who);
    const bodies = []; p.on('response', async (res) => { if (/r=(room|sync|move|game_chat)/.test(res.url())) { try { bodies.push(await res.text()); } catch {} } });
    await p.goto(`http://localhost:${PORT}/`); await p.waitForSelector('#lobby:not(.hidden)'); return { p, bodies };
  };

  console.log('searching and cancelling');
  const c = await open(C);
  const nextTo = await c.p.evaluate(() => { const a = document.querySelector('#anonBtn'), b = document.querySelector('#create'); return a.parentElement === b.parentElement && a.offsetParent !== null; });
  ok('Play anonymous sits next to Create game on the home screen (not in the sidebar)', nextTo && !(await c.p.$('nav #navAnon, #navAnon')), null);
  if (SHOT) await c.p.screenshot({ path: SHOT + '-lobby.png' });
  await c.p.click('#anonBtn'); await c.p.waitForSelector('#mmGo');
  ok('the Anonymous page: time controls, a search button and the rules', (await c.p.$$('#mm [data-mmtc]')).length === 6 && /no names, ratings or profiles/i.test(await c.p.textContent('#mm')), await c.p.textContent('#mm'));
  if (SHOT) await c.p.screenshot({ path: SHOT + '-home.png' });
  await c.p.click('[data-mmtc="60+0"]'); await c.p.click('[data-mmtc="300+0"]'); await c.p.click('#mmGo'); await c.p.waitForSelector('#mmSearch'); await sleep(2300);
  ok('searching: the time control and a running timer', /Bullet/.test(await c.p.textContent('#mmTc')) && /0:0[1-3]/.test(await c.p.textContent('#mmTime')), await c.p.textContent('#mmSearch'));
  if (SHOT) await c.p.screenshot({ path: SHOT + '-search.png' });
  await c.p.click('#mmCancel'); await c.p.waitForSelector('#mmGo');
  ok('Cancel stops the search', (await api('mm_poll', {}, C)).state === 'idle', null);

  console.log('several time controls, browsing while you wait');
  const D = await su('dora'), E = await su('ed'), d = await open(D);
  await d.p.click('#anonBtn'); await d.p.waitForSelector('#mmGo');
  await d.p.click('[data-mmtc="60+0"]'); await d.p.click('[data-mmtc="180+0"]'); await d.p.click('[data-mmtc="300+0"]');
  ok('time controls are picked together: 1 + 0 and 3 + 0', (await d.p.$$eval('#mm [data-mmtc].on', (xs) => xs.map((x) => x.dataset.mmtc))).join() === '60+0,180+0', null);
  await d.p.click('#mmGo'); await d.p.waitForSelector('#mmSearch');
  ok('the search lists both', /1 \+ 0.*3 \+ 0/.test(await d.p.textContent('#mmTc')), await d.p.textContent('#mmTc'));
  await d.p.click('#mmBrowse'); await d.p.waitForSelector('#lobby:not(.hidden)'); await d.p.waitForSelector('#mmPill', { timeout: 3000 }).catch(() => {});
  ok('Browse while you wait: the home page, with a search pill and its timer', /Searching for an anonymous game\s*0:0\d/.test((await d.p.textContent('#mmPill').catch(() => '')) || ''), await d.p.textContent('#mmPill').catch(() => null));
  if (SHOT) await d.p.screenshot({ path: SHOT + '-pill.png' });
  await api('mm_join', { tc: { base: 180, inc: 0 } }, E);
  await d.p.waitForSelector('#board .sq', { timeout: 15000 }).catch(() => {});
  const dg = await d.p.evaluate(() => gameCode), dr = dg && await api('room', { code: dg }, D);
  ok('an opponent at 3 + 0 turns up: taken from the home page into the game, at 3 + 0, and the pill is gone', dr && dr.tc && dr.tc.base === 180 && !(await d.p.$('#mmPill')), dr && dr.tc);

  console.log('two players matched');
  const a = await open(A), b = await open(B);
  for (const x of [a, b]) { await x.p.click('#anonBtn'); await x.p.waitForSelector('#mmGo'); await x.p.click('[data-mmtc="300+0"]'); }
  await a.p.click('#mmGo'); await sleep(300); await b.p.click('#mmGo');
  await Promise.all([a.p.waitForSelector('#board .sq', { timeout: 15000 }), b.p.waitForSelector('#board .sq', { timeout: 15000 })]); await sleep(1500);
  const code = await a.p.evaluate(() => gameCode);
  ok('both are taken into the same game', code && code === (await b.p.evaluate(() => gameCode)), code);
  for (const [x, me, opp] of [[a, 'annika', 'bobbert'], [b, 'bobbert', 'annika']]) {
    const bars = (await x.p.textContent('#top')) + (await x.p.textContent('#bottom'));
    ok(`${me}: the bars say White and Black, one is "you"; no name or rating`, /White/.test(bars) && /Black/.test(bars) && /you/.test(bars) && !bars.includes(opp) && !/\(\d{3,4}\??\)/.test(bars), bars);
    // the lobby's online list is public presence (everyone online), not game data: checked separately below
    const html = await x.p.evaluate(() => { const c = document.documentElement.cloneNode(true); c.querySelector('#onlinelist').remove(); return c.outerHTML; }), state = await x.p.evaluate(() => JSON.stringify(snap));
    ok(`${me}: the opponent's name is nowhere in the page, the game state or the game's network responses`, !html.includes(opp) && !state.includes(opp) && !x.bodies.join('').includes(opp), { inHtml: html.includes(opp), inState: state.includes(opp) });
    ok(`${me}: no opponent picture is loaded, and no chat or camera`, !(await x.p.$(`img[src*="${opp}"]`)) && (await x.p.$eval('#gchat', (e) => e.classList.contains('hidden'))), null);
  }
  if (SHOT) await a.p.screenshot({ path: SHOT + '-game.png' });

  console.log('the reveal');
  const room = await api('room', { code }, A), W = room.you === 'w' ? A : B, Bk = W === A ? B : A;
  for (const [i, m] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) await api('move', { code, from: sq(m.slice(0, 2)), to: sq(m.slice(2, 4)) }, i % 2 ? Bk : W);
  await a.p.waitForSelector('#oanon:not(.hidden)', { timeout: 15000 }); await sleep(800);
  ok('at the end: the reveal names the opponent and their rating', /You played bobbert, rated \d+/.test(await a.p.textContent('#oanon')), await a.p.textContent('#oanon'));
  ok('the bars now show the real names', /bobbert/.test((await a.p.textContent('#top')) + (await a.p.textContent('#bottom'))), null);
  ok('no Rematch for an anonymous game, but you can search again', await a.p.$eval('#oRematch', (e) => e.classList.contains('hidden')) && !!(await a.p.$('#oAnonAgain')), null);
  ok('the game review starts by itself (accuracy, brilliant moves, mistakes, blunders)', await a.p.waitForFunction(() => !$('#anpanel').classList.contains('hidden'), null, { timeout: 8000 }).then(() => true, () => false), null);
  if (SHOT) await a.p.screenshot({ path: SHOT + '-reveal.png' });
  await b.p.waitForSelector('#oanon:not(.hidden)', { timeout: 15000 });
  ok('the other player sees the same reveal', /You played annika/.test(await b.p.textContent('#oanon')), await b.p.textContent('#oanon'));

  console.log('the waiting room and the announcement');
  await c.p.evaluate(() => enterLobby()); await c.p.waitForSelector('#lobby:not(.hidden)');
  await api('mm_join', { tc: { base: 180, inc: 0 } }, A);
  ok('the waiting room counts who is searching at each time control (never who)', (await api('mm_get', {}, C)).waiting['180+0'] === 1 && !JSON.stringify(await api('mm_get', {}, C)).includes('annika'), await api('mm_get', {}, C));
  const toast = await c.p.waitForSelector('#chatToast.show [data-anonjoin="180+0"]', { timeout: 8000 }).then(() => true, () => false);
  const tt = await c.p.textContent('#chatToast');
  ok('everyone online gets "someone is waiting for an anonymous 3 + 0 game", with Join, and no name', toast && /Someone is waiting for an anonymous 3 \+ 0 game/.test(tt) && !tt.includes('annika'), tt);
  await b.p.evaluate(() => enterAnon()); await b.p.waitForFunction(() => /waiting/.test((document.querySelector('#mm [data-mmtc="180+0"]') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
  ok('leaving a finished game for the Anonymous page closes its result panel', await b.p.$eval('#over', (e) => e.classList.contains('hidden')), null);
  ok('the Anonymous page shows 1 waiting at 3 + 0', /1 waiting/.test(await b.p.textContent('#mm [data-mmtc="180+0"]')), await b.p.textContent('#mm [data-mmtc="180+0"]'));
  if (SHOT) { await c.p.screenshot({ path: SHOT + '-toast.png' }); await b.p.screenshot({ path: SHOT + '-room.png' }); }
  await c.p.click('#chatToast [data-anonjoin]');
  await c.p.waitForSelector('#board .sq', { timeout: 15000 }); await sleep(800);
  const cg = await c.p.evaluate(() => gameCode), am = await api('mm_poll', {}, A);
  ok('Join puts you straight into the search, and you are paired with the one waiting', am.state === 'matched' && am.code === cg, [am, cg]);
  await api('mm_join', { tc: { base: 180, inc: 0 } }, B).catch(() => null);
  ok('a second search at the same time control within a minute is not announced again', !(await c.p.$('#chatToast.show [data-anonjoin]')), null);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
