// Anonymous matchmaking in the browser: search and cancel, two players matched into one game, nothing about the opponent in
// the page or its state during the game, and the reveal at the end. Run: node scripts/test-matchmaking-ui.js (needs Playwright)
const { chromium } = require('playwright');
process.env.PORT = String(4580 + Math.floor(Math.random() * 9)); process.env.SUPABASE_URL = ''; process.env.ADMIN_KEY = 'k'; process.env.NO_CYCLE_SWEEP = '1';
const PORT = process.env.PORT, origLog = console.log; console.log = () => {};
require('../server.js'); console.log = origLog;
const store = require('../lib/store');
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
  const home = await c.p.textContent('#mm');
  ok('the Anonymous page: no time control to choose, a search button, the ×1.5 boost and the rules', !(await c.p.$('#mm [data-mmtc]')) && /Rated ×1\.5/.test(home) && /no names, ratings or profiles/i.test(home), home);
  if (SHOT) await c.p.screenshot({ path: SHOT + '-home.png' });
  await c.p.click('#mmGo'); await c.p.waitForSelector('#mmSearch'); await sleep(2300);
  ok('searching: any time control (picked together once paired), boosted, and a running timer', /Any time control/.test(await c.p.textContent('#mmTc')) && /×1\.5/.test(await c.p.textContent('#mmTc')) && /0:0[1-3]/.test(await c.p.textContent('#mmTime')), await c.p.textContent('#mmSearch'));
  if (SHOT) await c.p.screenshot({ path: SHOT + '-search.png' });
  await c.p.click('#mmCancel'); await c.p.waitForSelector('#mmGo');
  ok('Cancel stops the search', (await api('mm_poll', {}, C)).state === 'idle', null);

  console.log('browsing while you wait, then picking the time control');
  const D = await su('dora'), E = await su('ed'), d = await open(D);
  await d.p.click('#anonBtn'); await d.p.waitForSelector('#mmGo');
  await d.p.click('#mmGo'); await d.p.waitForSelector('#mmSearch');
  await d.p.click('#mmBrowse'); await d.p.waitForSelector('#lobby:not(.hidden)'); await d.p.waitForSelector('#mmPill', { timeout: 3000 }).catch(() => {});
  ok('Browse while you wait: the home page, with a search pill and its timer', /Searching for an anonymous game\s*0:0\d/.test((await d.p.textContent('#mmPill').catch(() => '')) || ''), await d.p.textContent('#mmPill').catch(() => null));
  if (SHOT) await d.p.screenshot({ path: SHOT + '-pill.png' });
  await api('mm_join', {}, E);
  const picking = await d.p.waitForSelector('#mmPick [data-mmtc="180+0"]', { timeout: 8000 }).then(() => true, () => false);
  ok('paired while browsing: brought back to pick a time control, with a countdown', picking && /Opponent found/.test(await d.p.textContent('#mm')) && /\d+s/.test(await d.p.textContent('#mmPickT')) && !(await d.p.$('#mmPill')), await d.p.textContent('#mm'));
  if (SHOT) await d.p.screenshot({ path: SHOT + '-pick.png' });
  await d.p.click('#mmPick [data-mmtc="180+0"]'); await sleep(400);
  ok('after picking: waiting for the opponent\'s pick', /Waiting for your opponent/.test(await d.p.textContent('#mmPickH')) && (await d.p.$eval('#mmPick [data-mmtc="180+0"]', (e) => e.classList.contains('on'))), await d.p.textContent('#mmPickH'));
  await api('mm_pick', { tc: '180+0' }, E);
  await d.p.waitForSelector('#board .sq', { timeout: 15000 }).catch(() => {});
  const dg = await d.p.evaluate(() => gameCode), dr = dg && await api('room', { code: dg }, D);
  ok('the same pick: the game is at 3 + 0', dr && dr.tc && dr.tc.base === 180 && dr.tc.inc === 0, dr && dr.tc);

  console.log('two players matched');
  const a = await open(A), b = await open(B);
  for (const x of [a, b]) { await x.p.click('#anonBtn'); await x.p.waitForSelector('#mmGo'); }
  await a.p.click('#mmGo'); await sleep(300); await b.p.click('#mmGo');
  await Promise.all([a.p.waitForSelector('#mmPick [data-mmtc="300+0"]', { timeout: 8000 }), b.p.waitForSelector('#mmPick [data-mmtc="600+0"]', { timeout: 8000 })]);
  await a.p.click('#mmPick [data-mmtc="300+0"]'); await sleep(300); await b.p.click('#mmPick [data-mmtc="600+0"]');
  await Promise.all([a.p.waitForSelector('#board .sq', { timeout: 15000 }), b.p.waitForSelector('#board .sq', { timeout: 15000 })]); await sleep(1500);
  const code = await a.p.evaluate(() => gameCode);
  ok('both are taken into the same game', code && code === (await b.p.evaluate(() => gameCode)), code);
  const tcab = (await api('room', { code }, A)).tc;
  ok('different picks: a coin flip between 5 + 0 and 10 + 0', tcab && [300, 600].includes(tcab.base), tcab);
  for (const [x, me, opp] of [[a, 'annika', 'bobbert'], [b, 'bobbert', 'annika']]) {
    const bars = (await x.p.textContent('#top')) + (await x.p.textContent('#bottom'));
    ok(`${me}: the bars say White and Black, one is "you"; no name or rating`, /White/.test(bars) && /Black/.test(bars) && /you/.test(bars) && !bars.includes(opp) && !/\(\d{3,4}\??\)/.test(bars), bars);
    // the lobby's online list and the gold-names style (every gold player) are site-wide, not game data
    const html = await x.p.evaluate(() => { const c = document.documentElement.cloneNode(true); c.querySelector('#onlinelist').remove(); const k = c.querySelector('#kingCss'); if (k) k.remove(); return c.outerHTML; }), state = await x.p.evaluate(() => JSON.stringify(snap));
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
  await a.p.waitForFunction(() => /Anonymous game/.test(document.querySelector('#orating').textContent), null, { timeout: 8000 }).catch(() => {});
  ok('the result says why this one was not boosted (under 10 moves each)', /not boosted: it ended before 10 moves each/.test(await a.p.textContent('#orating')), await a.p.textContent('#orating'));
  ok('the other player sees the same reveal', /You played annika/.test(await b.p.textContent('#oanon')), await b.p.textContent('#oanon'));

  console.log('"up for the challenge?"');
  await store.del('mmann:call');                                       // the earlier searches used up this minute's call
  await c.p.evaluate(() => enterLobby()); await c.p.waitForSelector('#lobby:not(.hidden)');
  await b.p.evaluate(() => enterLobby()); await b.p.waitForSelector('#lobby:not(.hidden)');
  await api('mm_join', {}, A);
  const pop = await c.p.waitForSelector('#chatToast.show [data-mmcall="play"]', { timeout: 8000 }).then(() => true, () => false);
  const tt = await c.p.textContent('#chatToast');
  ok('everyone online is asked "Up for the challenge?", with Not now and Play, and no name', pop && /Up for the challenge/.test(tt) && !tt.includes('annika'), tt);
  ok('the pop-up says the game is boosted ×1.5', /Boosted: rated ×1\.5/.test(tt), tt);
  ok('and how many Not nows are left this week', /3 Not nows left this week/.test(tt), tt);
  if (SHOT) await c.p.screenshot({ path: SHOT + '-call.png' });
  await b.p.waitForSelector('#chatToast.show [data-mmcall="skip"]', { timeout: 8000 });
  await b.p.click('#chatToast [data-mmcall="skip"]'); await sleep(400);
  ok('Not now closes it and counts one skip', !(await b.p.$('#chatToast.show')) && (await api('mm_get', {}, B)).duty.skips === 1, (await api('mm_get', {}, B)).duty);
  await c.p.click('#chatToast [data-mmcall="play"]');
  await c.p.waitForSelector('#mmPick [data-mmtc="60+0"]', { timeout: 10000 });
  ok('Play puts you straight into the search, and you are paired with the one waiting', (await api('mm_poll', {}, A)).state === 'picking', null);
  await api('mm_pick', { tc: '60+0' }, A); await c.p.click('#mmPick [data-mmtc="60+0"]');
  await c.p.waitForSelector('#board .sq', { timeout: 15000 }); await sleep(800);
  const cg = await c.p.evaluate(() => gameCode), am = await api('mm_poll', {}, A);
  ok('both picked 1 + 0: into the game', am.state === 'matched' && am.code === cg && (await api('room', { code: cg }, C)).tc.base === 60, [am, cg]);
  await br.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
